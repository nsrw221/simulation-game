import type { Character, Scenario, StatKey, WorldSnapshot } from './types.js';

/** 动态容量规则获批前的原值；所有世界与境界当前都沿用这个上限。 */
export const DEFAULT_STAT_CAPACITY = 100;

/**
 * 统一成长属性容量入口所需的只读世界上下文。
 * 不要求完整 WorldState；旧存档可能没有世界快照。
 */
export interface StatCapacityState {
  readonly scenarioId: string;
  readonly worldSnapshot?: WorldSnapshot;
}

/**
 * 统一成长属性容量入口：按世界与角色上下文解析上限。
 * 动态容量规则与数值尚未获批，当前所有世界仍返回原值 100；
 * 后续规则只改这里，调用方不另写成长属性上限。
 */
export function statCapacity(
  state: StatCapacityState,
  character: Character,
  key: StatKey,
  scenario?: Scenario,
): number {
  const resolved = scenario?.statCapacity?.(state, character, key);
  if (typeof resolved !== 'number' || !Number.isFinite(resolved)) {
    return DEFAULT_STAT_CAPACITY;
  }
  return Math.max(1, Math.floor(resolved));
}

/**
 * 成长属性钳制：保留 0 下界，上界由 statCapacity 决定。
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
  return Math.max(0, Math.min(capacity, Math.round(value)));
}
