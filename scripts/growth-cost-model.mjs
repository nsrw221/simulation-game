#!/usr/bin/env node
/**
 * 修仙前两境成长成本模型（只读、离线、可复现）。
 *
 * 范围：凡人 → 炼气 → 筑基。只核算“持续专修 → 修为达标 →
 * 闭关突破 → 失败调养”这一条成本路径，不抽普通事件/选项，不改运行时规则。
 * 参数取自 docs/CULTIVATION_REVIEW.md 的首轮候选参数中前两境：
 *   炼气：修为 12、灵力 15、闭关 1 周、基础把握 85%、失败调息 1 周
 *   筑基：修为 48、灵力 22、闭关 4 周、基础把握 78%、失败养脉 4 周（用药 2 周未建模）
 *
 * 运行前先构建 dist（npm test 或 npm run build）：
 *   node scripts/growth-cost-model.mjs [seedStart=1] [seedCount=200] [maxCalendarYears=200]
 *
 * 输出确定性 JSON；相同参数、相同 Node 环境应逐字节一致。
 */
import { nextRandom } from '../dist/core/rng.js';
import { getBuiltinScenario } from '../dist/scenarios/registry.js';

const MODEL_VERSION = 'growth-cost-model-v1';
const BASE_COMMIT = 'ba45cffdc82db1fd3c57d01f076af96a0b963d5a';
const PRODUCT_VERSION = '0.7.0';
const WORLD_ID = 'cultivation';
const UNITS = ['week', 'month', 'quarter', 'year'];
const MODES = ['manual', 'auto'];
const WEEKS_PER_YEAR = 48;
const WEEKS_PER_MONTH = 4;

const TARGETS = [
  {
    fromRealm: 0,
    targetRealm: 1,
    fromName: '凡人',
    targetName: '炼气',
    cultivation: 12,
    cultivationQuarterUnits: 48,
    spiritCost: 15,
    retreatWeeks: 1,
    baseChance: 0.85,
    preparation: '完成一次吐纳',
    failure: '气息紊乱',
    recoveryWeeks: 1,
    medicineRecoveryWeeks: null,
  },
  {
    fromRealm: 1,
    targetRealm: 2,
    fromName: '炼气',
    targetName: '筑基',
    cultivation: 48,
    cultivationQuarterUnits: 192,
    spiritCost: 22,
    retreatWeeks: 4,
    baseChance: 0.78,
    preparation: '稳脉一次（可自修或请教）',
    failure: '经脉损伤',
    recoveryWeeks: 4,
    medicineRecoveryWeeks: 2,
  },
];

const MODEL = {
  spiritCap: 100,
  breathEveryWeeks: 4,
  breathAmount: 8,
  normalCultivationQuarterUnitsPerWeek: 4,
  successHealthGain: 20,
  successLifespanGain: 30,
  healthCap: 100,
  minHealthForBreakthrough: 25,
  preparationExtraWeeks: 0,
  trainingQuality: '全部按正常专修 +1/周（4 个 1/4 单位/周）；部分、失手和四段判定的分布待制造人确认',
  optionalParametersNotModeled: {
    consolidation: { weeks: 4, chanceBonus: 0.08 },
    medicine: { targetRealm: 2, recoveryWeeks: 2 },
    legacyFailurePenalties: { health: -15, mindset: -5 },
  },
};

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
const maxWeeks = maxCalendarYears * WEEKS_PER_YEAR;

const scenario = getBuiltinScenario(WORLD_ID);
if (!scenario) throw new Error(`缺少内置世界：${WORLD_ID}`);

const initial = scenario.createInitialState('local', seedStart);
const initialPlayer = initial.characters[initial.playerId];
const INITIAL = {
  age: initialPlayer.age,
  lifespan: initialPlayer.lifespan,
  health: initialPlayer.stats.health,
  spirit: initialPlayer.stats.spirit,
  comprehension: initialPlayer.stats.comprehension,
  mindset: initialPlayer.stats.mindset,
};
if (initial.rngState !== seedStart) {
  throw new Error(`修仙初始随机状态应与种子一致：seed=${seedStart}, rng=${initial.rngState}`);
}

const round = (value, digits = 2) => value === null || value === undefined
  ? null
  : Number(value.toFixed(digits));
const sum = (values) => values.reduce((total, value) => total + value, 0);
const mean = (values) => values.length ? values.reduce((total, value) => total + value, 0) / values.length : null;

function nearestRank(sorted, percentile) {
  if (!sorted.length) return null;
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(percentile * sorted.length) - 1));
  return sorted[index];
}

function summarize(values, digits = 2) {
  if (!values.length) {
    return { count: 0, min: null, p10: null, p50: null, p90: null, mean: null, max: null };
  }
  const sorted = [...values].sort((left, right) => left - right);
  return {
    count: sorted.length,
    min: round(sorted[0], digits),
    p10: round(nearestRank(sorted, 0.10), digits),
    p50: round(nearestRank(sorted, 0.50), digits),
    p90: round(nearestRank(sorted, 0.90), digits),
    mean: round(mean(sorted), digits),
    max: round(sorted.at(-1), digits),
  };
}

function ageFromElapsed(initialAge, elapsedWeeks) {
  return initialAge + Math.floor(elapsedWeeks / WEEKS_PER_YEAR);
}

function simulateRun(seed) {
  const state = scenario.createInitialState('local', seed);
  const player = state.characters[state.playerId];
  const initialAge = player.age;
  const initialSpirit = player.stats.spirit;
  const initialHealth = player.stats.health;
  const initialLifespan = player.lifespan;

  let rngState = state.rngState;
  let spirit = initialSpirit;
  let health = initialHealth;
  let lifespan = initialLifespan;
  let elapsedWeeks = 0;
  let breathRemainder = 0;
  let incomeRequested = 0;
  let incomeActual = 0;
  let incomeOverflow = 0;
  let spiritSpent = 0;

  let currentTarget = 0;
  let cultivationQuarterUnits = 0;
  let recoveryRemaining = 0;
  let targetStartedAtWeeks = 0;
  let termination = null;

  const arrivals = Array.from({ length: TARGETS.length }, () => null);
  const targetStats = TARGETS.map((target) => ({
    targetRealm: target.targetRealm,
    targetName: target.targetName,
    attempts: 0,
    failures: 0,
    trainingWeeks: 0,
    retreatWeeks: 0,
    recoveryWeeks: 0,
    spiritWaitWeeks: 0,
    preparationCompleted: false,
    success: false,
    spiritCost: 0,
  }));

  let totalAttempts = 0;
  let totalFailures = 0;
  let totalTrainingWeeks = 0;
  let totalRetreatWeeks = 0;
  let totalRecoveryWeeks = 0;
  let totalSpiritWaitWeeks = 0;

  const ageNow = () => ageFromElapsed(initialAge, elapsedWeeks);

  // 预扣资源、推进日历、存活后判定的顺序由说明文字决定；这里逐周处理。
  const advanceOneWeek = () => {
    elapsedWeeks += 1;
    breathRemainder += 1;
    if (breathRemainder === MODEL.breathEveryWeeks) {
      breathRemainder = 0;
      incomeRequested += MODEL.breathAmount;
      const actual = Math.min(MODEL.breathAmount, Math.max(0, MODEL.spiritCap - spirit));
      spirit += actual;
      incomeActual += actual;
      incomeOverflow += MODEL.breathAmount - actual;
    }
    if (health <= 0) {
      termination = 'death';
      return false;
    }
    if (ageNow() >= lifespan) {
      termination = 'lifespan';
      return false;
    }
    return true;
  };

  while (currentTarget < TARGETS.length && termination === null) {
    if (elapsedWeeks >= maxWeeks) {
      termination = 'truncated';
      break;
    }

    const target = TARGETS[currentTarget];
    const stats = targetStats[currentTarget];

    if (recoveryRemaining > 0) {
      stats.recoveryWeeks += 1;
      totalRecoveryWeeks += 1;
      recoveryRemaining -= 1;
      if (!advanceOneWeek()) break;
      continue;
    }

    if (cultivationQuarterUnits < target.cultivationQuarterUnits) {
      const gain = Math.min(
        MODEL.normalCultivationQuarterUnitsPerWeek,
        target.cultivationQuarterUnits - cultivationQuarterUnits,
      );
      cultivationQuarterUnits += gain;
      stats.trainingWeeks += 1;
      totalTrainingWeeks += 1;
      // 首次准备可以与修为积累同算时间；本模型把它放在首周专修内完成，不另加周数。
      stats.preparationCompleted = true;
      if (!advanceOneWeek()) break;
      continue;
    }

    if (!stats.preparationCompleted) {
      throw new Error(`修为达标但准备未完成：seed=${seed}, target=${target.targetName}`);
    }

    if (spirit < target.spiritCost) {
      stats.spiritWaitWeeks += 1;
      totalSpiritWaitWeeks += 1;
      if (!advanceOneWeek()) break;
      continue;
    }

    if (health < MODEL.minHealthForBreakthrough) {
      throw new Error(`气血不足却触发突破：seed=${seed}, target=${target.targetName}`);
    }

    spirit -= target.spiritCost;
    spiritSpent += target.spiritCost;
    stats.spiritCost += target.spiritCost;

    // 闭关周属于每次尝试的时间成本；结束闭关后先检查寿元/气血，再进行突破掷骰。
    for (let week = 0; week < target.retreatWeeks; week++) {
      stats.retreatWeeks += 1;
      totalRetreatWeeks += 1;
      if (!advanceOneWeek()) break;
    }
    if (termination !== null) break;

    const roll = nextRandom(rngState);
    rngState = roll.nextState;
    stats.attempts += 1;
    totalAttempts += 1;

    if (roll.value < target.baseChance) {
      health = Math.min(MODEL.healthCap, health + MODEL.successHealthGain);
      lifespan += MODEL.successLifespanGain;

      const arrival = {
        targetRealm: target.targetRealm,
        targetName: target.targetName,
        age: ageNow(),
        ageExact: round(initialAge + elapsedWeeks / WEEKS_PER_YEAR, 3),
        elapsedWeeks,
        elapsedMonths: round(elapsedWeeks / WEEKS_PER_MONTH, 2),
        stageWeeks: elapsedWeeks - targetStartedAtWeeks,
        spiritAfter: spirit,
        healthAfter: health,
        lifespanAfter: lifespan,
      };
      arrivals[currentTarget] = arrival;
      stats.success = true;

      const timeAccountedFor = stats.trainingWeeks + stats.retreatWeeks
        + stats.recoveryWeeks + stats.spiritWaitWeeks;
      if (timeAccountedFor !== arrival.stageWeeks) {
        throw new Error(`目标耗时未勾稽：seed=${seed}, target=${target.targetName}`);
      }

      currentTarget += 1;
      cultivationQuarterUnits = 0;
      recoveryRemaining = 0;
      targetStartedAtWeeks = elapsedWeeks;
    } else {
      stats.failures += 1;
      totalFailures += 1;
      recoveryRemaining = target.recoveryWeeks;
    }
  }

  if (currentTarget < TARGETS.length && termination === null) {
    termination = 'truncated';
  }

  if (initialSpirit + incomeActual - spiritSpent !== spirit) {
    throw new Error(`灵力收支未勾稽：seed=${seed}`);
  }
  if (incomeActual + incomeOverflow !== incomeRequested) {
    throw new Error(`吐纳请求值未勾稽：seed=${seed}`);
  }

  return {
    seed,
    arrivals,
    targets: targetStats,
    attempts: totalAttempts,
    failures: totalFailures,
    trainingWeeks: totalTrainingWeeks,
    retreatWeeks: totalRetreatWeeks,
    recoveryWeeks: totalRecoveryWeeks,
    spiritWaitWeeks: totalSpiritWaitWeeks,
    spirit: {
      initial: initialSpirit,
      incomeRequested,
      incomeActual,
      incomeOverflow,
      breakthroughCost: spiritSpent,
      final: spirit,
    },
    final: {
      elapsedWeeks,
      age: ageNow(),
      spirit,
      health,
      lifespan,
      completedTargets: currentTarget,
      termination,
    },
  };
}

function outcomeSummary(runs, targetIndex) {
  const notReached = runs.filter((run) => !run.arrivals[targetIndex]);
  const causes = { lifespan: 0, death: 0, truncated: 0 };
  for (const run of notReached) {
    if (run.final.termination && Object.hasOwn(causes, run.final.termination)) {
      causes[run.final.termination] += 1;
    } else {
      throw new Error(`未到达但缺少可识别的终局原因：seed=${run.seed}`);
    }
  }
  return {
    reached: runs.length - notReached.length,
    notReached: notReached.length,
    notReachedByCause: causes,
  };
}

function summarizeGroup(unit, mode, runs) {
  const targets = TARGETS.map((target, index) => {
    const arrived = runs.map((run) => run.arrivals[index]).filter(Boolean);
    const stats = runs.map((run) => run.targets[index]);
    const attempts = sum(stats.map((entry) => entry.attempts));
    const failures = sum(stats.map((entry) => entry.failures));
    const recoveryWeeks = sum(stats.map((entry) => entry.recoveryWeeks));
    const retreatWeeks = sum(stats.map((entry) => entry.retreatWeeks));
    const trainingWeeks = sum(stats.map((entry) => entry.trainingWeeks));
    const spiritWaitWeeks = sum(stats.map((entry) => entry.spiritWaitWeeks));
    const preparationCompleted = stats.filter((entry) => entry.preparationCompleted).length;
    const spiritCost = sum(stats.map((entry) => entry.spiritCost));

    return {
      fromRealm: target.fromRealm,
      fromName: target.fromName,
      targetRealm: target.targetRealm,
      targetName: target.targetName,
      outcomes: outcomeSummary(runs, index),
      arrival: {
        age: summarize(arrived.map((arrival) => arrival.age)),
        ageExact: summarize(arrived.map((arrival) => arrival.ageExact), 3),
        elapsedWeeks: summarize(arrived.map((arrival) => arrival.elapsedWeeks)),
        elapsedMonths: summarize(arrived.map((arrival) => arrival.elapsedMonths)),
        stageWeeks: summarize(arrived.map((arrival) => arrival.stageWeeks)),
      },
      attempts: {
        total: attempts,
        failed: failures,
        succeeded: attempts - failures,
        failureRate: attempts ? round(failures / attempts, 4) : null,
        perRun: round(attempts / runs.length, 2),
      },
      time: {
        trainingWeeks,
        retreatWeeks,
        recoveryWeeks,
        spiritWaitWeeks,
        preparationExtraWeeks: 0,
        preparationCompletedRuns: preparationCompleted,
      },
      recovery: {
        failureCount: failures,
        recoveryWeeks,
        meanWeeksPerRun: round(recoveryWeeks / runs.length, 2),
        meanWeeksPerFailure: failures ? round(recoveryWeeks / failures, 2) : null,
      },
      spirit: {
        spiritCost,
        meanSpiritCostPerRun: round(spiritCost / runs.length, 2),
      },
    };
  });

  const spirit = {
    initial: sum(runs.map((run) => run.spirit.initial)),
    incomeRequested: sum(runs.map((run) => run.spirit.incomeRequested)),
    incomeActual: sum(runs.map((run) => run.spirit.incomeActual)),
    overflow: sum(runs.map((run) => run.spirit.incomeOverflow)),
    breakthroughCost: sum(runs.map((run) => run.spirit.breakthroughCost)),
    final: sum(runs.map((run) => run.spirit.final)),
  };
  spirit.reconciles = spirit.initial + spirit.incomeActual - spirit.breakthroughCost === spirit.final;
  spirit.perRun = {
    initial: round(spirit.initial / runs.length, 2),
    incomeRequested: round(spirit.incomeRequested / runs.length, 2),
    incomeActual: round(spirit.incomeActual / runs.length, 2),
    overflow: round(spirit.overflow / runs.length, 2),
    breakthroughCost: round(spirit.breakthroughCost / runs.length, 2),
    final: round(spirit.final / runs.length, 2),
  };

  const attempts = sum(runs.map((run) => run.attempts));
  const failures = sum(runs.map((run) => run.failures));
  const recoveryWeeks = sum(runs.map((run) => run.recoveryWeeks));

  return {
    unit,
    mode,
    runs: runs.length,
    seedRange: { start: seeds[0], end: seeds.at(-1) },
    targets,
    attempts: {
      total: attempts,
      failed: failures,
      succeeded: attempts - failures,
      failureRate: attempts ? round(failures / attempts, 4) : null,
      perRun: round(attempts / runs.length, 2),
      failedPerRun: round(failures / runs.length, 2),
    },
    spirit,
    recovery: {
      totalWeeks: recoveryWeeks,
      meanWeeksPerRun: round(recoveryWeeks / runs.length, 2),
      meanWeeksPerFailure: failures ? round(recoveryWeeks / failures, 2) : null,
    },
    time: {
      trainingWeeks: sum(runs.map((run) => run.trainingWeeks)),
      retreatWeeks: sum(runs.map((run) => run.retreatWeeks)),
      recoveryWeeks,
      spiritWaitWeeks: sum(runs.map((run) => run.spiritWaitWeeks)),
    },
    completion: {
      reachedBothTargets: runs.filter((run) => run.arrivals.at(-1)).length,
      notReached: runs.filter((run) => !run.arrivals.at(-1)).length,
      finalTargetReached: runs.filter((run) => run.arrivals.at(-1)).length,
    },
  };
}

const expectedTargets = [];
let expectedCumulativeWeeks = 0;
for (const target of TARGETS) {
  const successChance = target.baseChance;
  const expectedAttempts = 1 / successChance;
  const expectedFailures = (1 - successChance) / successChance;
  const expectedTrainingWeeks = target.cultivationQuarterUnits / MODEL.normalCultivationQuarterUnitsPerWeek;
  const expectedRetreatWeeks = expectedAttempts * target.retreatWeeks;
  const expectedRecoveryWeeks = expectedFailures * target.recoveryWeeks;
  const expectedWeeks = expectedTrainingWeeks + expectedRetreatWeeks + expectedRecoveryWeeks;
  expectedCumulativeWeeks += expectedWeeks;
  expectedTargets.push({
    targetRealm: target.targetRealm,
    targetName: target.targetName,
    baseChance: successChance,
    expectedFailureRatePerAttempt: round(1 - successChance, 4),
    expectedAttempts: round(expectedAttempts, 3),
    expectedFailures: round(expectedFailures, 3),
    expectedTrainingWeeks: round(expectedTrainingWeeks, 2),
    expectedRetreatWeeks: round(expectedRetreatWeeks, 2),
    expectedRecoveryWeeks: round(expectedRecoveryWeeks, 2),
    expectedWeeks: round(expectedWeeks, 2),
    expectedCumulativeWeeks: round(expectedCumulativeWeeks, 2),
    expectedAgeExact: round(INITIAL.age + expectedCumulativeWeeks / WEEKS_PER_YEAR, 3),
    expectedSpiritCost: round(target.spiritCost / successChance, 2),
  });
}

const results = [];
for (const unit of UNITS) {
  for (const mode of MODES) {
    const runs = seeds.map((seed) => simulateRun(seed));
    results.push(summarizeGroup(unit, mode, runs));
  }
}

const unitMedians = {};
for (const target of TARGETS) {
  const medians = results
    .filter((result) => result.mode === 'manual')
    .map((result) => result.targets[target.targetRealm - 1].arrival.elapsedWeeks.p50)
    .filter((value) => value !== null);
  unitMedians[target.targetName] = medians;
}
const unitSpreads = Object.values(unitMedians).map((values) => {
  if (!values.length) return null;
  const smallest = Math.min(...values);
  if (smallest === 0) return null;
  return ((Math.max(...values) - smallest) / smallest) * 100;
});
const unitMedianSpreadPct = unitSpreads.includes(null) ? null : Math.max(...unitSpreads, 0);

const manualSignature = JSON.stringify(results
  .filter((result) => result.mode === 'manual')
  .map((result) => ({ ...result, unit: undefined, mode: undefined })));
const autoSignature = JSON.stringify(results
  .filter((result) => result.mode === 'auto')
  .map((result) => ({ ...result, unit: undefined, mode: undefined })));

const output = {
  methodology: {
    modelVersion: MODEL_VERSION,
    baseCommit: BASE_COMMIT,
    productVersion: PRODUCT_VERSION,
    world: WORLD_ID,
    seedStart,
    seedCount,
    timeUnits: UNITS,
    modeLabels: MODES,
    groupCount: UNITS.length * MODES.length,
    totalRuns: UNITS.length * MODES.length * seedCount,
    maxCalendarYears,
    scope: '前两境成本循环：凡人→炼气→筑基',
    designReference: 'docs/CULTIVATION_REVIEW.md §3 首轮候选参数、§4 改前改后对照与验收口径',
    baselineReference: {
      script: 'scripts/growth-baseline.mjs',
      docs: 'docs/GROWTH_BASELINE.md',
      groups: '四时间单位 × 手动/看海两策略 × 200 种子 = 1600 局',
      defaultArgs: 'node scripts/growth-baseline.mjs 1 200 200',
      defaultOutputSha256: '5c32bf57ff59a4bba94cbb6363d36a34d3d630f84fd39a5fa9c6d7df2f7b1191',
    },
    modeHandling: 'manual/auto 只是为了对齐旧基线的分组；本成本模型不抽事件、不模拟选择差异，两模式使用同一固定专修策略，因此数值相同。',
    timeUnitHandling: '四档时间单位共用同一套按周计的成本循环；持续专修可按周推进，普通行动的单位时长和事件收益未进入本模型，因此四档结果相同。',
    strategy: '固定策略：先在当前目标上持续专修至修为达标；准备视为可同周完成；修为、灵力、准备满足后立即闭关突破；失败后完成对应恢复周数再重试；灵力不足时等待吐纳回灵。',
    rng: '每个种子从 cultivation.createInitialState 的 rngState 开始；只在每次突破尝试时调用 nextRandom 一次。',
    accounting: '灵力只计初始、每满 4 周请求 8 点吐纳（封顶 100，超出记溢出）、突破灵力支出；修为单位以 1/4 修为计；成功保留 +20 气血、+30 寿元。',
    normalActionsIncluded: false,
    eventsIncluded: false,
    manualAutoPoliciesDiffer: false,
    assumptions: [
      '所有专修段均按正常专修计：每周 4 个 1/4 修为单位（等效 +1/周）；部分、失手及四段判定概率未定，未建模。',
      '准备不另计时，视为与修为积累同周完成；代价与替代路径未建模。',
      '失败只付灵力、闭关周和恢复周，保留修为；不额外扣气血/心性，不引入旧版属性惩罚。',
      '不使用巩固（4 周 +8 个百分点）、药物（筑基恢复可由 4 周缩至 2 周）或任何外援/资源。',
      '不抽普通事件、事件选项、年度演化、看海选择和自由行动；因此死亡/寿终/截断只可能由本模型自带的时间/属性条件触发，默认不会发生。',
      '等待吐纳期间只让时间前进并按每 4 周结算吐纳，不增加修为；该处理用于避免失败后灵力不足造成永久卡死。',
    ],
    notModeled: [
      '普通行动/看海/事件与选项、真实 API、装备/天赋/局外 meta。',
      '训练质量判定（正常/部分/失手的四段抽取）、巩固、用药、外援。',
      '第三境及以后境界、旧版失败的气血/心性扣减、隐藏结局和死亡分支。',
    ],
  },
  parameters: {
    initial: INITIAL,
    global: {
      spiritCap: MODEL.spiritCap,
      breathEveryWeeks: MODEL.breathEveryWeeks,
      breathAmount: MODEL.breathAmount,
      normalCultivationQuarterUnitsPerWeek: MODEL.normalCultivationQuarterUnitsPerWeek,
      successHealthGain: MODEL.successHealthGain,
      successLifespanGain: MODEL.successLifespanGain,
      healthCap: MODEL.healthCap,
      minHealthForBreakthrough: MODEL.minHealthForBreakthrough,
      preparationExtraWeeks: MODEL.preparationExtraWeeks,
      trainingQuality: MODEL.trainingQuality,
      optionalParametersNotModeled: MODEL.optionalParametersNotModeled,
      weeksPerYear: WEEKS_PER_YEAR,
      weeksPerMonth: WEEKS_PER_MONTH,
    },
    targets: TARGETS.map((target) => ({
      fromRealm: target.fromRealm,
      fromName: target.fromName,
      targetRealm: target.targetRealm,
      targetName: target.targetName,
      cultivation: target.cultivation,
      cultivationQuarterUnits: target.cultivationQuarterUnits,
      spiritCost: target.spiritCost,
      retreatWeeks: target.retreatWeeks,
      baseChance: target.baseChance,
      preparation: target.preparation,
      failure: target.failure,
      recoveryWeeks: target.recoveryWeeks,
      medicineRecoveryWeeks: target.medicineRecoveryWeeks,
    })),
  },
  expected: {
    formula: '以固定基础成功率和正常专修估算期望；未计灵力不足等待、训练质量、巩固、用药、事件和溢出。',
    targets: expectedTargets,
  },
  results,
  checks: {
    spiritLedgersReconcile: results.every((result) => result.spirit.reconciles),
    allRunsReachedBothTargets: results.every((result) => result.completion.notReached === 0),
    modeLabelsProduceIdenticalNumbers: manualSignature === autoSignature,
    timeUnitMedianSpreadPct: round(unitMedianSpreadPct, 2),
    timeUnitMedianSpreadUnder25Pct: unitMedianSpreadPct === null ? null : unitMedianSpreadPct <= 25,
    zeroTimeBreakthrough: TARGETS.every((target) => target.retreatWeeks > 0),
  },
};

console.log(JSON.stringify(output, null, 2));
