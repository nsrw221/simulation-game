import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, decideGrowthAutoAction } from './core/engine.js';
import { GameSession } from './core/session.js';
import type { ModeDriver } from './core/driver.js';
import { CULTIVATION_REQUIREMENTS_UNITS, isGrowthRulesState } from './core/growth-rules.js';
import { nextRandom } from './core/rng.js';
import { saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { ActionIntent, GrowthState, WorldState } from './core/types.js';
import { cultivationScenario } from './scenarios/cultivation.js';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function growthOf(state: WorldState): GrowthState {
  assert.ok(state.growth);
  return state.growth;
}

function freshGrowth(seed: number): WorldState {
  return createGame(cultivationScenario, 'local', seed, { growthRules: 'v2' });
}

function readyState(seed: number): WorldState {
  const state = freshGrowth(seed);
  const player = state.characters[state.playerId];
  growthOf(state).cultivation = CULTIVATION_REQUIREMENTS_UNITS[0];
  growthOf(state).prepared = true;
  player.stats = { health: 80, spirit: 40, comprehension: 50, mindset: 50 };
  return state;
}

function findRoll(min: number, max: number): number {
  for (let seed = 1; seed < 200000; seed += 1) {
    const { value } = nextRandom(seed);
    if (value >= min && value < max) return seed;
  }
  throw new Error('没有找到目标掷骰');
}

interface DriverCalls {
  interpret: number;
  narrate: number;
  present: number;
}

function stubDriver(calls: DriverCalls): ModeDriver {
  return {
    mode: 'local',
    async presentTurn(state) {
      calls.present += 1;
      return {
        presentation: {
          title: '测试事件',
          narration: '测试叙述',
          source: 'local',
          choices: [{ id: 'choice-a', label: '继续', outcomeText: '继续', effect: {} }],
        },
        nextRngState: state.rngState,
      };
    },
    async presentAutoTurn() {
      throw new Error('本测试不应走看海普通过程');
    },
    async interpretAction(_state, _scenario, text): Promise<ActionIntent> {
      calls.interpret += 1;
      return { text, actionType: 'other', approach: text };
    },
    async narrateAction() {
      calls.narrate += 1;
      return { title: '自由行动 · 专修', narration: '你按法门静坐专修。' };
    },
  };
}

function sessionFor(state: WorldState, createDriver: () => ModeDriver) {
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', state).ok, true);
  const session = new GameSession({
    storage,
    saveKey: 'save',
    resolveScenario: () => cultivationScenario,
    initialWorldId: 'cultivation',
    createDriver,
  });
  return { session, storage };
}

test('自由行动输入「突破」只返回只读预览，不改档、不耗随机数、不调用驱动', async () => {
  const state = readyState(5);
  state.pending = {
    title: '待选事件',
    narration: '尚未选择',
    source: 'local',
    choices: [{ id: 'choice-a', label: '继续', outcomeText: '继续', effect: {} }],
  };
  let created = 0;
  const { session, storage } = sessionFor(state, () => {
    created += 1;
    throw new Error('预览不应创建驱动');
  });
  const before = structuredClone(session.getState());
  const rawBefore = storage.getItem('save');
  const preview = await session.submitAction('突破');
  assert.equal(preview.ok, true);
  assert.ok(preview.value);
  assert.equal(preview.value.allowed, true);
  assert.equal(preview.value.discardPending, true);
  assert.equal(created, 0);
  assert.deepEqual(session.getState(), before);
  assert.equal(storage.getItem('save'), rawBefore);
  assert.equal(session.getState()?.rngState, state.rngState);
  session.dispose();
});

test('自由行动输入「修炼」走同一专修指令并生成动作记录，不额外掷判定骰', async () => {
  const state = freshGrowth(6);
  const calls: DriverCalls = { interpret: 0, narrate: 0, present: 0 };
  const { session } = sessionFor(state, () => stubDriver(calls));
  const result = await session.submitAction('修炼');
  assert.equal(result.ok, true);
  const after = session.getState()!;
  assert.equal(isGrowthRulesState(after), true);
  assert.equal(growthOf(after).prepared, true);
  assert.equal(growthOf(after).cultivation, 4);
  assert.equal(after.turn, 1);
  assert.equal(after.rngState, state.rngState);
  assert.equal(calls.interpret >= 1, true);
  assert.equal(calls.narrate >= 1, true);
  assert.ok(after.timeline.at(-1)?.action);
  assert.equal(after.timeline.at(-1)?.action?.check.chance, 1);
  assert.equal(after.timeline.at(-1)?.action?.check.roll, 1);
  assert.ok(after.pending);
  session.dispose();
});

test('手动会话路径：两次专修到炼气圆满，再确认突破进入筑基', async () => {
  const successSeed = findRoll(0, 0.5);
  const state = freshGrowth(successSeed);
  const calls: DriverCalls = { interpret: 0, narrate: 0, present: 0 };
  const { session } = sessionFor(state, () => stubDriver(calls));

  assert.equal((await session.growthTrain()).ok, true);
  assert.equal(growthOf(session.getState()!).prepared, true);
  assert.equal((await session.growthTrain()).ok, true);
  assert.equal(growthOf(session.getState()!).cultivation, 48);
  const ready = session.getState()!;
  const result = await session.growthConfirmBreakthrough({ turn: ready.turn, runId: ready.runId });
  assert.equal(result.ok, true);
  const after = session.getState()!;
  assert.equal(after.characters[after.playerId].realmIndex, 1);
  assert.equal(growthOf(after).cultivation, 0);
  assert.equal(growthOf(after).prepared, false);
  assert.equal(after.timeline.filter((entry) => entry.title === '专修').length, 2);
  assert.ok(after.timeline.some((entry) => entry.title === '闭关突破' && /成功/.test(entry.outcome ?? '')));
  assert.ok(calls.present >= 2);
  session.dispose();
});

test('看海会话路径：未备齐时连续专修，备齐后下一步自动突破一次', async () => {
  const successSeed = findRoll(0, 0.5);
  const state = freshGrowth(successSeed);
  state.autoPlay = true;
  let created = 0;
  const { session } = sessionFor(state, () => {
    created += 1;
    throw new Error('看海专修/自动突破不应创建驱动');
  });

  assert.equal((await session.stepAuto()).ok, true);
  assert.equal(session.getState()!.autoPlay, true);
  assert.equal(growthOf(session.getState()!).prepared, true);
  assert.equal(growthOf(session.getState()!).cultivation, 4);
  assert.equal((await session.stepAuto()).ok, true);
  assert.equal(growthOf(session.getState()!).cultivation, 48);
  assert.equal(session.getState()!.characters[session.getState()!.playerId].realmIndex, 0);
  assert.equal((await session.stepAuto()).ok, true);
  const after = session.getState()!;
  assert.equal(after.characters[after.playerId].realmIndex, 1);
  assert.equal(created, 0);
  assert.equal(after.timeline.filter((entry) => entry.title === '闭关突破').length, 1);
  session.dispose();
});

test('看海决策:恢复期与灵力不足只走普通行动，条件齐备才自动突破', () => {
  const ready = readyState(findRoll(0, 0.5));
  assert.equal(decideGrowthAutoAction(ready, cultivationScenario), 'breakthrough');
  const recovering = structuredClone(ready);
  growthOf(recovering).recovery = { kind: 'qi', remainingWeeks: 1 };
  assert.equal(decideGrowthAutoAction(recovering, cultivationScenario), 'ordinary');
  const poor = structuredClone(ready);
  poor.characters[poor.playerId].stats.spirit = 14;
  assert.equal(decideGrowthAutoAction(poor, cultivationScenario), 'ordinary');
  const unprepared = freshGrowth(3);
  assert.equal(decideGrowthAutoAction(unprepared, cultivationScenario), 'train');
  const forbidden = { ...cultivationScenario, allowBreakthrough: false };
  assert.equal(decideGrowthAutoAction(ready, forbidden), 'ordinary');
});

test('看海回归：prepared 已置位后下一步继续专修到修为上限，不重复准备', async () => {
  const successSeed = findRoll(0, 0.5);
  const state = freshGrowth(successSeed);
  state.autoPlay = true;
  growthOf(state).prepared = true;
  growthOf(state).cultivation = 4;
  let created = 0;
  const { session } = sessionFor(state, () => {
    created += 1;
    throw new Error('本回归不应创建驱动');
  });
  assert.equal(decideGrowthAutoAction(state, cultivationScenario), 'train');
  assert.equal((await session.stepAuto()).ok, true);
  const afterTrain = session.getState()!;
  assert.equal(growthOf(afterTrain).prepared, true);
  assert.equal(growthOf(afterTrain).cultivation, 48, '已准备后必须继续专修，不能停在每周重做准备的循环');
  assert.equal((await session.stepAuto()).ok, true);
  assert.equal(session.getState()!.characters[session.getState()!.playerId].realmIndex, 1);
  assert.equal(created, 0);
  session.dispose();
});

test('确认防重：并发确认只允许一次，过期回合/局标识会被拒绝', async () => {
  const successSeed = findRoll(0, 0.5);
  const state = readyState(successSeed);
  const calls: DriverCalls = { interpret: 0, narrate: 0, present: 0 };
  const { session } = sessionFor(state, () => stubDriver(calls));
  const current = session.getState()!;
  const expected = { turn: current.turn, runId: current.runId };
  const [first, second] = await Promise.all([
    session.growthConfirmBreakthrough(expected),
    session.growthConfirmBreakthrough(expected),
  ]);
  const successes = [first, second].filter((result) => result.ok).length;
  assert.equal(successes, 1);
  assert.equal(session.getState()!.characters[session.getState()!.playerId].realmIndex, 1);
  assert.equal(session.getState()!.timeline.filter((entry) => entry.title === '闭关突破').length, 1);
  session.dispose();

  const staleState = readyState(successSeed);
  const staleCalls: DriverCalls = { interpret: 0, narrate: 0, present: 0 };
  const stale = sessionFor(staleState, () => stubDriver(staleCalls));
  const before = stale.session.getState()!;
  assert.equal((await stale.session.growthConfirmBreakthrough({ turn: before.turn, runId: before.runId })).ok, true);
  const staleResult = await stale.session.growthConfirmBreakthrough({ turn: before.turn, runId: before.runId });
  assert.equal(staleResult.ok, false);
  assert.match(staleResult.error ?? '', /预览已过期|处理上一回合|灵力|修为|准备/);
  stale.session.dispose();
});

test('旧的直接 breakthrough 对成长新局拒绝对话并保持状态', async () => {
  const state = readyState(findRoll(0, 0.5));
  const { session, storage } = sessionFor(state, () => stubDriver({ interpret: 0, narrate: 0, present: 0 }));
  const before = structuredClone(session.getState());
  const rawBefore = storage.getItem('save');
  const result = session.breakthrough();
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /预览|确认/);
  assert.deepEqual(session.getState(), before);
  assert.equal(storage.getItem('save'), rawBefore);
  session.dispose();
});

test('确认突破写盘失败时保留原待选、随机数与旧状态', async () => {
  const successSeed = findRoll(0, 0.5);
  const state = readyState(successSeed);
  state.pending = {
    title: '待选事件',
    narration: '尚未选择',
    source: 'local',
    choices: [{ id: 'choice-a', label: '继续', outcomeText: '继续', effect: {} }],
  };
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', state).ok, true);
  let failWrites = false;
  const gatedStorage: KeyValueStorage = {
    getItem: (key) => storage.getItem(key),
    setItem: (key, value) => {
      if (failWrites) throw new Error('磁盘已满');
      storage.setItem(key, value);
    },
    removeItem: (key) => storage.removeItem(key),
  };
  const session = new GameSession({
    storage: gatedStorage,
    saveKey: 'save',
    resolveScenario: () => cultivationScenario,
    initialWorldId: 'cultivation',
    createDriver: () => stubDriver({ interpret: 0, narrate: 0, present: 0 }),
  });
  const before = structuredClone(session.getState());
  const rawBefore = storage.getItem('save');
  failWrites = true;
  const result = await session.growthConfirmBreakthrough({
    turn: before!.turn,
    runId: before!.runId,
  });
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /存档写入失败|磁盘已满/);
  assert.deepEqual(session.getState(), before);
  assert.equal(session.getState()?.rngState, before!.rngState);
  assert.equal(storage.getItem('save'), rawBefore);
  session.dispose();
});

test('GameSession 遇到 v3 未知版本时保留原档、禁止开始新游戏', async () => {
  const state = freshGrowth(1);
  const storage = memoryStorage();
  const raw = JSON.stringify({ ...state, version: 3 });
  storage.setItem('save', raw);
  const session = new GameSession({
    storage,
    saveKey: 'save',
    resolveScenario: () => cultivationScenario,
    initialWorldId: 'cultivation',
    createDriver: () => stubDriver({ interpret: 0, narrate: 0, present: 0 }),
  });
  assert.equal(session.getSnapshot().loadStatus, 'unsupported');
  const started = await session.start('local');
  assert.equal(started.ok, false);
  assert.match(started.error ?? '', /存档版本较新或不受支持/);
  assert.equal(storage.getItem('save'), raw);
  session.dispose();
});
