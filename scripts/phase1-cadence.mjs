#!/usr/bin/env node
/**
 * Phase 1 M2.4 迭代 B 只读节律测量。
 *
 * 仅复用既有两条路径，不复制或修改它们的决策逻辑：
 * - random-seas：phase1-strategies.mjs 的正式随机看海路径；
 * - independent-debt-free：phase1-paths.mjs 的独立无债自筹实验路径。
 *
 * 统计看海仍在局、过劳与重复过劳局、强休次数，自筹实际履职次数分布与中位数，
 * 以及完成回合和等级。输出不含时间戳，固定种子可逐字节复现，便于新旧同种对照。
 * 本脚本不替换 phase1-observe/compare/paths 的任何正式或既有诊断结果。
 */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXIT_REASON_KEYS, simulateSeedForCheck } from './phase1-strategies.mjs';
import { simulatePathRun } from './phase1-paths.mjs';

export const BASE_COMMIT = '5bdd4384964a6d0eaecb3b545659e99d96dd8516';
export const CADENCE_POLICY_IDS = ['random-seas', 'independent-debt-free'];
export const CADENCE_SEED_FROM = 1;
export const CADENCE_SEED_TO = 200;
export const CADENCE_MAX_TURNS = 100;
export const MAX_SEED = 0xffffffff;

const ROUTE_KEYS = ['career', 'stable', 'independent'];

const POLICY_META = {
  'random-seas': {
    name: '随机看海（正式）',
    mode: 'auto',
    source: 'scripts/phase1-strategies.mjs#simulateSeedForCheck',
  },
  'independent-debt-free': {
    name: '独立无债自筹（实验）',
    mode: 'manual',
    source: 'scripts/phase1-paths.mjs#simulatePathRun',
  },
};

function round(value, digits) {
  return Number(value.toFixed(digits));
}

function sortedCounts(map) {
  return Object.fromEntries([...map.entries()].sort(([left], [right]) =>
    (left < right ? -1 : left > right ? 1 : 0)));
}

function numberHistogram(values) {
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

/** 只读终局时间线；实际稳健履职以 eventId=life-steady-work 记录。 */
function actualDutyActionsOf(state) {
  const timeline = Array.isArray(state?.timeline) ? state.timeline : [];
  let count = 0;
  for (const entry of timeline) {
    if (entry && entry.eventId === 'life-steady-work') count += 1;
  }
  return count;
}

/**
 * 单局只读收集：直接调用既有路径，不改变其状态、策略或输出。
 * 时间线在推演结束后读取，用于统计实际履职次数。
 */
export async function collectCadenceRun(policyId, seed, maxTurns = CADENCE_MAX_TURNS) {
  const meta = POLICY_META[policyId];
  if (!meta) throw new Error(`未知测量策略 ${policyId}`);
  if (!Number.isSafeInteger(seed) || seed < 0 || seed > MAX_SEED) {
    throw new Error(`seed 必须是 0..${MAX_SEED} 的安全整数`);
  }
  if (!Number.isSafeInteger(maxTurns) || maxTurns < 1) {
    throw new Error('maxTurns 必须是安全正整数');
  }
  const result = policyId === 'random-seas'
    ? await simulateSeedForCheck(policyId, seed, maxTurns, false)
    : await simulatePathRun(policyId, seed, maxTurns);
  const { summary, finalState } = result;
  return {
    policyId,
    seed,
    status: summary.status,
    turns: summary.turns,
    route: summary.route,
    exitReason: summary.exitReason,
    endingRank: summary.endingRank?.rank ?? 'none',
    overworkEntries: summary.rest.overworkEntries,
    forcedRestTurns: summary.rest.forcedRestTurns,
    actualDutyActions: actualDutyActionsOf(finalState),
  };
}

function completionBucket(rows) {
  const turns = rows.map((row) => row.turns);
  const rankCounts = rows.reduce((counts, row) => {
    counts.set(row.endingRank, (counts.get(row.endingRank) ?? 0) + 1);
    return counts;
  }, new Map());
  return {
    runs: rows.length,
    medianTurns: median(turns),
    turnHistogram: numberHistogram(turns),
    endingRankDistribution: sortedCounts(rankCounts),
  };
}

/**
 * 纯聚合：只把已收集的单局行换算成统计结果，不读取种子、时间线或玩法状态。
 * 导出供指标测试用固定行样本单独验证统计逻辑，避免与固定玩法基准混在一起。
 */
export function aggregateCadenceRows(policyId, rows) {
  const meta = POLICY_META[policyId];
  const runs = rows.length;
  const exitReasonCounts = Object.fromEntries(EXIT_REASON_KEYS.map((key) => [key, 0]));
  const routeDistribution = { career: 0, stable: 0, independent: 0, none: 0 };
  for (const row of rows) {
    exitReasonCounts[row.exitReason] += 1;
    if (row.route === 'career-achieved') routeDistribution.career += 1;
    else if (row.route === 'stable-achieved') routeDistribution.stable += 1;
    else if (row.route === 'independent-achieved') routeDistribution.independent += 1;
    else routeDistribution.none += 1;
  }

  const overworkEntries = rows.map((row) => row.overworkEntries);
  const forcedRestTurns = rows.map((row) => row.forcedRestTurns);
  const completed = rows.filter((row) => row.route !== 'none');
  const overallCompletion = completionBucket(completed);
  const completionByRoute = Object.fromEntries(ROUTE_KEYS.map((route) => [
    route,
    completionBucket(completed.filter((row) => row.route === `${route}-achieved`)),
  ]));
  const duties = rows.map((row) => row.actualDutyActions);

  return {
    id: policyId,
    name: meta.name,
    mode: meta.mode,
    source: meta.source,
    runs,
    stillPlayingRuns: rows.filter((row) => row.status === 'playing').length,
    routeDistribution,
    exitReasonCounts,
    overwork: {
      runs: overworkEntries.filter((count) => count > 0).length,
      repeatedRuns: overworkEntries.filter((count) => count > 1).length,
      entries: overworkEntries.reduce((sum, count) => sum + count, 0),
      byRunDistribution: numberHistogram(overworkEntries),
    },
    forcedRest: {
      runs: forcedRestTurns.filter((count) => count > 0).length,
      turns: forcedRestTurns.reduce((sum, count) => sum + count, 0),
      byRunDistribution: numberHistogram(forcedRestTurns),
    },
    completion: {
      runs: overallCompletion.runs,
      medianTurns: overallCompletion.medianTurns,
      turnHistogram: overallCompletion.turnHistogram,
      endingRankDistribution: overallCompletion.endingRankDistribution,
      byRoute: completionByRoute,
    },
    actualDutyActions: {
      runs,
      distribution: numberHistogram(duties),
      median: median(duties),
      minimum: duties.length === 0 ? null : Math.min(...duties),
      maximum: duties.length === 0 ? null : Math.max(...duties),
      total: duties.reduce((sum, count) => sum + count, 0),
    },
  };
}

/**
 * CLI(parseArgs) 与公开 API(buildCadenceOutput) 共用的入参校验。
 * 返回规范化副本，不修改调用方对象；种子只接受 0..0xffffffff 的安全整数，
 * 避免超出精度后 seed<=seedTo 无限循环或越界随机状态。
 */
export function validateCadenceOptions(input = {}) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('选项必须是对象');
  }
  const {
    seedFrom = CADENCE_SEED_FROM,
    seedTo = CADENCE_SEED_TO,
    maxTurns = CADENCE_MAX_TURNS,
    help,
  } = input;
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
    seedFrom,
    seedTo,
    maxTurns,
    ...(help === true ? { help: true } : {}),
  };
}

function parseArgs(argv) {
  const raw = {
    seedFrom: CADENCE_SEED_FROM,
    seedTo: CADENCE_SEED_TO,
    maxTurns: CADENCE_MAX_TURNS,
  };
  for (const arg of argv) {
    if (arg.startsWith('--seeds=')) {
      const match = /^(\d+)-(\d+)$/.exec(arg.slice('--seeds='.length));
      if (!match) throw new Error(`无法解析种子范围: ${arg}`);
      raw.seedFrom = Number(match[1]);
      raw.seedTo = Number(match[2]);
    } else if (arg.startsWith('--max-turns=')) {
      raw.maxTurns = Number(arg.slice('--max-turns='.length));
    } else if (arg === '--help') {
      raw.help = true;
    } else {
      throw new Error(`未知参数: ${arg}`);
    }
  }
  return validateCadenceOptions(raw);
}

function metricDefinitions() {
  return {
    stillPlayingRuns: '达到配置回合上限（默认 100）时 status === "playing" 的局数。',
    overwork: 'runs 为至少进入过劳 1 次的局数；repeatedRuns 为过劳进入次数 >= 2 的局数；entries 为过劳进入总次数；byRunDistribution 为每局过劳进入次数分布。',
    forcedRest: 'runs 为发生过强休的局数；turns 为强休实际发生总次数；byRunDistribution 为每局强休次数分布。',
    completion: 'runs 为达成任一终局路线的局数；medianTurns、turnHistogram、endingRankDistribution 按全部完成局及各路线分列。',
    actualDutyActions: '只读终局时间线，统计 eventId === "life-steady-work" 的实际稳健履职次数；给出每局分布、中位数、最小、最大和合计。',
    paths: 'random-seas 调用 phase1-strategies.mjs#simulateSeedForCheck 的正式路径；independent-debt-free 调用 phase1-paths.mjs#simulatePathRun 的实验路径；不复制或修改决策逻辑。',
  };
}

export async function buildCadenceOutput(options = {}) {
  const { seedFrom, seedTo, maxTurns } = validateCadenceOptions(options);
  const policies = [];
  for (const policyId of CADENCE_POLICY_IDS) {
    const rows = [];
    for (let seed = seedFrom; seed <= seedTo; seed += 1) {
      rows.push(await collectCadenceRun(policyId, seed, maxTurns));
    }
    policies.push(aggregateCadenceRows(policyId, rows));
  }
  return {
    schema: 'phase1-m24-cadence',
    diagnosticOnly: true,
    baseCommit: BASE_COMMIT,
    seeds: { from: seedFrom, to: seedTo, count: seedTo - seedFrom + 1 },
    maxTurns,
    policies,
    metricDefinitions: metricDefinitions(),
    note: '只读节律测量，复用现有正式看海与实验自筹路径；不修改策略、正式脚本或正式结果。',
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write('node scripts/phase1-cadence.mjs [--seeds=1-200] [--max-turns=100]\n');
    return;
  }
  const output = await buildCadenceOutput(options);
  process.stdout.write(`${JSON.stringify(output)}\n`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack ?? error.message : String(error)}\n`);
    process.exitCode = 1;
  });
}
