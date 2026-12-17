import { nextRandom, pickWeighted } from './rng.js';
import { clampStat } from './rules.js';
import type { Stats } from './types.js';

export type GoalCategory = 'cultivation' | 'livelihood' | 'exploration' | 'relationship' | 'guard';

export interface WeightedModule<T> {
  module: T;
  weight: number;
}

export interface OriginModule {
  id: string;
  label: string;
  statBias?: Partial<Stats>;
  lifespanBonus?: number;
  traits?: readonly string[];
}

export interface PersonalityModule {
  id: string;
  trait: string;
  /** 对特定目标的倾向倍率；缺省为 1。 */
  goalWeights?: Readonly<Record<string, number>>;
  /** 若提供，则该性格只能搭配列表内的目标 ID。 */
  compatibleGoals?: readonly string[];
}

export interface GoalModule {
  id: string;
  text: string;
  category: GoalCategory;
  statBias?: Partial<Stats>;
  /** 若提供，则该目标只允许列表内的出身 ID。 */
  compatibleOrigins?: readonly string[];
}

/** 人物原型：定义名字池、年龄区间、基础能力与可选模块池。 */
export interface CharacterArchetype {
  id: string;
  namePool: readonly string[];
  ageMin: number;
  ageMax: number;
  realmIndex: number;
  lifespan: number;
  baseStats: Stats;
  origins: readonly WeightedModule<OriginModule>[];
  personalities: readonly WeightedModule<PersonalityModule>[];
  goals: readonly WeightedModule<GoalModule>[];
}

export interface GeneratedCharacterProfile {
  archetypeId: string;
  originId: string;
  personalityId: string;
  goalId: string;
  name: string;
  age: number;
  lifespan: number;
  realmIndex: number;
  goal: string;
  traits: string[];
  stats: Stats;
}

function pickModule<T extends { id: string }>(
  entries: readonly WeightedModule<T>[],
  roll: number,
  label: string,
): T {
  const pool = entries.filter((entry) => entry.weight > 0 && Number.isFinite(entry.weight));
  if (pool.length === 0) throw new Error(`人物生成缺少可用的${label}模块`);
  return pickWeighted(pool, roll).module;
}

/**
 * 由人物原型 + 出身 + 性格 + 目标模块组合生成半随机人物。
 * 固定消耗 5 次局内随机数，保证相同种子与内容版本可复现；无兼容组合时抛错，不静默拼接非法人物。
 */
export function generateCharacterFromArchetype(
  archetype: CharacterArchetype,
  rngState: number,
): { profile: GeneratedCharacterProfile; nextRngState: number } {
  let state = rngState;
  const draw = () => {
    const result = nextRandom(state);
    state = result.nextState;
    return result.value;
  };

  const origin = pickModule(archetype.origins, draw(), '出身');
  const personality = pickModule(archetype.personalities, draw(), '性格');
  const goalPool = archetype.goals
    .filter((entry) => entry.weight > 0 && Number.isFinite(entry.weight))
    .filter((entry) => !entry.module.compatibleOrigins || entry.module.compatibleOrigins.includes(origin.id))
    .filter((entry) => !personality.compatibleGoals || personality.compatibleGoals.includes(entry.module.id))
    .map((entry) => ({
      module: entry.module,
      weight: entry.weight * (personality.goalWeights?.[entry.module.id] ?? 1),
    }))
    .filter((entry) => entry.weight > 0);
  if (goalPool.length === 0) {
    throw new Error(`人物生成无兼容目标组合：${origin.id} + ${personality.id}`);
  }
  const goal = pickWeighted(goalPool, draw()).module;

  const nameEntry = pickModule(
    archetype.namePool.map((name) => ({ module: { id: name, weight: 1 }, weight: 1 })),
    draw(),
    '姓名',
  );
  const name = nameEntry.id;
  const span = Math.max(0, archetype.ageMax - archetype.ageMin);
  const age = archetype.ageMin + Math.min(span, Math.floor(draw() * (span + 1)));

  const stats = { ...archetype.baseStats };
  for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
    stats[key] = clampStat(stats[key] + (origin.statBias?.[key] ?? 0) + (goal.statBias?.[key] ?? 0));
  }
  const traits = [...new Set([...(origin.traits ?? []), personality.trait])];

  return {
    profile: {
      archetypeId: archetype.id,
      originId: origin.id,
      personalityId: personality.id,
      goalId: goal.id,
      name,
      age,
      lifespan: archetype.lifespan + (origin.lifespanBonus ?? 0),
      realmIndex: archetype.realmIndex,
      goal: goal.text,
      traits,
      stats,
    },
    nextRngState: state,
  };
}
