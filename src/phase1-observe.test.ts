import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGame } from './core/engine.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules } from './scenarios/urban-life-v1.js';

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
  for (const secret of ['999999', '888888', '隐藏结果', 'hidden-event-id', 'rngState']) {
    assert.equal(json.includes(secret), false, `可见视图不得包含 ${secret}`);
  }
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
