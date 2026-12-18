#!/usr/bin/env node
/**
 * 成长新规则改前/改后对照脚本（纯本地引擎，不改旧 growth-baseline.mjs）。
 *
 * legacy：main 8aaa1a7 的旧突破口径；growth：显式 growthRules='v2' 新局。
 * 同种子、同时间单位、同观察年龄上限，分别跑手动和看海。
 *
 * - legacy 手动：每个决策点先尽可能连续点突破，再选择首项事件。
 * - legacy 看海：引擎原生 presentAutoTurn/applyAutoTurn，跨年附送一次旧自动突破。
 * - growth 手动：可行动时先专修/确认突破（与 UI 按钮同引擎函数；现有待选放弃），
 *   恢复期或条件不足时选择首项事件；不使用可选巩固。
 * - growth 看海：与 GameSession.stepAuto 同一决策：未备齐→连续专修；条件齐备→
 *   下一看海步原子确认突破；恢复期/灵力不足→普通看海事件。
 *
 * 运行前构建（npm test 会编译）；默认输出可直接和旧基线逐段比较：
 *   node scripts/growth-mechanics-baseline.mjs [seedStart=1] [seedCount=30] [maxCalendarYears=200]
 */
import {
  applyAutoTurn, applyChoice, attemptBreakthrough, commitGrowthBreakthrough, createGame,
  decideGrowthAutoAction, previewGrowthBreakthrough, trainGrowth,
} from '../dist/core/engine.js';
import {
  BREAKTHROUGH_SPIRIT_COSTS, CULTIVATION_REQUIREMENTS_UNITS,
} from '../dist/core/growth-rules.js';
import { LocalDriver } from '../dist/core/local-driver.js';
import { formatDate } from '../dist/core/time.js';
import { getBuiltinScenario } from '../dist/scenarios/registry.js';

const scenario = getBuiltinScenario('cultivation');
if (!scenario) throw new Error('缺少 cultivation 世界');
const driver = new LocalDriver();
const REALM_NAMES = scenario.realms;
const LAST_REALM = REALM_NAMES.length - 1;
const REPORTED_REALMS = [1, 2, 3, 4, 5];
const UNIT_ORDER = ['week', 'month', 'quarter', 'year'];
const MODE_ORDER = ['manual', 'auto'];
const RULE_ORDER = ['legacy', 'growth'];
const LEGACY_BREAKTHROUGH_COST = 30;
const LEGACY_BREAKTHROUGH_THRESHOLD = 30;
const MAX_ACTIONS = 2_000_000;

function positiveInt(value, fallback, name) {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${name} 必须是正整数`);
  return parsed;
}

const seedStart = positiveInt(process.argv[2], 1, 'seedStart');
const seedCount = positiveInt(process.argv[3], 30, 'seedCount');
const maxCalendarYears = positiveInt(process.argv[4], 200, 'maxCalendarYears');
const seeds = Array.from({ length: seedCount }, (_, index) => seedStart + index);
const horizonMonths = maxCalendarYears * 12;

const round = (value, digits = 2) => value === null ? null : Number(value.toFixed(digits));
const mean = (values) => values.length
  ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
const min = (values) => values.length ? Math.min(...values) : null;
const max = (values) => values.length ? Math.max(...values) : null;
const summarize = (values) => ({ min: min(values), mean: mean(values), max: max(values) });

function elapsedMonths(state) {
  return (state.year - 1) * 12 + (state.month - 1) + (state.week - 1) / 4;
}

function snapshotDate(state) {
  return {
    age: state.characters[state.playerId].age,
    date: formatDate(state.year, state.month, state.week, state.timeUnit ?? 'month'),
    year: state.year,
    month: state.month,
    week: state.week,
    elapsedMonths: round(elapsedMonths(state)),
  };
}

function evidenceRoot() {
  return {
    firstReach: Array.from({ length: REALM_NAMES.length }, () => null),
    attempts: 0,
    failures: 0,
    unresolvedAttempts: 0,
    attemptsByFromRealm: Array(LAST_REALM).fill(0),
    failuresByFromRealm: Array(LAST_REALM).fill(0),
    spirit: {
      initial: 0,
      inflow: 0,
      outflow: 0,
      baseCost: 0,
      failurePenalty: 0,
      final: 0,
    },
  };
}

function recordFirstReach(root, state) {
  const player = state.characters[state.playerId];
  for (let realm = 0; realm <= Math.min(LAST_REALM, player.realmIndex); realm += 1) {
    if (!root.firstReach[realm]) {
      root.firstReach[realm] = { ...snapshotDate(state), turns: state.turn };
    }
  }
}

function accountSpirit(root, beforeSpirit, afterSpirit, cost = 0) {
  const net = afterSpirit - beforeSpirit + cost;
  if (net > 0) root.spirit.inflow += net;
  else if (net < 0) root.spirit.outflow -= net;
}

function recordAttempt(root, fromRealm, { success, failed, baseCost, extraCost, unresolved = false }) {
  root.attempts += 1;
  root.attemptsByFromRealm[fromRealm] += 1;
  if (failed) {
    root.failures += 1;
    root.failuresByFromRealm[fromRealm] += 1;
  }
  if (unresolved) root.unresolvedAttempts += 1;
}

function endingKind(state) {
  if (state.status === 'playing') return 'horizon';
  const title = state.ending?.match(/^【([^】]+)】/)?.[1] ?? '';
  if (title === '飞升') return 'ascended';
  if (title === '寿终') return 'lifespan';
  if (title === '陨落') return 'death';
  return 'hidden';
}

function endingTitle(state) {
  return state.ending?.match(/^【([^】]+)】/)?.[1] ?? (state.status === 'playing' ? '观察上限中止' : '未知结局');
}

function finishRun(rule, unit, mode, seed, state, root) {
  root.spirit.final = state.characters[state.playerId].stats.spirit;
  const accounted = root.spirit.initial + root.spirit.inflow - root.spirit.outflow
    - root.spirit.baseCost - root.spirit.failurePenalty;
  if (accounted !== root.spirit.final) {
    throw new Error(
      `灵力收支不勾稽：${rule}/${unit}/${mode}/seed=${seed} accounted=${accounted} final=${root.spirit.final}`,
    );
  }
  return {
    rule,
    unit,
    mode,
    seed,
    firstReach: root.firstReach,
    attempts: root.attempts,
    failures: root.failures,
    unresolvedAttempts: root.unresolvedAttempts,
    attemptsByFromRealm: root.attemptsByFromRealm,
    failuresByFromRealm: root.failuresByFromRealm,
    spirit: {
      initial: root.spirit.initial,
      inflow: root.spirit.inflow,
      outflow: root.spirit.outflow,
      baseCost: root.spirit.baseCost,
      failurePenalty: root.spirit.failurePenalty,
      breakthroughCost: root.spirit.baseCost + root.spirit.failurePenalty,
      final: root.spirit.final,
      reconciles: true,
    },
    termination: {
      kind: endingKind(state),
      title: endingTitle(state),
      turns: state.turn,
      age: state.characters[state.playerId].age,
      realm: state.characters[state.playerId].realmIndex,
      elapsedMonths: round(elapsedMonths(state)),
    },
  };
}

function baseState(rule, unit, seed, autoPlay = false) {
  const state = rule === 'growth'
    ? createGame(scenario, 'local', seed, { growthRules: 'v2' })
    : createGame(scenario, 'local', seed);
  state.timeUnit = unit;
  state.autoPlay = autoPlay;
  return state;
}

async function presentManual(state) {
  const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
  return { ...state, pending: presentation, rngState: nextRngState };
}

function growthBreakthroughActivity(before, after, fromRealm, root) {
  const last = after.timeline.at(-1);
  if (!last || last.title !== '闭关突破') return { attempted: false, cost: 0 };
  const outcome = last.outcome ?? '';
  const success = /突破成功/.test(outcome);
  const failed = /突破失败/.test(outcome);
  const unresolved = !success && !failed;
  const extraMatch = outcome.match(/追加消耗灵力\s*(\d+)/);
  const extraCost = extraMatch ? Number(extraMatch[1]) : 0;
  const baseCost = before.characters[before.playerId].realmIndex < BREAKTHROUGH_SPIRIT_COSTS.length
    ? BREAKTHROUGH_SPIRIT_COSTS[before.characters[before.playerId].realmIndex] : 0;
  root.spirit.baseCost += baseCost;
  root.spirit.failurePenalty += extraCost;
  accountSpirit(
    root,
    before.characters[before.playerId].stats.spirit,
    after.characters[after.playerId].stats.spirit,
    baseCost + extraCost,
  );
  recordAttempt(root, fromRealm, { success, failed, unresolved, baseCost, extraCost });
  return { attempted: true, cost: baseCost + extraCost };
}

async function playLegacyManual(unit, seed) {
  let state = baseState('legacy', unit, seed);
  state = await presentManual(state);
  const root = evidenceRoot();
  root.spirit.initial = state.characters[state.playerId].stats.spirit;
  recordFirstReach(root, state);
  let guard = MAX_ACTIONS;
  while (state.status === 'playing' && elapsedMonths(state) < horizonMonths && guard-- > 0) {
    while (state.status === 'playing') {
      const player = state.characters[state.playerId];
      if (player.stats.spirit < LEGACY_BREAKTHROUGH_THRESHOLD || player.realmIndex >= LAST_REALM) break;
      const fromRealm = player.realmIndex;
      const beforeSpirit = player.stats.spirit;
      const attempt = attemptBreakthrough(state, scenario);
      if (attempt.state === state) break;
      const afterPlayer = attempt.state.characters[attempt.state.playerId];
      root.spirit.baseCost += LEGACY_BREAKTHROUGH_COST;
      accountSpirit(root, beforeSpirit, afterPlayer.stats.spirit, LEGACY_BREAKTHROUGH_COST);
      recordAttempt(root, fromRealm, {
        success: attempt.success,
        failed: !attempt.success,
        baseCost: LEGACY_BREAKTHROUGH_COST,
        extraCost: 0,
      });
      state = attempt.state;
      recordFirstReach(root, state);
      if (state.status !== 'playing') break;
    }
    if (state.status !== 'playing') break;
    if (!state.pending) state = await presentManual(state);
    const before = state;
    const beforeSpirit = before.characters[before.playerId].stats.spirit;
    const fromRealm = before.characters[before.playerId].realmIndex;
    const first = before.pending.choices[0];
    if (!first) throw new Error('旧规则手动脉冲没有可选事件');
    state = applyChoice(state, first, state.rngState, scenario);
    accountSpirit(root, beforeSpirit, state.characters[state.playerId].stats.spirit, 0);
    recordFirstReach(root, state);
    if (state.status === 'playing') state = await presentManual(state);
  }
  return finishRun('legacy', unit, 'manual', seed, state, root);
}

async function playLegacyAuto(unit, seed) {
  let state = baseState('legacy', unit, seed, true);
  const root = evidenceRoot();
  root.spirit.initial = state.characters[state.playerId].stats.spirit;
  recordFirstReach(root, state);
  let guard = MAX_ACTIONS;
  while (state.status === 'playing' && elapsedMonths(state) < horizonMonths && guard-- > 0) {
    const before = state;
    const beforeSpirit = before.characters[before.playerId].stats.spirit;
    const fromRealm = before.characters[before.playerId].realmIndex;
    const { result, nextRngState } = await driver.presentAutoTurn(state, scenario);
    const next = applyAutoTurn(state, result, nextRngState, scenario);
    const outcome = next.timeline.at(-1)?.outcome ?? '';
    const autoAttempt = /突破成功|突破失败/.test(outcome);
    if (autoAttempt) {
      const success = /突破成功/.test(outcome);
      root.spirit.baseCost += LEGACY_BREAKTHROUGH_COST;
      recordAttempt(root, fromRealm, {
        success,
        failed: !success,
        baseCost: LEGACY_BREAKTHROUGH_COST,
        extraCost: 0,
      });
    }
    accountSpirit(
      root,
      beforeSpirit,
      next.characters[next.playerId].stats.spirit,
      autoAttempt ? LEGACY_BREAKTHROUGH_COST : 0,
    );
    state = next;
    recordFirstReach(root, state);
  }
  return finishRun('legacy', unit, 'auto', seed, state, root);
}

async function playGrowthManual(unit, seed) {
  let state = baseState('growth', unit, seed);
  state = await presentManual(state);
  const root = evidenceRoot();
  root.spirit.initial = state.characters[state.playerId].stats.spirit;
  recordFirstReach(root, state);
  let guard = MAX_ACTIONS;
  while (state.status === 'playing' && elapsedMonths(state) < horizonMonths && guard-- > 0) {
    if (!state.growth) throw new Error('成长局缺少 growth 状态');
    if (!state.pending) state = await presentManual(state);
    const before = state;
    const beforePlayer = before.characters[before.playerId];
    const player = before.characters[before.playerId];
    const growth = before.growth;
    const requirement = CULTIVATION_REQUIREMENTS_UNITS[player.realmIndex] ?? 0;
    const fromRealm = player.realmIndex;
    let kind = 'event';
    let after;
    if (growth.recovery) {
      after = applyChoice(before, before.pending.choices[0], before.rngState, scenario);
    } else if (!growth.prepared || growth.cultivation < requirement) {
      const training = trainGrowth(before, scenario);
      if (!training.ok) {
        after = applyChoice(before, before.pending.choices[0], before.rngState, scenario);
      } else {
        kind = 'train';
        after = training.state;
      }
    } else if (previewGrowthBreakthrough(before, scenario).allowed) {
      const attempted = commitGrowthBreakthrough(before, scenario);
      if (!attempted.ok) {
        after = applyChoice(before, before.pending.choices[0], before.rngState, scenario);
      } else {
        kind = 'breakthrough';
        after = attempted.state;
      }
    } else {
      after = applyChoice(before, before.pending.choices[0], before.rngState, scenario);
    }
    if (kind === 'breakthrough') {
      growthBreakthroughActivity(before, after, fromRealm, root);
    } else {
      accountSpirit(
        root,
        beforePlayer.stats.spirit,
        after.characters[after.playerId].stats.spirit,
        0,
      );
    }
    state = after;
    recordFirstReach(root, state);
  }
  return finishRun('growth', unit, 'manual', seed, state, root);
}

async function playGrowthAuto(unit, seed) {
  let state = baseState('growth', unit, seed, true);
  const root = evidenceRoot();
  root.spirit.initial = state.characters[state.playerId].stats.spirit;
  recordFirstReach(root, state);
  let guard = MAX_ACTIONS;
  while (state.status === 'playing' && elapsedMonths(state) < horizonMonths && guard-- > 0) {
    const before = state;
    const beforePlayer = before.characters[before.playerId];
    const fromRealm = beforePlayer.realmIndex;
    const decision = decideGrowthAutoAction(before, scenario);
    let after;
    if (decision === 'train') {
      const training = trainGrowth(before, scenario);
      if (!training.ok) throw new Error(training.error ?? '自动专修失败');
      after = training.state;
    } else if (decision === 'breakthrough') {
      const attempted = commitGrowthBreakthrough(before, scenario);
      if (!attempted.ok) throw new Error(attempted.error ?? '自动突破失败');
      after = attempted.state;
    } else {
      const { result, nextRngState } = await driver.presentAutoTurn(before, scenario);
      after = applyAutoTurn(before, result, nextRngState, scenario);
    }
    if (decision === 'breakthrough') {
      growthBreakthroughActivity(before, after, fromRealm, root);
    } else {
      accountSpirit(
        root,
        beforePlayer.stats.spirit,
        after.characters[after.playerId].stats.spirit,
        0,
      );
    }
    state = after;
    recordFirstReach(root, state);
  }
  return finishRun('growth', unit, 'auto', seed, state, root);
}

function aggregate(rule, unit, mode, runs) {
  const reach = {};
  for (const realm of REPORTED_REALMS) {
    const reached = runs.filter((run) => run.firstReach[realm]);
    reach[realm] = {
      name: REALM_NAMES[realm],
      reached: reached.length,
      rate: round(reached.length / runs.length, 4),
      age: summarize(reached.map((run) => run.firstReach[realm].age)),
      turns: summarize(reached.map((run) => run.firstReach[realm].turns)),
      elapsedMonths: summarize(reached.map((run) => run.firstReach[realm].elapsedMonths)),
    };
  }
  const termination = { ascended: 0, lifespan: 0, death: 0, hidden: 0, horizon: 0 };
  const endingTitles = {};
  for (const run of runs) {
    termination[run.termination.kind] += 1;
    endingTitles[run.termination.title] = (endingTitles[run.termination.title] ?? 0) + 1;
  }
  const totalAttempts = runs.reduce((sum, run) => sum + run.attempts, 0);
  const totalFailures = runs.reduce((sum, run) => sum + run.failures, 0);
  const byFromRealm = Array.from({ length: LAST_REALM }, (_, fromRealm) => {
    const attempts = runs.reduce((sum, run) => sum + run.attemptsByFromRealm[fromRealm], 0);
    const failures = runs.reduce((sum, run) => sum + run.failuresByFromRealm[fromRealm], 0);
    return {
      fromRealm,
      fromName: REALM_NAMES[fromRealm],
      attempts,
      failures,
      failureRate: attempts ? round(failures / attempts, 4) : null,
    };
  });
  const spiritTotals = {
    initial: runs.reduce((sum, run) => sum + run.spirit.initial, 0),
    inflow: runs.reduce((sum, run) => sum + run.spirit.inflow, 0),
    outflow: runs.reduce((sum, run) => sum + run.spirit.outflow, 0),
    baseCost: runs.reduce((sum, run) => sum + run.spirit.baseCost, 0),
    failurePenalty: runs.reduce((sum, run) => sum + run.spirit.failurePenalty, 0),
    final: runs.reduce((sum, run) => sum + run.spirit.final, 0),
  };
  const spirit = {
    ...spiritTotals,
    breakthroughCost: spiritTotals.baseCost + spiritTotals.failurePenalty,
    reconciles: spiritTotals.initial + spiritTotals.inflow - spiritTotals.outflow
      - spiritTotals.baseCost - spiritTotals.failurePenalty === spiritTotals.final,
    perRun: {
      initial: round(spiritTotals.initial / runs.length),
      inflow: round(spiritTotals.inflow / runs.length),
      outflow: round(spiritTotals.outflow / runs.length),
      baseCost: round(spiritTotals.baseCost / runs.length),
      failurePenalty: round(spiritTotals.failurePenalty / runs.length),
      breakthroughCost: round((spiritTotals.baseCost + spiritTotals.failurePenalty) / runs.length),
      final: round(spiritTotals.final / runs.length),
    },
  };
  return {
    rule,
    unit,
    mode,
    seeds: { start: seeds[0], end: seeds[seeds.length - 1] },
    runs: runs.length,
    horizonYears: maxCalendarYears,
    termination,
    lifespanRate: round(termination.lifespan / runs.length, 4),
    endingTitles,
    reach,
    final: {
      age: summarize(runs.map((run) => run.termination.age)),
      turns: summarize(runs.map((run) => run.termination.turns)),
      elapsedMonths: summarize(runs.map((run) => run.termination.elapsedMonths)),
    },
    attempts: {
      total: totalAttempts,
      failed: totalFailures,
      unresolved: runs.reduce((sum, run) => sum + run.unresolvedAttempts, 0),
      succeeded: totalAttempts - totalFailures - runs.reduce((sum, run) => sum + run.unresolvedAttempts, 0),
      failureRate: totalAttempts ? round(totalFailures / totalAttempts, 4) : null,
      perRun: round(totalAttempts / runs.length),
      failedPerRun: round(totalFailures / runs.length),
      byFromRealm,
    },
    spirit,
  };
}

const results = [];
for (const rule of RULE_ORDER) {
  for (const unit of UNIT_ORDER) {
    for (const mode of MODE_ORDER) {
      const runs = [];
      for (const seed of seeds) {
        let run;
        if (rule === 'legacy') {
          run = mode === 'manual'
            ? await playLegacyManual(unit, seed)
            : await playLegacyAuto(unit, seed);
        } else {
          run = mode === 'manual'
            ? await playGrowthManual(unit, seed)
            : await playGrowthAuto(unit, seed);
        }
        runs.push(run);
      }
      results.push(aggregate(rule, unit, mode, runs));
    }
  }
}

const output = {
  methodology: {
    baseCommit: '8aaa1a7',
    world: 'cultivation',
    mode: 'local',
    growthRules: 'v2',
    seedStart,
    seedCount,
    timeUnits: UNIT_ORDER,
    maxCalendarYears,
    horizon: `${maxCalendarYears} 游戏年（动作可跨过观察上限；超出后记 horizon）`,
    noEquipmentOrMeta: true,
    noFreeActions: true,
    legacyManualStrategy: '每个决策点先连续旧式突破（灵力≥30），再固定选择首项事件',
    legacyAutoStrategy: '引擎旧看海（presentAutoTurn/applyAutoTurn），跨年阈值灵力≥45、气血>15',
    growthManualStrategy: '未准备或修为未满时先专修；备齐且可突破时立即确认；恢复期/条件不足选择首项事件；不主动使用巩固',
    growthAutoStrategy: '未备齐→连续专修；恢复期或灵力/气血不足→普通看海事件；条件全满足→下一看海步原子确认一次突破',
    breakthroughChance: {
      legacy: 'min(0.95, 0.35 + 0.004*悟性 + 0.003*心性)',
      growth: '按境界 85/78/72/66/60%，悟性/心性按属性÷容量相对 50% 修正合计 ±8 个百分点，可选 4 周巩固 +8，最终夹取 25%–95%',
    },
    breakthroughCost: {
      legacy: LEGACY_BREAKTHROUGH_COST,
      growth: BREAKTHROUGH_SPIRIT_COSTS,
    },
    growthCultivationRequirements: CULTIVATION_REQUIREMENTS_UNITS,
    spiritAccounting: '成长规则下灵力流入/流出为非突破净变化（含吐纳、事件、年度同伴与隐藏分支），突破费用单列为基础费用+失败追加费用；结算后逐局勾稽',
    reachDefinition: '任一动作后 realmIndex>=该境界即算到达；年龄/历法月/回合数取首次到达时的值',
    realmIndexes: REALM_NAMES.map((name, index) => `${index}=${name}`),
    stopRule: 'status=ended 即停；否则在观察日历上限后中止并记 horizon',
  },
  results,
};

console.log(JSON.stringify(output, null, 2));
