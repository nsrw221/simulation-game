#!/usr/bin/env node
/**
 * Phase 1 M2.4 独立诊断：分流与自筹对照。
 *
 * 这不是正式九策略结果，也不会写回 m24 的正式输出/冻结基线。
 * 工具复用 phase1-strategies.mjs 的可见投影与真实规则结算，仅把决策层替换为：
 * - balanced-frozen / independent-frozen：直接调用冻结策略的现有决策函数；
 * - dynamic-routing：只按可见准备度与可见机会成本选择路线，再交给对应冻结路线规划器；
 * - independent-debt-free：独立路线的无预支、无负债自筹实验策略。
 *
 * 所有策略只接收 buildVisibleView 结果；不读 seed、flags、effect、未来随机或隐藏计划。
 * 观察层在决策后读取状态，仅用于诊断统计与反例。
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildVisibleView,
  choosePolicyAction,
  createOptionRng,
  EXIT_REASON_KEYS,
  scenario,
  STAT_KEYS,
  urbanLifePriority,
  urbanLifeRules,
} from './phase1-strategies.mjs';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => import(pathToFileURL(resolve(ROOT, 'dist', `${name}.js`)).href);
const { applyChoice, createGame } = await load('core/engine');
const { LocalDriver } = await load('core/local-driver');
const { isLifeChoiceId, REST_CHOICE_ID, settleLifeCommand } = await load('core/life-runtime');

export const BASE_COMMIT = '5f7d2b9ca2c6746ca2fc929612c604d1fd8b12e3';
export const DIAGNOSTIC_POLICY_IDS = [
  'balanced-frozen',
  'independent-frozen',
  'dynamic-routing',
  'independent-debt-free',
];
export const PATH_SEED_FROM = 1;
export const PATH_SEED_TO = 200;
export const PATH_MAX_TURNS = 100;
export const MAX_SEED = 0xffffffff;

const ROUTE_ORDER = ['career', 'stable', 'independent'];
const DEFAULT_VISIBLE_DUTY_INCOME = 65;
const CAREER_GATE_TURN_COST = 2.5;

const POLICY_META = {
  'balanced-frozen': {
    name: 'balanced（冻结）',
    mode: 'manual',
    rngPolicyId: 'balanced',
    route: null,
    description: '直接调用冻结 balanced 决策函数；用于对照。',
  },
  'independent-frozen': {
    name: 'independent（冻结）',
    mode: 'manual',
    rngPolicyId: 'independent',
    route: null,
    description: '直接调用冻结 independent 决策函数；用于对照。',
  },
  'dynamic-routing': {
    name: '可见准备度×机会成本动态分流（实验）',
    mode: 'manual',
    rngPolicyId: 'dynamic-routing',
    route: null,
    description: '每回合按可见资源缺口与可见履职收入，加上未通过的职业关口和自筹时间机会成本估计路线成本，再调用对应冻结路线规划器；不读取种子或隐藏字段。',
  },
  'independent-debt-free': {
    name: '独立无债自筹（实验）',
    mode: 'manual',
    rngPolicyId: 'independent-debt-free',
    route: 'independent',
    description: '只走 independent 路线的可见准备、稳健履职自筹、规律作息与维护关系；不预支项目经费、不签独家；只有终局 finalDebt=0 的路线达成才算无债成功。',
  },
};

/**
 * 与 phase1-strategies 相同的结算缓存：同一回合 state 与 pending 浅副本共享 life，
 * offers/check 只依赖 life 与公开状态；不改变真实规则或输出。
 */
const offerCache = new WeakMap();
const diagRules = {
  ...urbanLifeRules,
  offers(state) {
    const key = state.life ?? state;
    let cached = offerCache.get(key);
    if (!cached) {
      cached = urbanLifeRules.offers(state);
      offerCache.set(key, cached);
    }
    return cached;
  },
  check(state, cmd) {
    const listed = diagRules.offers(state);
    const id = cmd.choiceId.startsWith('life:') ? cmd.choiceId.slice('life:'.length) : null;
    const offer = id ? listed.find((item) => item.id === id) : undefined;
    if (offer) return offer.blocked ? { ok: false, reason: offer.blocked } : { ok: true };
    return urbanLifeRules.check(state, cmd);
  },
};
const DIAG_DRIVER = new LocalDriver();
DIAG_DRIVER.setLifeRules(diagRules, urbanLifePriority);

function initialState(seed) {
  const state = createGame(scenario, 'local', seed, { storyEvents: true, phase1Rules: true });
  return { ...state, autoPlay: false, timeUnit: 'month', week: 1 };
}

function round(value, digits) {
  return Number(value.toFixed(digits));
}

function rate(numerator, denominator) {
  return denominator === 0 ? null : round(numerator / denominator, 6);
}

function endingTitleOf(state) {
  return /^【([^】]+)】/.exec(state.ending ?? '')?.[1] ?? null;
}

function achievedRoutes(state) {
  const outcomes = state.life?.outcomes ?? [];
  const achieved = (id) => outcomes.some((item) => item.id === id && item.result === 'achieved');
  const title = endingTitleOf(state);
  return {
    career: achieved('out-career') || title === '合伙人之路',
    stable: achieved('out-stable') || title === '安稳人生',
    independent: achieved('out-independent') || title === '独立之路',
  };
}

function classifyExit(state) {
  if (state.status === 'playing') {
    return {
      exitReason: 'still-playing', route: 'none', m0Outcome: 'still-playing',
      unexpectedDeath: false, endingTitle: null,
    };
  }
  const routes = achievedRoutes(state);
  const route = routes.career ? 'career-achieved'
    : routes.stable ? 'stable-achieved'
      : routes.independent ? 'independent-achieved' : 'none';
  const player = state.characters[state.playerId];
  const endingTitle = endingTitleOf(state);
  const unexpectedDeath = route === 'none'
    && (endingTitle === '陨落' || player.stats.health <= 0);
  const exitReason = route !== 'none' ? route : unexpectedDeath ? 'unexpected-death' : 'normal-exit';
  const m0Outcome = route === 'career-achieved' ? 'target-achieved'
    : unexpectedDeath ? 'unexpected-death' : 'normal-exit';
  return { exitReason, route, m0Outcome, unexpectedDeath, endingTitle };
}

function commitmentsOf(view) {
  return Array.isArray(view.life?.commitments) ? view.life.commitments : [];
}

function relationshipAffinity(view, name) {
  return view.relationships?.find((item) => item.name === name)?.affinity;
}

function visibleLifeChoice(view, id) {
  return view.choices.find((choice) => choice.id === `life:${id}` && !choice.offer?.blocked)
    ?? view.choices.find((choice) => choice.id === `life:${id}`);
}

/** 当前可见履职收入（来自可见 offer.risks）；没有呈现时用固定中性值，绝不读取隐藏 seed/市场. */
function visibleDutyIncome(view) {
  const offer = view.choices.find((choice) => choice.offer?.id === 'steady-work')?.offer;
  if (!offer) return { income: DEFAULT_VISIBLE_DUTY_INCOME, source: 'fallback' };
  const match = /收入\s*(\d+)/.exec([...offer.risks, ...offer.costs].join('；'));
  return {
    income: match ? Number(match[1]) : DEFAULT_VISIBLE_DUTY_INCOME,
    source: match ? 'visible-offer-risk' : 'fallback',
  };
}

/**
 * 实验一：只读可见状态做路线成本估算（数字越小越优先）。
 * - 准备度来自当前属性、承诺、目标、职级、关系与现金；
 * - 机会成本来自当前可见履职收入（履职自筹的时间成本）、事业路线的三处未通过关口
 *   (评审/带队/合伙各计一个可见缺口) 与独立路线的可见资金缺口。
 * 这里不读取 seed、flags、未来事件或隐藏 RNG。
 */
export function dynamicRouteCost(view) {
  const stats = view.player.stats;
  const commitments = commitmentsOf(view);
  const duties = commitments.filter((item) => item.startsWith('duty-')).length;
  const indieSteps = commitments.filter((item) => item.startsWith('indie-step')).length;
  const affinity = relationshipAffinity(view, '周主管') ?? 0;
  const { income, source } = visibleDutyIncome(view);
  const safeIncome = Math.max(1, income);
  const health = stats.health;
  const cash = view.life?.cash ?? 0;
  const debt = view.life?.debt ?? 0;
  const careerGap = Math.max(0, 60 - stats.comprehension) / 4
    + Math.max(0, 45 - stats.spirit) / 4
    + Math.max(0, 3 - view.player.realmIndex) * CAREER_GATE_TURN_COST
    + Math.max(0, 60 - health) / 8;
  const stableGap = Math.max(0, 3 - duties)
    + Math.max(0, 60 - affinity) / 3
    + Math.max(0, 500 - cash) / safeIncome
    + Math.max(0, 60 - health) / 8;
  const independentNeed = 800 + 200 * Math.max(0, 3 - Math.min(3, indieSteps));
  const independentGap = Math.max(0, 55 - stats.comprehension) / 4
    + Math.max(0, 45 - stats.spirit) / 4
    + Math.max(0, 3 - indieSteps)
    + Math.max(0, independentNeed - cash) / safeIncome
    + (debt > 0 ? 2 : 0);
  const costs = { career: careerGap, stable: stableGap, independent: independentGap };
  const readyRoutes = [];
  if (visibleLifeChoice(view, 'join-partner')) readyRoutes.push('career');
  if (visibleLifeChoice(view, 'settle-down')) readyRoutes.push('stable');
  if (visibleLifeChoice(view, 'go-independent')) readyRoutes.push('independent');
  const candidates = readyRoutes.length > 0 ? readyRoutes : ROUTE_ORDER;
  const selected = [...candidates].sort((left, right) =>
    costs[left] - costs[right] || ROUTE_ORDER.indexOf(left) - ROUTE_ORDER.indexOf(right))[0];
  return {
    selected,
    costs: Object.fromEntries(ROUTE_ORDER.map((route) => [route, round(costs[route], 4)])),
    readyRoutes,
    visibleDutyIncome: income,
    visibleDutyIncomeSource: source,
    visibleDutyIncomeOfferObserved: source === 'visible-offer-risk',
  };
}

export function chooseDynamicRoute(view) {
  return dynamicRouteCost(view).selected;
}

/**
 * 实验二：独立路线的无债自筹。
 * 只选可见安全行动：准备/人脉、履职自筹、规律作息、维护关系、独立准备、走独立；
 * 明确不选预支经费、项目活（需预支）或独家签约等一次性现金捷径。
 */
export function chooseIndependentDebtFree(view) {
  const has = (id) => visibleLifeChoice(view, id);
  const forcedRest = view.choices.find((choice) => choice.id === REST_CHOICE_ID);
  if (forcedRest) return forcedRest.id;
  const go = has('go-independent');
  if (go) return go.id;
  const stats = view.player.stats;
  const commitments = commitmentsOf(view);
  const steps = commitments.filter((item) => item.startsWith('indie-step')).length;
  const ready = commitments.includes('indie-ready');
  const affinity = relationshipAffinity(view, '周主管') ?? 0;
  if (stats.comprehension < 55) {
    const prepare = has('prepare-skill');
    if (prepare) return prepare.id;
  }
  if (stats.spirit < 45) {
    const socialize = has('socialize');
    if (socialize) return socialize.id;
  }
  const need = ready ? 800 : 800 + 200 * Math.max(0, 3 - steps);
  if (stats.health < 35 && view.life.cash >= 50) {
    const rest = has('maintain-health');
    if (rest) return rest.id;
  }
  const duties = commitments.filter((item) => item.startsWith('duty-')).length;
  if (duties >= 3 && affinity < 60 && stats.health >= 30) {
    const care = has('care-relation');
    if (care) return care.id;
  }
  if (view.life.work !== 'normal') {
    const rest = has('maintain-health') ?? has('rest');
    if (rest) return rest.id;
  }
  if (view.life.cash < need) {
    const steady = has('steady-work');
    if (steady) return steady.id;
    const rest = has('maintain-health') ?? has('rest');
    if (rest) return rest.id;
  } else {
    const prep = has('indie-prep');
    if (prep) return prep.id;
  }
  for (const id of ['steady-work', 'maintain-health', 'care-relation', 'prepare-skill', 'socialize', 'indie-prep']) {
    const choice = has(id);
    if (choice) return choice.id;
  }
  const eventChoice = view.choices.find((choice) => !choice.id.startsWith('life:'));
  if (eventChoice) return eventChoice.id;
  throw new Error('independent-debt-free: 没有可见安全选项');
}

export function chooseDiagnosticDecision(policyId, view, optionRng) {
  const meta = POLICY_META[policyId];
  if (!meta) throw new Error(`未知诊断策略 ${policyId}`);
  if (policyId === 'balanced-frozen') {
    return { id: choosePolicyAction('balanced', view, optionRng), route: null };
  }
  if (policyId === 'independent-frozen') {
    return { id: choosePolicyAction('independent', view, optionRng), route: null };
  }
  if (policyId === 'dynamic-routing') {
    const route = chooseDynamicRoute(view);
    return { id: choosePolicyAction(route, view, optionRng), route };
  }
  return { id: chooseIndependentDebtFree(view), route: 'independent' };
}

function visibleWindowGroups(view) {
  const groups = new Set();
  for (const choice of view.choices) {
    const match = /^life:ev-(g\d{2})-[abx]$/.exec(choice.id);
    if (match) groups.add(match[1]);
  }
  return groups;
}

function summarizeRun(policyId, seed, state, accum) {
  const player = state.characters[state.playerId];
  const exit = classifyExit(state);
  const finalStats = Object.fromEntries(STAT_KEYS.map((key) => [key, player.stats[key]]));
  const flags = [...state.flags].filter((flag) =>
    ['proven-skill', 'promoted', 'lead', 'partner', 'laid-off', 'independent', 'referral-accepted'].includes(flag));
  return {
    policyId,
    seed,
    status: state.status,
    turns: state.turn,
    ended: state.status === 'ended',
    reachedTurnLimit: state.turn === accum.maxTurns,
    peakStage: accum.peakStage,
    finalStage: player.realmIndex,
    finalStats,
    flags,
    ...exit,
    ending: state.ending ?? null,
    endingRank: state.endingRank ?? null,
    finalDebt: state.life?.debt ?? 0,
    finalCash: state.life?.cash ?? 0,
    finalWork: state.life?.work ?? null,
    rest: {
      voluntaryRestActions: accum.voluntaryRestActions,
      forcedRestTurns: accum.forcedRestTurns,
      restActions: accum.voluntaryRestActions + accum.forcedRestTurns,
      overworkEntries: accum.overworkEntries,
      overworkTurns: accum.overworkTurns,
      healthRecoveredByForcedRest: accum.healthRecoveredByForcedRest,
      healthRecoveredByVoluntaryRest: accum.healthRecoveredByVoluntaryRest,
      forcedRestRuns: accum.forcedRestTurns > 0 ? 1 : 0,
      overworkRuns: accum.overworkEntries > 0 ? 1 : 0,
    },
    safety: {
      everDebt: accum.everDebt,
      projectAdvanceSelections: accum.projectAdvanceSelections,
      projectSponsorObserved: accum.projectSponsorObserved,
    },
    routeDecisions: { ...accum.routeDecisions },
    routeSwitchRuns: accum.routeSwitchRuns,
    turn19: {
      survivedToTurn19: accum.survivedToTurn19,
      reachedTurn19Any: state.turn >= 19 || accum.reachedTurn19Any,
      g07g08PresentedAny: accum.g07g08PresentedAny,
      g07g08PresentedEarly: accum.g07g08PresentedEarly,
      g07g08PresentedAtOrAfter19: accum.g07g08PresentedAtOrAfter19,
    },
    eventWindowGroups: [...accum.eventWindowGroups].sort(),
  };
}

/** 单局诊断运行：与 GameSession 手动路径同结算；所有决策只接 buildVisibleView. */
export async function simulatePathRun(policyId, seed, maxTurns = PATH_MAX_TURNS) {
  const meta = POLICY_META[policyId];
  if (!meta) throw new Error(`未知诊断策略 ${policyId}`);
  let state = initialState(seed);
  const optionRng = createOptionRng(seed, meta.rngPolicyId);
  const accum = {
    maxTurns,
    peakStage: state.characters[state.playerId].realmIndex,
    voluntaryRestActions: 0,
    forcedRestTurns: 0,
    overworkEntries: 0,
    overworkTurns: 0,
    healthRecoveredByForcedRest: 0,
    healthRecoveredByVoluntaryRest: 0,
    everDebt: false,
    projectAdvanceSelections: 0,
    projectSponsorObserved: false,
    routeDecisions: {},
    routeSwitchRuns: 0,
    survivedToTurn19: false,
    reachedTurn19Any: false,
    g07g08PresentedAny: false,
    g07g08PresentedEarly: false,
    g07g08PresentedAtOrAfter19: false,
    eventWindowGroups: new Set(),
  };
  let lastRoute = null;
  while (state.status === 'playing' && state.turn < maxTurns) {
    const { presentation, nextRngState } = await DIAG_DRIVER.presentTurn(state, scenario);
    const working = { ...state, pending: presentation, rngState: nextRngState };
    const view = buildVisibleView(state, presentation, diagRules);
    if (state.life?.debt > 0) accum.everDebt = true;
    if (state.life?.commitments.includes('project-sponsor')) accum.projectSponsorObserved = true;
    if (state.turn >= 19) {
      accum.reachedTurn19Any = true;
      accum.survivedToTurn19 = true;
    }
    const groups = visibleWindowGroups(view);
    for (const group of groups) accum.eventWindowGroups.add(group);
    if (groups.has('g07') || groups.has('g08')) {
      accum.g07g08PresentedAny = true;
      if (state.turn < 19) accum.g07g08PresentedEarly = true;
      if (state.turn >= 19) accum.g07g08PresentedAtOrAfter19 = true;
    }
    const decision = chooseDiagnosticDecision(policyId, view, optionRng);
    if (policyId === 'dynamic-routing') {
      accum.routeDecisions[decision.route] = (accum.routeDecisions[decision.route] ?? 0) + 1;
      if (lastRoute !== null && lastRoute !== decision.route) accum.routeSwitchRuns = 1;
      lastRoute = decision.route;
    }
    const selected = presentation.choices.find((choice) => choice.id === decision.id);
    if (!selected) {
      throw new Error(`${policyId} seed ${seed}: 策略选择不在合法可见选项中的 ${decision.id}`);
    }
    if (selected.id === 'life:project-advance') accum.projectAdvanceSelections += 1;
    const healthBefore = state.characters[state.playerId].stats.health;
    const workBefore = state.life?.work;
    let nextState;
    if (isLifeChoiceId(selected.id)) {
      const settled = settleLifeCommand(working, diagRules, {
        runId: working.runId ?? '', turn: working.turn,
        eventId: presentation.eventId ?? '', choiceId: selected.id,
      }, scenario);
      if (!settled.ok) throw new Error(`${policyId} seed ${seed}: ${settled.reason}`);
      nextState = settled.state;
    } else {
      nextState = applyChoice(working, selected, nextRngState, scenario);
    }
    if (nextState.life && nextState.turn > state.turn) urbanLifeRules.afterTurn?.(nextState);
    const healthAfter = nextState.characters[nextState.playerId].stats.health;
    if (selected.id === REST_CHOICE_ID) {
      accum.forcedRestTurns += 1;
      if (healthAfter > healthBefore) accum.healthRecoveredByForcedRest += healthAfter - healthBefore;
    }
    if (selected.id === 'life:maintain-health') {
      accum.voluntaryRestActions += 1;
      if (healthAfter > healthBefore) accum.healthRecoveredByVoluntaryRest += healthAfter - healthBefore;
    }
    const workAfter = nextState.life?.work;
    if (workAfter === 'overwork' && workBefore !== 'overwork') accum.overworkEntries += 1;
    if (workAfter === 'overwork') accum.overworkTurns += 1;
    if (nextState.life?.debt > 0) accum.everDebt = true;
    if (nextState.life?.commitments.includes('project-sponsor')) accum.projectSponsorObserved = true;
    accum.peakStage = Math.max(accum.peakStage, nextState.characters[nextState.playerId].realmIndex);
    state = nextState;
  }
  const summary = summarizeRun(policyId, seed, state, accum);
  return { summary, finalState: state };
}

function sortedCounts(map) {
  return Object.fromEntries([...map.entries()].sort(([left], [right]) =>
    (left < right ? -1 : left > right ? 1 : 0)));
}

function histogram(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([value, count]) => [String(value), count]));
}

function median(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle]
    : round((sorted[middle - 1] + sorted[middle]) / 2, 1);
}

function routeSucceeded(summary) {
  return summary.route !== 'none';
}

function routeCompletion(summaries) {
  const routes = {
    career: 'career-achieved',
    stable: 'stable-achieved',
    independent: 'independent-achieved',
  };
  return Object.fromEntries(Object.entries(routes).map(([routeId, exitReason]) => {
    const successes = summaries.filter((summary) => summary.route === exitReason);
    const debtCapped = successes.filter((summary) => summary.finalDebt > 0);
    const debtFree = successes.filter((summary) => summary.finalDebt === 0);
    const bucket = (items) => ({
      successRuns: items.length,
      medianTurns: median(items.map((summary) => summary.turns)),
      turnHistogram: histogram(items.map((summary) => summary.turns)),
      endingRankDistribution: sortedCounts(items.reduce((map, summary) => {
        const rank = summary.endingRank?.rank ?? 'none';
        map.set(rank, (map.get(rank) ?? 0) + 1);
        return map;
      }, new Map())),
    });
    const incomplete = summaries.filter((summary) => summary.route !== exitReason);
    return [routeId, {
      denominator: summaries.length,
      ...bucket(successes),
      debtCappedSuccessRuns: debtCapped.length,
      debtCappedEndingRankDistribution: bucket(debtCapped).endingRankDistribution,
      debtFreeSuccessRuns: debtFree.length,
      debtFreeEndingRankDistribution: bucket(debtFree).endingRankDistribution,
      incompleteRuns: incomplete.length,
      incompleteByExitReason: sortedCounts(incomplete.reduce((map, summary) => {
        map.set(summary.exitReason, (map.get(summary.exitReason) ?? 0) + 1);
        return map;
      }, new Map())),
    }];
  }));
}

function aggregatePolicy(policyId, summaries) {
  const meta = POLICY_META[policyId];
  const runs = summaries.length;
  const exitReasonCounts = Object.fromEntries(EXIT_REASON_KEYS.map((key) => [key, 0]));
  for (const summary of summaries) exitReasonCounts[summary.exitReason] += 1;
  const routeCounts = { career: 0, stable: 0, independent: 0, none: 0 };
  for (const summary of summaries) {
    if (summary.route === 'career-achieved') routeCounts.career += 1;
    else if (summary.route === 'stable-achieved') routeCounts.stable += 1;
    else if (summary.route === 'independent-achieved') routeCounts.independent += 1;
    else routeCounts.none += 1;
  }
  const rankCounts = summaries.reduce((map, summary) => {
    const rank = summary.endingRank?.rank ?? 'none';
    map.set(rank, (map.get(rank) ?? 0) + 1);
    return map;
  }, new Map());
  const finalDebtCounts = new Map();
  const routeDecisionCounts = new Map();
  for (const summary of summaries) {
    finalDebtCounts.set(String(summary.finalDebt), (finalDebtCounts.get(String(summary.finalDebt)) ?? 0) + 1);
    for (const [route, count] of Object.entries(summary.routeDecisions)) {
      routeDecisionCounts.set(route, (routeDecisionCounts.get(route) ?? 0) + count);
    }
  }
  const groupRuns = Object.fromEntries(Array.from({ length: 12 }, (_, index) => `g${String(index + 1).padStart(2, '0')}`)
    .map((group) => [group, 0]));
  for (const summary of summaries) {
    for (const group of summary.eventWindowGroups) groupRuns[group] += 1;
  }
  const survived = summaries.filter((summary) => summary.turn19.survivedToTurn19);
  const g07g08Any = summaries.filter((summary) => summary.turn19.g07g08PresentedAny);
  const g07g08Trigger = summaries.filter((summary) => summary.turn19.g07g08PresentedAtOrAfter19);
  const g07g08Early = summaries.filter((summary) => summary.turn19.g07g08PresentedEarly);
  const routesAchieved = summaries.filter(routeSucceeded);
  const debtCapped = routesAchieved.filter((summary) => summary.finalDebt > 0);
  const debtFree = routesAchieved.filter((summary) => summary.finalDebt === 0);
  const overwork = summaries.filter((summary) => summary.rest.overworkEntries > 0);
  const forcedRest = summaries.filter((summary) => summary.rest.forcedRestTurns > 0);
  const stillPlaying = summaries.filter((summary) => summary.status === 'playing');
  const routeNotAchieved = summaries.filter((summary) => summary.route === 'none');
  return {
    id: policyId,
    name: meta.name,
    mode: meta.mode,
    description: meta.description,
    runs,
    averageTurns: round(summaries.reduce((sum, summary) => sum + summary.turns, 0) / runs, 4),
    routeDistribution: routeCounts,
    routeCompletion: routeCompletion(summaries),
    exitReasonCounts,
    exitReasonRates: Object.fromEntries(EXIT_REASON_KEYS.map((key) => [key, rate(exitReasonCounts[key], runs)])),
    endingRankDistribution: sortedCounts(rankCounts),
    turns: {
      total: summaries.reduce((sum, summary) => sum + summary.turns, 0),
      median: median(summaries.map((summary) => summary.turns)),
    },
    turn19Survival: {
      survivedRuns: survived.length,
      survivedRate: rate(survived.length, runs),
      reachedTurn19AnyRuns: summaries.filter((summary) => summary.turn19.reachedTurn19Any).length,
      notSurvivedSeeds: summaries.filter((summary) => !summary.turn19.survivedToTurn19)
        .map((summary) => summary.seed),
    },
    windowPresentation: {
      definition: 'visible pending choices include life:ev-gXX-*; g07/g08 at state.turn>=19 is original trigger range',
      anyEventWindowRuns: summaries.filter((summary) => summary.eventWindowGroups.length > 0).length,
      g07g08AnyRuns: g07g08Any.length,
      g07g08AnyRate: rate(g07g08Any.length, runs),
      g07g08EarlyRuns: g07g08Early.length,
      g07g08TriggerRuns: g07g08Trigger.length,
      g07g08TriggerRate: rate(g07g08Trigger.length, runs),
      byGroup: groupRuns,
      g07g08TriggerSeeds: g07g08Trigger.map((summary) => summary.seed),
      survivedButNoG07G08TriggerSeeds: survived
        .filter((summary) => !summary.turn19.g07g08PresentedAtOrAfter19)
        .map((summary) => summary.seed),
    },
    overworkAndIncomplete: {
      overworkRuns: overwork.length,
      overworkRate: rate(overwork.length, runs),
      overworkEntries: summaries.reduce((sum, summary) => sum + summary.rest.overworkEntries, 0),
      forcedRestRuns: forcedRest.length,
      forcedRestTurns: summaries.reduce((sum, summary) => sum + summary.rest.forcedRestTurns, 0),
      voluntaryRestActions: summaries.reduce((sum, summary) => sum + summary.rest.voluntaryRestActions, 0),
      stillPlayingRuns: stillPlaying.length,
      stillPlayingSeeds: stillPlaying.map((summary) => summary.seed),
      notAchievedRouteRuns: routeNotAchieved.length,
      notAchievedRouteByExitReason: sortedCounts(routeNotAchieved.reduce((map, summary) => {
        map.set(summary.exitReason, (map.get(summary.exitReason) ?? 0) + 1);
        return map;
      }, new Map())),
    },
    debt: {
      finalDebtDistribution: sortedCounts(finalDebtCounts),
      everDebtRuns: summaries.filter((summary) => summary.safety.everDebt).length,
      projectSponsorObservedRuns: summaries.filter((summary) => summary.safety.projectSponsorObserved).length,
      projectAdvanceSelections: summaries.reduce((sum, summary) => sum + summary.safety.projectAdvanceSelections, 0),
      routeSuccessRuns: routesAchieved.length,
      debtCappedSuccessRuns: debtCapped.length,
      debtFreeSuccessRuns: debtFree.length,
      debtCappedByRoute: sortedCounts(debtCapped.reduce((map, summary) => {
        map.set(summary.route, (map.get(summary.route) ?? 0) + 1);
        return map;
      }, new Map())),
      debtFreeByRoute: sortedCounts(debtFree.reduce((map, summary) => {
        map.set(summary.route, (map.get(summary.route) ?? 0) + 1);
        return map;
      }, new Map())),
      debtCappedRuns: debtCapped.length,
      debtFreeRuns: debtFree.length,
    },
    decisionRoutes: policyId === 'dynamic-routing' ? {
      counts: sortedCounts(routeDecisionCounts),
      switchRuns: summaries.filter((summary) => summary.routeSwitchRuns > 0).length,
      switchSeeds: summaries.filter((summary) => summary.routeSwitchRuns > 0).map((summary) => summary.seed),
    } : null,
    counterexamples: {
      stillPlayingSeeds: stillPlaying.map((summary) => summary.seed),
      normalExitSeeds: summaries.filter((summary) => summary.exitReason === 'normal-exit').map((summary) => summary.seed),
      unexpectedDeathSeeds: summaries.filter((summary) => summary.exitReason === 'unexpected-death').map((summary) => summary.seed),
      notSurvivedTurn19Seeds: summaries.filter((summary) => !summary.turn19.survivedToTurn19)
        .map((summary) => summary.seed),
      survivedButNoG07G08TriggerSeeds: survived
        .filter((summary) => !summary.turn19.g07g08PresentedAtOrAfter19).map((summary) => summary.seed),
      overworkSeeds: overwork.map((summary) => summary.seed),
      debtCappedSeeds: debtCapped.map((summary) => summary.seed),
      debtFreeSuccessSeeds: debtFree.map((summary) => summary.seed),
      everDebtSeeds: summaries.filter((summary) => summary.safety.everDebt).map((summary) => summary.seed),
      projectAdvanceSeeds: summaries.filter((summary) => summary.safety.projectAdvanceSelections > 0)
        .map((summary) => summary.seed),
      routeSwitchSeeds: summaries.filter((summary) => summary.routeSwitchRuns > 0).map((summary) => summary.seed),
    },
  };
}

/**
 * CLI(parseArgs) 与公开 API(buildPathsOutput) 共用的入参校验。
 * 返回规范化副本，绝不修改调用方对象。种子只接受 0..0xffffffff 的安全整数，
 * 拒绝 Number 精度折叠后的 0x1fffffffffffff+1 之类值，避免 seed<=seedTo 无限循环。
 */
export function validatePathOptions(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('选项必须是对象');
  }
  const {
    policyIds = [...DIAGNOSTIC_POLICY_IDS],
    seedFrom = PATH_SEED_FROM,
    seedTo = PATH_SEED_TO,
    maxTurns = PATH_MAX_TURNS,
    help,
  } = input;
  if (!Array.isArray(policyIds)) throw new Error('策略列表必须是数组');
  if (policyIds.length === 0) throw new Error('策略列表不能为空');
  const seenPolicies = new Set();
  for (const policyId of policyIds) {
    if (typeof policyId !== 'string' || policyId.length === 0) {
      throw new Error('策略 ID 必须是非空字符串');
    }
    if (!Object.hasOwn(POLICY_META, policyId)) throw new Error(`未知诊断策略 ${policyId}`);
    if (seenPolicies.has(policyId)) throw new Error(`重复诊断策略 ${policyId}`);
    seenPolicies.add(policyId);
  }
  for (const [label, value] of [['seedFrom', seedFrom], ['seedTo', seedTo]]) {
    if (!Number.isSafeInteger(value) || value < 0 || value > MAX_SEED) {
      throw new Error(`${label} 必须是 0..${MAX_SEED} 的安全整数`);
    }
  }
  if (seedFrom > seedTo) throw new Error('种子范围必须升序，不能反序');
  if (!Number.isSafeInteger(maxTurns) || maxTurns < 1) {
    throw new Error('maxTurns 必须是安全正整数');
  }
  return {
    policyIds: [...policyIds],
    seedFrom,
    seedTo,
    maxTurns,
    ...(help === true ? { help: true } : {}),
  };
}

function parseArgs(argv) {
  const raw = {
    policyIds: [...DIAGNOSTIC_POLICY_IDS],
    seedFrom: PATH_SEED_FROM,
    seedTo: PATH_SEED_TO,
    maxTurns: PATH_MAX_TURNS,
  };
  for (const arg of argv) {
    if (arg.startsWith('--seeds=')) {
      const match = /^(\d+)-(\d+)$/.exec(arg.slice('--seeds='.length));
      if (!match) throw new Error(`无法解析种子范围: ${arg}`);
      raw.seedFrom = Number(match[1]);
      raw.seedTo = Number(match[2]);
    } else if (arg.startsWith('--max-turns=')) {
      raw.maxTurns = Number(arg.slice('--max-turns='.length));
    } else if (arg.startsWith('--policies=')) {
      raw.policyIds = arg.slice('--policies='.length).split(',');
    } else if (arg === '--help') {
      raw.help = true;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return validatePathOptions(raw);
}

function strategyDefinitions(policyIds) {
  return Object.fromEntries(policyIds.map((policyId) => {
    const meta = POLICY_META[policyId];
    if (policyId === 'balanced-frozen') {
      return [policyId, {
        name: meta.name,
        inputs: 'frozen balanced decision function via visibleView',
        routeChoice: 'frozen',
        optionRngPolicyId: meta.rngPolicyId,
      }];
    }
    if (policyId === 'independent-frozen') {
      return [policyId, {
        name: meta.name,
        inputs: 'frozen independent decision function via visibleView',
        routeChoice: 'frozen',
        optionRngPolicyId: meta.rngPolicyId,
      }];
    }
    if (policyId === 'dynamic-routing') {
      return [policyId, {
        name: meta.name,
        inputs: 'visible player stats/realm/cash/debt/commitments/goals/relationships and visible steady-work offer risks',
        routeChoice: 'minimum visible ready-cost estimate; career gates cost 2.5 turns each; income defaults to 65 when steady-work offer is not visible',
        costInputs: ['comprehension gap /4', 'spirit gap /4', 'realm gate cost', 'duty/affinity/cash/health gap', 'indie steps/cash gap', 'visible steady-work income from offer.risks'],
        seedBasedRouting: false,
        hiddenInputs: false,
        optionRngPolicyId: meta.rngPolicyId,
      }];
    }
    return [policyId, {
      name: meta.name,
      inputs: 'visible readiness, cash, debt, work state, commitments, relationships and visible life choices',
      routeChoice: 'fixed independent',
      allowsDebtActions: false,
      forbiddenActions: ['life:project-advance', 'life:project-work', 'life:sign-exclusive'],
      debtFreeSuccessDefinition: 'route-achieved with finalDebt===0',
      optionRngPolicyId: meta.rngPolicyId,
    }];
  }));
}

function metricDefinitions() {
  return {
    diagnosticOnly: 'phase1-m24-paths 是独立诊断输出；不替换 phase1-observe/compare 的正式结果。',
    survivedToTurn19: '仍处于 playing 且 state.turn >= 19，并有下一回合可见待选；用于观察是否真正活到第 19 回合原触发区间。',
    reachedTurn19Any: '终局或任意时刻 state.turn >= 19，包含在第 19 回合结束的局。',
    windowPresentation: '窗口实际呈现以可见 pending choices 的 life:ev-gXX-* 选项为准，不只看 opportunity 状态。',
    g07g08Trigger: 'g07/g08 选项在 state.turn >= 19 时实际呈现；早期 earlyFinance 呈现单列 g07g08Early。',
    debtFreeSuccess: '路线达成且 finalDebt === 0；finalDebt > 0 的路线达成只算 debtCappedSuccess。',
    noSeedRouting: '四个策略只接 visibleView（buildVisibleView）；不按 seed 分流，不读隐藏 flags/effect/eventId/rngState/npcPlans/causes/competitions。',
  };
}

export async function buildPathsOutput(options = {}) {
  const { policyIds, seedFrom, seedTo, maxTurns } = validatePathOptions(options);
  const policies = [];
  for (const policyId of policyIds) {
    const summaries = [];
    for (let seed = seedFrom; seed <= seedTo; seed += 1) {
      const { summary } = await simulatePathRun(policyId, seed, maxTurns);
      summaries.push(summary);
    }
    policies.push(aggregatePolicy(policyId, summaries));
  }
  return {
    schema: 'phase1-m24-paths',
    diagnosticOnly: true,
    baseCommit: BASE_COMMIT,
    seeds: { from: seedFrom, to: seedTo, count: seedTo - seedFrom + 1 },
    maxTurns,
    policies,
    strategyDefinitions: strategyDefinitions(policyIds),
    metricDefinitions: metricDefinitions(),
    note: 'Independent diagnostic only. Not the official nine-policy result; does not write or replace m24 observe/compare outputs.',
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write('node scripts/phase1-paths.mjs [--seeds=1-200] [--max-turns=100] [--policies=...]\n');
    return;
  }
  const output = await buildPathsOutput(options);
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
