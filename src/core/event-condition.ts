import { isCharacterDead } from './rules.js';
import { statCapacity } from './stat-capacity.js';
import { checkRequirement } from './world-rules.js';
import type { Character, EventPredicate, Scenario, StatKey, WorldState } from './types.js';

/** 内部事件条件/插槽的结构预算；属性门槛按世界卡 schema 或容量入口单独判断。 */
export const EVENT_CONDITION_LIMITS = {
  maxDepth: 6,
  maxTreeNodes: 64,
  maxEventNodes: 256,
  maxChildren: 12,
  maxSlots: 6,
  maxVariantsPerSlot: 8,
  maxPriority: 100,
  minPriority: -100,
  maxAffinity: 100,
  maxTurn: 1_000_000,
  maxCooldownTurns: 100,
} as const;

export type ConditionEvaluation =
  | { status: 'matched' }
  | { status: 'unmatched' }
  | { status: 'invalid'; path: string; error: string };

const STAT_KEYS: readonly StatKey[] = ['health', 'spirit', 'comprehension', 'mindset'];
const SAFE_ID = /^[a-zA-Z0-9_-]{1,80}$/;
const MAX_REALM_STAT_PROBE: Character = {
  id: '__condition_max_stat_probe__',
  name: '__condition_max_stat_probe__',
  age: 0,
  lifespan: 1,
  realmIndex: Number.MAX_SAFE_INTEGER,
  stats: { health: 0, spirit: 0, comprehension: 0, mindset: 0 },
  traits: [],
  memory: [],
};
const ALLOWED_KEYS: Record<EventPredicate['op'], readonly string[]> = {
  all: ['op', 'nodes'],
  any: ['op', 'nodes'],
  hasFlag: ['op', 'flag'],
  notFlag: ['op', 'flag'],
  npcPresent: ['op', 'npcId'],
  npcAbsent: ['op', 'npcId'],
  npcAffinityGte: ['op', 'npcId', 'value'],
  npcAffinityLte: ['op', 'npcId', 'value'],
  statGte: ['op', 'stat', 'value'],
  statLte: ['op', 'stat', 'value'],
  stageGte: ['op', 'value'],
  stageLte: ['op', 'value'],
  turnGte: ['op', 'value'],
  eventOccurred: ['op', 'eventId'],
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && SAFE_ID.test(value)
    && !(value in Object.prototype) && value !== 'prototype';
}

const invalid = (path: string, error: string): ConditionEvaluation => ({ status: 'invalid', path, error });
const matched: ConditionEvaluation = { status: 'matched' };
const unmatched: ConditionEvaluation = { status: 'unmatched' };

interface EvaluationState {
  readonly state: Readonly<WorldState>;
  readonly budget: { nodes: number };
  readonly scenario?: Scenario;
}

/**
 * 运行时属性门槛的世界合法上限：复用统一容量入口，以最高境界探针解析。
 * 普通世界/世界卡仍为 0–100；v4 修仙成长世界按容量表解析（最高 200）。
 */
function worldStatThresholdLimit(
  state: Readonly<WorldState>,
  key: StatKey,
  scenario?: Scenario,
): number {
  return statCapacity(state, MAX_REALM_STAT_PROBE, key, scenario);
}

/** 只读取状态；所有缺事实的叶都返回未匹配，绝不把缺失值当成 0/false 之外的有利事实。 */
function evaluateNode(
  raw: unknown,
  path: string,
  depth: number,
  evaluation: EvaluationState,
  ancestors: Set<object>,
): ConditionEvaluation {
  if (!isRecord(raw)) return invalid(path, '条件节点必须是对象');
  if (ancestors.has(raw)) return invalid(path, '条件节点存在循环引用');
  if (depth > EVENT_CONDITION_LIMITS.maxDepth) {
    return invalid(path, `条件树深度超过 ${EVENT_CONDITION_LIMITS.maxDepth}`);
  }
  evaluation.budget.nodes += 1;
  if (evaluation.budget.nodes > EVENT_CONDITION_LIMITS.maxTreeNodes) {
    return invalid(path, `条件树节点数超过 ${EVENT_CONDITION_LIMITS.maxTreeNodes}`);
  }
  const op = raw.op;
  if (typeof op !== 'string' || !Object.prototype.hasOwnProperty.call(ALLOWED_KEYS, op)) {
    return invalid(`${path}.op`, '未知条件操作');
  }
  const allowed = ALLOWED_KEYS[op as EventPredicate['op']];
  const extraKey = Object.keys(raw).find((key) => !allowed.includes(key));
  if (extraKey !== undefined) return invalid(`${path}.${extraKey}`, '条件包含不支持的字段');

  ancestors.add(raw);
  try {
    switch (op as EventPredicate['op']) {
      case 'all':
      case 'any': {
        const nodes = raw.nodes;
        if (!Array.isArray(nodes) || nodes.length < 1 || nodes.length > EVENT_CONDITION_LIMITS.maxChildren) {
          return invalid(`${path}.nodes`, `条件子节点数量必须在 1–${EVENT_CONDITION_LIMITS.maxChildren} 之间`);
        }
        const results: ConditionEvaluation[] = [];
        for (let index = 0; index < nodes.length; index++) {
          results.push(evaluateNode(nodes[index], `${path}.nodes[${index}]`, depth + 1, evaluation, ancestors));
        }
        const bad = results.find((result) => result.status === 'invalid');
        if (bad) return bad;
        if (op === 'all') return results.every((result) => result.status === 'matched') ? matched : unmatched;
        return results.some((result) => result.status === 'matched') ? matched : unmatched;
      }
      case 'hasFlag':
      case 'notFlag': {
        if (typeof raw.flag !== 'string' || !raw.flag.trim() || raw.flag.length > 40) {
          return invalid(`${path}.flag`, '条件旗标无效');
        }
        const flags = evaluation.state.flags;
        const player = evaluation.state.characters?.[evaluation.state.playerId];
        if (!Array.isArray(flags) || !isRecord(player)) return unmatched;
        const flag = raw.flag.trim();
        const requirement = op === 'hasFlag'
          ? { requiredFlags: [flag] }
          : { excludedFlags: [flag] };
        return checkRequirement(evaluation.state, requirement).ok ? matched : unmatched;
      }
      case 'npcPresent':
      case 'npcAbsent': {
        if (!isSafeId(raw.npcId)) return invalid(`${path}.npcId`, '条件 NPC ID 无效');
        return evaluateNpcPresence(evaluation.state, raw.npcId, op === 'npcPresent') ? matched : unmatched;
      }
      case 'npcAffinityGte':
      case 'npcAffinityLte': {
        if (!isSafeId(raw.npcId)) return invalid(`${path}.npcId`, '条件 NPC ID 无效');
        if (!isFiniteNumber(raw.value) || raw.value < 0 || raw.value > EVENT_CONDITION_LIMITS.maxAffinity) {
          return invalid(`${path}.value`, `条件好感阈值必须在 0–${EVENT_CONDITION_LIMITS.maxAffinity} 之间`);
        }
        const affinity = usableNpc(evaluation.state, raw.npcId)?.affinity;
        if (!isFiniteNumber(affinity)) return unmatched;
        return (op === 'npcAffinityGte' ? affinity >= raw.value : affinity <= raw.value) ? matched : unmatched;
      }
      case 'statGte':
      case 'statLte': {
        if (!STAT_KEYS.includes(raw.stat as StatKey)) return invalid(`${path}.stat`, '未声明的条件属性');
        const stat = raw.stat as StatKey;
        const thresholdLimit = worldStatThresholdLimit(evaluation.state, stat, evaluation.scenario);
        if (!isFiniteNumber(raw.value) || raw.value < 0 || raw.value > thresholdLimit) {
          return invalid(`${path}.value`, `条件属性阈值必须在 0–${thresholdLimit} 之间`);
        }
        const player = usablePlayer(evaluation.state);
        if (!player) return unmatched;
        const value = player.stats[raw.stat as StatKey];
        if (!isFiniteNumber(value)) return unmatched;
        if (op === 'statLte') return value <= raw.value ? matched : unmatched;
        return checkRequirement(evaluation.state, { stats: { [raw.stat as StatKey]: raw.value } }).ok
          ? matched : unmatched;
      }
      case 'stageGte':
      case 'stageLte': {
        if (!isIntegerIn(raw.value, 0, Number.MAX_SAFE_INTEGER)) {
          return invalid(`${path}.value`, '条件阶段值必须是非负整数');
        }
        const player = usablePlayer(evaluation.state);
        if (!player || !isFiniteNumber(player.realmIndex)) return unmatched;
        return checkRequirement(evaluation.state, op === 'stageGte'
          ? { minRealm: raw.value }
          : { maxRealm: raw.value }).ok ? matched : unmatched;
      }
      case 'turnGte': {
        if (!isIntegerIn(raw.value, 0, EVENT_CONDITION_LIMITS.maxTurn)) {
          return invalid(`${path}.value`, `条件回合阈值必须在 0–${EVENT_CONDITION_LIMITS.maxTurn} 之间`);
        }
        return isIntegerIn(evaluation.state.turn, 0, EVENT_CONDITION_LIMITS.maxTurn)
          && evaluation.state.turn >= raw.value ? matched : unmatched;
      }
      case 'eventOccurred': {
        if (!isSafeId(raw.eventId)) return invalid(`${path}.eventId`, '条件事件 ID 无效');
        // Timeline may be truncated; absence is fail-closed (never unlocks a reverse opportunity).
        if (!Array.isArray(evaluation.state.timeline)) return unmatched;
        return evaluation.state.timeline.some((entry) => entry?.eventId === raw.eventId) ? matched : unmatched;
      }
    }
    return invalid(`${path}.op`, '未知条件操作');
  } finally {
    ancestors.delete(raw);
  }
}

function usablePlayer(state: Readonly<WorldState>): Character | null {
  if (!isRecord(state.characters) || typeof state.playerId !== 'string') return null;
  const player = state.characters[state.playerId];
  if (!isRecord(player) || !isRecord(player.stats)) return null;
  return player as unknown as Character;
}

function usableNpc(state: Readonly<WorldState>, npcId: string): Character | null {
  if (!isRecord(state.characters) || typeof state.playerId !== 'string' || npcId === state.playerId) return null;
  const character = state.characters[npcId];
  if (!isRecord(character) || character.id !== npcId) return null;
  if (!isRecord(character.stats) || !isFiniteNumber(character.stats.health)) return null;
  if (!isFiniteNumber(character.age) || !isFiniteNumber(character.lifespan)) return null;
  if (character.lastAction !== undefined && typeof character.lastAction !== 'string') return null;
  return isCharacterDead(character as unknown as Character) ? null : character as unknown as Character;
}

function evaluateNpcPresence(state: Readonly<WorldState>, npcId: string, present: boolean): boolean {
  if (!isRecord(state.characters) || typeof state.playerId !== 'string' || npcId === state.playerId) return false;
  const raw = state.characters[npcId];
  if (raw === undefined) return !present;
  if (!isRecord(raw) || raw.id !== npcId || !isRecord(raw.stats) || !isFiniteNumber(raw.stats.health)) return false;
  if (!isFiniteNumber(raw.age) || !isFiniteNumber(raw.lifespan)) return false;
  if (raw.lastAction !== undefined && typeof raw.lastAction !== 'string') return false;
  const dead = isCharacterDead(raw as unknown as Character);
  return present ? !dead : dead;
}

/**
 * 纯函数递归求值。行为不依赖 any 的短路来掩盖非法子树：所有子节点都会遍历。
 * 缺少 NPC、好感、属性、时间线等必要事实时返回未匹配；只有条件本身不合法时才返回 invalid。
 * 可选 scenario 只用于把代码侧 statCapacity 钩子传给属性门槛校验；两参数调用保持旧规则。
 */
export function evaluateCondition(
  predicate: EventPredicate,
  state: Readonly<WorldState>,
  scenario?: Scenario,
): ConditionEvaluation {
  if (!isRecord(state)) return invalid('condition', '状态无效');
  return evaluateNode(predicate, 'condition', 1, { state, budget: { nodes: 0 }, scenario }, new Set());
}
