import { bridgeRewardTier, evaluateLifeRoutes } from '../core/life-opportunity.js';
import {
  claimReward, emptyMeta, ensurePreparedReward, findPendingReward, markPendingRewardReady, rewardConfig,
  type MetaProgress, type PendingReward,
} from '../core/meta.js';
import type { Rank } from '../core/ranking.js';
import { getEquipmentDef } from '../core/equipment.js';
import { getTalentDef, type TalentScope } from '../core/talents.js';
import type { WorldState } from '../core/types.js';

/** 试验奖励台账仅在内存中运算，由整合方嵌入试验包；绝不读写正式 meta 存档。 */
export type StudioRewardLedger = MetaProgress;

/** 经营模块在组织转让/破产收局时写入的世界标记：有此标记不得发个人人生奖励。 */
export const STUDIO_BUSINESS_CLOSE_FLAGS = ['studio-transfer', 'studio-bankrupt'] as const;

const RANKS: Rank[] = ['S', 'A', 'B', 'C', 'D'];
const SCOPES: TalentScope[] = ['general', 'cultivation', 'ancient', 'fantasy', 'modern'];

function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createStudioRewardLedger(): StudioRewardLedger {
  return emptyMeta();
}

/** 仅真实人生终局可生成试验奖励：终局态、契约 2、runId、至少一条真实启动的路线，且无经营收局标记。 */
export function canGrantStudioReward(world: Readonly<WorldState>): { ok: boolean; reason?: string } {
  if (world.status !== 'ended') return { ok: false, reason: '世界尚未进入人生终局' };
  if (!world.runId) return { ok: false, reason: '缺少 runId' };
  if (world.life?.contract !== 2) return { ok: false, reason: '仅契约 2 都市人生参与试验奖励' };
  if (STUDIO_BUSINESS_CLOSE_FLAGS.some((flag) => world.flags.includes(flag))) {
    return { ok: false, reason: '经营转让或破产收局不发放人生奖励' };
  }
  if (!evaluateLifeRoutes(world).some((item) => item.initiated)) {
    return { ok: false, reason: '三条人生路线均未真实启动' };
  }
  if (!world.endingRank) return { ok: false, reason: '缺少人生结局评价' };
  return { ok: true };
}

/** 生成 prepared 状态奖励：按 runId 幂等，候选与 id 由 runId+档位确定，不重抽不重建。 */
export function prepareStudioReward(ledger: Readonly<StudioRewardLedger>, world: Readonly<WorldState>): {
  ledger: StudioRewardLedger;
  reward?: PendingReward;
  created: boolean;
  reason?: string;
} {
  const gate = canGrantStudioReward(world);
  if (!gate.ok || !world.runId) return { ledger: structuredClone(ledger), created: false, reason: gate.reason };
  const runId = world.runId;
  const evals = evaluateLifeRoutes(world);
  const rank = bridgeRewardTier(evals, world.endingRank)?.rank;
  if (!rank) return { ledger: structuredClone(ledger), created: false, reason: '无法计算奖励档位' };
  const scope: TalentScope = 'modern';
  const prng = mulberry32(hashSeed(`studio-reward:${runId}:${rank}:${scope}`));
  const ensured = ensurePreparedReward(ledger as MetaProgress, rank, scope, runId, prng, false);
  if (!ensured.created || !ensured.reward) {
    return { ledger: ensured.meta, reward: ensured.reward, created: false };
  }
  const id = `studio-reward-${runId}`;
  const reward: PendingReward = { ...ensured.reward, id };
  const nextLedger: StudioRewardLedger = {
    ...ensured.meta,
    pendingRewards: (ensured.meta.pendingRewards ?? []).map((item) => (item.runId === runId ? reward : item)),
  };
  return { ledger: nextLedger, reward, created: true };
}

/** 试验主档落盘确认后把 prepared 转为 ready；纯函数幂等。 */
export function markStudioRewardReady(ledger: Readonly<StudioRewardLedger>, runId: string): {
  ledger: StudioRewardLedger;
  changed: boolean;
} {
  const changed = (ledger.pendingRewards ?? []).some((item) => item.runId === runId && item.status === 'prepared');
  return { ledger: changed ? markPendingRewardReady(ledger as MetaProgress, runId) : structuredClone(ledger), changed };
}

/** 按 runId 领取：须为 ready 状态；重复领取幂等返回 claimed=false；新实例 uid 由 runId 与位置确定。 */
export function claimStudioReward(ledger: Readonly<StudioRewardLedger>, runId: string, selectedDefIds: string[]): {
  ledger: StudioRewardLedger;
  claimed: boolean;
} {
  const pending = findPendingReward(ledger as MetaProgress, runId);
  if (!pending || pending.status === 'prepared' || ledger.claimedRunIds?.includes(runId)) {
    return { ledger: structuredClone(ledger), claimed: false };
  }
  const claimed = claimReward(ledger as MetaProgress, selectedDefIds, runId);
  const baseTalentCount = ledger.talents.length;
  const baseEquipmentCount = ledger.equipment.length;
  const next: StudioRewardLedger = {
    ...claimed,
    talents: claimed.talents.map((item, index) => (index >= baseTalentCount
      ? { ...item, uid: `studio-talent-${runId}-${index}` } : item)),
    equipment: claimed.equipment.map((item, index) => (index >= baseEquipmentCount
      ? { ...item, uid: `studio-equipment-${runId}-${index}` } : item)),
  };
  return { ledger: next, claimed: true };
}

export function validateStudioReward(raw: unknown): PendingReward | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const record = raw as Record<string, unknown>;
  const allowed = ['candidateIds', 'equipmentDefId', 'id', 'pickCount', 'rank', 'runId', 'scope', 'status'];
  if (!Object.keys(record).every((key) => allowed.includes(key))) return null;
  if (!['id', 'runId', 'rank', 'scope', 'candidateIds', 'pickCount'].every((key) => key in record)) return null;
  if (typeof record.id !== 'string' || !record.id || typeof record.runId !== 'string' || !record.runId) return null;
  if (record.status !== undefined && record.status !== 'prepared' && record.status !== 'ready') return null;
  if (!RANKS.includes(record.rank as Rank) || !SCOPES.includes(record.scope as TalentScope)) return null;
  if (!Array.isArray(record.candidateIds) || record.candidateIds.length === 0) return null;
  const ids = record.candidateIds;
  if (!ids.every((id) => typeof id === 'string' && !!getTalentDef(id)) || new Set(ids).size !== ids.length) return null;
  const config = rewardConfig(record.rank as Rank);
  if (ids.length > config.candidateCount) return null;
  if (!Number.isSafeInteger(record.pickCount) || record.pickCount !== config.pickCount || config.pickCount > ids.length) return null;
  if (record.equipmentDefId !== undefined
    && (typeof record.equipmentDefId !== 'string' || !getEquipmentDef(record.equipmentDefId))) return null;
  return {
    id: record.id,
    runId: record.runId,
    ...(record.status !== undefined ? { status: record.status } : {}),
    rank: record.rank as Rank,
    scope: record.scope as TalentScope,
    candidateIds: [...ids] as string[],
    pickCount: record.pickCount,
    ...(record.equipmentDefId !== undefined ? { equipmentDefId: record.equipmentDefId as string } : {}),
  };
}

/** 台账 JSON 边界解码：拒绝篡改候选、非法档位、重复 runId 或已领未领重叠。 */
export function decodeStudioRewardLedger(raw: unknown): StudioRewardLedger | null {
  try {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
    const r = raw as Record<string, unknown>;
    if (r.version !== 2 || !Array.isArray(r.talents) || !Array.isArray(r.equipment)
      || !r.loadout || typeof r.loadout !== 'object' || Array.isArray(r.loadout)) return null;
    const loadout = r.loadout as Record<string, unknown>;
    if (!Array.isArray(loadout.talentUids) || !loadout.talentUids.every((id) => typeof id === 'string')) return null;
    const pendingRaw = r.pendingRewards ?? [];
    const claimedRaw = r.claimedRunIds ?? [];
    if (!Array.isArray(pendingRaw) || !Array.isArray(claimedRaw)) return null;
    if (!claimedRaw.every((id) => typeof id === 'string') || new Set(claimedRaw).size !== claimedRaw.length) return null;
    const claimed = [...claimedRaw] as string[];
    const pending: PendingReward[] = [];
    const seen = new Set<string>();
    for (const item of pendingRaw) {
      const clean = validateStudioReward(item);
      if (!clean || seen.has(clean.runId) || claimed.includes(clean.runId)) return null;
      seen.add(clean.runId);
      pending.push(clean);
    }
    return {
      ...emptyMeta(),
      version: 2,
      stardust: typeof r.stardust === 'number' && Number.isFinite(r.stardust) ? Math.max(0, Math.round(r.stardust)) : 0,
      talents: structuredClone(r.talents),
      equipment: structuredClone(r.equipment),
      loadout: {
        talentUids: [...(loadout.talentUids as string[])],
        ...(typeof loadout.equipmentUid === 'string' ? { equipmentUid: loadout.equipmentUid } : {}),
      },
      pendingRewards: pending,
      claimedRunIds: claimed,
    };
  } catch {
    return null;
  }
}
