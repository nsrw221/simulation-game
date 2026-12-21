import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame, loadGameResult, saveGame } from './core/engine.js';
import { ApiDriver } from './core/api-driver.js';
import { isEventEligible, LocalDriver } from './core/local-driver.js';
import { compileWorldModule } from './core/world-module.js';
import type { Choice, TurnPresentation, WorldState } from './core/types.js';
import type { KeyValueStorage } from './core/storage.js';
import { resolveScenario } from './ui/world-editor.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanWorld } from './scenarios/urban.js';
import {
  URBAN_PROJECT_ADJUSTMENT_ID,
  URBAN_PROJECT_LEAD_CHOICE_ID,
  URBAN_PROJECT_SAMPLE_ID,
  urbanProjectTrialWorld,
} from './scenarios/urban-project-trial.js';
import { URBAN_PROJECT_LIVE_FLAG } from './scenarios/urban-project-live.js';

const scenario = getBuiltinScenario('urban-life');
assert.ok(scenario);
const liveScenario = scenario;
const baseScenario = compileWorldModule(urbanWorld);

const defaultChoices: Record<string, string> = {
  'urban-dinner': 'join',
  'urban-overtime': 'stay',
  'urban-review': 'apply',
  'urban-restructure': 'stay',
  'urban-restructure-referral': 'apply-transfer',
  'urban-handover': 'take',
  'urban-project-adjustment': 'project-ticket',
  'urban-lead': 'take',
  'urban-partner': 'stay',
  'quiet-interlude': 'rest',
};

function choose(presentation: TurnPresentation, overrides: Record<string, string>): Choice {
  const eventId = presentation.eventId ?? '';
  const wanted = overrides[eventId] ?? defaultChoices[eventId];
  if (!wanted) throw new Error(`没有为事件 ${eventId} 约定测试选项`);
  const choice = presentation.choices.find((item) => item.id === wanted);
  if (!choice) {
    throw new Error(`事件 ${eventId} 缺少选项 ${wanted}；现有 ${presentation.choices.map((item) => item.id).join(',')}`);
  }
  return choice;
}

function chooseForDrift(presentation: TurnPresentation): Choice {
  const wanted = defaultChoices[presentation.eventId ?? ''];
  if (wanted) {
    const choice = presentation.choices.find((item) => item.id === wanted);
    if (choice) return choice;
  }
  return presentation.choices[0];
}

interface AdvanceOptions {
  before?: (presentation: TurnPresentation) => boolean;
  after?: (entry: string, state: WorldState) => boolean;
  maxTurns?: number;
}

interface AdvanceResult {
  state: WorldState;
  route: string[];
  stop: 'before' | 'after' | 'ended';
  presentation?: TurnPresentation;
  rngState?: number;
}

async function advance(
  initial: WorldState,
  overrides: Record<string, string>,
  options: AdvanceOptions,
): Promise<AdvanceResult> {
  const driver = new LocalDriver();
  const route: string[] = [];
  let state = initial;
  const limit = options.maxTurns ?? 60;
  for (let index = 0; index < limit; index++) {
    if (state.status !== 'playing') return { state, route, stop: 'ended' };
    const turn = await driver.presentTurn(state, liveScenario);
    if (options.before?.(turn.presentation)) {
      return {
        state,
        route,
        stop: 'before',
        presentation: turn.presentation,
        rngState: turn.nextRngState,
      };
    }
    const choice = choose(turn.presentation, overrides);
    const entry = `${turn.presentation.eventId ?? 'no-event'}:${choice.id}`;
    route.push(entry);
    state = applyChoice({ ...state, pending: turn.presentation }, choice, turn.nextRngState, liveScenario);
    if (options.after?.(entry, state)) return { state, route, stop: 'after' };
  }
  throw new Error(`固定种子路线超过 ${limit} 回合仍未停：${route.join(' | ')}`);
}

async function pendingAt(initial: WorldState, eventId: string, overrides: Record<string, string> = {}) {
  const result = await advance(initial, overrides, {
    before: (presentation) => presentation.eventId === eventId,
  });
  if (result.stop !== 'before' || !result.presentation || result.rngState === undefined) {
    throw new Error(`没有在预期事件 ${eventId} 前停住`);
  }
  return {
    state: {
      ...result.state,
      pending: result.presentation,
      rngState: result.rngState,
    },
    route: result.route,
    presentation: result.presentation,
  };
}

function settlePending(pending: WorldState, choiceId: string): { state: WorldState; entry: string } {
  if (!pending.pending) throw new Error('缺少待选回合');
  const choice = pending.pending.choices.find((item) => item.id === choiceId);
  if (!choice) throw new Error(`待选回合缺少选项 ${choiceId}`);
  return {
    state: applyChoice(pending, choice, pending.rngState, liveScenario),
    entry: `${pending.pending.eventId}:${choiceId}`,
  };
}

function withoutRunId(state: WorldState) {
  const { runId: _runId, ...rest } = state;
  return rest;
}

function memoryStorage(): KeyValueStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
}

test('都市项目调整样例默认关闭、不改正式卡与事件池，只在显式新局标记下提供代码侧内容', () => {
  assert.equal(liveScenario.id, 'urban-life');
  assert.deepEqual(liveScenario.eventPool, baseScenario.eventPool);
  assert.equal(liveScenario.eventPool.some((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID), false);
  assert.equal(liveScenario.eventPool.find((event) => event.id === 'urban-lead')?.slots, undefined);
  assert.equal(liveScenario.eventPool.find((event) => event.id === 'urban-overtime')?.slots, undefined);
  assert.equal(urbanWorld.eventPool.some((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID), false);
  assert.equal(getBuiltinScenario(URBAN_PROJECT_SAMPLE_ID), undefined);

  const off = createGame(liveScenario, 'local', 1);
  assert.equal(off.flags.includes(URBAN_PROJECT_LIVE_FLAG), false);
  assert.deepEqual(liveScenario.buildDynamicEvents?.(off) ?? [], []);
  const overtime = liveScenario.eventPool.find((event) => event.id === 'urban-overtime');
  assert.ok(overtime);
  assert.equal(liveScenario.resolveDynamicEvent?.(off, overtime, off.rngState), undefined);

  const on = createGame(liveScenario, 'local', 1, { urbanProjectLive: true });
  assert.equal(on.flags.includes(URBAN_PROJECT_LIVE_FLAG), true);
  assert.deepEqual(Object.keys(on).sort(), Object.keys(off).sort());
  assert.deepEqual(on.worldSnapshot, off.worldSnapshot);
  assert.equal(on.worldSnapshot?.source, 'card');
  const module = on.worldSnapshot?.module;
  assert.ok(module);
  assert.equal(module.schemaVersion, 2);
  assert.equal(module.eventPool.some((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID), false);
  assert.equal(module.eventPool.some((event) => event.condition !== undefined || event.slots !== undefined), false);
  assert.ok(liveScenario.buildDynamicEvents?.(on).some((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID));
  assert.throws(() => compileWorldModule(urbanProjectTrialWorld));
});

test('未开启开关的旧都市局 30 种子前 30 回合与未扩展场景零漂移', async () => {
  const driver = new LocalDriver();
  for (let seed = 1; seed <= 30; seed++) {
    let expected = createGame(baseScenario, 'local', seed);
    let actual = createGame(liveScenario, 'local', seed);
    for (let turn = 0; turn < 30 && expected.status === 'playing'; turn++) {
      assert.equal(actual.status, expected.status, `seed ${seed} turn ${turn} status drift`);
      const expectedTurn = await driver.presentTurn(expected, baseScenario);
      const actualTurn = await driver.presentTurn(actual, liveScenario);
      assert.deepEqual(actualTurn, expectedTurn, `seed ${seed} turn ${turn} 待选漂移`);
      const expectedChoice = chooseForDrift(expectedTurn.presentation);
      const actualChoice = chooseForDrift(actualTurn.presentation);
      assert.equal(actualChoice.id, expectedChoice.id, `seed ${seed} turn ${turn} 选项漂移`);
      expected = applyChoice(
        { ...expected, pending: expectedTurn.presentation },
        expectedChoice,
        expectedTurn.nextRngState,
        baseScenario,
      );
      actual = applyChoice(
        { ...actual, pending: actualTurn.presentation },
        actualChoice,
        actualTurn.nextRngState,
        liveScenario,
      );
      assert.deepEqual(
        withoutRunId(actual),
        withoutRunId(expected),
        `seed ${seed} turn ${turn} 结算后状态漂移`,
      );
    }
    assert.equal(actual.status, expected.status, `seed ${seed} 终局状态漂移`);
  }
});

test('开启后种子 1 保留 solo、公开交接 55、邀请 58 与项目带队路径', async () => {
  const first = createGame(liveScenario, 'local', 1, { urbanProjectLive: true });
  const overtime = await pendingAt(first, 'urban-overtime');
  assert.equal(overtime.state.characters['npc-mentor']?.affinity, 55);
  assert.deepEqual(
    overtime.presentation.choices.map((choice) => choice.id),
    ['stay', 'leave', 'ask', 'solo'],
  );
  const solo = settlePending(overtime.state, 'solo');
  assert.equal(solo.state.characters['npc-mentor']?.affinity, 55);
  assert.ok(solo.state.flags.includes('proven-skill'));

  const publicProject = await pendingAt(solo.state, URBAN_PROJECT_ADJUSTMENT_ID, { 'urban-overtime': 'leave' });
  assert.equal(publicProject.state.characters['npc-mentor']?.affinity, 55);
  assert.deepEqual(
    publicProject.presentation.choices.map((choice) => choice.id),
    ['project-exit', 'public-handover', 'project-ticket'],
  );
  assert.match(publicProject.presentation.narration, /没有内部邀请/);
  const publicSettled = settlePending(publicProject.state, 'public-handover');
  assert.ok(publicSettled.state.flags.includes('public-handover'));
  assert.ok(publicSettled.state.flags.includes('callback-owner'));

  const publicLead = await pendingAt(publicSettled.state, 'urban-lead', { 'urban-overtime': 'leave' });
  assert.deepEqual(
    publicLead.presentation.choices.map((choice) => choice.id),
    ['take', 'decline', URBAN_PROJECT_LEAD_CHOICE_ID],
  );
  const publicLed = settlePending(publicLead.state, URBAN_PROJECT_LEAD_CHOICE_ID);
  assert.ok(publicLed.state.flags.includes('project-lead'));
  assert.ok(publicLed.state.flags.includes('lead'));

  const invitedOvertime = await pendingAt(createGame(liveScenario, 'local', 1, { urbanProjectLive: true }), 'urban-overtime');
  const stayed = settlePending(invitedOvertime.state, 'stay');
  assert.equal(stayed.state.characters['npc-mentor']?.affinity, 58);
  const invitedProject = await pendingAt(stayed.state, URBAN_PROJECT_ADJUSTMENT_ID);
  assert.equal(invitedProject.state.characters['npc-mentor']?.affinity, 58);
  assert.deepEqual(
    invitedProject.presentation.choices.map((choice) => choice.id),
    ['project-exit', 'lead-callback', 'project-ticket'],
  );
  assert.match(invitedProject.presentation.narration, /周主管请你先带一轮客户回访/);
  const invited = settlePending(invitedProject.state, 'lead-callback');
  assert.ok(invited.state.flags.includes('callback-owner'));
  assert.equal(invited.state.flags.includes('public-handover'), false);
});

test('开启后种子 3 主管职位可达，已结算的 urban-lead 保持 once，退出不重开', async () => {
  const opened = await pendingAt(
    createGame(liveScenario, 'local', 3, { urbanProjectLive: true }),
    URBAN_PROJECT_ADJUSTMENT_ID,
  );
  assert.deepEqual(opened.route, [
    'urban-dinner:join',
    'urban-overtime:stay',
    'urban-review:apply',
    'urban-lead:take',
    'urban-restructure-referral:apply-transfer',
    'urban-handover:take',
  ]);
  assert.equal(opened.state.characters.player.realmIndex, 2);
  assert.deepEqual(
    opened.presentation.choices.map((choice) => choice.id),
    ['project-exit', 'lead-callback', 'project-schedule'],
  );
  const scheduled = settlePending(opened.state, 'project-schedule');
  assert.equal(scheduled.state.characters.player.realmIndex, 2);
  assert.ok(scheduled.state.flags.includes('callback-owner'));
  assert.ok(scheduled.state.flags.includes('project-scheduler'));
  const leadEvent = liveScenario.eventPool.find((event) => event.id === 'urban-lead');
  assert.ok(leadEvent);
  assert.equal(isEventEligible(scheduled.state, liveScenario, leadEvent), false);

  const project = await pendingAt(
    createGame(liveScenario, 'local', 1, { urbanProjectLive: true }),
    URBAN_PROJECT_ADJUSTMENT_ID,
  );
  const beforeExit = { ...project.state.characters.player.stats };
  const exited = settlePending(project.state, 'project-exit');
  assert.deepEqual(exited.state.characters.player.stats, beforeExit);
  assert.equal(exited.state.characters.player.realmIndex, project.state.characters.player.realmIndex);
  assert.ok(exited.state.flags.includes('project-exited'));
  assert.equal(exited.state.flags.includes('callback-owner'), false);
  const projectPrototype = liveScenario.buildDynamicEvents?.(exited.state)
    .find((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID);
  assert.ok(projectPrototype);
  assert.equal(isEventEligible(exited.state, liveScenario, projectPrototype), false);
  const afterExitLead = await pendingAt(exited.state, 'urban-lead');
  assert.deepEqual(
    afterExitLead.presentation.choices.map((choice) => choice.id),
    ['take', 'decline'],
  );
});

test('新局普通存储可保存并读回代码侧扩展，显式关闭的旧局读档不启用', async () => {
  const project = await pendingAt(
    createGame(liveScenario, 'local', 1, { urbanProjectLive: true }),
    URBAN_PROJECT_ADJUSTMENT_ID,
  );
  const storage = memoryStorage();
  const saved = saveGame(storage, 'urban-live', project.state);
  assert.equal(saved.ok, true);
  const loaded = loadGameResult(storage, 'urban-live');
  assert.equal(loaded.status, 'ok');
  assert.ok(loaded.value);
  assert.deepEqual(loaded.value.pending, project.state.pending);
  assert.ok(loaded.value.flags.includes(URBAN_PROJECT_LIVE_FLAG));
  const snapshotText = JSON.stringify(loaded.value.worldSnapshot);
  assert.equal(snapshotText.includes(URBAN_PROJECT_ADJUSTMENT_ID), false);
  assert.equal(snapshotText.includes('"slots"'), false);

  const restoredScenario = resolveScenario(loaded.value.scenarioId, loaded.value.worldSnapshot);
  assert.ok(restoredScenario.buildDynamicEvents?.(loaded.value)
    .some((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID));
  const choice = loaded.value.pending?.choices.find((item) => item.id === 'project-ticket');
  assert.ok(choice);
  const settled = applyChoice(loaded.value, choice, loaded.value.rngState, restoredScenario);
  assert.ok(settled.flags.includes('callback-owner'));
  assert.ok(settled.flags.includes('project-ticket'));

  const old = createGame(liveScenario, 'local', 1);
  assert.equal(saveGame(storage, 'old-urban', old).ok, true);
  const oldLoaded = loadGameResult(storage, 'old-urban');
  assert.equal(oldLoaded.status, 'ok');
  assert.ok(oldLoaded.value);
  assert.equal(oldLoaded.value.flags.includes(URBAN_PROJECT_LIVE_FLAG), false);
  const oldScenario = resolveScenario(oldLoaded.value.scenarioId, oldLoaded.value.worldSnapshot);
  assert.deepEqual(oldScenario.buildDynamicEvents?.(oldLoaded.value) ?? [], []);
});

test('开启局 API 含模块时一律本地裁决且不调用 API', async () => {
  const state = createGame(liveScenario, 'api', 1, { urbanProjectLive: true });
  let calls = 0;
  const api = new ApiDriver({
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'unit-test-key',
    model: 'test-model',
    fetchImpl: async () => {
      calls++;
      throw new Error('开启模块事件的 API 局不应调用服务');
    },
  });
  const turn = await api.presentTurn(state, liveScenario);
  assert.equal(calls, 0);
  assert.equal(turn.presentation.source, 'local');
});

test('未选择项目路线的都市局拒绝 API 冒领开关和责任，正常原创仍可用', async () => {
  const state = createGame(liveScenario, 'api', 1);
  const original = structuredClone(state);
  for (const flag of [URBAN_PROJECT_LIVE_FLAG, 'callback-owner', 'public-handover',
    'project-scheduler', 'project-ticket', 'project-exited', 'project-lead', 'ordinary-note']) {
    const denied = flag !== 'ordinary-note';
    let calls = 0;
    const api = new ApiDriver({
      baseUrl: 'https://example.invalid/v1', apiKey: 'mock-' + flag, model: 'test',
      fallbackToLocal: true,
      fetchImpl: async () => {
        const scene = { title: '下班', narration: '你走出写字楼。' };
        const payload = ++calls === 1
          ? { ...scene, choices: [
            { label: '散步', outcomeText: '步行回家。', effect: {} },
            { label: '乘车', outcomeText: '坐上末班车。', effect: { setFlag: flag } },
          ] }
          : { ...scene, outcome: '步行回家。', effect: { setFlags: ['walk', flag] } };
        return Response.json({ choices: [{ message: { content: JSON.stringify(payload) } }] });
      },
    });
    const manual = await api.presentTurn(state, liveScenario);
    const auto = await api.presentAutoTurn(state, liveScenario);
    assert.equal(manual.presentation.source, denied ? 'local' : 'api', flag);
    assert.equal(auto.result.title === '下班', !denied, flag);
    assert.equal(calls, 2);
    assert.deepEqual(state, original);
  }
});
