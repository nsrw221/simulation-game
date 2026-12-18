#!/usr/bin/env node
/**
 * 修仙成长基线：只用真实本地引擎。
 *
 * 对照组：
 * - 周 / 月 / 季 / 年四个时间单位，同一种子区间
 * - manual：每个决策点尽早手动突破，事件固定选择首项
 * - auto：引擎原生看海（自动选项 + 跨年自动突破）
 *
 * 统计：各境界到达率、首次到达年龄/历法月/回合数、突破次数与失败率、
 * 灵力实际收支。额外输出 16 岁到达化神的固定种子示例。
 *
 * 运行前先构建 dist（npm test 会编译）：
 *   npm test
 *   node scripts/growth-baseline.mjs [seedStart=1] [seedCount=200] [maxCalendarYears=200]
 */
import {
  applyAutoTurn, applyChoice, attemptBreakthrough, createGame,
} from '../dist/core/engine.js';
import { LocalDriver } from '../dist/core/local-driver.js';
import { formatDate } from '../dist/core/time.js';
import { getBuiltinScenario } from '../dist/scenarios/registry.js';

const BASELINE_COMMIT = '84a13f85aea737e65262587da9ae90b14352d5f1';
const UNIT_ORDER = ['week', 'month', 'quarter', 'year'];
const MODE_ORDER = ['manual', 'auto'];
const TURNS_PER_YEAR = { week: 48, month: 12, quarter: 4, year: 1 };
const REALM_NAMES = ['凡人', '炼气', '筑基', '金丹', '元婴', '化神'];
const LAST_REALM = REALM_NAMES.length - 1;
const SPIRIT_PER_BREAKTHROUGH = 30;
const MANUAL_SPIRIT_THRESHOLD = 30;
const REPORTED_REALMS = [1, 2, 3, 4, 5];
const MAX_REACH_EXAMPLES = 5;

function positiveInt(value, fallback, name) {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${name} 必须是正整数`);
  return parsed;
}

const seedStart = positiveInt(process.argv[2], 1, 'seedStart');
const seedCount = positiveInt(process.argv[3], 200, 'seedCount');
const maxCalendarYears = positiveInt(process.argv[4], 200, 'maxCalendarYears');
const seeds = Array.from({ length: seedCount }, (_, index) => seedStart + index);
const scenario = getBuiltinScenario('cultivation');
if (!scenario) throw new Error('缺少 cultivation 世界');
const driver = new LocalDriver();

const round = (value, digits = 2) => value === null ? null : Number(value.toFixed(digits));
const mean = (values) => values.length ? round(values.reduce((sum, value) => sum + value, 0) / values.length) : null;
const min = (values) => values.length ? Math.min(...values) : null;
const max = (values) => values.length ? Math.max(...values) : null;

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

function recordFirstReach(first, previousRealm, state, turns) {
  const realm = state.characters[state.playerId].realmIndex;
  for (let next = previousRealm + 1; next <= realm; next++) {
    if (first[next]) continue;
    first[next] = { ...snapshotDate(state), turns };
  }
}

function emptyFirstReach(state) {
  const first = Array.from({ length: REALM_NAMES.length }, () => null);
  first[0] = { ...snapshotDate(state), turns: 0 };
  return first;
}

function endingKind(state) {
  if (state.status === 'playing') return 'turnCap';
  const title = state.ending?.match(/^【([^】]+)】/)?.[1] ?? '';
  if (title === '飞升') return 'ascended';
  if (title === '寿终') return 'lifespan';
  if (title === '陨落') return 'death';
  return 'hidden';
}

function endingTitle(state) {
  return state.ending?.match(/^【([^】]+)】/)?.[1] ?? (state.status === 'playing' ? '回合上限中止' : '未知结局');
}

function runBase(unit, seed) {
  const state = createGame(scenario, 'local', seed);
  state.timeUnit = unit;
  return state;
}

function finishRun(unit, mode, seed, state, first, result) {
  const finalSpirit = state.characters[state.playerId].stats.spirit;
  if (result.initialSpirit + result.eventIn - result.eventOut - result.breakthroughCost !== finalSpirit) {
    throw new Error(`灵力收支不勾稽：${unit}/${mode}/seed=${seed}`);
  }
  return {
    unit,
    mode,
    seed,
    firstReach: first,
    attempts: result.attempts,
    failures: result.failures,
    attemptsByFromRealm: result.attemptsByFromRealm,
    failuresByFromRealm: result.failuresByFromRealm,
    spirit: {
      initial: result.initialSpirit,
      eventIn: result.eventIn,
      eventOut: result.eventOut,
      breakthroughCost: result.breakthroughCost,
      final: finalSpirit,
    },
    termination: {
      kind: endingKind(state),
      title: endingTitle(state),
      turns: result.turns,
      age: state.characters[state.playerId].age,
      realm: state.characters[state.playerId].realmIndex,
      elapsedMonths: round(elapsedMonths(state)),
    },
  };
}

async function playManual(unit, seed) {
  let state = runBase(unit, seed);
  const first = emptyFirstReach(state);
  const attemptsByFromRealm = Array(LAST_REALM).fill(0);
  const failuresByFromRealm = Array(LAST_REALM).fill(0);
  const initialSpirit = state.characters[state.playerId].stats.spirit;
  let attempts = 0;
  let failures = 0;
  let eventIn = 0;
  let eventOut = 0;
  let breakthroughCost = 0;
  let turns = 0;
  const maxTurns = maxCalendarYears * TURNS_PER_YEAR[unit];

  while (state.status === 'playing' && turns < maxTurns) {
    // 真实手动流程先呈现本回合事件，玩家查看后可在抉择前连续点击突破。
    const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
    state = { ...state, pending: presentation, rngState: nextRngState };

    // 尽早手动突破：不消耗时间，所以每个决策前都连续尝试到灵力不足。
    while (state.status === 'playing') {
      const player = state.characters[state.playerId];
      if (player.stats.spirit < MANUAL_SPIRIT_THRESHOLD || player.realmIndex >= LAST_REALM) break;
      const fromRealm = player.realmIndex;
      const beforeSpirit = player.stats.spirit;
      const attempt = attemptBreakthrough(state, scenario);
      if (attempt.state === state) break;
      attempts += 1;
      attemptsByFromRealm[fromRealm] += 1;
      if (!attempt.success) {
        failures += 1;
        failuresByFromRealm[fromRealm] += 1;
      }
      state = attempt.state;
      breakthroughCost += beforeSpirit - state.characters[state.playerId].stats.spirit;
      recordFirstReach(first, fromRealm, state, turns);
    }
    if (state.status !== 'playing') break;

    const before = state.characters[state.playerId];
    const beforeSpirit = before.stats.spirit;
    const fromRealm = before.realmIndex;
    const choice = state.pending.choices[0];
    state = applyChoice(state, choice, state.rngState, scenario);
    turns += 1;
    const afterSpirit = state.characters[state.playerId].stats.spirit;
    const net = afterSpirit - beforeSpirit;
    if (net > 0) eventIn += net;
    else if (net < 0) eventOut -= net;
    recordFirstReach(first, fromRealm, state, turns);
  }
  if (breakthroughCost !== attempts * SPIRIT_PER_BREAKTHROUGH) {
    throw new Error(`手动突破消耗异常：${unit}/seed=${seed}`);
  }

  return finishRun(unit, 'manual', seed, state, first, {
    attempts,
    failures,
    attemptsByFromRealm,
    failuresByFromRealm,
    initialSpirit,
    eventIn,
    eventOut,
    breakthroughCost,
    turns,
  });
}

async function playAuto(unit, seed) {
  let state = runBase(unit, seed);
  state.autoPlay = true;
  const first = emptyFirstReach(state);
  const attemptsByFromRealm = Array(LAST_REALM).fill(0);
  const failuresByFromRealm = Array(LAST_REALM).fill(0);
  const initialSpirit = state.characters[state.playerId].stats.spirit;
  let attempts = 0;
  let failures = 0;
  let eventIn = 0;
  let eventOut = 0;
  let breakthroughCost = 0;
  let turns = 0;
  const maxTurns = maxCalendarYears * TURNS_PER_YEAR[unit];

  while (state.status === 'playing' && turns < maxTurns) {
    const before = state.characters[state.playerId];
    const beforeSpirit = before.stats.spirit;
    const fromRealm = before.realmIndex;
    const { result, nextRngState } = await driver.presentAutoTurn(state, scenario);
    state = applyAutoTurn(state, result, nextRngState, scenario);
    turns += 1;

    // 看海自动突破发生在跨年结算内，只能在时间线结果里识别；每次固定消耗 30 灵力。
    const outcome = state.timeline.at(-1)?.outcome ?? '';
    const success = /突破成功/.test(outcome);
    const failure = /突破失败/.test(outcome);
    const autoAttempt = success || failure;
    if (autoAttempt) {
      attempts += 1;
      attemptsByFromRealm[fromRealm] += 1;
      if (failure) {
        failures += 1;
        failuresByFromRealm[fromRealm] += 1;
      }
      breakthroughCost += SPIRIT_PER_BREAKTHROUGH;
    }

    const afterSpirit = state.characters[state.playerId].stats.spirit;
    // 自动突破与事件结算在同一回合内，扣掉已识别的 30 点突破消耗后才是事件/年度演化的净变化。
    const net = afterSpirit - beforeSpirit + (autoAttempt ? SPIRIT_PER_BREAKTHROUGH : 0);
    if (net > 0) eventIn += net;
    else if (net < 0) eventOut -= net;
    recordFirstReach(first, fromRealm, state, turns);
  }

  return finishRun(unit, 'auto', seed, state, first, {
    attempts,
    failures,
    attemptsByFromRealm,
    failuresByFromRealm,
    initialSpirit,
    eventIn,
    eventOut,
    breakthroughCost,
    turns,
  });
}

function summarize(values) {
  return { min: min(values), mean: mean(values), max: max(values) };
}

function aggregate(unit, mode, runs) {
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

  const termination = { ascended: 0, lifespan: 0, death: 0, hidden: 0, turnCap: 0 };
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

  const spirit = {
    initial: runs.reduce((sum, run) => sum + run.spirit.initial, 0),
    eventIn: runs.reduce((sum, run) => sum + run.spirit.eventIn, 0),
    eventOut: runs.reduce((sum, run) => sum + run.spirit.eventOut, 0),
    breakthroughCost: runs.reduce((sum, run) => sum + run.spirit.breakthroughCost, 0),
    final: runs.reduce((sum, run) => sum + run.spirit.final, 0),
  };
  spirit.reconciles = spirit.initial + spirit.eventIn - spirit.eventOut - spirit.breakthroughCost === spirit.final;
  spirit.perRun = {
    initial: round(spirit.initial / runs.length),
    eventIn: round(spirit.eventIn / runs.length),
    eventOut: round(spirit.eventOut / runs.length),
    breakthroughCost: round(spirit.breakthroughCost / runs.length),
    final: round(spirit.final / runs.length),
  };

  const age16 = runs
    .filter((run) => run.firstReach[LAST_REALM]?.age === 16)
    .sort((left, right) => left.firstReach[LAST_REALM].turns - right.firstReach[LAST_REALM].turns || left.seed - right.seed);
  const huashen = runs.filter((run) => run.firstReach[LAST_REALM]);

  return {
    unit,
    mode,
    seeds: { start: seeds[0], end: seeds[seeds.length - 1] },
    runs: runs.length,
    termination,
    endingTitles,
    final: {
      age: summarize(runs.map((run) => run.termination.age)),
      turns: summarize(runs.map((run) => run.termination.turns)),
      elapsedMonths: summarize(runs.map((run) => run.termination.elapsedMonths)),
    },
    reach,
    attempts: {
      total: totalAttempts,
      failed: totalFailures,
      succeeded: totalAttempts - totalFailures,
      failureRate: totalAttempts ? round(totalFailures / totalAttempts, 4) : null,
      perRun: round(totalAttempts / runs.length),
      failedPerRun: round(totalFailures / runs.length),
      byFromRealm,
    },
    spirit,
    earlyHuashen: {
      age16Count: age16.length,
      youngestReachedAge: min(huashen.map((run) => run.firstReach[LAST_REALM].age)),
      age16Examples: age16.slice(0, MAX_REACH_EXAMPLES).map((run) => ({
        seed: run.seed,
        age: run.firstReach[LAST_REALM].age,
        turns: run.firstReach[LAST_REALM].turns,
        elapsedMonths: run.firstReach[LAST_REALM].elapsedMonths,
        date: run.firstReach[LAST_REALM].date,
        attempts: run.attempts,
        failures: run.failures,
      })),
    },
  };
}

const results = [];
for (const unit of UNIT_ORDER) {
  for (const mode of MODE_ORDER) {
    const runs = [];
    for (const seed of seeds) {
      runs.push(mode === 'manual' ? await playManual(unit, seed) : await playAuto(unit, seed));
    }
    results.push(aggregate(unit, mode, runs));
  }
}

const output = {
  methodology: {
    baselineCommit: BASELINE_COMMIT,
    world: 'cultivation',
    mode: 'local',
    seedStart,
    seedCount,
    timeUnits: UNIT_ORDER,
    turnsPerYear: TURNS_PER_YEAR,
    maxCalendarYears,
    maxTurnsByUnit: Object.fromEntries(UNIT_ORDER.map((unit) => [unit, maxCalendarYears * TURNS_PER_YEAR[unit]])),
    noEquipmentOrMeta: true,
    noFreeActions: true,
    manualStrategy: '每个决策点先连续手动突破，直到灵力<30或已化神；事件固定选择首项',
    autoStrategy: '引擎本地看海（presentAutoTurn/applyAutoTurn）；跨年自动突破阈值灵力>=45、气血>15；不做手动突破',
    breakthroughChance: 'min(0.95, 0.35 + 0.004*悟性 + 0.003*心性)',
    breakthroughCost: SPIRIT_PER_BREAKTHROUGH,
    reachDefinition: '任一时刻 realmIndex>=该境界即算到达；年龄/历法月/回合数取首次到达时的值',
    realmIndexes: REALM_NAMES.map((name, index) => `${index}=${name}`),
    spiritAccounting: '按相邻状态实际差值统计；突破每次实际消耗 30；看海自动突破从结果文本识别并从事件回合净变化中扣除；事件回合含年度同伴演化与隐藏分支',
    stopRule: '引擎 status=ended 即停止；否则在 maxCalendarYears*每年回合数 处中止并记入 turnCap',
  },
  results,
};

console.log(JSON.stringify(output, null, 2));
