import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function runPaths(args: string[], timeout = 15000): string {
  return execFileSync(process.execPath, [resolve(ROOT, 'scripts/phase1-paths.mjs'), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function runPathsFailure(args: string[]): string {
  try {
    runPaths(args, 5000);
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

test('[M2.4-paths] 四策略小样: 分母/19回合/窗口/债务/反例完整且两次字节一致', () => {
  const args = [
    '--seeds=1-3',
    '--max-turns=100',
    '--policies=balanced-frozen,independent-frozen,dynamic-routing,independent-debt-free',
  ];
  const first = runPaths(args);
  const second = runPaths(args);
  assert.equal(first, second, '诊断输出必须逐字节可复现');
  const out = JSON.parse(first);
  assert.equal(out.schema, 'phase1-m24-paths');
  assert.equal(out.diagnosticOnly, true);
  assert.equal(out.baseCommit, '5f7d2b9ca2c6746ca2fc929612c604d1fd8b12e3');
  assert.equal(out.seeds.count, 3);
  assert.equal(out.maxTurns, 100);
  assert.equal(out.policies.length, 4);
  assert.equal(JSON.stringify(out).includes('timestamp'), false);
  assert.equal(JSON.stringify(out).includes('generatedAt'), false);
  const byId = Object.fromEntries(out.policies.map((policy: { id: string }) => [policy.id, policy]));
  for (const policy of out.policies) {
    assert.equal(policy.runs, 3);
    assert.equal(sumValues(policy.routeDistribution), policy.runs);
    assert.equal(sumValues(policy.exitReasonCounts), policy.runs);
    assert.equal(sumValues(policy.debt.finalDebtDistribution), policy.runs);
    assert.equal(policy.debt.routeSuccessRuns,
      policy.debt.debtCappedSuccessRuns + policy.debt.debtFreeSuccessRuns);
    assert.ok(policy.turn19Survival);
    assert.ok(policy.windowPresentation);
    assert.ok(policy.overworkAndIncomplete);
    assert.ok(policy.debt);
    assert.ok(policy.counterexamples);
  }
  assert.deepEqual(byId['balanced-frozen'].routeDistribution,
    { career: 3, stable: 0, independent: 0, none: 0 });
  assert.deepEqual(byId['independent-frozen'].routeDistribution,
    { career: 0, stable: 0, independent: 3, none: 0 });
  assert.equal(byId['independent-frozen'].debt.debtCappedSuccessRuns, 3);
  assert.equal(byId['independent-frozen'].debt.debtFreeSuccessRuns, 0);
  assert.equal(byId['dynamic-routing'].routeDistribution.career, 1,
    '可见收入较低(收缩)的种子应选事业路线');
  assert.equal(byId['dynamic-routing'].routeDistribution.stable, 2,
    '可见收入较高(平稳/旺季)的种子应选安稳路线');
  assert.equal(byId['independent-debt-free'].routeDistribution.independent, 3);
  assert.equal(byId['independent-debt-free'].debt.debtFreeSuccessRuns, 3);
  assert.equal(byId['independent-debt-free'].debt.debtCappedSuccessRuns, 0);
  assert.equal(byId['independent-debt-free'].debt.everDebtRuns, 0);
  assert.equal(byId['independent-debt-free'].debt.projectSponsorObservedRuns, 0);
  assert.equal(byId['independent-debt-free'].debt.projectAdvanceSelections, 0);
  assert.equal(byId['independent-debt-free'].turn19Survival.survivedRuns, 3);
  assert.equal(byId['independent-debt-free'].windowPresentation.g07g08TriggerRuns, 3);
  assert.equal(byId['balanced-frozen'].turn19Survival.survivedRuns, 0);
});

test('[M2.4-paths] 冻结策略与官方固定种子摘要一致', async () => {
  const paths = await module('phase1-paths');
  const strategies = await module('phase1-strategies');
  const pick = (summary: Record<string, any>) => ({
    turns: summary.turns,
    status: summary.status,
    exitReason: summary.exitReason,
    route: summary.route,
    ending: summary.ending,
    endingRank: summary.endingRank,
    finalDebt: summary.finalDebt,
    flags: summary.flags,
    rest: summary.rest,
  });
  for (const [diagnosticId, officialId] of [
    ['balanced-frozen', 'balanced'],
    ['independent-frozen', 'independent'],
  ] as const) {
    for (const seed of [1, 3, 200]) {
      const diagnostic = (await paths.simulatePathRun(diagnosticId, seed, 100)).summary;
      const official = (await strategies.simulateSeedForCheck(officialId, seed, 100, false)).summary;
      assert.deepEqual(pick(diagnostic), pick(official),
        `${diagnosticId} seed ${seed} 必须与冻结官方策略同摘要`);
    }
  }
});

test('[M2.4-paths] 动态分流只读可见收入/隐藏字段无效；无债策略不取预支经费', async () => {
  const mod = await module('phase1-paths');
  const steadyOffer = (income: number) => ({
    id: 'life:steady-work',
    label: '稳健履职',
    offer: {
      id: 'steady-work',
      label: '稳健履职',
      needs: [],
      costs: [],
      risks: [`订单平稳，收入 ${income}，履职三次后主管好感达 60 可获津贴`],
      goals: [],
    },
  });
  const view = (income: number, extra: Record<string, unknown> = {}) => ({
    title: '可见事件',
    narration: '可见正文',
    choices: [steadyOffer(income)],
    player: {
      stats: { health: 70, spirit: 35, comprehension: 45, mindset: 55 },
      realmIndex: 0,
      turn: 1,
    },
    life: {
      cash: 0,
      debt: 0,
      work: 'normal',
      items: {},
      commitments: [],
      goals: [
        { id: 'promotion', status: 'available' },
        { id: 'project', status: 'available' },
      ],
      opportunities: [],
    },
    relationships: [{ name: '周主管', affinity: 55 }],
    ...extra,
  });
  const lowIncome = mod.dynamicRouteCost(view(50));
  const highIncome = mod.dynamicRouteCost(view(80, { seed: 999, flags: ['hidden'], rngState: 1 }));
  const sameVisibleDifferentHidden = mod.dynamicRouteCost(view(80, { seed: 1, flags: [], rngState: 999 }));
  assert.equal(lowIncome.selected, 'career');
  assert.equal(highIncome.selected, 'stable');
  assert.equal(highIncome.selected, sameVisibleDifferentHidden.selected,
    '隐藏字段变化不得改变动态分流');
  assert.equal(highIncome.visibleDutyIncome, 80);
  assert.equal(highIncome.visibleDutyIncomeSource, 'visible-offer-risk');

  const debtTemptation = {
    ...view(65),
    choices: [
      {
        id: 'life:project-advance',
        label: '预支项目经费',
        offer: {
          id: 'project-advance',
          label: '预支项目经费',
          needs: ['项目合作方'],
          costs: ['获得现金 800，负债 800'],
          risks: ['每次偿还 500，尾款按剩余债务计'],
          goals: ['project'],
        },
      },
      steadyOffer(65),
    ],
  };
  const decision = mod.chooseDiagnosticDecision('independent-debt-free', debtTemptation, () => 0);
  assert.equal(decision.id, 'life:steady-work');
  assert.notEqual(decision.id, 'life:project-advance');
  assert.equal(decision.route, 'independent');
});

test('[M2.4-paths] 入参边界: parseArgs/buildPathsOutput 共用校验并拒绝循环种子/反序/空重复/继承策略', async () => {
  const mod = await module('phase1-paths');
  assert.equal(mod.MAX_SEED, 0xffffffff);
  assert.deepEqual(mod.validatePathOptions(), {
    policyIds: ['balanced-frozen', 'independent-frozen', 'dynamic-routing', 'independent-debt-free'],
    seedFrom: 1,
    seedTo: 200,
    maxTurns: 100,
  });
  const maxSeed = mod.validatePathOptions({
    policyIds: ['balanced-frozen'], seedFrom: mod.MAX_SEED, seedTo: mod.MAX_SEED, maxTurns: 1,
  });
  assert.equal(maxSeed.seedFrom, 0xffffffff);
  assert.equal(maxSeed.seedTo, 0xffffffff);

  const invalid = [
    { seedFrom: -1, seedTo: 0, maxTurns: 1 },
    { seedFrom: 0, seedTo: 0x100000000, maxTurns: 1 },
    { seedFrom: 9007199254740992, seedTo: 9007199254740992, maxTurns: 1 },
    { seedFrom: 9007199254740993, seedTo: 9007199254740993, maxTurns: 1 },
    { seedFrom: 2, seedTo: 1, maxTurns: 1 },
    { policyIds: [], maxTurns: 1 },
    { policyIds: ['balanced-frozen', 'balanced-frozen'], maxTurns: 1 },
    { policyIds: ['balanced-frozen', ''], maxTurns: 1 },
    { policyIds: ['toString'], maxTurns: 1 },
    { policyIds: ['__proto__'], maxTurns: 1 },
    { policyIds: ['constructor'], maxTurns: 1 },
    { policyIds: 'balanced-frozen', maxTurns: 1 },
    { maxTurns: 0 },
    { maxTurns: 9007199254740992 },
  ];
  for (const options of invalid) {
    assert.throws(() => mod.validatePathOptions(options), `validatePathOptions must reject ${JSON.stringify(options)}`);
    await assert.rejects(mod.buildPathsOutput(options),
      `buildPathsOutput must reject ${JSON.stringify(options)}`);
  }

  const edge = await mod.buildPathsOutput({
    policyIds: ['balanced-frozen'], seedFrom: mod.MAX_SEED, seedTo: mod.MAX_SEED, maxTurns: 1,
  });
  assert.equal(edge.seeds.from, 0xffffffff);
  assert.equal(edge.seeds.to, 0xffffffff);
  assert.equal(edge.seeds.count, 1);
  assert.equal(edge.policies[0].runs, 1);

  const cliInvalid = [
    ['--seeds=9007199254740992-9007199254740992', '--max-turns=1', '--policies=balanced-frozen'],
    ['--seeds=4294967296-4294967296', '--max-turns=1', '--policies=balanced-frozen'],
    ['--seeds=2-1', '--max-turns=1', '--policies=balanced-frozen'],
    ['--seeds=1-1', '--max-turns=1', '--policies='],
    ['--seeds=1-1', '--max-turns=1', '--policies=balanced-frozen,balanced-frozen'],
    ['--seeds=1-1', '--max-turns=1', '--policies=toString'],
    ['--seeds=1-1', '--max-turns=1', '--policies=balanced-frozen,'],
    ['--seeds=1-1', '--max-turns=9007199254740992', '--policies=balanced-frozen'],
  ];
  for (const args of cliInvalid) {
    const stderr = runPathsFailure(args);
    assert.ok(stderr.length > 0, `invalid CLI must explain error: ${args.join(' ')}`);
  }
});
