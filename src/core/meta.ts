import { clampStat } from './rules.js';
import type { KeyValueStorage } from './save.js';
import {
  EQUIPMENT_POOL,
  effectiveEquipmentStats,
  getEquipmentDef,
  makeEquipmentInstance,
  rollEquipmentDrop,
  type EquipmentInstance,
} from './equipment.js';
import {
  TALENT_DEFS,
  createRandomId,
  effectiveTalentStats,
  getTalentDef,
  makeTalentInstance,
  talentScopeOf,
  trueRandom,
  type TalentCategory,
  type TalentDef,
  type TalentInstance,
  type TalentScope,
  type TalentStars,
} from './talents.js';
import type { Rank } from './ranking.js';
import { VersionedStorage, type StorageReadResult, type StorageWriteResult } from './storage.js';
import type { WorldState } from './types.js';

export interface PendingReward {
  id: string;
  /** 用于避免同一局结束时重复生成奖励。 */
  runKey: string;
  rank: Rank;
  scope: TalentScope;
  candidateIds: string[];
  pickCount: number;
  equipmentDefId?: string;
}

export interface MetaProgress {
  version: 1;
  stardust: number;
  talents: TalentInstance[];
  equipment: EquipmentInstance[];
  loadout: {
    talentUids: string[];
    equipmentUid?: string;
  };
  pendingReward?: PendingReward;
  /** 已领取奖励的局标识，避免同一局重复生成。 */
  claimedRunKeys?: string[];
}

export const STORE_TALENT_COST = 40;
export const STORE_EQUIPMENT_COST = 60;

export function emptyMeta(): MetaProgress {
  return {
    version: 1,
    stardust: 0,
    talents: [],
    equipment: [],
    loadout: { talentUids: [] },
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeMeta(raw: unknown): MetaProgress | null {
  if (!isRecord(raw) || raw.version !== 1) return null;
  const parsed = raw as Partial<MetaProgress>;
  const talents = Array.isArray(parsed.talents) ? parsed.talents.filter((t): t is TalentInstance =>
    !!t && typeof t.uid === 'string' && typeof t.defId === 'string' && !!getTalentDef(t.defId) && Number.isInteger(t.stars) && t.stars >= 1 && t.stars <= 5) : [];
  const equipment = Array.isArray(parsed.equipment) ? parsed.equipment.filter((e): e is EquipmentInstance =>
    !!e && typeof e.uid === 'string' && typeof e.defId === 'string' && !!getEquipmentDef(e.defId)) : [];
  const talentUids = Array.isArray(parsed.loadout?.talentUids)
    ? parsed.loadout.talentUids.filter((uid): uid is string => talents.some((t) => t.uid === uid)).slice(0, 3)
    : [];
  const equipmentUid = parsed.loadout?.equipmentUid && equipment.some((e) => e.uid === parsed.loadout?.equipmentUid)
    ? parsed.loadout.equipmentUid
    : undefined;
  return {
    version: 1,
    stardust: typeof parsed.stardust === 'number' && Number.isFinite(parsed.stardust) ? Math.max(0, Math.round(parsed.stardust)) : 0,
    talents,
    equipment,
    loadout: { talentUids, ...(equipmentUid ? { equipmentUid } : {}) },
    ...(parsed.pendingReward ? { pendingReward: sanitizePending(parsed.pendingReward) } : {}),
    ...(Array.isArray(parsed.claimedRunKeys)
      ? { claimedRunKeys: parsed.claimedRunKeys.filter((k): k is string => typeof k === 'string').slice(-100) }
      : {}),
  };
}

function metaStore(storage: KeyValueStorage, key: string): VersionedStorage<MetaProgress> {
  return new VersionedStorage(storage, key, decodeMeta);
}

export function loadMetaResult(storage: KeyValueStorage, key = 'simulation-game:meta:v1'): StorageReadResult<MetaProgress> {
  return metaStore(storage, key).load();
}

export function loadMeta(storage: KeyValueStorage, key = 'simulation-game:meta:v1'): MetaProgress {
  return loadMetaResult(storage, key).value ?? emptyMeta();
}

function sanitizePending(raw: Partial<PendingReward>): PendingReward | undefined {
  if (typeof raw.id !== 'string' || typeof raw.runKey !== 'string') return undefined;
  if (!Array.isArray(raw.candidateIds) || raw.candidateIds.length === 0) return undefined;
  const candidateIds = raw.candidateIds.filter((id): id is string => typeof id === 'string' && !!getTalentDef(id));
  if (candidateIds.length === 0) return undefined;
  const pickCount = Math.max(1, Math.min(candidateIds.length, Math.round(raw.pickCount ?? 1)));
  const rank = (['S', 'A', 'B', 'C', 'D'] as Rank[]).includes(raw.rank as Rank) ? (raw.rank as Rank) : 'C';
  const scope = (['general', 'cultivation', 'ancient', 'fantasy', 'modern'] as TalentScope[])
    .includes(raw.scope as TalentScope) ? (raw.scope as TalentScope) : 'general';
  return {
    id: raw.id,
    runKey: raw.runKey,
    rank,
    scope,
    candidateIds,
    pickCount,
    ...(raw.equipmentDefId && getEquipmentDef(raw.equipmentDefId) ? { equipmentDefId: raw.equipmentDefId } : {}),
  };
}

export function saveMeta(storage: KeyValueStorage, meta: MetaProgress, key = 'simulation-game:meta:v1'): StorageWriteResult {
  const validated = decodeMeta(meta);
  if (!validated) return { ok: false, error: '局外成长数据校验失败，已阻止覆盖。' };
  return metaStore(storage, key).save(validated);
}

export function rewardConfig(rank: Rank): { candidateCount: number; pickCount: number } {
  if (rank === 'S') return { candidateCount: 8, pickCount: 3 };
  if (rank === 'A') return { candidateCount: 5, pickCount: 2 };
  return { candidateCount: 3, pickCount: 1 };
}

/** 每局结束生成待领取奖励：S 八选三、A 五选二、B/C/D 三选一。 */
export function generatePendingReward(
  rank: Rank,
  scope: TalentScope,
  runKey: string,
  random: () => number = trueRandom,
): PendingReward {
  const { candidateCount, pickCount } = rewardConfig(rank);
  const pool = talentScopeOf(scope);
  const chosen: TalentDef[] = [];
  const preferred = pool.filter((d) => d.scope === scope);
  if (preferred.length > 0) {
    chosen.push(preferred[Math.floor(random() * preferred.length) % preferred.length]);
  }
  const rest = pool.filter((d) => !chosen.some((c) => c.id === d.id));
  // Fisher-Yates 洗牌
  for (let i = rest.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  for (const def of rest) {
    if (chosen.length >= candidateCount) break;
    chosen.push(def);
  }
  const equipment = rollEquipmentDrop(rank, scope, random);
  return {
    id: createRandomId('reward'),
    runKey,
    rank,
    scope,
    candidateIds: chosen.map((d) => d.id),
    pickCount,
    ...(equipment ? { equipmentDefId: equipment.id } : {}),
  };
}

/** 领取本局奖励：必须恰好选择 pickCount 个候选天赋，可选附带掉落装备。 */
export function claimReward(meta: MetaProgress, selectedDefIds: string[]): MetaProgress {
  const pending = meta.pendingReward;
  if (!pending) throw new Error('当前没有待领取的奖励');
  const unique = [...new Set(selectedDefIds)];
  if (unique.length !== pending.pickCount) {
    throw new Error(`需要选择 ${pending.pickCount} 个天赋`);
  }
  for (const id of unique) {
    if (!pending.candidateIds.includes(id)) throw new Error('所选天赋不在本次候选范围内');
  }
  const addTalents = unique.map((id) => makeTalentInstance(id, 1));
  const addEquipment = pending.equipmentDefId ? [makeEquipmentInstance(pending.equipmentDefId)] : [];
  const next: MetaProgress = {
    ...meta,
    talents: [...meta.talents, ...addTalents],
    equipment: [...meta.equipment, ...addEquipment],
  };
  delete next.pendingReward;
  return next;
}

export function toggleLoadoutTalent(meta: MetaProgress, uid: string, max = 3): MetaProgress {
  if (!meta.talents.some((t) => t.uid === uid)) return meta;
  const has = meta.loadout.talentUids.includes(uid);
  if (!has && meta.loadout.talentUids.length >= max) return meta;
  return {
    ...meta,
    loadout: {
      ...meta.loadout,
      talentUids: has ? meta.loadout.talentUids.filter((u) => u !== uid) : [...meta.loadout.talentUids, uid],
    },
  };
}

export function setLoadoutEquipment(meta: MetaProgress, uid?: string): MetaProgress {
  if (uid && !meta.equipment.some((e) => e.uid === uid)) return meta;
  return {
    ...meta,
    loadout: uid ? { ...meta.loadout, equipmentUid: uid } : { talentUids: meta.loadout.talentUids },
  };
}

/** 星尘商店：花费星尘兑换随机天赋或装备。 */
export function buyTalentWithStardust(
  meta: MetaProgress,
  scope: TalentScope,
  category?: TalentCategory,
  random: () => number = trueRandom,
): { meta: MetaProgress; talent?: TalentInstance } {
  if (meta.stardust < STORE_TALENT_COST) return { meta };
  const pool = talentScopeOf(scope).filter((d) => !category || d.category === category);
  if (pool.length === 0) return { meta };
  const def = pool[Math.floor(random() * pool.length) % pool.length];
  const talent = makeTalentInstance(def.id, 1);
  return {
    meta: { ...meta, stardust: meta.stardust - STORE_TALENT_COST, talents: [...meta.talents, talent] },
    talent,
  };
}

export function buyEquipmentWithStardust(
  meta: MetaProgress,
  scope: TalentScope,
  random: () => number = trueRandom,
): { meta: MetaProgress; equipment?: EquipmentInstance } {
  if (meta.stardust < STORE_EQUIPMENT_COST) return { meta };
  const preferred = EQUIPMENT_POOL.filter((e) => e.scope === 'general' || e.scope === scope);
  const pool = preferred.length ? preferred : EQUIPMENT_POOL;
  const def = pool[Math.floor(random() * pool.length) % pool.length];
  const equipment = makeEquipmentInstance(def.id);
  return {
    meta: { ...meta, stardust: meta.stardust - STORE_EQUIPMENT_COST, equipment: [...meta.equipment, equipment] },
    equipment,
  };
}

/** 把携带的天赋与装备加成应用到新开的一局。 */
export function applyLoadoutToState(state: WorldState, meta: MetaProgress): WorldState {
  const next = structuredClone(state);
  const player = next.characters[next.playerId];
  const talentUids = meta.loadout.talentUids
    .filter((uid) => meta.talents.some((t) => t.uid === uid))
    .slice(0, 3);
  for (const uid of talentUids) {
    const talent = meta.talents.find((t) => t.uid === uid);
    if (!talent) continue;
    const stats = effectiveTalentStats(talent);
    for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
      if (stats[key]) player.stats[key] = clampStat(player.stats[key] + stats[key]!);
    }
    const def = getTalentDef(talent.defId);
    if (def) player.memory.push(`携带天赋：${def.name}（★${talent.stars}）`);
  }
  const equipmentUid = meta.loadout.equipmentUid;
  if (equipmentUid) {
    const equip = meta.equipment.find((e) => e.uid === equipmentUid);
    const def = equip ? getEquipmentDef(equip.defId) : undefined;
    if (def) {
      const stats = effectiveEquipmentStats(def);
      for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
        if (stats[key]) player.stats[key] = clampStat(player.stats[key] + stats[key]!);
      }
      if (def.lifespan) player.lifespan += def.lifespan;
      player.memory.push(`携带装备：${def.name}`);
    }
  }
  return next;
}

export type { TalentStars };
export { TALENT_DEFS };
