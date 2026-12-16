import type { AttributeDef, Scenario, StatKey } from './types.js';

export const STAT_KEYS = ['health', 'spirit', 'comprehension', 'mindset'] as const;

export const DEFAULT_ATTRIBUTES: AttributeDef[] = [
  { key: 'health', label: '气血', description: '身体状态，归零则陨落。' },
  { key: 'spirit', label: '灵力', description: '修炼与斗法消耗。' },
  { key: 'comprehension', label: '悟性', description: '影响突破与机缘。' },
  { key: 'mindset', label: '心性', description: '影响抉择与心境。' },
];

export function scenarioAttributes(scenario: Scenario): AttributeDef[] {
  return scenario.attributes?.length ? scenario.attributes : DEFAULT_ATTRIBUTES;
}

export function attributeLabel(scenario: Scenario, key: StatKey): string {
  return scenarioAttributes(scenario).find((attribute) => attribute.key === key)?.label
    ?? DEFAULT_ATTRIBUTES.find((attribute) => attribute.key === key)?.label
    ?? key;
}

export function lifespanLabel(scenario: Scenario): string {
  return scenario.lifespanLabel?.trim() || '寿元';
}

export function defaultAttributes(): AttributeDef[] {
  return DEFAULT_ATTRIBUTES.map((attribute) => ({ ...attribute }));
}

export function defaultStatsMap(): Record<StatKey, number> {
  return { health: 80, spirit: 30, comprehension: 50, mindset: 50 };
}
