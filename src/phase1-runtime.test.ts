import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import { applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import {
  LIFE_CHOICE_PREFIX, REST_CHOICE_ID, REST_EVENT_ID, REST_RECOVERY_HEALTH,
  applyLifeTransaction, lifeCommandFrom, settleLifeCommand, withLifeOffers,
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
  assert.equal(after.timeline.at(-1)?.eventId, 'life-apply-review', '主动选择不能消耗未选的随机事件');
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
  const scenario = urban();
  const good = lifeCommandFrom(pendingState, 'life:apply-review');
  assert.ok(good);
  assert.equal(settleLifeCommand(pendingState, rules, good, scenario).ok, true);
  assert.equal(settleLifeCommand(pendingState, rules, { ...good, runId: 'other' }, scenario).ok, false);
  assert.equal(settleLifeCommand(pendingState, rules, { ...good, turn: good.turn + 1 }, scenario).ok, false);
  assert.equal(settleLifeCommand(pendingState, rules, { ...good, eventId: 'other-event' }, scenario).ok, false);
  const noPending = { ...pendingState };
  delete noPending.pending;
  assert.equal(settleLifeCommand(noPending, rules, good, scenario).ok, false, '无待选必须拒绝');
});

test('[M2] 资源原子结算:不足或越界整体拒绝,源状态不变', () => {
  const life: LifeState = {
    contract: 2, catalog: 'urban-v2', stories: false,
    goals: [{ id: 'promotion', status: 'available', since: 0 }],
    cash: 50, debt: 0, items: {}, commitments: [], work: 'normal', history: [],
    opportunities: [], competitions: [], outcomes: [], evaluations: [], causes: [], npcPlans: [],
  };
  const broke = applyLifeTransaction(life, 1, { cash: -100, items: { laptop: 1 } });
  assert.equal(broke, null, '余额不足必须整体拒绝');
  assert.deepEqual(life.items, {}, '源状态不得被修改');

  const noStock = applyLifeTransaction({ ...life, cash: 100 }, 1, { items: { tool: -1 } });
  assert.equal(noStock, null, '空库存消耗必须整笔拒绝');
  const zeroDelta = applyLifeTransaction({ ...life, cash: 100 }, 1, { items: { tool: 0 } });
  assert.equal(zeroDelta, null, '零变更无意义,拒绝');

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

test('[M2] 精力耗尽进过劳;到期强制休整待选花一回合恢复,普通行动不得绕过', async () => {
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
  const driver = new LocalDriver();
  driver.setLifeRules(testRules());
  // 到期前仍是普通待选。
  const early = await driver.presentTurn({ ...tired, turn: tired.turn - 1 }, scenario);
  assert.notEqual(early.presentation.eventId, REST_EVENT_ID);
  // 到期(下一回合):强制休整待选替换普通抽取,稳定 ID,不消耗事件随机步。
  const due: WorldState = { ...tired, turn: tired.turn + 1 };
  const forced = await driver.presentTurn(due, scenario);
  assert.equal(forced.presentation.eventId, REST_EVENT_ID);
  assert.deepEqual(forced.presentation.choices.map((choice) => choice.id), [REST_CHOICE_ID]);
  assert.equal(forced.nextRngState, due.rngState, '强制休整不消耗事件随机步');
  const pendingState: WorldState = { ...due, pending: forced.presentation };
  const cmd = lifeCommandFrom(pendingState, REST_CHOICE_ID);
  assert.ok(cmd);
  const settled = settleLifeCommand(pendingState, testRules(), cmd, scenario);
  assert.equal(settled.ok, true);
  const next = (settled as { state: WorldState }).state;
  assert.equal(next.life?.work, 'normal', '休整一回合后恢复');
  assert.equal(next.life?.until, undefined);
  assert.ok(next.characters[next.playerId].stats.health >= REST_RECOVERY_HEALTH);
  assert.equal(next.turn, due.turn + 1);
  assert.equal(next.timeline.length, tired.timeline.length + 1);
  assert.equal(next.pending, undefined);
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
  const rejected = settleLifeCommand(withPendingState, rules, cmd, urban());
  assert.equal(rejected.ok, false);
  assert.equal(withPendingState.rngState, state.rngState, '拒绝不得消耗 RNG');
  assert.equal(withPendingState.life?.cash, 0, '拒绝不得扣款');
});

test('[M2] 资格满足时优先给机会:暂缓冷却后可重申由目录规则决定', () => {
  // 状态机层只保证 due 语义与防重;两回合优先与冷却重申属于目录策略,由 B 用
  // applyLifeTransaction 的 goals 迁移表达,此处验证机制可用即可。
  const life: LifeState = {
    contract: 2, catalog: 'urban-v2', stories: false,
    goals: [{ id: 'promotion', status: 'available', since: 0 }],
    cash: 0, debt: 0, items: {}, commitments: [], work: 'normal', history: [],
    opportunities: [], competitions: [], outcomes: [], evaluations: [], causes: [], npcPlans: [],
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

test('[M2返修] 看海:多合法 offer 本地与模拟 API 同分支,隔离副本仅提交一次', async () => {
  // 晋升里程碑只可结算一次，其他两个选项允许重复。
  const richRules: LifeRules = {
    ...testRules(),
    offers: (state) => (state.life ? [
      { id: 'apply-review', label: '申请晋升评审', needs: [], costs: [], risks: [], goals: ['promotion'] },
      { id: 'side-job', label: '接私活', needs: [], costs: [], risks: [], goals: [] },
      { id: 'networking', label: '约人喝茶', needs: [], costs: [], risks: [], goals: [] },
    ] : []),
    check: (state, cmd) => (state.life && cmd.choiceId.startsWith(LIFE_CHOICE_PREFIX)
      && !(cmd.choiceId === 'life:apply-review' && state.life.history.some(e => e.choiceId === 'apply-review'))
      ? { ok: true } : { ok: false, reason: '未知' }),
    resolve: (state, cmd) => {
      const next: WorldState = structuredClone(state);
      if (!next.life) return { ok: false, reason: '缺少人生状态' };
      const offerId = cmd.choiceId.slice(LIFE_CHOICE_PREFIX.length);
      const settled = applyLifeTransaction(next.life, next.turn, {
        cash: offerId === 'side-job' ? 50 : 0,
        goals: offerId === 'apply-review'
          ? [{ id: 'promotion', status: 'pursuing', due: next.turn + 2 }] : [],
        ...(offerId === 'apply-review'
          ? { history: [{ eventId: 'life-entry', choiceId: `apply-review-t${next.turn}` }] } : {}),
      });
      if (!settled) return { ok: false, reason: '结算被拒绝' };
      next.life = settled;
      return { ok: true, state: next };
    },
  };
  for (const mode of ['local', 'api'] as const) {
    const storage = memoryStorage();
    const session = new GameSession(sessionDeps({ storage, lifeRules: richRules }));
    const started = await session.start(mode, true, s => ({ ...s, seed: 5, rngState: 5 }), { phase1Rules: true, storyEvents: true });
    assert.equal(started.ok, true, `${mode} 开局失败:${started.error ?? ''}`);
    let pickedLife = false;
    for (let step = 0; step < 12; step += 1) {
      const before = session.getState()!;
      const stepped = await session.stepAuto();
      assert.equal(stepped.ok, true, `${mode} 第 ${step} 步失败:${stepped.error ?? ''}`);
      const after = session.getState()!;
      assert.equal(after.turn, before.turn + 1, '每步恰好推进一回合');
      assert.equal(after.pending, undefined, '看海不残留待选');
      if (after.life?.goals.find((goal) => goal.id === 'promotion')?.status === 'pursuing') pickedLife = true;
    }
    assert.equal(pickedLife, true, `${mode} 看海 12 步内应选中人生选项`);
    // 存档与会话一致(每步只提交一次)。
    const loaded = loadGameResult(storage, 'm2');
    assert.equal(loaded.status, 'ok');
    assert.deepEqual(loaded.value, session.getState());
  }
});

test('[M2返修] 旧局(v2)不按 life: 前缀劫持;v6 保存失败回滚保留原待选', async () => {
  // v2 旧局:即使待选里出现 life: 前缀选项,也按普通选项结算。
  const session = new GameSession(sessionDeps({ lifeRules: testRules() }));
  await session.start('local', false, (base) => ({
    ...base,
    pending: {
      eventId: 'urban-overtime', title: '加班夜', narration: 'n',
      choices: [{ id: 'life:fake', label: '伪造', outcomeText: 'o', effect: { stats: { health: -1 } } }],
      source: 'local',
    },
  }), { storyEvents: true });
  const v2 = session.getState()!;
  assert.equal(v2.version, 2);
  const chosen = await session.choose('life:fake');
  assert.equal(chosen.ok, true);
  const after = session.getState()!;
  assert.equal(after.life, undefined, 'v2 局不得写入 life');
  assert.equal(after.turn, 1);

  // 保存失败回滚:v6 选择人生选项时存储抛错,状态与原待选保留。
  const failingStorage = memoryStorage();
  const originalSetItem = failingStorage.setItem.bind(failingStorage);
  let failWrites = false;
  failingStorage.setItem = (key, value) => {
    if (failWrites) throw new Error('磁盘满了');
    originalSetItem(key, value);
  };
  const session2 = new GameSession(sessionDeps({ storage: failingStorage, lifeRules: testRules() }));
  await session2.start('local', false, undefined, { phase1Rules: true, storyEvents: true });
  failWrites = true;
  const before2 = session2.getState()!;
  const failed = await session2.choose('life:apply-review');
  assert.equal(failed.ok, false);
  assert.match(failed.error ?? '', /磁盘满了/);
  assert.equal(session2.getState(), before2, '保存失败必须回滚,保留原状态与原待选');
});

test('[M2返修] 主动选项经引擎结算:生命耗尽同样进过劳,不写私自月推', async () => {
  const rules: LifeRules = {
    ...testRules(),
    resolve: (state, cmd) => {
      const next: WorldState = structuredClone(state);
      if (!next.life) return { ok: false, reason: '缺少人生状态' };
      const settled = applyLifeTransaction(next.life, next.turn, {
        cash: 0, history: [{ eventId: 'life-entry', choiceId: 'burnout' }],
      });
      if (!settled) return { ok: false, reason: '结算被拒绝' };
      next.life = settled;
      next.characters[next.playerId].stats.health = -5;
      return { ok: true, state: next };
    },
    check: () => ({ ok: true }),
  };
  const state = newLifeGame(7);
  const withPendingState: WorldState = {
    ...state,
    pending: {
      eventId: 'life-entry', title: '人生入口', narration: 'n',
      choices: [{ id: 'life:burnout', label: '透支加班', outcomeText: '', effect: {} }],
      source: 'local',
    },
  };
  const cmd = lifeCommandFrom(withPendingState, 'life:burnout');
  assert.ok(cmd);
  const settled = settleLifeCommand(withPendingState, rules, cmd, urban());
  assert.equal(settled.ok, true);
  const next = (settled as { state: WorldState }).state;
  assert.equal(next.status, 'playing', '主动选项生命耗尽同样由引擎转过劳');
  assert.equal(next.life?.work, 'overwork');
  assert.equal(next.turn, withPendingState.turn + 1);
  assert.equal(next.timeline.length, withPendingState.timeline.length + 1, '时间线必须经引擎写一条');
  assert.equal(next.pending, undefined);
});

test('[M2] v6 手动 API 由本地给出待选，规则拒绝不泄漏副本变更', async () => {
  let requests = 0;
  const rules = testRules();
  rules.resolve = state => {
    state.life!.cash = 888;
    return { ok: false, reason: '拒绝' };
  };
  const session = new GameSession(sessionDeps({
    lifeRules: rules,
    createDriver: () => new ApiDriver({
      baseUrl: 'http://127.0.0.1:9', apiKey: 'test', model: 'test',
      fetchImpl: async () => { requests++; throw new Error('mock'); },
    }),
  }));
  assert.ok((await session.start('api', false, undefined, { phase1Rules: true })).ok);
  const before = structuredClone(session.getState());
  assert.ok(before?.pending?.choices.some(c => c.id === 'life:apply-review'));
  assert.equal((await session.choose('life:apply-review')).ok, false);
  assert.deepEqual(session.getState(), before);
  assert.equal(requests, 0);
});

test('[M2] 过劳提供独立的恢复回合，读档不重抽，恢复后再开放工作', async () => {
  const deps = sessionDeps({ lifeRules: testRules() });
  const session = new GameSession(deps);
  const started = await session.start('local', false, state => {
    state.life!.work = 'overwork';
    state.life!.until = state.turn + 1;
    state.characters[state.playerId].stats.health = 1;
    return state;
  }, { phase1Rules: true });
  assert.ok(started.ok);
  const before = structuredClone(session.getState()!);
  assert.deepEqual(before.pending!.choices.map(c => c.id), [REST_CHOICE_ID]);
  assert.equal((await session.submitAction('接项目')).ok, false);
  const restored = new GameSession(deps);
  assert.deepEqual(restored.getState()!.pending, before.pending);
  assert.equal(restored.getState()!.rngState, before.rngState);
  assert.ok((await restored.choose(REST_CHOICE_ID)).ok);
  const after = restored.getState()!;
  assert.equal(after.turn, before.turn + 1);
  assert.equal(after.life!.work, 'normal');
  assert.ok(after.characters[after.playerId].stats.health > 1);
  assert.ok(after.pending!.choices.some(c => c.id === 'life:apply-review'));
});

test('[M2] 机会优先路径可注入:目录策略决定追加顺序', async () => {
  const state = newLifeGame(3);
  const presentation: import('./core/types.js').TurnPresentation = {
    eventId: 'urban-overtime', title: '加班夜', narration: 'n',
    choices: [{ id: 'stay', label: '留下', outcomeText: 'o', effect: {} }],
    source: 'local',
  };
  state.life!.cash = 100;
  const rules = testRules();
  const defaultOrder = withLifeOffers(presentation, state, rules);
  const prioritized = withLifeOffers(presentation, state, rules, (_state, offers) =>
    [...offers].reverse());
  const ids = (p: typeof presentation) => p.choices.filter((c) => c.id.startsWith(LIFE_CHOICE_PREFIX)).map((c) => c.id);
  assert.deepEqual(ids(defaultOrder), ['life:apply-review', 'life:buy-tool']);
  assert.deepEqual(ids(prioritized), ['life:buy-tool', 'life:apply-review']);
  let called = 0;
  withLifeOffers(presentation, state, rules, (_state, offers) => { called += 1; return offers; });
  assert.equal(called, 1, '优先回调必须被调用');
});

test('[M2] 模拟 API 看海在过劳后立即完成恢复，不依赖目录提供休整选项', async () => {
  const session = new GameSession(sessionDeps({lifeRules: testRules()}));
  assert.ok((await session.start('api', true, state => {
    state.life!.work = 'overwork';
    state.life!.until = state.turn + 1;
    state.characters[state.playerId].stats.health = 1;
    return state;
  }, {phase1Rules:true})).ok);
  assert.ok((await session.stepAuto()).ok);
  const after = session.getState()!;
  assert.equal(after.timeline.at(-1)?.eventId, REST_EVENT_ID);
  assert.equal(after.turn, 1);
  assert.equal(after.life!.work, 'normal');
  assert.equal(after.characters[after.playerId].stats.health, REST_RECOVERY_HEALTH);
});
