import { GROWTH_RULES_VERSION, growthCapacityForRealm, growthSoftCapGain } from './growth-rules.js';
import type { Character, GrowthRulesVersion, Scenario, StatKey, WorldSnapshot } from './types.js';

/** 动态容量规则获批前的原值；所有世界与境界当前都沿用这个上限。 */
export const DEFAULT_STAT_CAPACITY = 100;

/**
 * 统一成长属性容量入口所需的只读世界上下文。
 * 不要求完整 WorldState；旧存档可能没有世界快照。
 */
export interface StatCapacityState {
  readonly scenarioId: string;
  readonly worldSnapshot?: WorldSnapshot;
  /** 新规则显式标记；旧档缺失时按旧规则 100 容量处理。 */
  readonly growthRules?: GrowthRulesVersion;
}

/**
 * 统一成长属性容量入口：按世界与角色上下文解析上限。
 * 带显式 growthRules 标记的内置修仙新局使用代码侧境界容量表（唯一权威来源）；
 * 旧 v1/v2 档依赖 Scenario.statCapacity 钩子，都市/西幻/自定义卡仍为 100。
 */
export function statCapacity(
  state: StatCapacityState,
  character: Character,
  key: StatKey,
  scenario?: Scenario,
): number {
  if (state.growthRules === GROWTH_RULES_VERSION && state.scenarioId === 'cultivation'
    && state.worldSnapshot?.source !== 'card') {
    return growthCapacityForRealm(character.realmIndex);
  }
  const resolved = scenario?.statCapacity?.(state, character, key);
  if (typeof resolved !== 'number' || !Number.isFinite(resolved)) {
    return DEFAULT_STAT_CAPACITY;
  }
  return Math.max(1, Math.floor(resolved));
}

/**
 * 成长属性钳制：保留 0 下界，上界由 statCapacity 决定；
 * 仅成长新规则在超过 70% 容量后按剩余线性空间缩放正向增益，负向不缩放。
 * 好感、关系、天下指标和概率等有界字段不使用本函数。
 */
export function clampGrowthStat(
  state: StatCapacityState,
  character: Character,
  key: StatKey,
  value: number,
  scenario?: Scenario,
): number {
  if (!Number.isFinite(value)) return 0;
  const rawCapacity = statCapacity(state, character, key, scenario);
  const capacity = Number.isFinite(rawCapacity)
    ? Math.max(1, Math.floor(rawCapacity))
    : DEFAULT_STAT_CAPACITY;
  let next = value;
  if (state.growthRules === GROWTH_RULES_VERSION && state.scenarioId === 'cultivation'
    && state.worldSnapshot?.source !== 'card') {
    const current = character.stats[key];
    if (Number.isFinite(current) && value > current) {
      next = growthSoftCapGain(current, value, capacity);
    }
  }
  return Math.max(0, Math.min(capacity, Math.round(next)));
}
