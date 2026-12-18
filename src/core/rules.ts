import type { Character, ChoiceEffect, NpcEffect, SocietyMetrics, Stats } from './types.js';
import { DEFAULT_STAT_CAPACITY } from './stat-capacity.js';

/**
 * 无世界上下文的 0–100 兜底钳制（存档解码、初始人物生成等）。
 * 运行期成长属性结算必须经 stat-capacity.ts 的统一入口。
 */
export function clampStat(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(DEFAULT_STAT_CAPACITY, Math.round(value)));
}

/** 统一的同行者/人物存活判定：气血归零、年龄达到寿元或寿尽坐化均不可再参与事件与交互。 */
export function isCharacterDead(character: Pick<Character, 'stats' | 'lastAction' | 'age' | 'lifespan'>): boolean {
  return character.stats.health <= 0
    || character.age >= character.lifespan
    || (character.lastAction ?? '').includes('坐化');
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** API 与存档共用的效果白名单：只接受已知字段并限制范围；待选本地事件可用 -25。 */
export function sanitizeEffect(raw: unknown, minStatDelta = -20): ChoiceEffect {
  if (!isRecord(raw)) return {};
  const effect: ChoiceEffect = {};
  if (isRecord(raw.stats)) {
    const stats: Partial<Stats> = {};
    for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
      const value = raw.stats[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        stats[key] = Math.max(minStatDelta, Math.min(20, Math.round(value)));
      }
    }
    effect.stats = stats;
  }
  if (typeof raw.lifespan === 'number' && Number.isFinite(raw.lifespan)) {
    effect.lifespan = Math.max(-10, Math.min(20, Math.round(raw.lifespan)));
  }
  if (typeof raw.addMemory === 'string' && raw.addMemory.length <= 120) effect.addMemory = raw.addMemory;
  if (typeof raw.setFlag === 'string' && raw.setFlag.length <= 40) effect.setFlag = raw.setFlag;
  if (Array.isArray(raw.setFlags)) {
    effect.setFlags = raw.setFlags.filter((f): f is string => typeof f === 'string' && f.length <= 40).slice(0, 8);
  }
  if (typeof raw.setStage === 'number' && Number.isFinite(raw.setStage)) {
    effect.setStage = Math.max(0, Math.min(99, Math.round(raw.setStage)));
  }
  if (isRecord(raw.society)) {
    const society: Partial<SocietyMetrics> = {};
    for (const key of ['stability', 'prosperity'] as const) {
      const value = raw.society[key];
      if (typeof value === 'number' && Number.isFinite(value)) {
        society[key] = Math.max(-20, Math.min(20, Math.round(value)));
      }
    }
    effect.society = society;
  }
  if (Array.isArray(raw.npcEffects)) {
    const npcEffects: NpcEffect[] = [];
    for (const item of raw.npcEffects.slice(0, 6)) {
      if (!isRecord(item) || typeof item.npcId !== 'string' || !item.npcId) continue;
      const npcEffect: NpcEffect = { npcId: item.npcId.slice(0, 100) };
      if (typeof item.affinity === 'number' && Number.isFinite(item.affinity)) {
        npcEffect.affinity = Math.max(-20, Math.min(20, Math.round(item.affinity)));
      }
      if (typeof item.memory === 'string' && item.memory.length <= 120) npcEffect.memory = item.memory;
      if (typeof item.lastAction === 'string' && item.lastAction.length <= 120) npcEffect.lastAction = item.lastAction;
      npcEffects.push(npcEffect);
    }
    effect.npcEffects = npcEffects;
  }
  return effect;
}
