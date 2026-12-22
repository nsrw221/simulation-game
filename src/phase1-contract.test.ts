import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { createLifeState, decodeLife } from './core/life-contract.js';
import { decodeWorldState, loadGameResult, saveGame, unsupportedWorldVersion } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { LifeState, WorldState } from './core/types.js';
import { compileWorldModule } from './core/world-module.js';
import { urbanWorld } from './scenarios/urban.js';
import { getBuiltinScenario } from './scenarios/registry.js';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function urbanScenario() {
  const scenario = getBuiltinScenario('urban-life');
  assert.ok(scenario, '内置都市场景必须存在');
  return scenario;
}

function newPhase1Game(seed = 7): WorldState {
  return createGame(urbanScenario(), 'local', seed, { phase1Rules: true, storyEvents: true });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function clone(value: unknown): any {
  return JSON.parse(JSON.stringify(value));
}

test('[M1] 内置都市注册表安装 createLifeState,显式开关开 v6 新局且快照无损', () => {
  const scenario = urbanScenario();
  assert.equal(typeof scenario.createLifeState, 'function', '内置都市实例必须安装 createLifeState');
  const state = newPhase1Game();
  assert.equal(state.version, 6);
  assert.equal(state.scenarioId, 'urban-life');
  assert.ok(state.runId, 'v6 必须有 runId');
  assert.ok(state.worldSnapshot?.module, 'v6 必须有 card 模块开局快照');
  assert.equal(state.worldSnapshot?.source, 'card');
  assert.ok(!('growthRules' in state) && !('growth' in state), 'v6 禁止 growth');
  assert.deepEqual(state.life, {
    contract: 1,
    catalog: 'urban-v1',
    stories: true,
    goals: [
      { id: 'promotion', status: 'available', since: 0 },
      { id: 'project', status: 'available', since: 0 },
    ],
    cash: 0,
    debt: 0,
    items: {},
    commitments: [],
    work: 'normal',
    history: [],
  });
  const snapshotBefore = clone(state.worldSnapshot);
  assert.deepEqual(JSON.parse(JSON.stringify(state.worldSnapshot)), snapshotBefore, '开局快照须无损');
});

test('[M1] 默认入口与旧开关不变,仍走 v2 且无 life', () => {
  const scenario = urbanScenario();
  const plain = createGame(scenario, 'local', 7);
  assert.equal(plain.version, 2);
  assert.equal(plain.life, undefined);
  const storyOnly = createGame(scenario, 'local', 7, { storyEvents: true });
  assert.equal(storyOnly.version, 2);
  assert.equal(storyOnly.life, undefined);
});

test('[M1] 同名世界卡没有钩子,不能开启 Phase 1', () => {
  const cardOnly = compileWorldModule(urbanWorld);
  assert.equal(cardOnly.createLifeState, undefined, '卡编译场景不得带 createLifeState');
  const state = createGame(cardOnly, 'local', 7, { phase1Rules: true });
  assert.equal(state.version, 2);
  assert.equal(state.life, undefined);
});

test('[M1] 非法跨世界:西幻显式开关也不启用', () => {
  const fantasy = getBuiltinScenario('fantasy-adventure');
  assert.ok(fantasy);
  const state = createGame(fantasy, 'local', 7, { phase1Rules: true });
  assert.equal(state.version, 2);
  assert.equal(state.life, undefined);
});

test('[M1] 禁止与 urbanProjectLive 混开', () => {
  assert.throws(
    () => createGame(urbanScenario(), 'local', 7, { phase1Rules: true, urbanProjectLive: true }),
    /urbanProjectLive|混开/,
  );
});

test('[M1] v6 存读往返无损(含 life 与快照)', () => {
  const storage = memoryStorage();
  const state = newPhase1Game(11);
  const saved = saveGame(storage, 'm1', state);
  assert.equal(saved.ok, true);
  const loaded = loadGameResult(storage, 'm1');
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.value, state);
});

test('[M1] 旧局 v2 存读往返不变,无 life', () => {
  const storage = memoryStorage();
  const state = createGame(urbanScenario(), 'local', 11, { storyEvents: true });
  assert.equal(state.version, 2);
  assert.equal(saveGame(storage, 'old', state).ok, true);
  const loaded = loadGameResult(storage, 'old');
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.value, state);
  assert.equal(loaded.value?.life, undefined);
});

test('[M1] v6 待选唯一 ID 与 RNG 存读往返', async () => {
  const storage = memoryStorage();
  const scenario = urbanScenario();
  const initial = newPhase1Game(3);
  const driver = new LocalDriver();
  const turn = await driver.presentTurn(initial, scenario);
  assert.ok(turn.presentation.eventId, '待选必须含稳定事件 ID');
  const ids = turn.presentation.choices.map((choice) => choice.id);
  assert.ok(ids.every((id) => typeof id === 'string' && id.length > 0), '待选选项必须有 ID');
  assert.equal(new Set(ids).size, ids.length, '待选选项 ID 必须唯一');
  const pendingState: WorldState = { ...initial, pending: turn.presentation, rngState: turn.nextRngState };
  assert.equal(saveGame(storage, 'm1-pending', pendingState).ok, true);
  const loaded = loadGameResult(storage, 'm1-pending');
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.value, pendingState, '待选与 rngState 须原样恢复,不重抽');
});

test('[M1] v6 待选选项 ID 重复拒绝写入且不消耗 RNG', async () => {
  const storage = memoryStorage();
  const scenario = urbanScenario();
  const initial = newPhase1Game(3);
  const driver = new LocalDriver();
  const turn = await driver.presentTurn(initial, scenario);
  const tampered = clone(turn.presentation);
  tampered.choices[1] = { ...tampered.choices[1], id: tampered.choices[0].id };
  const pendingState: WorldState = { ...initial, pending: tampered, rngState: turn.nextRngState };
  const saved = saveGame(storage, 'm1-dup', pendingState);
  assert.equal(saved.ok, false);
  assert.equal(loadGameResult(storage, 'm1-dup').status, 'empty', '拒绝写入不得落盘');
  assert.equal(pendingState.rngState, turn.nextRngState, '失败不得消耗 RNG');
});

test('[M1] v6 待选缺事件 ID 拒绝写入', async () => {
  const storage = memoryStorage();
  const scenario = urbanScenario();
  const initial = newPhase1Game(3);
  const driver = new LocalDriver();
  const turn = await driver.presentTurn(initial, scenario);
  const tampered = clone(turn.presentation);
  delete tampered.eventId;
  const pendingState: WorldState = { ...initial, pending: tampered, rngState: turn.nextRngState };
  assert.equal(saveGame(storage, 'm1-noevent', pendingState).ok, false);
});

test('[M1] v6 结算一回合后 life 与快照仍无损存读', async () => {
  const storage = memoryStorage();
  const scenario = urbanScenario();
  const initial = newPhase1Game(5);
  const driver = new LocalDriver();
  const turn = await driver.presentTurn(initial, scenario);
  const settled = applyChoice(
    { ...initial, pending: turn.presentation, rngState: turn.nextRngState },
    turn.presentation.choices[0],
    turn.nextRngState,
    scenario,
  );
  assert.equal(settled.version, 6);
  assert.equal(saveGame(storage, 'm1-settled', settled).ok, true);
  const loaded = loadGameResult(storage, 'm1-settled');
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.value, settled);
});

test('[M1] 其他版本携带 life 拒绝读取', () => {
  const v2 = clone(createGame(urbanScenario(), 'local', 7)) as Record<string, unknown>;
  v2.life = createLifeState(false);
  assert.equal(decodeWorldState(v2), null);
  const v6 = clone(newPhase1Game()) as Record<string, unknown>;
  v6.version = 2;
  assert.equal(decodeWorldState(v6), null, '携带 life 的 v2 档必须拒绝');
});

test('[M1] v6 非法组合拒绝读取:跨世界/缺 life/带 growth/无 runId/无 card 快照', () => {
  const valid = clone(newPhase1Game()) as Record<string, unknown>;

  const crossWorld = clone(valid);
  crossWorld.scenarioId = 'fantasy-adventure';
  assert.equal(decodeWorldState(crossWorld), null);

  const noLife = clone(valid);
  delete noLife.life;
  assert.equal(decodeWorldState(noLife), null);

  const withGrowth = clone(valid);
  withGrowth.growthRules = 'v2';
  assert.equal(decodeWorldState(withGrowth), null);

  const noRunId = clone(valid);
  delete noRunId.runId;
  assert.equal(decodeWorldState(noRunId), null);

  const noModule = clone(valid) as { worldSnapshot?: { module?: unknown } };
  delete noModule.worldSnapshot?.module;
  assert.equal(decodeWorldState(noModule), null);
});

test('[M1] 版本保护:5 与未来版本仍只读保护,6 放行', () => {
  assert.equal(unsupportedWorldVersion({ version: 3 }), 3);
  assert.equal(unsupportedWorldVersion({ version: 5 }), 5);
  assert.equal(unsupportedWorldVersion({ version: 7 }), 7);
  assert.equal(unsupportedWorldVersion({ version: 6 }), undefined);
  assert.equal(unsupportedWorldVersion({ version: 2 }), undefined);
});

function sampleLife(): LifeState {
  return createLifeState(true);
}

test('[M1] decodeLife 合法往返(含 pursuing/cooldown due 与 work 异常态)', () => {
  const life = sampleLife();
  life.goals = [
    { id: 'promotion', status: 'pursuing', since: 3, due: 9 },
    { id: 'project', status: 'cooldown', since: 2, due: 4 },
    { id: 'wealth', status: 'locked', since: 1, reason: 'partner-mutual' },
  ];
  life.cash = 1200;
  life.debt = 300;
  life.items = { laptop: 1, 'desk-2': 2 };
  life.commitments = ['mentor-review'];
  life.work = 'overwork';
  life.until = 12;
  life.history = [
    { turn: 1, eventId: 'urban-review', choiceId: 'apply' },
    { turn: 2, eventId: 'urban-overtime', choiceId: 'stay' },
  ];
  assert.deepEqual(decodeLife(clone(life), 10), life);
  const minimal = createLifeState(false);
  assert.deepEqual(decodeLife(clone(minimal), 0), minimal);
});

test('[M1] decodeLife 拒绝未知键与危险键', () => {
  const withExtra = clone(sampleLife()) as Record<string, unknown>;
  withExtra.extra = 1;
  assert.equal(decodeLife(withExtra, 0), null);

  const goalExtra = clone(sampleLife()) as { goals: Record<string, unknown>[] };
  goalExtra.goals[0] = { ...goalExtra.goals[0], progress: 10 };
  assert.equal(decodeLife(goalExtra, 0), null);

  const historyExtra = clone(sampleLife()) as { history: Record<string, unknown>[] };
  historyExtra.history = [{ turn: 0, eventId: 'a', choiceId: 'b', note: 'x' }];
  assert.equal(decodeLife(historyExtra, 0), null);

  const protoItems = JSON.parse('{"contract":1,"catalog":"urban-v1","stories":false,"goals":[],"cash":0,"debt":0,"items":{"__proto__":1},"commitments":[],"work":"normal","history":[]}') as unknown;
  assert.equal(decodeLife(protoItems, 0), null);
});

test('[M1] decodeLife 拒绝数量与溢出:33 项物品/物品 0 与超界/goals 超 32/commitments 超量与重复/cash 超界', () => {
  const tooManyItems = sampleLife();
  tooManyItems.items = Object.fromEntries(
    Array.from({ length: 33 }, (_, index) => [`item-${index + 1}`, 1]),
  );
  assert.equal(decodeLife(clone(tooManyItems), 0), null, '33 项物品必须拒绝');

  const zeroItem = sampleLife();
  zeroItem.items = { laptop: 0 };
  assert.equal(decodeLife(clone(zeroItem), 0), null, '物品数量 0 必须拒绝(用尽删除)');

  const overItem = sampleLife();
  overItem.items = { laptop: 1000000 };
  assert.equal(decodeLife(clone(overItem), 0), null);

  const manyGoals = sampleLife();
  manyGoals.goals = Array.from({ length: 33 }, (_, index) => ({
    id: `goal-${index + 1}`, status: 'available' as const, since: 0,
  }));
  assert.equal(decodeLife(clone(manyGoals), 0), null);

  const dupCommitments = sampleLife();
  dupCommitments.commitments = ['same', 'same'];
  assert.equal(decodeLife(clone(dupCommitments), 0), null);

  const manyCommitments = sampleLife();
  manyCommitments.commitments = Array.from({ length: 17 }, (_, index) => `c-${index + 1}`);
  assert.equal(decodeLife(clone(manyCommitments), 0), null);

  const rich = sampleLife();
  rich.cash = 10000000;
  assert.equal(decodeLife(clone(rich), 0), null);
});

test('[M1] decodeLife 拒绝 due 规则与状态组合错误', () => {
  const availableWithDue = sampleLife();
  availableWithDue.goals[0] = { id: 'promotion', status: 'available', since: 0, due: 3 };
  assert.equal(decodeLife(clone(availableWithDue), 5), null, 'available 不得带 due');

  const pursuingNoDue = sampleLife();
  pursuingNoDue.goals[0] = { id: 'promotion', status: 'pursuing', since: 0 };
  assert.equal(decodeLife(clone(pursuingNoDue), 5), null, 'pursuing 必填 due');

  const cooldownEarly = sampleLife();
  cooldownEarly.goals[0] = { id: 'promotion', status: 'cooldown', since: 4, due: 2 };
  assert.equal(decodeLife(clone(cooldownEarly), 5), null, 'due 不得早于 since');

  const lockedNoReason = sampleLife();
  lockedNoReason.goals[0] = { id: 'promotion', status: 'locked', since: 0 };
  assert.equal(decodeLife(clone(lockedNoReason), 5), null, 'locked 必填 reason');

  const futureSince = sampleLife();
  futureSince.goals[0] = { id: 'promotion', status: 'available', since: 6 };
  assert.equal(decodeLife(clone(futureSince), 5), null, 'since 不得晚于当前回合');
});

test('[M1] decodeLife 拒绝 work/until 与 history 违规', () => {
  const overworkNoUntil = sampleLife();
  overworkNoUntil.work = 'overwork';
  assert.equal(decodeLife(clone(overworkNoUntil), 5), null, '非正常 work 必填 until');

  const normalWithUntil = sampleLife();
  normalWithUntil.until = 3;
  assert.equal(decodeLife(clone(normalWithUntil), 5), null, 'normal 不得带 until');

  const dupHistory = sampleLife();
  dupHistory.history = [
    { turn: 1, eventId: 'urban-review', choiceId: 'apply' },
    { turn: 3, eventId: 'urban-review', choiceId: 'apply' },
  ];
  assert.equal(decodeLife(clone(dupHistory), 5), null, 'history 按 eventId+choiceId 防重');

  const unsortedHistory = sampleLife();
  unsortedHistory.history = [
    { turn: 3, eventId: 'urban-review', choiceId: 'apply' },
    { turn: 1, eventId: 'urban-overtime', choiceId: 'stay' },
  ];
  assert.equal(decodeLife(clone(unsortedHistory), 5), null, 'history 须按回合排序');

  const manyHistory = sampleLife();
  manyHistory.history = Array.from({ length: 129 }, (_, index) => ({
    turn: index, eventId: `ev-${index}`, choiceId: 'go',
  }));
  assert.equal(decodeLife(clone(manyHistory), 200), null, 'history 上限 128');
});

test('[M1] 未来目录与未来契约只读保护', () => {
  const futureCatalog = clone(sampleLife()) as { catalog: string };
  futureCatalog.catalog = 'urban-v2';
  assert.equal(decodeLife(clone(futureCatalog), 0), null);

  const futureContract = clone(sampleLife()) as { contract: number };
  futureContract.contract = 2;
  assert.equal(decodeLife(clone(futureContract), 0), null);
});

test('[M1] 非法 life 拒绝写入并保留原档', () => {
  const storage = memoryStorage();
  const state = newPhase1Game(9);
  assert.equal(saveGame(storage, 'm1-33', state).ok, true);
  const tampered = clone(state);
  tampered.life!.items = Object.fromEntries(
    Array.from({ length: 33 }, (_, index) => [`item-${index + 1}`, 1]),
  );
  const saved = saveGame(storage, 'm1-33', tampered);
  assert.equal(saved.ok, false, '33 项物品必须拒绝写入');
  const loaded = loadGameResult(storage, 'm1-33');
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.value, state, '拒绝写入必须保留原档');
});
