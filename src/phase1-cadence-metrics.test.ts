import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function runCadence(args: string[], timeout = 30000): string {
  return execFileSync(process.execPath, [resolve(ROOT, 'scripts/phase1-cadence.mjs'), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 16 * 1024 * 1024,
    timeout,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function runCadenceFailure(args: string[]): string {
  try {
    runCadence(args, 5000);
  } catch (error) {
    const failure = error as { code?: string; status?: number; stderr?: string };
    assert.notEqual(failure.code, 'ETIMEDOUT', `invalid input must fail before timeout: ${args.join(' ')}`);
    assert.notEqual(failure.status, 0, `invalid input must exit non-zero: ${args.join(' ')}`);
    return String(failure.stderr ?? '');
  }
  assert.fail(`invalid input must fail: ${args.join(' ')}`);
}

async function module(name: string): Promise<Record<string, any>> {
  return await import(pathToFileURL(resolve(ROOT, 'scripts', `${name}.mjs`)).href);
}

function sumValues(record: Record<string, number>): number {
  return Object.values(record).reduce((sum, value) => sum + value, 0);
}

test('[M2.4-cadence] 看海与自筹小样: 指标、重复过劳、履职分布和完成等级可复现', () => {
  const args = ['--seeds=1-3', '--max-turns=100'];
  const first = runCadence(args);
  const second = runCadence(args);
  assert.equal(first, second, '小样输出必须逐字节可复现');
  const out = JSON.parse(first);
  assert.equal(out.schema, 'phase1-m24-cadence');
  assert.equal(out.diagnosticOnly, true);
  assert.equal(out.baseCommit, '5bdd4384964a6d0eaecb3b545659e99d96dd8516');
  assert.deepEqual(out.seeds, { from: 1, to: 3, count: 3 });
  assert.equal(out.maxTurns, 100);
  assert.deepEqual(out.policies.map((policy: { id: string }) => policy.id),
    ['random-seas', 'independent-debt-free']);
  assert.equal(JSON.stringify(out).includes('timestamp'), false);
  assert.equal(JSON.stringify(out).includes('generatedAt'), false);

  const byId = Object.fromEntries(out.policies.map((policy: { id: string }) => [policy.id, policy]));
  for (const policy of out.policies) {
    assert.equal(policy.runs, 3);
    assert.equal(sumValues(policy.routeDistribution), policy.runs);
    assert.equal(sumValues(policy.exitReasonCounts), policy.runs);
    assert.equal(sumValues(policy.overwork.byRunDistribution), policy.runs);
    assert.equal(sumValues(policy.forcedRest.byRunDistribution), policy.runs);
    assert.equal(sumValues(policy.actualDutyActions.distribution), policy.runs);
    assert.ok(policy.overwork.repeatedRuns <= policy.overwork.runs);
    assert.ok(policy.forcedRest.runs <= policy.runs);
    const byRouteRuns = Object.values(policy.completion.byRoute)
      .reduce((sum: number, bucket: any) => sum + bucket.runs, 0);
    assert.equal(byRouteRuns, policy.completion.runs);
    assert.equal(sumValues(policy.completion.turnHistogram), policy.completion.runs);
    assert.equal(sumValues(policy.completion.endingRankDistribution), policy.completion.runs);
  }

  const sea = byId['random-seas'];
  assert.equal(sea.stillPlayingRuns, 3);
  assert.deepEqual(sea.routeDistribution, { career: 0, stable: 0, independent: 0, none: 3 });
  assert.deepEqual(sea.exitReasonCounts, {
    'career-achieved': 0,
    'stable-achieved': 0,
    'independent-achieved': 0,
    'normal-exit': 0,
    'still-playing': 3,
    'unexpected-death': 0,
  });
  assert.deepEqual(sea.overwork, {
    runs: 3,
    repeatedRuns: 3,
    entries: 11,
    byRunDistribution: { '3': 1, '4': 2 },
  });
  assert.deepEqual(sea.forcedRest, {
    runs: 3,
    turns: 11,
    byRunDistribution: { '3': 1, '4': 2 },
  });
  assert.equal(sea.completion.runs, 0);
  assert.equal(sea.completion.medianTurns, null);
  assert.deepEqual(sea.completion.turnHistogram, {});
  assert.deepEqual(sea.completion.endingRankDistribution, {});
  assert.deepEqual(sea.actualDutyActions, {
    runs: 3,
    distribution: { '4': 1, '9': 1, '11': 1 },
    median: 9,
    minimum: 4,
    maximum: 11,
    total: 24,
  });

  const solo = byId['independent-debt-free'];
  assert.equal(solo.stillPlayingRuns, 0);
  assert.deepEqual(solo.routeDistribution, { career: 0, stable: 0, independent: 3, none: 0 });
  assert.equal(solo.exitReasonCounts['independent-achieved'], 3);
  assert.deepEqual(solo.overwork, {
    runs: 0,
    repeatedRuns: 0,
    entries: 0,
    byRunDistribution: { '0': 3 },
  });
  assert.deepEqual(solo.forcedRest, {
    runs: 0,
    turns: 0,
    byRunDistribution: { '0': 3 },
  });
  assert.equal(solo.completion.runs, 3);
  assert.equal(solo.completion.medianTurns, 44);
  assert.deepEqual(solo.completion.turnHistogram, { '43': 1, '44': 2 });
  assert.deepEqual(solo.completion.endingRankDistribution, { S: 3 });
  assert.equal(solo.completion.byRoute.career.runs, 0);
  assert.equal(solo.completion.byRoute.career.medianTurns, null);
  assert.equal(solo.completion.byRoute.stable.runs, 0);
  assert.equal(solo.completion.byRoute.independent.runs, 3);
  assert.equal(solo.completion.byRoute.independent.medianTurns, 44);
  assert.deepEqual(solo.actualDutyActions, {
    runs: 3,
    distribution: { '25': 3 },
    median: 25,
    minimum: 25,
    maximum: 25,
    total: 75,
  });
});

test('[M2.4-cadence] 短回合样本支持且与既有两条路径逐局一致', async () => {
  const out = JSON.parse(runCadence(['--seeds=1-2', '--max-turns=10']));
  assert.deepEqual(out.seeds, { from: 1, to: 2, count: 2 });
  assert.equal(out.maxTurns, 10);
  const byId = Object.fromEntries(out.policies.map((policy: { id: string }) => [policy.id, policy]));
  const sea = byId['random-seas'];
  assert.equal(sea.stillPlayingRuns, 2);
  assert.equal(sea.completion.runs, 0);
  assert.equal(sea.completion.medianTurns, null);
  assert.deepEqual(sea.actualDutyActions, {
    runs: 2,
    distribution: { '0': 1, '1': 1 },
    median: 0.5,
    minimum: 0,
    maximum: 1,
    total: 1,
  });
  const solo = byId['independent-debt-free'];
  assert.equal(solo.stillPlayingRuns, 2);
  assert.equal(solo.completion.runs, 0);
  assert.equal(solo.completion.medianTurns, null);
  assert.deepEqual(solo.actualDutyActions, {
    runs: 2,
    distribution: { '3': 2 },
    median: 3,
    minimum: 3,
    maximum: 3,
    total: 6,
  });

  const cadence = await module('phase1-cadence');
  const strategies = await module('phase1-strategies');
  const paths = await module('phase1-paths');
  const pick = (row: Record<string, any>) => ({
    status: row.status,
    turns: row.turns,
    route: row.route,
    exitReason: row.exitReason,
    endingRank: row.endingRank,
    overworkEntries: row.overworkEntries,
    forcedRestTurns: row.forcedRestTurns,
    actualDutyActions: row.actualDutyActions,
  });
  for (const seed of [1, 2]) {
    const seaBase = await strategies.simulateSeedForCheck('random-seas', seed, 10, false);
    const seaRow = await cadence.collectCadenceRun('random-seas', seed, 10);
    assert.deepEqual(pick(seaRow), pick({
      status: seaBase.summary.status,
      turns: seaBase.summary.turns,
      route: seaBase.summary.route,
      exitReason: seaBase.summary.exitReason,
      endingRank: seaBase.summary.endingRank?.rank ?? 'none',
      overworkEntries: seaBase.summary.rest.overworkEntries,
      forcedRestTurns: seaBase.summary.rest.forcedRestTurns,
      actualDutyActions: seaBase.finalState.timeline
        .filter((entry: { eventId?: string }) => entry.eventId === 'life-steady-work').length,
    }), `random-seas seed ${seed} 必须复用正式路径`);

    const soloBase = await paths.simulatePathRun('independent-debt-free', seed, 10);
    const soloRow = await cadence.collectCadenceRun('independent-debt-free', seed, 10);
    assert.deepEqual(pick(soloRow), pick({
      status: soloBase.summary.status,
      turns: soloBase.summary.turns,
      route: soloBase.summary.route,
      exitReason: soloBase.summary.exitReason,
      endingRank: soloBase.summary.endingRank?.rank ?? 'none',
      overworkEntries: soloBase.summary.rest.overworkEntries,
      forcedRestTurns: soloBase.summary.rest.forcedRestTurns,
      actualDutyActions: soloBase.finalState.timeline
        .filter((entry: { eventId?: string }) => entry.eventId === 'life-steady-work').length,
    }), `independent-debt-free seed ${seed} 必须复用实验路径`);
  }
});

test('[M2.4-cadence] 默认1–200与安全参数校验拒绝越界、反序和非整数', async () => {
  const cadence = await module('phase1-cadence');
  assert.deepEqual(cadence.validateCadenceOptions(), { seedFrom: 1, seedTo: 200, maxTurns: 100 });
  assert.deepEqual(cadence.validateCadenceOptions({ seedFrom: 0, seedTo: 0, maxTurns: 1 }),
    { seedFrom: 0, seedTo: 0, maxTurns: 1 });
  assert.deepEqual(cadence.validateCadenceOptions({ seedFrom: 1, seedTo: 3, maxTurns: 10 }),
    { seedFrom: 1, seedTo: 3, maxTurns: 10 });
  const invalidInputs: unknown[] = [
    null,
    [],
    'x',
    { seedFrom: -1 },
    { seedTo: 0x100000000 },
    { seedFrom: 2, seedTo: 1 },
    { seedFrom: 1.5, seedTo: 2 },
    { seedFrom: 1, seedTo: 2.5 },
    { seedFrom: Number.MAX_SAFE_INTEGER + 1, seedTo: 2 },
    { maxTurns: 0 },
    { maxTurns: -1 },
    { maxTurns: 1.5 },
    { maxTurns: Number.MAX_SAFE_INTEGER + 1 },
    { maxTurns: Number.NaN },
  ];
  for (const input of invalidInputs) {
    assert.throws(() => cadence.validateCadenceOptions(input),
      `必须拒绝非法选项: ${JSON.stringify(input)}`);
  }

  const help = runCadence(['--help']);
  assert.match(help, /phase1-cadence/);
  for (const args of [
    ['--seeds=3-1'],
    ['--seeds=1-4294967296'],
    ['--seeds=1.5-3'],
    ['--seeds=9007199254740993-9007199254740994'],
    ['--max-turns=0'],
    ['--max-turns=1.5'],
    ['--unknown'],
  ]) {
    const stderr = runCadenceFailure(args);
    assert.ok(stderr.length > 0, `非法参数应输出错误: ${args.join(' ')}`);
  }
});
