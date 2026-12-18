import type {
  Character, GrowthRecoveryKind, GrowthRulesVersion, WorldState,
} from './types.js';

/**
 * 成长新规则唯一代码侧参数表。
 *
 * 版本协调：旧单局结构 v1/v2 永久保持旧规则；未并入的日级时钟分支占用 v3，
 * 因此成长新局使用单局结构 v4，并额外写入显式 growthRules 标记。规则分支只认
 * growthRules 标记，不靠 version 数字推断。v3 与 >4 的存档一律保留原档、拒绝覆盖。
 */
export const GROWTH_RULES_VERSION: GrowthRulesVersion = 'v2';
export const GROWTH_SAVE_VERSION = 4;

/** 四项成长属性共用的代码侧境界容量表（境界 0–5），不进世界卡或快照。 */
export const GROWTH_STAT_CAPACITY = [100, 110, 125, 145, 170, 200] as const;
export const GROWTH_SOFT_CAP_RATIO = 0.7;

/** 当前境修为需求，内部 1/4 周单位；等价专修周为 12/48/96/192/384。 */
export const CULTIVATION_REQUIREMENTS_UNITS = [48, 192, 384, 768, 1536] as const;
export const CULTIVATION_REQUIREMENTS_WEEKS = [12, 48, 96, 192, 384] as const;
export const CULTIVATION_NORMAL_GAIN_UNITS_PER_WEEK = 2;
export const CULTIVATION_TRAINING_GAIN_UNITS_PER_WEEK = 4;

/** 每累计满 4 周吐纳恢复 8 灵力；跨操作保留零头周。 */
export const BREATHING_PERIOD_WEEKS = 4;
export const BREATHING_SPIRIT_GAIN = 8;

/** 目标境 1–5 的突破消耗、闭关周、基础成功率与失败代价（按当前境 0–4 索引）。 */
export const BREAKTHROUGH_SPIRIT_COSTS = [15, 22, 28, 34, 40] as const;
export const BREAKTHROUGH_RETREAT_WEEKS = [1, 4, 8, 12, 24] as const;
export const BREAKTHROUGH_BASE_SUCCESS = [0.85, 0.78, 0.72, 0.66, 0.60] as const;
export const BREAKTHROUGH_SUCCESS_MIN = 0.25;
export const BREAKTHROUGH_SUCCESS_MAX = 0.95;
export const BREAKTHROUGH_MIN_HEALTH = 25;

/** 悟性/心性按「属性/容量」相对 50% 归一；合计限 ±8 个百分点。 */
export const COMPREHENSION_POINTS_AT_FULL_DEVIATION = 15;
export const MINDSET_POINTS_AT_FULL_DEVIATION = 10;
export const STAT_ADJUSTMENT_LIMIT_POINTS = 8;

export const CONSOLIDATION_WEEKS = 4;
export const CONSOLIDATION_BONUS = 0.08;

export const FAILURE_SPIRIT_PENALTY = [1, 2, 3, 4, 5] as const;
export const FAILURE_LIFESPAN_PENALTY = [1, 2, 3, 4, 5] as const;
export const FAILURE_RECOVERY_WEEKS = [1, 4, 8, 12, 24] as const;
export const FAILURE_TYPE_WEIGHTS = [
  { kind: 'qi', upTo: 0.6 },
  { kind: 'meridian', upTo: 0.9 },
  { kind: 'heart', upTo: 1 },
] as const satisfies readonly { kind: GrowthRecoveryKind; upTo: number }[];
export const RECOVERY_LABELS: Record<GrowthRecoveryKind, string> = {
  qi: '气息紊乱',
  meridian: '经脉损伤',
  heart: '心魔',
};

export interface BreakthroughChanceBreakdown {
  /** 当前境基础把握（小数）。 */
  base: number;
  /** 悟性按容量相对 50% 归一后的分项（小数）。 */
  comprehensionAdjustment: number;
  /** 心性按容量相对 50% 归一后的分项（小数）。 */
  mindsetAdjustment: number;
  /** 两维合计夹取 ±8 个百分点后的修正（小数）。 */
  statAdjustment: number;
  /** 可选 4 周巩固的 +8 个百分点（小数）。 */
  consolidationAdjustment: number;
  /** 夹取前概率（小数）。 */
  unclamped: number;
  /** 最终概率（夹取 25%–95%，小数）。 */
  probability: number;
  minimum: number;
  maximum: number;
}

export interface GrowthFailureTypePreview {
  kind: GrowthRecoveryKind;
  label: string;
  weight: number;
}

export interface GrowthBreakthroughPreview {
  rulesVersion: GrowthRulesVersion;
  runId?: string;
  turn: number;
  currentRealmName: string;
  targetRealmName: string;
  targetRealmIndex: number;
  allowed: boolean;
  missing: string[];
  cultivation: number;
  cultivationRequired: number;
  prepared: boolean;
  consolidated: boolean;
  spirit: number;
  spiritCost: number;
  health: number;
  minimumHealth: number;
  recovery?: { kind: GrowthRecoveryKind; label: string; remainingWeeks: number };
  retreatWeeks: number;
  chance: BreakthroughChanceBreakdown;
  failure: {
    spiritPenalty: number;
    lifespanPenalty: number;
    recoveryWeeks: number;
    types: GrowthFailureTypePreview[];
  };
  consolidation: {
    available: boolean;
    weeks: number;
    bonus: number;
    reason?: string;
  };
  discardPending: boolean;
  pendingEventTitle?: string;
  worldAllows: boolean;
  status: WorldState['status'];
}

export function isGrowthRulesState(
  state: Pick<WorldState, 'growthRules'> & { version?: WorldState['version'] },
): boolean {
  return state.growthRules === GROWTH_RULES_VERSION;
}

export function growthCapacityForRealm(realmIndex: number): number {
  const index = Number.isInteger(realmIndex) ? realmIndex : 0;
  return GROWTH_STAT_CAPACITY[Math.max(0, Math.min(GROWTH_STAT_CAPACITY.length - 1, index))];
}

export function cultivationRequirementUnits(realmIndex: number): number {
  return CULTIVATION_REQUIREMENTS_UNITS[realmIndex] ?? 0;
}

export function breakthroughSpiritCost(realmIndex: number): number {
  return BREAKTHROUGH_SPIRIT_COSTS[realmIndex] ?? 0;
}

export function breakthroughRetreatWeeks(realmIndex: number): number {
  return BREAKTHROUGH_RETREAT_WEEKS[realmIndex] ?? 0;
}

export function failureSpiritPenalty(realmIndex: number): number {
  return FAILURE_SPIRIT_PENALTY[realmIndex] ?? 0;
}

export function failureLifespanPenalty(realmIndex: number): number {
  return FAILURE_LIFESPAN_PENALTY[realmIndex] ?? 0;
}

export function failureRecoveryWeeks(realmIndex: number): number {
  return FAILURE_RECOVERY_WEEKS[realmIndex] ?? 0;
}

/** 突破概率各分项，供预览与提交共用，避免两处公式漂移。 */
export function breakthroughChance(
  character: Pick<Character, 'stats'>,
  currentRealmIndex: number,
  consolidated: boolean,
): BreakthroughChanceBreakdown {
  const capacity = growthCapacityForRealm(currentRealmIndex);
  const comprehensionRatio = capacity > 0
    ? Math.max(0, Math.min(1, character.stats.comprehension / capacity))
    : 0;
  const mindsetRatio = capacity > 0
    ? Math.max(0, Math.min(1, character.stats.mindset / capacity))
    : 0;
  const base = BREAKTHROUGH_BASE_SUCCESS[currentRealmIndex] ?? 0;
  const comprehensionAdjustment = (comprehensionRatio - 0.5) * COMPREHENSION_POINTS_AT_FULL_DEVIATION / 100;
  const mindsetAdjustment = (mindsetRatio - 0.5) * MINDSET_POINTS_AT_FULL_DEVIATION / 100;
  const statLimit = STAT_ADJUSTMENT_LIMIT_POINTS / 100;
  const statAdjustment = Math.max(-statLimit, Math.min(statLimit, comprehensionAdjustment + mindsetAdjustment));
  const consolidationAdjustment = consolidated ? CONSOLIDATION_BONUS : 0;
  const unclamped = base + statAdjustment + consolidationAdjustment;
  const probability = Math.max(BREAKTHROUGH_SUCCESS_MIN, Math.min(BREAKTHROUGH_SUCCESS_MAX, unclamped));
  return {
    base,
    comprehensionAdjustment,
    mindsetAdjustment,
    statAdjustment,
    consolidationAdjustment,
    unclamped,
    probability,
    minimum: BREAKTHROUGH_SUCCESS_MIN,
    maximum: BREAKTHROUGH_SUCCESS_MAX,
  };
}

export function growthSoftCapGain(current: number, candidate: number, capacity: number): number {
  if (!(candidate > current)) return candidate;
  if (capacity <= 0) return 0;
  if (current >= capacity) return current;
  const soft = capacity * GROWTH_SOFT_CAP_RATIO;
  if (current < soft) return candidate;
  const room = capacity - current;
  const span = capacity - soft;
  if (span <= 0) return current;
  return current + (candidate - current) * (room / span);
}

export function failureTypeForRoll(probability: number, roll: number): GrowthRecoveryKind {
  const denominator = Math.max(0, 1 - probability);
  const ratio = denominator > 0 ? Math.max(0, Math.min(1, (roll - probability) / denominator)) : 0;
  for (const entry of FAILURE_TYPE_WEIGHTS) {
    if (ratio < entry.upTo) return entry.kind;
  }
  return 'heart';
}

export function formatCultivationWeeks(units: number): string {
  const weeks = units / 4;
  if (Number.isInteger(weeks)) return `${weeks}`;
  return weeks.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
}

export function growthCultivationPercent(cultivation: number, realmIndex: number): number {
  const requirement = cultivationRequirementUnits(realmIndex);
  if (requirement <= 0) return 0;
  return Math.max(0, Math.min(100, (cultivation / requirement) * 100));
}

/** 容量表按角色境界生效；用于解码阶段在拿到角色境界后钳制四维。 */
export function clampGrowthStatValue(realmIndex: number, value: number): number {
  const capacity = growthCapacityForRealm(realmIndex);
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(capacity, Math.round(value)));
}

function normalizeGrowthCommand(text: string): string {
  return text.trim().replace(/[。.!！?？\s]+$/u, '');
}

/** 新规则自由行动的只读突破命令；不执行、不扣费、不消耗随机数。 */
export function isGrowthBreakthroughCommandText(text: string): boolean {
  const normalized = normalizeGrowthCommand(text);
  return normalized === '突破' || normalized === '闭关突破';
}

/** 新规则自由行动的连续专修命令；v2 旧局不走此分支。 */
export function isGrowthTrainingCommandText(text: string): boolean {
  const normalized = normalizeGrowthCommand(text);
  return normalized === '修炼' || normalized === '专修';
}
