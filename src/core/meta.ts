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
import { clampGrowthStat } from './stat-capacity.js';
import { VersionedStorage, type StorageReadResult, type StorageWriteResult } from './storage.js';
import type { Scenario, WorldState } from './types.js';

export interface PendingReward {
  id: string;
  /** 稳定局标识，用于避免同一局结束时重复生成或重复领取奖励。 */
  runId: string;
  /** 先写队列时为 prepared；对应结局主档成功落盘后才转为 ready。旧档缺省按 ready 读取。 */
  status?: 'prepared' | 'ready';
  /** 旧存档字段，仅用于读取迁移；新数据不再写入。 */
  runKey?: string;
  rank: Rank;
  scope: TalentScope;
  candidateIds: string[];
  pickCount: number;
  equipmentDefId?: string;
}

export interface MetaProgress {
  version: 1 | 2;
  stardust: number;
  talents: TalentInstance[];
  equipment: EquipmentInstance[];
  loadout: {
    talentUids: string[];
    equipmentUid?: string;
  };
  /** 未领取奖励队列：按 runId 幂等追加，不覆盖旧局奖励。 */
  pendingRewards?: PendingReward[];
  /** 已领取奖励的 runId，重复领取时作为幂等键。 */
  claimedRunIds?: string[];
  /** @deprecated 旧存档字段，读取时迁移到 pendingRewards。 */
  pendingReward?: PendingReward;
  /** @deprecated 旧存档字段，读取时迁移到 claimedRunIds。 */
  claimedRunKeys?: string[];
}

export const STORE_TALENT_COST = 40;
export const STORE_EQUIPMENT_COST = 60;

export function emptyMeta(): MetaProgress {
  return {
    version: 2,
    stardust: 0,
    talents: [],
    equipment: [],
    loadout: { talentUids: [] },
    pendingRewards: [],
    claimedRunIds: [],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function decodeMeta(raw: unknown): MetaProgress | null {
  if (!isRecord(raw) || (raw.version !== 1 && raw.version !== 2)) return null;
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
  const pending = new Map<string, PendingReward>();
  const legacyPending = raw.pendingReward ? sanitizePending(raw.pendingReward) : undefined;
  if (legacyPending) pending.set(legacyPending.runId, legacyPending);
  const rawPendingRewards: unknown[] = Array.isArray(raw.pendingRewards) ? raw.pendingRewards : [];
  for (const item of rawPendingRewards) {
    const reward = sanitizePending(item);
    if (reward && !pending.has(reward.runId)) pending.set(reward.runId, reward);
  }
  const claimedRunIds = [...new Set([
    ...(Array.isArray(raw.claimedRunIds) ? raw.claimedRunIds : []),
    ...(Array.isArray(raw.claimedRunKeys) ? raw.claimedRunKeys : []),
  ].filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(-200);
  return {
    version: 2,
    stardust: typeof parsed.stardust === 'number' && Number.isFinite(parsed.stardust) ? Math.max(0, Math.round(parsed.stardust)) : 0,
    talents,
    equipment,
    loadout: { talentUids, ...(equipmentUid ? { equipmentUid } : {}) },
    pendingRewards: [...pending.values()],
    claimedRunIds,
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

/** 读取旧字段并在内存中迁移为队列模型，不把旧 legacy 字段回写到新存档。 */
function normalizeMeta(meta: MetaProgress): MetaProgress {
  const pending = new Map<string, PendingReward>();
  if (meta.pendingReward) {
    const legacy = sanitizePending(meta.pendingReward);
    if (legacy) pending.set(legacy.runId, legacy);
  }
  for (const item of meta.pendingRewards ?? []) {
    const reward = sanitizePending(item);
    if (reward && !pending.has(reward.runId)) pending.set(reward.runId, reward);
  }
  const claimed = [...new Set([
    ...(meta.claimedRunIds ?? []),
    ...(meta.claimedRunKeys ?? []),
  ].filter((id): id is string => typeof id === 'string' && id.length > 0))].slice(-200);
  return {
    version: 2,
    stardust: meta.stardust,
    talents: meta.talents,
    equipment: meta.equipment,
    loadout: {
      talentUids: [...(meta.loadout?.talentUids ?? [])],
      ...(meta.loadout?.equipmentUid ? { equipmentUid: meta.loadout.equipmentUid } : {}),
    },
    pendingRewards: [...pending.values()],
    claimedRunIds: claimed,
  };
}

function sanitizePending(raw: unknown): PendingReward | undefined {
  if (!isRecord(raw)) return undefined;
  const id = typeof raw.id === 'string' && raw.id.length > 0 ? raw.id : undefined;
  const runId = typeof raw.runId === 'string' && raw.runId.length > 0
    ? raw.runId
    : typeof raw.runKey === 'string' && raw.runKey.length > 0 ? raw.runKey : undefined;
  if (!id || !runId) return undefined;
  if (!Array.isArray(raw.candidateIds) || raw.candidateIds.length === 0) return undefined;
  const candidateIds = raw.candidateIds.filter((id): id is string => typeof id === 'string' && !!getTalentDef(id));
  if (candidateIds.length === 0) return undefined;
  const rawPick = typeof raw.pickCount === 'number' && Number.isFinite(raw.pickCount) ? raw.pickCount : 1;
  const pickCount = Math.max(1, Math.min(candidateIds.length, Math.round(rawPick)));
  const rank = (['S', 'A', 'B', 'C', 'D'] as Rank[]).includes(raw.rank as Rank) ? (raw.rank as Rank) : 'C';
  const scope = (['general', 'cultivation', 'ancient', 'fantasy', 'modern'] as TalentScope[])
    .includes(raw.scope as TalentScope) ? (raw.scope as TalentScope) : 'general';
  return {
    id,
    runId,
    status: raw.status === 'prepared' ? 'prepared' : 'ready',
    rank,
    scope,
    candidateIds,
    pickCount,
    ...(typeof raw.equipmentDefId === 'string' && getEquipmentDef(raw.equipmentDefId)
      ? { equipmentDefId: raw.equipmentDefId } : {}),
  };
}

export function saveMeta(storage: KeyValueStorage, meta: MetaProgress, key = 'simulation-game:meta:v1'): StorageWriteResult {
  const validated = decodeMeta(meta);
  if (!validated) return { ok: false, error: '局外成长数据校验失败，已阻止覆盖。' };
  return metaStore(storage, key).save(validated);
}

export function deleteMeta(storage: KeyValueStorage, key = 'simulation-game:meta:v1'): StorageWriteResult {
  return metaStore(storage, key).clear();
}

export function findPendingReward(meta: MetaProgress, runId: string): PendingReward | undefined {
  return normalizeMeta(meta).pendingRewards?.find((reward) => reward.runId === runId);
}

export function getCurrentPendingReward(meta: MetaProgress): PendingReward | undefined {
  return normalizeMeta(meta).pendingRewards?.find((reward) => reward.status !== 'prepared');
}

export function isRewardClaimed(meta: MetaProgress, runId: string): boolean {
  return normalizeMeta(meta).claimedRunIds?.includes(runId) === true;
}

export function addPendingReward(meta: MetaProgress, reward: PendingReward): MetaProgress {
  const base = normalizeMeta(meta);
  const clean = sanitizePending(reward);
  if (!clean) throw new Error('奖励数据不合法，无法写入奖励队列。');
  if (base.claimedRunIds?.includes(clean.runId)) return base;
  if (base.pendingRewards?.some((item) => item.runId === clean.runId)) return base;
  return { ...base, pendingRewards: [...(base.pendingRewards ?? []), clean] };
}

export interface EnsurePendingRewardResult {
  meta: MetaProgress;
  reward?: PendingReward;
  created: boolean;
}

/** 按 runId 幂等确保奖励存在：已领取或已在队列中时不重抽、不重复入队。 */
export function ensurePendingReward(
  meta: MetaProgress,
  rank: Rank,
  scope: TalentScope,
  runId: string,
  random: () => number = trueRandom,
): EnsurePendingRewardResult {
  const base = normalizeMeta(meta);
  if (base.claimedRunIds?.includes(runId)) return { meta: base, created: false };
  const existing = base.pendingRewards?.find((reward) => reward.runId === runId);
  if (existing) return { meta: base, reward: existing, created: false };
  const reward = generatePendingReward(rank, scope, runId, random);
  return { meta: addPendingReward(base, reward), reward, created: true };
}

/** 结局主档落盘前只准备奖励：可重试防重复，但玩家还不能领取。 */
export function ensurePreparedReward(
  meta: MetaProgress,
  rank: Rank,
  scope: TalentScope,
  runId: string,
  random: () => number = trueRandom,
  /** 仅都市人生 v6(结构化评价)显式启用改档重建;旧世界/v1 缺省保持原行为。 */
  allowTierRebuild = false,
): EnsurePendingRewardResult {
  const base = normalizeMeta(meta);
  if (base.claimedRunIds?.includes(runId)) return { meta: base, created: false };
  const existing = base.pendingRewards?.find((reward) => reward.runId === runId);
  if (existing) {
    // 同档重试不重抽;档位变化且仍未领取(prepared)时按最终实际奖励重建,
    // 不重复入队、不覆盖 ready/已领,旧预备档不能冒领。
    if (allowTierRebuild && existing.status === 'prepared' && existing.rank !== rank) {
      const rebuilt = generatePendingReward(rank, scope, runId, random, 'prepared');
      return {
        meta: { ...base, pendingRewards: (base.pendingRewards ?? []).map((reward) => reward.runId === runId ? rebuilt : reward) },
        reward: rebuilt,
        created: true,
      };
    }
    return { meta: base, reward: existing, created: false };
  }
  const reward = generatePendingReward(rank, scope, runId, random, 'prepared');
  return { meta: addPendingReward(base, reward), reward, created: true };
}

/** 结局主档成功落盘后，把本 runId 的准备奖励转为可领取。 */
export function markPendingRewardReady(meta: MetaProgress, runId: string): MetaProgress {
  const base = normalizeMeta(meta);
  let changed = false;
  const pendingRewards = (base.pendingRewards ?? []).map((reward) => {
    if (reward.runId !== runId || reward.status !== 'prepared') return reward;
    changed = true;
    return { ...reward, status: 'ready' as const };
  });
  return changed ? { ...base, pendingRewards } : base;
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
  runId: string,
  random: () => number = trueRandom,
  status: 'prepared' | 'ready' = 'ready',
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
    runId,
    status,
    rank,
    scope,
    candidateIds: chosen.map((d) => d.id),
    pickCount,
    ...(equipment ? { equipmentDefId: equipment.id } : {}),
  };
}

/** 领取奖励：必须恰好选择 pickCount 个候选天赋；已领取的 runId 重复调用按幂等处理。 */
export function claimReward(meta: MetaProgress, selectedDefIds: string[], runId?: string): MetaProgress {
  const base = normalizeMeta(meta);
  if (runId && base.claimedRunIds?.includes(runId)) return base;
  const pending = runId
    ? base.pendingRewards?.find((reward) => reward.runId === runId && reward.status !== 'prepared')
    : base.pendingRewards?.find((reward) => reward.status !== 'prepared');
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
    ...base,
    talents: [...base.talents, ...addTalents],
    equipment: [...base.equipment, ...addEquipment],
    pendingRewards: (base.pendingRewards ?? []).filter((reward) => reward.runId !== pending.runId),
    claimedRunIds: [...(base.claimedRunIds ?? []).filter((id) => id !== pending.runId), pending.runId].slice(-200),
  };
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
export function applyLoadoutToState(
  state: WorldState,
  meta: MetaProgress,
  scenario?: Scenario,
): WorldState {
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
      if (stats[key]) {
        player.stats[key] = clampGrowthStat(
          next, player, key, player.stats[key] + stats[key]!, scenario,
        );
      }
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
        if (stats[key]) {
          player.stats[key] = clampGrowthStat(
            next, player, key, player.stats[key] + stats[key]!, scenario,
          );
        }
      }
      if (def.lifespan) player.lifespan += def.lifespan;
      player.memory.push(`携带装备：${def.name}`);
    }
  }
  return next;
}

export type { TalentStars };
export { TALENT_DEFS };
