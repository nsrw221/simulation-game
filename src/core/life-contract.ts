import type {
  LifeCauseRecord, LifeCommand, LifeCompetition, LifeEvaluation, LifeGoal, LifeGoalStatus,
  LifeNpcPlan, LifeOffer, LifeOpportunity, LifeOutcome, LifeResult, LifeRules, LifeState,
  Scenario, TurnPresentation, WorldState,
} from './types.js';

/** Phase 1 人生状态契约版本；未来版本只读保护,不得回退覆盖。 */
export const LIFE_CONTRACT_VERSION = 1 as const;

/** 契约版本与目录唯一配对:1↔urban-v1(旧档原样读写),2↔urban-v2(仅新局)。 */
export const LIFE_CATALOG_URBAN_V1 = 'urban-v1';
export const LIFE_CONTRACT_V2 = 2 as const;
export const LIFE_CATALOG_URBAN_V2 = 'urban-v2';
const LIFE_CATALOGS: Record<number, string> = { 1: LIFE_CATALOG_URBAN_V1, 2: LIFE_CATALOG_URBAN_V2 };
const MAX_OPPORTUNITIES = 16;
const MAX_COMPETITIONS = 16;
const MAX_OUTCOMES = 16;
const MAX_EVALUATIONS = 3;
const MAX_CAUSES = 128;
const MAX_NPC_PLANS = 3;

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
  'opportunities', 'competitions', 'outcomes', 'evaluations', 'causes', 'npcPlans',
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

/** 新局初始人生状态(contract=2/urban-v2):目标按目录初始化,六数组默认空。 */
export function createLifeState(stories: boolean): LifeState {
  return {
    contract: LIFE_CONTRACT_V2,
    catalog: LIFE_CATALOG_URBAN_V2,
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
    opportunities: [],
    competitions: [],
    outcomes: [],
    evaluations: [],
    causes: [],
    npcPlans: [],
  };
}

function idList(value: unknown, max: number, maxId = MAX_ID_LENGTH): string[] | null {
  if (!Array.isArray(value) || value.length > max) return null;
  const list: string[] = [];
  for (const item of value) {
    const id = idText(item, maxId);
    if (id === null || list.includes(id)) return null;
    list.push(id);
  }
  return list;
}

const OPP_KEYS = new Set(['id', 'goalId', 'stage', 'status', 'since', 'windowTurns', 'windowLeft', 'qualifiedWait', 'seenTurn', 'causeIds']);
const OPP_STAGES = ['review', 'lead', 'partner', 'stable', 'independent'];

function decodeOpportunity(raw: unknown, turn: number): LifeOpportunity | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, OPP_KEYS)) return null;
  const id = idText(raw.id); const goalId = idText(raw.goalId);
  const stage = typeof raw.stage === 'string' && OPP_STAGES.includes(raw.stage) ? raw.stage : null;
  const statuses = ['qualifying', 'declined', 'offered', 'accepted', 'deferred', 'expired', 'missed', 'resolved'];
  if (!id || !goalId || !stage || typeof raw.status !== 'string' || !statuses.includes(raw.status)) return null;
  const since = integer(raw.since, 0, MAX_TURN);
  const windowTurns = integer(raw.windowTurns, 1, 3);
  const windowLeft = integer(raw.windowLeft, 0, 3);
  const qualifiedWait = integer(raw.qualifiedWait, 0, 3);
  if (since === null || windowTurns === null || windowLeft === null || qualifiedWait === null) return null;
  if (since > turn) return null;
  if (windowLeft > windowTurns) return null;
  if (raw.status === 'qualifying' && windowLeft !== 0) return null;
  let seenTurn: number | undefined;
  if (raw.seenTurn !== undefined) {
    const decoded = integer(raw.seenTurn, 0, MAX_TURN);
    if (decoded === null || decoded < since || decoded > turn) return null;
    seenTurn = decoded;
  }
  const causeIds = idList(raw.causeIds, 8);
  if (!causeIds) return null;
  return {
    id, goalId, stage, status: raw.status as LifeOpportunity['status'],
    since, windowTurns, windowLeft, qualifiedWait,
    ...(seenTurn !== undefined ? { seenTurn } : {}), causeIds,
  };
}

const COMP_KEYS = new Set(['id', 'opportunityId', 'actorIds', 'criteria', 'outcome', 'reason', 'causeIds']);

function decodeCompetition(raw: unknown): LifeCompetition | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, COMP_KEYS)) return null;
  const id = idText(raw.id); const opportunityId = idText(raw.opportunityId);
  if (!id || !opportunityId) return null;
  const actorIds = idList(raw.actorIds, 8); const criteria = idList(raw.criteria, 8, 60);
  const causeIds = idList(raw.causeIds, 8);
  if (!actorIds || actorIds.length < 1 || !criteria || !causeIds) return null;
  const outcomes = ['player', 'other-actor', 'failed', 'abandoned'];
  if (raw.outcome !== undefined && (typeof raw.outcome !== 'string' || !outcomes.includes(raw.outcome))) return null;
  let reason: string | undefined;
  if (raw.reason !== undefined) {
    const decoded = idText(raw.reason);
    if (decoded === null) return null;
    reason = decoded;
  }
  // 非 player 结果必须带公开原因
  if (raw.outcome !== undefined && raw.outcome !== 'player' && reason === undefined) return null;
  return {
    id, opportunityId, actorIds, criteria, causeIds,
    ...(raw.outcome !== undefined ? { outcome: raw.outcome as LifeCompetition['outcome'] } : {}),
    ...(reason !== undefined ? { reason } : {}),
  };
}

const OUTCOME_KEYS = new Set(['id', 'routeId', 'competitionId', 'result', 'factIds', 'causeIds']);

function decodeOutcome(raw: unknown): LifeOutcome | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, OUTCOME_KEYS)) return null;
  const id = idText(raw.id);
  const routes = ['career', 'stable', 'independent'];
  const results = ['achieved', 'partial', 'failed', 'abandoned'];
  if (!id || typeof raw.routeId !== 'string' || !routes.includes(raw.routeId) || typeof raw.result !== 'string' || !results.includes(raw.result)) return null;
  let competitionId: string | undefined;
  if (raw.competitionId !== undefined) {
    const decoded = idText(raw.competitionId);
    if (decoded === null) return null;
    competitionId = decoded;
  }
  const factIds = idList(raw.factIds, 32); const causeIds = idList(raw.causeIds, 8);
  if (!factIds || !causeIds) return null;
  return {
    id, routeId: raw.routeId as LifeOutcome['routeId'], result: raw.result as LifeOutcome['result'],
    factIds, causeIds,
    ...(competitionId !== undefined ? { competitionId } : {}),
  };
}

const EVAL_KEYS = new Set(['routeId', 'initiated', 'completion', 'factIds', 'causeIds', 'rank', 'rewardTier']);
const RANK_ORDER: Record<string, number> = { S: 5, A: 4, B: 3, C: 2, D: 1 };

function decodeEvaluation(raw: unknown): LifeEvaluation | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, EVAL_KEYS)) return null;
  const routes = ['career', 'stable', 'independent'];
  const ranks = ['S', 'A', 'B', 'C', 'D'];
  if (typeof raw.routeId !== 'string' || !routes.includes(raw.routeId) || typeof raw.initiated !== 'boolean') return null;
  const completion = integer(raw.completion, 0, 100);
  if (completion === null) return null;
  if (typeof raw.rank !== 'string' || !ranks.includes(raw.rank) || typeof raw.rewardTier !== 'string' || !ranks.includes(raw.rewardTier)) return null;
  const factIds = idList(raw.factIds, 32); const causeIds = idList(raw.causeIds, 16);
  if (!factIds || !causeIds) return null;
  // 防未启动冒领与空事实高评:initiated=false 不得高分高评;S/A 与满完成必须有事实
  if (!raw.initiated && (completion > 0 || raw.rank === 'S' || raw.rank === 'A' || raw.rewardTier === 'S' || raw.rewardTier === 'A')) return null;
  if (factIds.length === 0 && (raw.rank === 'S' || raw.rank === 'A' || completion >= 100)) return null;
  if (RANK_ORDER[raw.rewardTier as string] > RANK_ORDER[raw.rank as string]) return null;
  return {
    routeId: raw.routeId as LifeEvaluation['routeId'], initiated: raw.initiated, completion,
    factIds, causeIds,
    rank: raw.rank as LifeEvaluation['rank'], rewardTier: raw.rewardTier as LifeEvaluation['rewardTier'],
  };
}

const CAUSE_KEYS = new Set(['id', 'turn', 'eventId', 'choiceId', 'actorId', 'kind', 'change', 'result', 'causeIds', 'visibility']);

function decodeCause(raw: unknown): LifeCauseRecord | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, CAUSE_KEYS)) return null;
  const id = idText(raw.id); const turn = integer(raw.turn, 0, MAX_TURN);
  if (!id || turn === null) return null;
  const kinds = ['choice', 'state', 'npc', 'opportunity', 'outcome'];
  if (typeof raw.kind !== 'string' || !kinds.includes(raw.kind)) return null;
  let eventId: string | undefined;
  if (raw.eventId !== undefined) { const d = idText(raw.eventId); if (d === null) return null; eventId = d; }
  let choiceId: string | undefined;
  if (raw.choiceId !== undefined) { const d = idText(raw.choiceId); if (d === null) return null; choiceId = d; }
  let actorId: string | undefined;
  if (raw.actorId !== undefined) { const d = idText(raw.actorId); if (d === null) return null; actorId = d; }
  if (!Array.isArray(raw.change) || raw.change.length > 16) return null;
  const change: LifeCauseRecord['change'] = [];
  for (const item of raw.change) {
    if (!isRecord(item) || !hasOnlyKeys(item, new Set(['path', 'before', 'after'])) || typeof item.path !== 'string' || item.path.length > 120) return null;
    const ok = (v: unknown) => ['number', 'string', 'boolean'].includes(typeof v);
    if (!ok(item.before) || !ok(item.after)) return null;
    change.push({ path: item.path, before: item.before as number|string|boolean, after: item.after as number|string|boolean });
  }
  let result: string | undefined;
  if (raw.result !== undefined) {
    if (typeof raw.result !== 'string' || raw.result.length > 120) return null;
    result = raw.result;
  }
  const causeIds = idList(raw.causeIds, 8);
  const vis = ['public', 'rumor', 'hidden'];
  if (!causeIds || typeof raw.visibility !== 'string' || !vis.includes(raw.visibility)) return null;
  if (causeIds.includes(id)) return null;
  return {
    id, turn, change, causeIds, visibility: raw.visibility as LifeCauseRecord['visibility'],
    kind: raw.kind as LifeCauseRecord['kind'],
    ...(eventId !== undefined ? { eventId } : {}),
    ...(choiceId !== undefined ? { choiceId } : {}),
    ...(actorId !== undefined ? { actorId } : {}),
    ...(result !== undefined ? { result } : {}),
  };
}

const PLAN_KEYS = new Set(['npcId', 'goalId', 'planId', 'stage', 'progress', 'dueTurn', 'outcome', 'causeIds']);

function decodeNpcPlan(raw: unknown): LifeNpcPlan | null {
  if (!isRecord(raw) || !hasOnlyKeys(raw, PLAN_KEYS)) return null;
  const npcId = idText(raw.npcId); const goalId = idText(raw.goalId); const planId = idText(raw.planId);
  if (!npcId || !goalId || !planId) return null;
  const stage = integer(raw.stage, 0, 3); const progress = integer(raw.progress, 0, 100);
  const dueTurn = integer(raw.dueTurn, 0, MAX_TURN);
  if (stage === null || progress === null || dueTurn === null) return null;
  const outcomes = ['achieved', 'settled', 'drifted'];
  if (raw.outcome !== undefined && (typeof raw.outcome !== 'string' || !outcomes.includes(raw.outcome))) return null;
  const causeIds = idList(raw.causeIds, 8);
  if (!causeIds) return null;
  return {
    npcId, goalId, planId, stage, progress, dueTurn, causeIds,
    ...(raw.outcome !== undefined ? { outcome: raw.outcome as LifeNpcPlan['outcome'] } : {}),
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
  let extraArrays: Pick<LifeState, 'opportunities' | 'competitions' | 'outcomes' | 'evaluations' | 'causes' | 'npcPlans'> | undefined;
  if (!Number.isInteger(turn) || turn < 0 || turn > MAX_TURN) return null;
  if (!isRecord(raw) || !hasOnlyKeys(raw, LIFE_KEYS)) return null;
  // 契约版本与目录唯一配对:1↔urban-v1 原样读写,2↔urban-v2 新局;混配拒绝。
  if (raw.contract !== 1 && raw.contract !== 2) return null;
  if (LIFE_CATALOGS[raw.contract as number] !== raw.catalog) return null;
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
  if (raw.contract === 2) {
    const ARRAY_KEYS = ['opportunities', 'competitions', 'outcomes', 'evaluations', 'causes', 'npcPlans'] as const;
    for (const key of ARRAY_KEYS) {
      if (!Array.isArray(raw[key])) return null;
    }
    const rawOppList = raw.opportunities as unknown[];
    const rawCompList = raw.competitions as unknown[];
    const rawOutcomeList = raw.outcomes as unknown[];
    const rawEvalList = raw.evaluations as unknown[];
    const rawCauseList = raw.causes as unknown[];
    const rawPlanList = raw.npcPlans as unknown[];
    if (rawOppList.length > MAX_OPPORTUNITIES || rawCompList.length > MAX_COMPETITIONS
      || rawOutcomeList.length > MAX_OUTCOMES || rawEvalList.length > MAX_EVALUATIONS
      || rawCauseList.length > MAX_CAUSES || rawPlanList.length > MAX_NPC_PLANS) return null;
    const opportunities = rawOppList.map((item) => decodeOpportunity(item, turn));
    if (opportunities.some((item) => item === null)) return null;
    const competitions = rawCompList.map(decodeCompetition);
    if (competitions.some((item) => item === null)) return null;
    const outcomes = rawOutcomeList.map(decodeOutcome);
    if (outcomes.some((item) => item === null)) return null;
    const evaluations = rawEvalList.map(decodeEvaluation);
    if (evaluations.some((item) => item === null)) return null;
    const causes = rawCauseList.map(decodeCause);
    if (causes.some((item) => item === null)) return null;
    const npcPlans = rawPlanList.map(decodeNpcPlan);
    if (npcPlans.some((item) => item === null)) return null;
    const goalIds = new Set((goals as LifeGoal[]).map((goal) => goal.id));
    const oppById = new Map<string, LifeOpportunity>();
    for (const opp of opportunities as LifeOpportunity[]) {
      if (oppById.has(opp.id) || !goalIds.has(opp.goalId)) return null;
      if (opp.since > turn || (opp.seenTurn !== undefined && opp.seenTurn > turn)) return null;
      oppById.set(opp.id, opp);
    }
    const compById = new Map<string, LifeCompetition>();
    for (const comp of competitions as LifeCompetition[]) {
      if (compById.has(comp.id) || !oppById.has(comp.opportunityId)) return null;
      compById.set(comp.id, comp);
    }
    const outcomeIds = new Set<string>();
    for (const outcome of outcomes as LifeOutcome[]) {
      if (outcomeIds.has(outcome.id)) return null;
      if (outcome.competitionId !== undefined && !compById.has(outcome.competitionId)) return null;
      outcomeIds.add(outcome.id);
    }
    const evalRoutes = new Set<string>();
    for (const evaluation of evaluations as LifeEvaluation[]) {
      if (evalRoutes.has(evaluation.routeId)) return null;
      evalRoutes.add(evaluation.routeId);
    }
    const causeById = new Map<string, LifeCauseRecord>();
    let previousCauseTurn = -1;
    for (const cause of causes as LifeCauseRecord[]) {
      if (causeById.has(cause.id)) return null;
      if (cause.turn > turn || cause.turn < previousCauseTurn) return null;
      previousCauseTurn = cause.turn;
      causeById.set(cause.id, cause);
    }
    for (const cause of causes as LifeCauseRecord[]) {
      for (const parentId of cause.causeIds) {
        const parent = causeById.get(parentId);
        if (!parent || parent.turn > cause.turn) return null;
      }
    }
    // 禁止因果环(含同回合环):按父先子后做 DFS。
    const visiting = new Set<string>();
    const done = new Set<string>();
    const dfs = (id: string): boolean => {
      if (done.has(id)) return true;
      if (visiting.has(id)) return false;
      visiting.add(id);
      for (const parentId of causeById.get(id)!.causeIds) {
        if (!dfs(parentId)) return false;
      }
      visiting.delete(id);
      done.add(id);
      return true;
    };
    for (const cause of causes as LifeCauseRecord[]) {
      if (!dfs(cause.id)) return null;
    }
    const factScope = new Set<string>([...causeById.keys(), ...outcomeIds]);
    for (const collection of [...opportunities, ...competitions, ...outcomes, ...evaluations, ...npcPlans] as { causeIds: string[] }[]) {
      for (const ref of collection.causeIds) {
        if (!causeById.has(ref)) return null;
      }
    }
    for (const evaluation of evaluations as LifeEvaluation[]) {
      for (const fact of evaluation.factIds) {
        if (!causeById.has(fact) && !outcomeIds.has(fact)) return null;
      }
    }
    const earlierOutcomeIds = new Set<string>();
    for (const outcome of outcomes as LifeOutcome[]) {
      for (const fact of outcome.factIds) {
        // 禁止自证/互证环:只许引用 cause,或排在本结果之前的结果
        if (!causeById.has(fact) && !earlierOutcomeIds.has(fact)) return null;
      }
      earlierOutcomeIds.add(outcome.id);
    }
    for (const opp of opportunities as LifeOpportunity[]) {
      for (const ref of opp.causeIds) {
        if (causeById.get(ref)!.turn > opp.since) return null;
      }
    }
    const npcIds = new Set<string>();
    for (const plan of npcPlans as LifeNpcPlan[]) {
      if (npcIds.has(plan.npcId)) return null;
      npcIds.add(plan.npcId);
    }
    extraArrays = {
      opportunities: opportunities as LifeOpportunity[],
      competitions: competitions as LifeCompetition[],
      outcomes: outcomes as LifeOutcome[],
      evaluations: evaluations as LifeEvaluation[],
      causes: causes as LifeCauseRecord[],
      npcPlans: npcPlans as LifeNpcPlan[],
    };
  } else if (raw.opportunities !== undefined || raw.competitions !== undefined || raw.outcomes !== undefined
    || raw.evaluations !== undefined || raw.causes !== undefined || raw.npcPlans !== undefined) {
    return null;
  }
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
    // v1 旧档读取兼容:里程碑回合后缀在读取侧归一化(与 v1 参考实现一致),不写回语义。
    const storedChoiceId = raw.contract === 1 ? choiceId.replace(/-t\d+$/, '') : choiceId;
    history.push({ turn: entryTurn, eventId, choiceId: storedChoiceId });
  }
  return {
    contract: raw.contract as 1 | 2,
    catalog: raw.catalog as LifeState['catalog'],
    stories: raw.stories,
    goals: goals as LifeGoal[],
    cash, debt, items, commitments, work,
    ...(until !== undefined ? { until } : {}),
    history,
    ...extraArrays,
  };
}
