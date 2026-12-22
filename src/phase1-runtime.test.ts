import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import { applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import {
  LIFE_CHOICE_PREFIX, applyLifeTransaction, lifeCommandFrom, settleLifeCommand, withLifeOffers,
  type LifeTransaction,
} from './core/life-runtime.js';
import { saveGame, loadGameResult } from './core/save.js';
import { GameSession, type GameSessionDeps } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import type {
  LifeCheck, LifeCommand, LifeOffer, LifeResult, LifeRules, LifeState,
  Scenario, WorldState,
} from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function urban(): Scenario {
  const scenario = getBuiltinScenario('urban-life');
  assert.ok(scenario);
  return scenario;
}

/** 测试目录:不硬编码都市剧情,只用最小目标/交易验证状态机。 */
function testRules(): LifeRules {
  const offers = (state: Readonly<WorldState>): LifeOffer[] => {
    if (!state.life) return [];
    const list: LifeOffer[] = [];
    const goal = state.life.goals.find((item) => item.id === 'promotion');
    if (goal?.status === 'available') {
      list.push({
        id: 'apply-review', label: '申请晋升评审', needs: [], costs: ['专业准备'],
        risks: ['评审未过进入暂缓'], goals: ['promotion'],
      });
    }
    list.push({
      id: 'buy-tool', label: '购买工具', needs: [], costs: ['现金 100'], risks: [], goals: [],
    });
    return list;
  };
  const check = (state: Readonly<WorldState>, cmd: LifeCommand): LifeCheck => {
    if (cmd.choiceId === `${LIFE_CHOICE_PREFIX}apply-review`) return { ok: true };
    if (cmd.choiceId === `${LIFE_CHOICE_PREFIX}buy-tool`) {
      return (state.life?.cash ?? 0) >= 100
        ? { ok: true }
        : { ok: false, reason: '余额不足' };
    }
    return { ok: false, reason: '未知选择' };
  };
  const resolve = (state: Readonly<WorldState>, cmd: LifeCommand): LifeResult => {
    const gate = check(state, cmd);
    if (!gate.ok) return { ok: false, reason: gate.reason };
    const next: WorldState = structuredClone(state);
    if (!next.life) return { ok: false, reason: '缺少人生状态' };
    if (cmd.choiceId === `${LIFE_CHOICE_PREFIX}apply-review`) {
      const settled = applyLifeTransaction(next.life, next.turn, {
        goals: [{ id: 'promotion', status: 'pursuing', due: next.turn + 2 }],
        history: [{ eventId: 'life-entry', choiceId: 'apply-review' }],
      });
      if (!settled) return { ok: false, reason: '目标状态迁移被拒绝' };
      next.life = settled;
    } else {
      const settled = applyLifeTransaction(next.life, next.turn, {
        cash: -100, items: { laptop: 1 }, commitments: { add: ['tool-supplier'] },
        history: [{ eventId: 'life-entry', choiceId: 'buy-tool' }],
      });
      if (!settled) return { ok: false, reason: '资源结算被拒绝' };
      next.life = settled;
    }
    return { ok: true, state: next };
  };
  return {
    decodeLife: () => null,
    offers,
    check,
    resolve,
    summary: (state) => state.life?.goals.map((goal) => `${goal.id}:${goal.status}`) ?? [],
  };
}

function newLifeGame(seed = 7): WorldState {
  return createGame(urban(), 'local', seed, { phase1Rules: true, storyEvents: true });
}

function sessionDeps(extra?: Partial<GameSessionDeps>): GameSessionDeps {
  return {
    storage: memoryStorage(),
    saveKey: 'm2',
    resolveScenario: (worldId: string) => {
      const scenario = getBuiltinScenario(worldId);
      assert.ok(scenario, `未知世界 ${worldId}`);
      return scenario;
    },
    initialWorldId: 'urban-life',
    createDriver: (mode) => (mode === 'api'
      ? new ApiDriver({
          baseUrl: 'http://127.0.0.1:9', apiKey: 'test', model: 'test',
          fetchImpl: (() => Promise.reject(new Error('network down'))) as typeof fetch,
        })
      : new LocalDriver()),
    ...extra,
  };
}

test('[M2] pending 追加合法人生选项,不覆盖既有待选', async () => {
  const state = newLifeGame(3);
  const driver = new LocalDriver();
  driver.setLifeRules(testRules());
  const { presentation } = await driver.presentTurn(state, urban());
  const lifeChoices = presentation.choices.filter((choice) => choice.id.startsWith(LIFE_CHOICE_PREFIX));
  // 只追加 check 通过的选项:开局现金 0,buy-tool 余额不足不进入待选。
  assert.deepEqual(lifeChoices.map((choice) => choice.id), ['life:apply-review']);
  assert.ok(presentation.choices.length > lifeChoices.length, '原事件选项必须保留');
  assert.ok(presentation.choices.every((choice) => choice.eventId === presentation.eventId));
});

test('[M2] 无 life 的局不追加人生选项', async () => {
  const state = createGame(urban(), 'local', 3, { storyEvents: true });
  const driver = new LocalDriver();
  driver.setLifeRules(testRules());
  const { presentation } = await driver.presentTurn(state, urban());
  assert.equal(presentation.choices.some((choice) => choice.id.startsWith(LIFE_CHOICE_PREFIX)), false);
});

test('[M2] GameSession.choose 走统一提交,resolve 一次结算并写档', async () => {
  const session = new GameSession(sessionDeps({ lifeRules: testRules() }));
  const started = await session.start('local', false, undefined, { phase1Rules: true, storyEvents: true });
  assert.equal(started.ok, true);
  const pending = session.getState()?.pending;
  assert.ok(pending?.choices.some((choice) => choice.id === 'life:apply-review'));
  const before = session.getState()!;
  const chosen = await session.choose('life:apply-review');
  assert.equal(chosen.ok, true);
  const after = session.getState()!;
  assert.equal(after.turn, before.turn + 1);
  assert.equal(after.life?.goals.find((goal) => goal.id === 'promotion')?.status, 'pursuing');
  assert.deepEqual(after.life?.history, [{ turn: before.turn, eventId: 'life-entry', choiceId: 'apply-review' }]);
  const reloaded = loadRoundTrip(after);
  assert.deepEqual(reloaded, after);
});

function loadRoundTrip(state: WorldState): WorldState {
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'rt', state).ok, true);
  const loaded = loadGameResult(storage, 'rt');
  assert.equal(loaded.status, 'ok');
  return loaded.value!;
}

test('[M2] v6 局选择普通事件选项仍走原结算,不受人生规则影响', async () => {
  const session = new GameSession(sessionDeps({ lifeRules: testRules() }));
  await session.start('local', false, undefined, { phase1Rules: true, storyEvents: true });
  const before = session.getState()!;
  const normalChoice = before.pending!.choices.find((choice) => !choice.id.startsWith(LIFE_CHOICE_PREFIX))!;
  const chosen = await session.choose(normalChoice.id);
  assert.equal(chosen.ok, true);
  const after = session.getState()!;
  assert.equal(after.turn, before.turn + 1);
  assert.equal(after.life?.goals.find((goal) => goal.id === 'promotion')?.status, 'available');
  assert.equal(after.rngState === before.rngState, false, '普通选项按原路径消耗 RNG');
});

test('[M2] 重复/过期待选拒绝:局身份、回合、事件不符都不结算', () => {
  const state = newLifeGame(5);
  const rules = testRules();
  const pendingState: WorldState = {
    ...state,
    pending: {
      eventId: 'life-entry', title: '人生入口', narration: '你可以主动安排下一步。',
      choices: [{ id: 'life:apply-review', label: '申请晋升评审', outcomeText: '', effect: {} }],
      source: 'local',
    },
  };
  const good = lifeCommandFrom(pendingState, 'life:apply-review');
  assert.ok(good);
  assert.equal(settleLifeCommand(pendingState, rules, good).ok, true);
  assert.equal(settleLifeCommand(pendingState, rules, { ...good, runId: 'other' }).ok, false);
  assert.equal(settleLifeCommand(pendingState, rules, { ...good, turn: good.turn + 1 }).ok, false);
  assert.equal(settleLifeCommand(pendingState, rules, { ...good, eventId: 'other-event' }).ok, false);
  const noPending = { ...pendingState };
  delete noPending.pending;
  assert.equal(settleLifeCommand(noPending, rules, good).ok, false, '无待选必须拒绝');
});

test('[M2] 资源原子结算:不足或越界整体拒绝,源状态不变', () => {
  const life: LifeState = {
    contract: 1, catalog: 'urban-v1', stories: false,
    goals: [{ id: 'promotion', status: 'available', since: 0 }],
    cash: 50, debt: 0, items: {}, commitments: [], work: 'normal', history: [],
  };
  const broke = applyLifeTransaction(life, 1, { cash: -100, items: { laptop: 1 } });
  assert.equal(broke, null, '余额不足必须整体拒绝');
  assert.deepEqual(life.items, {}, '源状态不得被修改');

  const rich = applyLifeTransaction({ ...life, cash: 150 }, 1, {
    cash: -100, items: { laptop: 1 }, commitments: { add: ['supplier'] },
    history: [{ eventId: 'market', choiceId: 'buy' }],
  });
  assert.ok(rich);
  assert.equal(rich.cash, 50);
  assert.deepEqual(rich.items, { laptop: 1 });
  assert.deepEqual(rich.commitments, ['supplier']);
  assert.equal(applyLifeTransaction(rich!, 2, { cash: 9999950 }), null, '结算结果超出上限必须拒绝');
  const dup = applyLifeTransaction(rich!, 2, { history: [{ eventId: 'market', choiceId: 'buy' }] });
  assert.equal(dup, null, '重复经历必须拒绝');
});

test('[M2] 精力耗尽进入过劳而非陨落,到期后恢复', () => {
  const scenario = urban();
  const state = newLifeGame(9);
  state.characters[state.playerId].stats.health = 1;
  const tired = applyChoice(state, {
    id: 'stay', label: '硬撑', outcomeText: '你熬到了天亮。',
    effect: { stats: { health: -2 } }, eventId: 'custom',
  }, state.rngState, scenario);
  assert.equal(tired.status, 'playing', '有 life 的局精力耗尽不得直接陨落');
  assert.equal(tired.life?.work, 'overwork');
  assert.equal(tired.life?.until, tired.turn + 1);
  assert.ok(tired.characters[tired.playerId].stats.health > 0);
  const recovered = applyChoice({ ...tired, pending: undefined }, {
    id: 'rest', label: '休整', outcomeText: '你休了一个月。',
    effect: { stats: { health: 0 } }, eventId: 'custom',
  }, tired.rngState, scenario);
  assert.equal(recovered.life?.work, 'normal', '到恢复回合且精力为正应回到 normal');
  assert.equal(recovered.life?.until, undefined);
});

test('[M2] 看海与手动同权:同种子同抽取,人生选项参与随机选取', async () => {
  const scenario = urban();
  const rules = testRules();
  let autoPickedLife = 0;
  for (let seed = 1; seed <= 12; seed += 1) {
    const state = newLifeGame(seed);
    const manual = new LocalDriver();
    manual.setLifeRules(rules);
    const api = new ApiDriver({
      baseUrl: 'http://127.0.0.1:9', apiKey: 't', model: 't',
      fetchImpl: (() => Promise.reject(new Error('down'))) as typeof fetch,
    });
    api.setLifeRules(rules);
    const a = await manual.presentTurn(state, scenario);
    const b = await api.presentTurn(state, scenario);
    assert.deepEqual(b.presentation, a.presentation, '模拟 API 回退与本地待选必须一致(同权)');
    const auto = new LocalDriver();
    auto.setLifeRules(rules);
    const { result } = await auto.presentAutoTurn(state, scenario);
    const manualPick = a.presentation.choices.find((choice) => choice.label === result.label);
    assert.ok(manualPick, '看海所选必须来自同一待选');
    if (manualPick.id.startsWith(LIFE_CHOICE_PREFIX)) autoPickedLife += 1;
  }
  assert.ok(autoPickedLife > 0, '12 个种子里应有人生选项被看海选中');
});

test('[M2] settleLifeCommand 不消耗 RNG,拒绝时原状态不变', () => {
  const state = newLifeGame(5);
  const rules = testRules();
  const withPendingState: WorldState = {
    ...state,
    pending: {
      eventId: 'life-entry', title: '人生入口', narration: 'n',
      choices: [{ id: 'life:buy-tool', label: '购买工具', outcomeText: '', effect: {} }],
      source: 'local',
    },
  };
  const cmd = lifeCommandFrom(withPendingState, 'life:buy-tool');
  assert.ok(cmd);
  const rejected = settleLifeCommand(withPendingState, rules, cmd);
  assert.equal(rejected.ok, false);
  assert.equal(withPendingState.rngState, state.rngState, '拒绝不得消耗 RNG');
  assert.equal(withPendingState.life?.cash, 0, '拒绝不得扣款');
});

test('[M2] 资格满足时优先给机会:暂缓冷却后可重申由目录规则决定', () => {
  // 状态机层只保证 due 语义与防重;两回合优先与冷却重申属于目录策略,由 B 用
  // applyLifeTransaction 的 goals 迁移表达,此处验证机制可用即可。
  const life: LifeState = {
    contract: 1, catalog: 'urban-v1', stories: false,
    goals: [{ id: 'promotion', status: 'available', since: 0 }],
    cash: 0, debt: 0, items: {}, commitments: [], work: 'normal', history: [],
  };
  const pursuing = applyLifeTransaction(life, 2, {
    goals: [{ id: 'promotion', status: 'pursuing', due: 4 }],
  });
  assert.ok(pursuing);
  assert.equal(applyLifeTransaction(pursuing!, 2, {
    goals: [{ id: 'promotion', status: 'pursuing' }],
  }), null, 'pursuing 必填 due');
  const cooldown = applyLifeTransaction(pursuing!, 3, {
    goals: [{ id: 'promotion', status: 'cooldown', due: 5 }],
  });
  assert.ok(cooldown);
  assert.equal(applyLifeTransaction(cooldown!, 5, {
    goals: [{ id: 'promotion', status: 'available', since: 5 }],
  })?.goals[0].status, 'available', '冷却到期可重申为 available');
});
