import type { LifeGoal, LifeGoalStatus, LifeState } from './types.js';

/** Phase 1 人生状态契约版本；未来版本只读保护,不得回退覆盖。 */
export const LIFE_CONTRACT_VERSION = 1 as const;

/** 当前唯一合法目录;未知目录拒绝读取,防止按最新故事表清洗冻结内容。 */
export const LIFE_CATALOG_URBAN_V1 = 'urban-v1';

const MAX_GOALS = 32;
const MAX_ITEMS = 32;
const MAX_ITEM_COUNT = 999999;
const MAX_COMMITMENTS = 16;
const MAX_HISTORY = 128;
const MAX_MONEY = 9999999;
const MAX_TURN = 1000000;
const MAX_ID_LENGTH = 60;

const LIFE_KEYS = new Set([
  'contract', 'catalog', 'stories', 'goals', 'cash', 'debt', 'items', 'commitments', 'work', 'until', 'history',
]);
const GOAL_KEYS = new Set(['id', 'status', 'since', 'due', 'reason']);
const HISTORY_KEYS = new Set(['turn', 'eventId', 'choiceId']);
const GOAL_STATUSES: readonly LifeGoalStatus[] = [
  'available', 'pursuing', 'cooldown', 'expired', 'locked', 'achieved',
];
const WORK_STATES: readonly LifeState['work'][] = ['normal', 'overwork', 'resting', 'suspended'];
const DANGEROUS_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

// 目录登记的短 ASCII 标识:小写起首,后接小写字母、数字或连字符,总长 1–60。
const ID_PATTERN = /^[a-z][a-z0-9-]*$/;
const RAW_CONTROL_CHARS = /[\u0000-\u001f\u007f]/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(raw: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(raw).every((key) => allowed.has(key));
}

function idText(value: unknown, max = MAX_ID_LENGTH): string | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) return null;
  if (DANGEROUS_KEYS.has(value) || RAW_CONTROL_CHARS.test(value) || !ID_PATTERN.test(value)) return null;
  return value;
}

function integer(value: unknown, min: number, max: number): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max ? value : null;
}

/** 新局初始人生状态:目标按目录初始化,资源与承诺为空,work 为 normal。 */
export function createLifeState(stories: boolean): LifeState {
  return {
    contract: LIFE_CONTRACT_VERSION,
    catalog: LIFE_CATALOG_URBAN_V1,
    stories,
    goals: [
      { id: 'promotion', status: 'available', since: 0 },
      { id: 'project', status: 'available', since: 0 },
    ],
    cash: 0,
    debt: 0,
    items: {},
    commitments: [],
    work: 'normal',
    history: [],
  };
}

function decodeGoal(raw: unknown, turn: number): LifeGoal | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, GOAL_KEYS)) return null;
  const id = idText(raw.id);
  const status = GOAL_STATUSES.includes(raw.status as LifeGoalStatus) ? raw.status as LifeGoalStatus : null;
  const since = integer(raw.since, 0, MAX_TURN);
  if (!id || status === null || since === null || since > turn) return null;
  const due = raw.due === undefined ? undefined : integer(raw.due, 0, MAX_TURN);
  if (due === null) return null;
  // pursuing/cooldown 必填 due 且不早于 since;其他状态不得带 due。
  if (status === 'pursuing' || status === 'cooldown') {
    if (typeof due !== 'number' || due < since) return null;
  } else if (due !== undefined) {
    return null;
  }
  let reason: string | undefined;
  if (raw.reason !== undefined) {
    const decodedReason = idText(raw.reason);
    if (decodedReason === null) return null;
    reason = decodedReason;
  }
  if (status === 'locked' && reason === undefined) return null;
  return {
    id, status, since,
    ...(due !== undefined ? { due } : {}),
    ...(reason !== undefined ? { reason } : {}),
  };
}

/**
 * Phase 1 人生事实状态解码:只负责结构,业务 ID 映射由 M2 规则表负责。
 * 未知键、危险对象键、数组冒充枚举、溢出与截断一律拒绝,不静默裁剪;
 * 旧档无 life 字段时不调用本函数。
 */
export function decodeLife(raw: unknown, turn: number): LifeState | null {
  if (!Number.isInteger(turn) || turn < 0 || turn > MAX_TURN) return null;
  if (!isRecord(raw) || !hasOnlyKeys(raw, LIFE_KEYS)) return null;
  if (raw.contract !== LIFE_CONTRACT_VERSION) return null;
  if (raw.catalog !== LIFE_CATALOG_URBAN_V1) return null;
  if (typeof raw.stories !== 'boolean') return null;
  if (!Array.isArray(raw.goals) || raw.goals.length > MAX_GOALS) return null;
  const goals = raw.goals.map((goal) => decodeGoal(goal, turn));
  if (goals.some((goal) => goal === null)) return null;
  const goalIds = (goals as LifeGoal[]).map((goal) => goal.id);
  if (new Set(goalIds).size !== goalIds.length) return null;
  const cash = integer(raw.cash, 0, MAX_MONEY);
  const debt = integer(raw.debt, 0, MAX_MONEY);
  if (cash === null || debt === null) return null;
  if (!isRecord(raw.items) || Object.keys(raw.items).length > MAX_ITEMS) return null;
  const items: Record<string, number> = {};
  for (const [key, value] of Object.entries(raw.items)) {
    const id = idText(key);
    const count = integer(value, 1, MAX_ITEM_COUNT);
    if (id === null || count === null) return null;
    items[id] = count;
  }
  if (!Array.isArray(raw.commitments) || raw.commitments.length > MAX_COMMITMENTS) return null;
  const commitments: string[] = [];
  for (const value of raw.commitments) {
    const id = idText(value);
    if (id === null || commitments.includes(id)) return null;
    commitments.push(id);
  }
  if (typeof raw.work !== 'string' || !(WORK_STATES as readonly string[]).includes(raw.work)) return null;
  const work = raw.work as LifeState['work'];
  const until = raw.until === undefined ? undefined : integer(raw.until, 0, MAX_TURN);
  if (until === null) return null;
  if (work === 'normal' ? until !== undefined : until === undefined) return null;
  if (!Array.isArray(raw.history) || raw.history.length > MAX_HISTORY) return null;
  const history: LifeState['history'] = [];
  const seenHistory = new Set<string>();
  let previousTurn = -1;
  for (const entry of raw.history) {
    if (!isRecord(entry) || !hasOnlyKeys(entry, HISTORY_KEYS)) return null;
    const entryTurn = integer(entry.turn, 0, MAX_TURN);
    const eventId = idText(entry.eventId);
    const choiceId = idText(entry.choiceId);
    if (entryTurn === null || eventId === null || choiceId === null) return null;
    if (entryTurn > turn) return null;
    if (entryTurn < previousTurn) return null;
    previousTurn = entryTurn;
    const key = `${eventId}:${choiceId}`;
    if (seenHistory.has(key)) return null;
    seenHistory.add(key);
    history.push({ turn: entryTurn, eventId, choiceId });
  }
  return {
    contract: LIFE_CONTRACT_VERSION,
    catalog: LIFE_CATALOG_URBAN_V1,
    stories: raw.stories,
    goals: goals as LifeGoal[],
    cash, debt, items, commitments, work,
    ...(until !== undefined ? { until } : {}),
    history,
  };
}
