import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { GameSession, type GameSessionDeps } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import type { WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function runScript(name: string, args: string[]): string {
  return execFileSync(process.execPath, [resolve(ROOT, 'scripts', name), ...args], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
}

async function strategiesModule(): Promise<Record<string, any>> {
  return await import(pathToFileURL(resolve(ROOT, 'scripts/phase1-strategies.mjs')).href);
}

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function sessionDeps(extra?: Partial<GameSessionDeps>): GameSessionDeps {
  return {
    storage: memoryStorage(),
    saveKey: 'm2-observe-cross-check',
    resolveScenario: (worldId: string) => {
      const scenario = getBuiltinScenario(worldId);
      assert.ok(scenario, `未知世界 ${worldId}`);
      return scenario;
    },
    initialWorldId: 'urban-life',
    createDriver: () => new LocalDriver(),
    lifeRules: urbanLifeRules,
    lifePriority: urbanLifePriority,
    ...extra,
  };
}

function comparableState(state: WorldState): Omit<WorldState, 'runId' | 'autoPlay' | 'pending'> {
  const { runId: _runId, autoPlay: _autoPlay, pending: _pending, ...rest } = state;
  return rest;
}

/** 用真实 GameSession(非模拟脚本的直连引擎路径)固定种子跑同一策略，抓取每个行动提交后的完整状态。 */
async function runGameSessionFixed(
  mod: Record<string, any>, policyId: string, seed: number, maxTurns: number, auto: boolean,
): Promise<{ states: WorldState[] }> {
  const states: WorldState[] = [];
  let lastTurn = -1;
  let capture = false;
  const deps = sessionDeps({
    onStateCommitted: (state: WorldState | null) => {
      if (!state) return;
      if (capture && state.turn > lastTurn) states.push(state);
      lastTurn = state.turn;
    },
  });
  const session = new GameSession(deps);
  const initial: WorldState = mod.createObservationInitialState(seed);
  const started = await session.start('local', auto, () => initial, { phase1Rules: true, storyEvents: true });
  assert.equal(started.ok, true, started.error ?? '');
  const optionRng = mod.createOptionRng(seed, policyId);
  lastTurn = session.getState()!.turn;
  capture = true;
  let state = session.getState()!;
  while (state.status === 'playing' && state.turn < maxTurns) {
    if (auto) {
      const stepped = await session.stepAuto();
      assert.equal(stepped.ok, true, stepped.error ?? '');
    } else {
      const { pending, ...visibleState } = state;
      assert.ok(pending, '手动 GameSession 缺少当前待选');
      const view = mod.buildVisibleView(visibleState, pending, urbanLifeRules);
      const choiceId = mod.choosePolicyAction(policyId, view, optionRng);
      const chosen = await session.choose(choiceId);
      assert.equal(chosen.ok, true, chosen.error ?? '');
    }
    state = session.getState()!;
  }
  return { states };
}

test('[M2.4] 100回合九策略小样: 显式开关、完整分母、两次输出字节一致', () => {
  const args = ['--seeds=1-2', '--max-turns=3', '--policies=random-seas,career,balanced', '--no-traces'];
  const first = runScript('phase1-observe.mjs', args);
  const second = runScript('phase1-observe.mjs', args);
  assert.equal(first, second, '小样两次运行必须逐字节一致');
  const out = JSON.parse(first);
  assert.equal(out.schema, 'phase1-m24-observe');
  assert.equal(out.setup.phase1Rules, true);
  assert.equal(out.setup.maxTurns, 3);
  assert.equal(out.setup.seeds.count, 2);
  assert.equal(out.setup.optionRng.algorithm.length > 0, true);
  assert.equal(out.policies.length, 3);
  for (const policy of out.policies) {
    assert.equal(policy.runs, 2);
    const exitTotal = Object.values(policy.exitReasonCounts as Record<string, number>)
      .reduce((sum, value) => sum + value, 0);
    assert.equal(exitTotal, policy.runs, `${policy.id} 退出分类分母必须完整`);
    const routeTotal = Object.values(policy.routeOutcomeCounts as Record<string, number>)
      .reduce((sum, value) => sum + value, 0);
    assert.equal(routeTotal, policy.runs, `${policy.id} 路线分类分母必须完整`);
    assert.ok(policy.restMetrics, '必须记录休息/强休/过劳');
    assert.equal(typeof policy.earlyExitRate, 'number');
    assert.equal(typeof policy.earlyNonRouteExitRate, 'number');
  }
  assert.equal(out.totals.runs, 6);
  assert.equal(out.strategyComparison.pairedSeeds.count, 2);
  assert.equal(out.strategyDefinitions.career.tieBreak.length > 0, true);
  assert.equal(JSON.stringify(out).includes('timestamp'), false);
  assert.equal(JSON.stringify(out).includes('generatedAt'), false);
});

test('[M2.4] 50回合适配对照小样: 显式新规则并含 M0 前后差异', () => {
  const out = JSON.parse(runScript('phase1-compare.mjs', [
    '--seeds=1-1', '--max-turns=2', '--policies=active-promotion', '--no-traces',
  ]));
  assert.equal(out.schema, 'phase1-m24-compare');
  assert.equal(out.setup.phase1Rules, true);
  assert.equal(out.setup.maxTurns, 2);
  assert.equal(out.policies.length, 1);
  assert.equal(out.policies[0].id, 'active-promotion');
  assert.equal(out.policies[0].runs, 1);
  assert.equal(out.m0Comparison.baseline.commit, '112793559396f6e9f7827da42c7ffbd231cddb3b');
  assert.ok(out.m0Comparison.policies['active-promotion'], '必须输出与 M0 同策略的差异');
  assert.equal(out.strategyDefinitions['active-promotion'].keywordMappings.length > 0, true);
});

test('[M2.4] 可见视图不传送 effect/outcomeText/eventId/未来RNG', async () => {
  const mod = await strategiesModule();
  const state = createGame(getBuiltinScenario('urban-life')!, 'local', 7, {
    phase1Rules: true, storyEvents: true,
  });
  state.life!.commitments.push(
    'evp-g99-a-t99', 'secret-commitment-marker', 'shared-lease', 'project-sponsor', 'duty-3',
  );
  state.life!.opportunities = [
    {
      id: 'opp-review', goalId: 'promotion', stage: 'review', status: 'offered',
      since: 0, windowTurns: 2, windowLeft: 2, qualifiedWait: 3, causeIds: [],
    },
    {
      id: 'opp-secret-marker', goalId: 'project', stage: 'independent', status: 'offered',
      since: 0, windowTurns: 2, windowLeft: 2, qualifiedWait: 3, causeIds: [],
    },
  ];
  state.life!.items['secret-item-marker'] = 1;
  state.life!.goals.push({ id: 'secret-goal-marker', status: 'available', since: 0 });
  const presentation = {
    eventId: 'hidden-event-id',
    title: '可见标题',
    narration: '可见正文',
    choices: [
      {
        id: 'event-choice', label: '可见选项', eventId: 'hidden-event-id',
        effect: { cash: 999999 }, outcomeText: '隐藏结果-999999',
      },
      {
        id: 'life:prepare-skill', label: '埋头做项目', eventId: 'hidden-event-id',
        effect: { cash: 888888 }, outcomeText: '隐藏结果-888888',
      },
    ],
  };
  const view = mod.buildVisibleView(state, presentation, urbanLifeRules);
  const json = JSON.stringify(view);
  for (const secret of [
    '999999', '888888', '隐藏结果', 'hidden-event-id', 'rngState',
    'evp-g99-a-t99', 'secret-commitment-marker', 'shared-lease',
    'opp-secret-marker', 'secret-item-marker', 'secret-goal-marker',
  ]) {
    assert.equal(json.includes(secret), false, `可见视图不得包含 ${secret}`);
  }
  assert.ok(view.life.commitments.includes('project-sponsor'));
  assert.ok(view.life.commitments.includes('duty-3'));
  assert.equal(view.life.commitments.includes('evp-g99-a-t99'), false);
  assert.equal(view.life.opportunities.some((opp: { id: string }) => opp.id === 'opp-secret-marker'), false);
  assert.equal(view.life.opportunities.some((opp: { id: string }) => opp.id === 'opp-review'), true);
  assert.equal('secret-item-marker' in view.life.items, false);
  assert.equal(view.life.goals.some((goal: { id: string }) => goal.id === 'secret-goal-marker'), false);
  assert.equal(view.title, '可见标题');
  assert.deepEqual(view.choices.map((choice: { label: string }) => choice.label), ['可见选项', '埋头做项目']);
  assert.equal('effect' in view.choices[0], false);
  assert.equal('outcomeText' in view.choices[0], false);
  assert.equal('eventId' in view.choices[0], false);
});

test('[M2.4] 独立选项RNG稳定，固定位置策略按实际可见顺序取首尾', async () => {
  const mod = await strategiesModule();
  const a = Array.from({ length: 4 }, () => mod.createOptionRng(7, 'balanced')());
  const b = Array.from({ length: 4 }, () => mod.createOptionRng(7, 'balanced')());
  const c = Array.from({ length: 4 }, () => mod.createOptionRng(8, 'balanced')());
  assert.deepEqual(a, b);
  assert.notDeepEqual(a, c);
  const view = {
    title: '测试事件', narration: '正文',
    choices: [
      { id: 'a', label: '甲', index: 0 },
      { id: 'b', label: '乙', index: 1 },
      { id: 'c', label: '丙', index: 2 },
    ],
    player: { stats: { health: 70, spirit: 35, comprehension: 45, mindset: 55 }, realmIndex: 0, realm: '', age: 24, turn: 1, year: 1, month: 1, week: 1, timeUnit: 'month' },
    life: { cash: 0, debt: 0, work: 'normal', items: {}, commitments: [], goals: [], opportunities: [] },
    offers: [],
  };
  assert.equal(mod.choosePolicyAction('fixed-first', view, mod.createOptionRng(1, 'fixed-first')), 'a');
  assert.equal(mod.choosePolicyAction('fixed-last', view, mod.createOptionRng(1, 'fixed-last')), 'c');
});

test('[M2.4] 轨迹保存实际可见顺序，固定位置选择与顺序一致', () => {
  const out = JSON.parse(runScript('phase1-observe.mjs', [
    '--seeds=1-1', '--max-turns=2', '--policies=fixed-first,fixed-last',
  ]));
  for (const policy of out.policies) {
    assert.ok(policy.traces.length > 0, `${policy.id} 必须有策略轨迹`);
    const trace = policy.traces[0];
    for (const step of trace.turns) {
      assert.ok(step.visibleOrder.length > 0);
      assert.equal(step.selectedId, step.visibleOrder[step.selectedIndex].id);
      assert.ok(step.selectedIndex === 0 || step.selectedIndex === step.visibleOrder.length - 1);
      assert.equal(Object.hasOwn(step, 'effect'), false);
      assert.equal(Object.hasOwn(step, 'outcomeText'), false);
    }
    assert.equal(policy.traces[0].turns[0].selectedIndex,
      policy.id === 'fixed-first' ? 0 : policy.traces[0].turns[0].visibleOrder.length - 1);
  }
});

test('[M2.4] 路线完成分布与退场直接归因: 中位数/直方图/未完成/负债封顶并列', async () => {
  const mod = await strategiesModule();
  const out = await mod.buildObserveOutput({
    policyIds: ['career', 'stable', 'independent', 'random-seas'],
    seedFrom: 1, seedTo: 3, maxTurns: 20, includeTraces: false,
  });
  const byId = Object.fromEntries(out.policies.map((policy: { id: string }) => [policy.id, policy]));
  const career = byId.career.routeCompletion.career;
  assert.equal(career.successRuns, 3);
  assert.equal(career.medianTurns, 13);
  assert.deepEqual(career.turnHistogram, { '13': 2, '18': 1 });
  assert.deepEqual(career.endingRankDistribution, { S: 3 });
  assert.equal(career.debtCappedSuccessRuns, 0);
  assert.equal(career.debtFreeSuccessRuns, 3);
  assert.equal(career.incompleteRuns, 0);
  assert.equal(byId.career.routeCompletion.stable.incompleteRuns, 3);
  assert.deepEqual(byId.career.routeCompletion.stable.incompleteByExitReason, { 'career-achieved': 3 });
  const stable = byId.stable.routeCompletion.stable;
  assert.equal(stable.successRuns, 3);
  assert.equal(stable.medianTurns, 14);
  assert.deepEqual(stable.turnHistogram, { '11': 1, '14': 2 });
  const independent = byId.independent.routeCompletion.independent;
  assert.equal(independent.successRuns, 3);
  assert.equal(independent.medianTurns, 15);
  assert.deepEqual(independent.turnHistogram, { '15': 2, '16': 1 });
  assert.equal(independent.debtCappedSuccessRuns, 3);
  assert.equal(independent.debtFreeSuccessRuns, 0);
  assert.deepEqual(independent.debtCappedEndingRankDistribution, { B: 3 });
  assert.deepEqual(independent.debtFreeEndingRankDistribution, {});

  const random = byId['random-seas'];
  assert.equal(random.exitAttribution.denominator, 3);
  assert.equal(Object.values(random.exitAttribution.categoryCounts as Record<string, number>)
    .reduce((sum, value) => sum + value, 0), 3);
  assert.deepEqual(random.exitAttribution.categoryCounts, {
    'route-achieved': 0, 'voluntary-resignation': 0, unemployment: 0,
    'unexpected-death': 0, 'other-normal-exit': 0, 'not-ended': 3,
  });
  assert.equal(random.exitAttribution.categoryCounts['voluntary-resignation'], 0,
    '返修后 20 回合小样随机看海不应再大量主动离职');
  assert.equal(random.exitAttribution.directTriggerCounts.reduce(
    (sum: number, item: { count: number }) => sum + item.count, 0), random.exitAttribution.endedRuns,
  '直接触发计数分母必须等于已结束局数');
  assert.equal(typeof random.exitAttribution.conservative.earlyNonRouteExitRate, 'number');
  assert.equal(random.exitAttribution.categoryCounts['unexpected-death'], 0);
  assert.ok(out.randomSeasExitAttribution);
  assert.equal(out.randomSeasExitAttribution.denominator, 3);
  assert.deepEqual(out.randomSeasExitAttribution.outcomeCounts, random.outcomeCounts);
  assert.deepEqual(out.randomSeasExitAttribution.directTriggerCounts, random.exitAttribution.directTriggerCounts);
  assert.equal(out.randomSeasExitAttribution.conservativeTarget.originalRate, 0);
  assert.equal(out.randomSeasExitAttribution.conservativeTarget.conservativeShortfall, false);
});

test('[M2.4] 固定种子快速克隆/缓存等价: runSimulationSet 与直接模拟汇总一致', async () => {
  const mod = await strategiesModule();
  for (const [policyId, maxTurns] of [['career', 20], ['random-seas', 20]]) {
    const direct = await mod.simulateSeedForCheck(policyId, 1, maxTurns, false);
    const fast = await mod.runSimulationSet({
      policyIds: [policyId], seedFrom: 1, seedTo: 1, maxTurns, includeTraces: false,
    });
    assert.deepEqual(fast.summariesByPolicy[policyId][0], direct.summary,
      `${policyId}: 缓存/快速克隆摘要必须与原生结构一致`);
  }
});

test('[M2.4] GameSession 固定种子交叉验证: 手动/自动逐回合状态与RNG消费一致', async () => {
  const mod = await strategiesModule();
  for (const [policyId, seed, maxTurns] of [
    ['career', 1, 20],
    ['independent', 1, 20],
    ['random-seas', 1, 20],
    ['random-seas', 30, 60],
  ] as const) {
    const direct = await mod.simulateSeedForCheck(policyId, seed, maxTurns, true);
    const session = await runGameSessionFixed(
      mod, policyId, seed, maxTurns, policyId === 'random-seas',
    );
    assert.equal(session.states.length, direct.states.length,
      `${policyId} seed ${seed}: 手动/自动行动回合数应与 GameSession 相同`);
    for (let index = 0; index < direct.states.length; index += 1) {
      assert.deepEqual(comparableState(session.states[index]), comparableState(direct.states[index]),
        `${policyId} seed ${seed}: 第 ${index + 1} 个行动后的状态/随机数应一致`);
    }
  }
});
