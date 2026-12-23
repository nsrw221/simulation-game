import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { createLifeState, decodeLife } from './core/life-contract.js';
import { decodeWorldState, loadGameResult, saveGame, unsupportedWorldVersion } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { LifeCauseRecord, LifeOpportunity, LifeState, WorldState } from './core/types.js';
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
    contract: 2,
    catalog: 'urban-v2',
    stories: true,
    goals: [
      { id: 'promotion', status: 'available', since: 0 },
      { id: 'project', status: 'available', since: 0 },
    ],
    cash: 0,
    debt: 0,
    items: {},
    commitments: [],
    opportunities: [],
    competitions: [],
    outcomes: [],
    evaluations: [],
    causes: [],
    npcPlans: [
      { npcId: 'npc-mentor', goalId: 'dept-performance', planId: 'mentor-trainee', stage: 0, progress: 0, dueTurn: 4, causeIds: [] },
      { npcId: 'npc-peer', goalId: 'peer-promotion', planId: 'peer-project', stage: 0, progress: 0, dueTurn: 4, causeIds: [] },
      { npcId: 'npc-friend', goalId: 'old-friendship', planId: 'friend-contact', stage: 0, progress: 50, dueTurn: 4, causeIds: [] },
    ],
    work: 'normal',
    history: [],
  });
  assert.ok(state.characters['npc-peer'] && state.characters['npc-friend'], '三 NPC 应入册');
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
  futureCatalog.catalog = 'urban-v3';
  assert.equal(decodeLife(clone(futureCatalog), 0), null);

  const futureContract = clone(sampleLife()) as { contract: number };
  futureContract.contract = 3;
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

test('[M1返修] 未来目录与契约的 v6 主档只读保护:读 unsupported、写拒绝、主备不变', () => {
  for (const tamper of [
    (life: LifeState) => { life.catalog = 'urban-v3' as LifeState['catalog']; },
    (life: LifeState) => { life.contract = 3 as LifeState['contract']; },
  ]) {
    const storage = memoryStorage();
    const first = newPhase1Game(21);
    const second = newPhase1Game(22);
    assert.equal(saveGame(storage, 'k', first).ok, true);
    assert.equal(saveGame(storage, 'k', second).ok, true, '第二次写入应产生正常备份');

    const tampered = clone(second);
    tamper(tampered.life);
    storage.setItem('k', JSON.stringify({
      format: 'simulation-game/envelope',
      envelopeVersion: 1,
      savedAt: new Date().toISOString(),
      payload: tampered,
    }));
    const primaryBefore = storage.getItem('k');
    const backupBefore = storage.getItem('k:backup');

    const loaded = loadGameResult(storage, 'k');
    assert.equal(loaded.status, 'unsupported', '未知目录/未来契约必须读为 unsupported');
    assert.equal(loaded.value, null);

    const third = newPhase1Game(23);
    const saved = saveGame(storage, 'k', third);
    assert.equal(saved.ok, false, '未知目录/未来契约必须拒绝写入');
    assert.equal(storage.getItem('k'), primaryBefore, '主档必须保持不变');
    assert.equal(storage.getItem('k:backup'), backupBefore, '备份必须保持不变');
  }
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function withPending(raw: Record<string, unknown>): any {
  const base = clone(newPhase1Game());
  base.pending = {
    eventId: 'urban-overtime',
    title: '加班夜',
    narration: '楼道里的灯还亮着。',
    choices: [
      { id: 'stay', label: '再盯一会儿', outcomeText: '问题解决了。', effect: {} },
      { id: 'leave', label: '准点下班', outcomeText: '你按时离开。', effect: {} },
    ],
    source: 'local',
  };
  return base;
}

test('[M1返修] v6 读取侧拒绝非法待选:空事件ID/重复选项ID/选项事件不匹配/清洗漂移', () => {
  const validPending = withPending({});
  assert.notEqual(decodeWorldState(validPending), null, '合法待选必须可读');

  const emptyEventId = withPending({});
  emptyEventId.pending.eventId = '';
  assert.equal(decodeWorldState(emptyEventId), null);

  const duplicateIds = withPending({});
  duplicateIds.pending.choices[1].id = duplicateIds.pending.choices[0].id;
  assert.equal(decodeWorldState(duplicateIds), null);

  const blankId = withPending({});
  delete blankId.pending.choices[0].id;
  assert.equal(decodeWorldState(blankId), null);

  const mismatchEvent = withPending({});
  mismatchEvent.pending.choices[0].eventId = 'fantasy-patrol';
  assert.equal(decodeWorldState(mismatchEvent), null);

  const drifted = withPending({});
  drifted.pending.choices[0].hacked = true;
  assert.equal(decodeWorldState(drifted), null, '清洗前后变化的待选必须拒绝');
});

test('[M1返修] v6 读取侧快照必须无损,漂移拒绝', () => {
  const base = clone(newPhase1Game());
  assert.notEqual(decodeWorldState(base), null);
  const drifted = clone(base);
  drifted.worldSnapshot.hacked = true;
  assert.equal(decodeWorldState(drifted), null, '快照清洗漂移必须拒绝');
});

test('[M1返修] decodeLife 拒绝重复目标 ID、未来 history 回合与非法当前回合', () => {
  const duplicateGoalId = sampleLife();
  duplicateGoalId.goals = [
    { id: 'promotion', status: 'available', since: 0 },
    { id: 'promotion', status: 'achieved', since: 1 },
  ];
  assert.equal(decodeLife(clone(duplicateGoalId), 5), null);

  const futureHistory = sampleLife();
  futureHistory.history = [{ turn: 6, eventId: 'urban-review', choiceId: 'apply' }];
  assert.equal(decodeLife(clone(futureHistory), 5), null, 'history 不得晚于当前回合');
  futureHistory.history = [{ turn: 5, eventId: 'urban-review', choiceId: 'apply' }];
  assert.deepEqual(decodeLife(clone(futureHistory), 5)?.history, futureHistory.history, '当回合记录允许');

  const valid = sampleLife();
  assert.equal(decodeLife(clone(valid), -1), null);
  assert.equal(decodeLife(clone(valid), 1000001), null);
  assert.equal(decodeLife(clone(valid), 1.5), null);
});

test('[M1返修] decodeLife 拒绝数组冒充 work 状态、超长 reason/commitments 与控制字符', () => {
  const arrayWork = clone(sampleLife()) as { work: unknown };
  arrayWork.work = ['normal'];
  assert.equal(decodeLife(clone(arrayWork), 0), null);

  const arrayEnumGoal = sampleLife();
  arrayEnumGoal.goals = [{ id: 'promotion', status: ['available'] as unknown as LifeState['goals'][number]['status'], since: 0 }];
  assert.equal(decodeLife(clone(arrayEnumGoal), 0), null);

  const longReason = sampleLife();
  longReason.goals = [{ id: 'promotion', status: 'locked', since: 0, reason: 'x'.repeat(61) }];
  assert.equal(decodeLife(clone(longReason), 5), null);
  longReason.goals = [{ id: 'promotion', status: 'locked', since: 0, reason: 'x'.repeat(60) }];
  assert.notEqual(decodeLife(clone(longReason), 5), null, '60 字 reason 允许');

  const longCommitment = sampleLife();
  longCommitment.commitments = ['c'.repeat(61)];
  assert.equal(decodeLife(clone(longCommitment), 0), null);

  const controlChar = sampleLife();
  controlChar.goals = [{ id: 'promo\ttion', status: 'available', since: 0 }];
  assert.equal(decodeLife(clone(controlChar), 0), null);
});

test('[M1] 带恢复回合时也拒绝数组伪装的工作状态', () => {
  for (const work of [['normal'], ['resting'], { toString: null }]) {
    assert.equal(decodeLife({ ...sampleLife(), work, until: 2 }, 0), null);
  }
});

test('[M2.2-A] 合法非空 v2 图谱往返无损', () => {
  const life = JSON.parse(JSON.stringify(createLifeState(true))) as LifeState;
  life.causes = [
    { id: 'cause-0-1', turn: 0, kind: 'state', change: [{ path: 'cash', before: 0, after: 100 }], causeIds: [], visibility: 'public' },
    { id: 'cause-1-1', turn: 1, kind: 'opportunity', change: [], result: 'opp-review', causeIds: ['cause-0-1'], visibility: 'public' },
  ];
  life.opportunities = [{
    id: 'opp-review', goalId: 'promotion', stage: 'review', status: 'offered',
    since: 1, windowTurns: 2, windowLeft: 2, qualifiedWait: 0, causeIds: ['cause-1-1'],
  }];
  life.competitions = [{
    id: 'comp-a', opportunityId: 'opp-review', actorIds: ['player', 'npc-peer'],
    criteria: ['skill'], causeIds: ['cause-1-1'],
  }];
  life.outcomes = [{
    id: 'out-a', routeId: 'career', competitionId: 'comp-a', result: 'achieved',
    factIds: ['cause-0-1'], causeIds: ['cause-1-1'],
  }];
  life.evaluations = [{
    routeId: 'career', initiated: true, completion: 80,
    factIds: ['out-a', 'cause-0-1'], causeIds: ['cause-1-1'], rank: 'A', rewardTier: 'A',
  }];
  life.npcPlans = [{
    npcId: 'npc-peer', goalId: 'peer-promotion', planId: 'plan-a',
    stage: 1, progress: 25, dueTurn: 4, causeIds: ['cause-1-1'],
  }];
  const decoded = decodeLife(JSON.parse(JSON.stringify(life)), 1);
  assert.deepEqual(decoded, life);
});

test('[M2.2-A] v2 非法图谱逐项拒绝且失败有公开原因', () => {
  const base = () => JSON.parse(JSON.stringify(createLifeState(false))) as LifeState;
  const cause = (id: string, parents: string[] = [], turn = 0): LifeCauseRecord =>
    ({ id, turn, kind: 'state', change: [], causeIds: parents, visibility: 'public' });
  const opp: LifeOpportunity = {
    id: 'opp-test', goalId: 'promotion', stage: 'review', status: 'offered',
    since: 0, windowTurns: 1, windowLeft: 1, qualifiedWait: 0, causeIds: [],
  };
  const cases: [string, (l: LifeState) => void][] = [
    ['缺六数组任一项', (l) => { delete l.causes; }],
    ['因果同回合环', (l) => { l.causes = [cause('cause-a', ['cause-b']), cause('cause-b', ['cause-a'])]; }],
    ['因果未来回合', (l) => { l.causes = [cause('cause-a', [], 1)]; }],
    ['因果重复 ID', (l) => { l.causes = [cause('cause-a'), cause('cause-a')]; }],
    ['数组伪装枚举', (l) => { l.opportunities = [{ ...opp, status: ['offered'] } as never]; }],
    ['机会引用缺失目标', (l) => { l.opportunities = [{ ...opp, goalId: 'missing' }]; }],
    ['windowLeft 超窗口', (l) => { l.opportunities = [{ ...opp, windowLeft: 3, windowTurns: 1 }]; }],
    ['qualifying 窗口非零', (l) => { l.opportunities = [{ ...opp, status: 'qualifying', windowLeft: 1 }]; }],
    ['机会 since 未来', (l) => { l.opportunities = [{ ...opp, since: 5 }]; }],
    ['评价 factIds 悬空', (l) => { l.evaluations = [{ routeId: 'stable', initiated: true, completion: 100, rank: 'S', rewardTier: 'S', factIds: ['missing'], causeIds: [] }]; }],
    ['竞争引用缺失机会', (l) => { l.competitions = [{ id: 'comp-a', opportunityId: 'missing', actorIds: ['player'], criteria: ['skill'], causeIds: [] }]; }],
    ['NPC 重复', (l) => { l.npcPlans = [
      { npcId: 'npc-a', goalId: 'g', planId: 'p1', stage: 0, progress: 0, dueTurn: 1, causeIds: [] },
      { npcId: 'npc-a', goalId: 'g', planId: 'p2', stage: 0, progress: 0, dueTurn: 1, causeIds: [] },
    ]; }],
    ['路线评价重复', (l) => { l.evaluations = [
      { routeId: 'career', initiated: false, completion: 0, rank: 'C', rewardTier: 'C', factIds: [], causeIds: [] },
      { routeId: 'career', initiated: false, completion: 0, rank: 'C', rewardTier: 'C', factIds: [], causeIds: [] },
    ]; }],
  ];
  for (const [name, tamper] of cases) {
    const life = base();
    tamper(life);
    assert.equal(decodeLife(JSON.parse(JSON.stringify(life)), 0), null, name);
  }
});

test('[M2.2-A] 旧 (1,urban-v1) 档原样读写且不带六数组', () => {
  const legacy = {
    contract: 1, catalog: 'urban-v1', stories: false,
    goals: [{ id: 'promotion', status: 'available', since: 0 }],
    cash: 10, debt: 0, items: {}, commitments: [], work: 'normal', history: [],
  };
  const decoded = decodeLife(JSON.parse(JSON.stringify(legacy)), 0);
  assert.deepEqual(decoded, legacy, 'v1 档原样解码,不升级不加键');
  const withArrays = { ...legacy, opportunities: [] };
  assert.equal(decodeLife(JSON.parse(JSON.stringify(withArrays)), 0), null, 'v1 携带 v2 键拒绝');
  assert.equal(decodeLife({ ...legacy, contract: 2 }, 0), null, '混配 (2,urban-v1) 拒绝');
  assert.equal(decodeLife({ ...legacy, catalog: 'urban-v2' }, 0), null, '混配 (1,urban-v2) 拒绝');
});

test('[M2.2-A] 混配主档与备份存储级只读保护,写拒绝原内容不变', () => {
  for (const tamper of [
    (life: LifeState) => { life.contract = 2 as LifeState['contract']; },
    (life: LifeState) => { life.catalog = 'urban-v2' as LifeState['catalog']; },
  ]) {
    const storage = memoryStorage();
    const first = newPhase1Game(21);
    const second = newPhase1Game(22);
    assert.equal(saveGame(storage, 'k', first).ok, true);
    assert.equal(saveGame(storage, 'k', second).ok, true);
    // 构造混配档:contract=2/catalog=urban-v1 或 contract=1/catalog=urban-v2。
    const legacy = JSON.parse(JSON.stringify(second)) as Record<string, unknown>;
    const life = legacy.life as Record<string, unknown>;
    delete life.opportunities; delete life.competitions; delete life.outcomes;
    delete life.evaluations; delete life.causes; delete life.npcPlans;
    life.contract = 1; life.catalog = 'urban-v1';
    tamper(life as unknown as LifeState);
    storage.setItem('k', JSON.stringify({
      format: 'simulation-game/envelope', envelopeVersion: 1,
      savedAt: new Date().toISOString(), payload: legacy,
    }));
    const primaryBefore = storage.getItem('k');
    const backupBefore = storage.getItem('k:backup');
    const loaded = loadGameResult(storage, 'k');
    assert.equal(loaded.status, 'unsupported', '混配必须读为 unsupported');
    assert.equal(loaded.value, null);
    assert.equal(saveGame(storage, 'k', newPhase1Game(23)).ok, false, '混配必须拒绝写入');
    assert.equal(storage.getItem('k'), primaryBefore, '主档字节不变');
    assert.equal(storage.getItem('k:backup'), backupBefore, '备份字节不变');
  }
});

test('[M2.2-A] 旧 (1,urban-v1) 档 save/load 后待选与 RNG 原样', async () => {
  const scenario = urbanScenario();
  const legacyLife = {
    contract: 1, catalog: 'urban-v1', stories: true,
    goals: [
      { id: 'promotion', status: 'available', since: 0 },
      { id: 'project', status: 'available', since: 0 },
    ],
    cash: 10, debt: 0, items: {}, commitments: [], work: 'normal', history: [],
  };
  const base = createGame(scenario, 'local', 5, { phase1Rules: true, storyEvents: true });
  const legacy = { ...base, life: legacyLife } as WorldState;
  const driver = new LocalDriver();
  const turn = await driver.presentTurn(legacy, scenario);
  const pendingState: WorldState = { ...legacy, pending: turn.presentation, rngState: turn.nextRngState };
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'legacy', pendingState).ok, true, 'v1 待选档必须可写');
  const loaded = loadGameResult(storage, 'legacy');
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.value, pendingState, 'v1 档待选与 RNG 原样往返');
  assert.equal(loaded.value!.life!.contract, 1, 'v1 档不升级');
});

test('[M2.2-A] 边界回归:评价父因 16、机会原因不晚于出现、结果禁止自证环', () => {
  const base = () => JSON.parse(JSON.stringify(createLifeState(false))) as LifeState;
  // 评价 causeIds 上限 16:9 与 16 通过,17 拒绝
  for (const count of [9, 16]) {
    const life = base();
    life.causes = Array.from({ length: count }, (_, index) => ({
      id: `cause-${index}`, turn: 0, kind: 'state' as const, change: [], causeIds: [], visibility: 'public' as const,
    }));
    life.evaluations = [{
      routeId: 'career', initiated: true, completion: 80,
      factIds: ['cause-0'], causeIds: life.causes.map((cause) => cause.id), rank: 'A', rewardTier: 'A',
    }];
    assert.notEqual(decodeLife(JSON.parse(JSON.stringify(life)), 0), null, `父因 ${count} 应通过`);
  }
  const over = base();
  over.causes = Array.from({ length: 17 }, (_, index) => ({
    id: `cause-${index}`, turn: 0, kind: 'state' as const, change: [], causeIds: [], visibility: 'public' as const,
  }));
  over.evaluations = [{
    routeId: 'career', initiated: true, completion: 80,
    factIds: ['cause-0'], causeIds: over.causes.map((cause) => cause.id), rank: 'A', rewardTier: 'A',
  }];
  assert.equal(decodeLife(JSON.parse(JSON.stringify(over)), 0), null, '父因 17 应拒绝');

  // 机会引用原因必须不晚于机会出现
  const future = base();
  future.causes = [{ id: 'cause-late', turn: 3, kind: 'state', change: [], causeIds: [], visibility: 'public' }];
  future.opportunities = [{
    id: 'opp-a', goalId: 'promotion', stage: 'review', status: 'offered',
    since: 1, windowTurns: 2, windowLeft: 2, qualifiedWait: 0, causeIds: ['cause-late'],
  }];
  assert.equal(decodeLife(JSON.parse(JSON.stringify(future)), 3), null, '晚于出现回合的原因应拒绝');

  // 结果 factIds 禁止自证/互证:只能引用 cause 或排在前面结果
  const self = base();
  self.outcomes = [{ id: 'out-a', routeId: 'career', result: 'achieved', factIds: ['out-a'], causeIds: [] }];
  assert.equal(decodeLife(JSON.parse(JSON.stringify(self)), 0), null, '结果自证应拒绝');
  const mutual = base();
  mutual.outcomes = [
    { id: 'out-a', routeId: 'career', result: 'achieved', factIds: ['out-b'], causeIds: [] },
    { id: 'out-b', routeId: 'career', result: 'achieved', factIds: ['out-a'], causeIds: [] },
  ];
  assert.equal(decodeLife(JSON.parse(JSON.stringify(mutual)), 0), null, '结果互证环应拒绝');
  const chain = base();
  chain.causes = [{ id: 'cause-1', turn: 0, kind: 'state', change: [], causeIds: [], visibility: 'public' }];
  chain.outcomes = [
    { id: 'out-a', routeId: 'career', result: 'achieved', factIds: ['cause-1'], causeIds: [] },
    { id: 'out-b', routeId: 'career', result: 'achieved', factIds: ['out-a'], causeIds: [] },
  ];
  assert.notEqual(decodeLife(JSON.parse(JSON.stringify(chain)), 0), null, '引用 cause 与前面结果应通过');
});
