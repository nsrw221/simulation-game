import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { LIFE_CHOICE_PREFIX } from './core/life-runtime.js';
import { loadGameResult, saveGame } from './core/save.js';
import { GameSession, type GameSessionDeps } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import type { WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import {
  URBAN_EVENT_GROUPS, URBAN_EVENT_PAIR_IDS, URBAN_EVENT_REVISION_DELAY,
  advanceUrbanV2Events,
} from './scenarios/urban-events-v2.js';

function memStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
}

function deps(storage: KeyValueStorage, mode: 'local' | 'api' = 'local'): GameSessionDeps {
  return {
    storage, saveKey: 'events-test', initialWorldId: 'urban-life',
    resolveScenario: () => getBuiltinScenario('urban-life')!,
    createDriver: () => new LocalDriver(),
    lifeRules: urbanLifeRules, lifePriority: urbanLifePriority,
  };
}

function newGame(seed = 11, cash = 1000): WorldState {
  const state = createGame(getBuiltinScenario('urban-life')!, 'local', seed, { phase1Rules: true, storyEvents: false });
  state.life!.cash = cash;
  return state;
}

function driveAfterTurn(state: WorldState, turns: number): WorldState {
  let next = structuredClone(state);
  for (let i = 0; i < turns; i += 1) {
    next = structuredClone(next);
    next.turn += 1;
    next.timeline = [...next.timeline, {
      year: next.year, age: next.characters[next.playerId].age, title: 't', narration: 'n', deltas: [],
      eventId: 'life-socialize',
    }];
    advanceUrbanV2Events(next);
  }
  return next;
}

function openGroup(id: string, cash = 1000, seed = 11): WorldState {
  let state = newGame(seed, cash);
  const group = URBAN_EVENT_GROUPS.find((g) => g.id === id)!;
  for (let i = 0; i < group.triggerTurn; i += 1) {
    const next = structuredClone(state);
    next.turn += 1;
    next.timeline = [...next.timeline, {
      year: next.year, age: next.characters[next.playerId].age, title: 't', narration: 'n', deltas: [],
      eventId: 'life-socialize',
    }];
    advanceUrbanV2Events(next);
    state = next;
  }
  return state;
}

function resolveEvent(state: WorldState, offerId: string) {
  const withPending: WorldState = {
    ...state,
    pending: {
      eventId: 'ev-window', title: '窗口', narration: 'n', source: 'local',
      choices: [{ id: LIFE_CHOICE_PREFIX + offerId, label: '选', outcomeText: '', effect: {} }],
    },
  };
  return urbanLifeRules.resolve(withPending, {
    runId: withPending.runId!, turn: withPending.turn, eventId: 'ev-window', choiceId: LIFE_CHOICE_PREFIX + offerId,
  });
}

test('[M2.4] 规格:12 组、4 对知情限时互斥、至少 6 组延迟可追溯', () => {
  assert.equal(URBAN_EVENT_GROUPS.length, 12);
  assert.equal(URBAN_EVENT_PAIR_IDS.length, 4);
  for (const [left, right] of URBAN_EVENT_PAIR_IDS) {
    const l = URBAN_EVENT_GROUPS.find((g) => g.id === left)!;
    const r = URBAN_EVENT_GROUPS.find((g) => g.id === right)!;
    assert.equal(l.pair, right);
    assert.equal(r.pair, left);
    assert.equal(l.triggerTurn, r.triggerTurn, '互斥对必须同时开窗,知情可见');
    assert.equal(l.windowTurns, r.windowTurns);
  }
  const delayed = URBAN_EVENT_GROUPS.filter((g) =>
    g.options.some((opt) => opt.followUp) || g.exit.followUp);
  assert.ok(delayed.length >= 6, `至少 6 组延迟可追溯,实有 ${delayed.length}`);
});

test('[M2.4] 租房维修:现金不足不可交易,读档回访不重复,延迟因果可追溯', () => {
  const groupId = 'g09';
  // 现金不足:A 自费 180 被拒,B 找房东可选。
  const poor = openGroup(groupId, 100);
  const aCheck = urbanLifeRules.check(poor, {
    runId: poor.runId!, turn: poor.turn, eventId: 'ev', choiceId: LIFE_CHOICE_PREFIX + `ev-${groupId}-a`,
  });
  assert.deepEqual(aCheck, { ok: false, reason: 'insufficient-balance' }, '现金不足不可交易');
  assert.equal(poor.life!.cash, 100);
  const bCheck = urbanLifeRules.check(poor, {
    runId: poor.runId!, turn: poor.turn, eventId: 'ev', choiceId: LIFE_CHOICE_PREFIX + `ev-${groupId}-b`,
  });
  assert.deepEqual(bCheck, { ok: true }, '现金不足时另一项仍可走');

  // 现金充足选 A:立即扣 180,写根因果;存读后再过 afterTurn 回访只发生一次。
  const rich = openGroup(groupId, 1000);
  const res = resolveEvent(rich, `ev-${groupId}-a`);
  assert.equal(res.ok, true);
  const next = res.ok ? res.state : rich;
  assert.equal(next.life!.cash, 1000 - 180, '立即成本 180');
  const rootCauses = next.life!.causes!.filter((c) => c.kind === 'choice' && c.result?.startsWith(`ev-${groupId}-a`));
  assert.equal(rootCauses.length, 1, '写一条根因果');
  // 存读往返后推进到回访点
  const storage = memStorage();
  assert.equal(saveGame(storage, 'rental', next).ok, true);
  const loaded = loadGameResult(storage, 'rental').value!;
  const afterDelay = driveAfterTurn(loaded, URBAN_EVENT_REVISION_DELAY);
  const followUps = afterDelay.life!.causes!.filter((c) => c.result?.startsWith(`ev-${groupId}-followup`));
  assert.equal(followUps.length, 1, '回访只触发一次');
  assert.ok(followUps[0].causeIds.includes(rootCauses[0].id), '回访因果引用根因');
  // 再重复推进 afterTurn 不应重复触发
  const again = driveAfterTurn(afterDelay, 4);
  assert.equal(again.life!.causes!.filter((c) => c.result?.startsWith(`ev-${groupId}-followup`)).length, 1, '不重复回访');
  // 整体可写盘(回访因果链经 decode 校验)
  const storage2 = memStorage();
  assert.equal(saveGame(storage2, 'rental-after', afterDelay).ok, true);
});

test('[M2.4] 拒绝有后果且不重推;过窗为非主动错失(missed)不重推', () => {
  const state = openGroup('g09', 1000);
  const beforeHealth = state.characters[state.playerId].stats.health;
  const rejected = resolveEvent(state, 'ev-g09-x');
  assert.equal(rejected.ok, true);
  const closed = rejected.ok ? rejected.state : state;
  const opp = closed.life!.opportunities!.find((o) => o.id === 'opp-ev-g09')!;
  assert.equal(opp.status, 'declined', '主动拒绝记 declined');
  const afterExit = driveAfterTurn(closed, 4);
  assert.ok(afterExit.characters[afterExit.playerId].stats.health < beforeHealth, '拒绝有后续代价');
  assert.ok(!afterExit.life!.opportunities!.some((o) => o.id === 'opp-ev-g09' && o.status === 'offered'),
    '拒绝后窗口不重推');

  // 过窗:不选任何项直到窗口耗尽 → missed(非主动)
  let missedState = openGroup('g03', 1000);
  missedState = driveAfterTurn(missedState, 5);
  const evOpp = missedState.life!.opportunities!.find((o) => o.id === 'opp-ev-g03');
  assert.ok(evOpp && evOpp.status === 'missed', `过窗记 missed,实得 ${evOpp?.status}`);
  assert.ok(!missedState.life!.opportunities!.some((o) => o.id === 'opp-ev-g03' && o.status === 'offered'));
});

test('[M2.4] 四对知情互斥:同时可见有期限,选一侧另一侧互斥关闭,全过窗则双方 missed', () => {
  for (const [leftId, rightId] of URBAN_EVENT_PAIR_IDS) {
    const left = openGroup(leftId, 2000, 12);
    const lOffer = urbanLifeRules.offers(left).find((o) => o.id === `ev-${leftId}-a`);
    const rOffer = urbanLifeRules.offers(left).find((o) => o.id === `ev-${rightId}-a`);
    assert.ok(lOffer && rOffer, `${leftId}/${rightId} 必须同时可见(知情)`);
    assert.ok(lOffer.risks.some((r) => /剩余|可行动/.test(r)), '展示剩余期限');

    const picked = resolveEvent(left, `ev-${leftId}-a`);
    assert.equal(picked.ok, true, `${leftId} 选择应成功`);
    const after = picked.ok ? picked.state : left;
    const rightOpp = after.life!.opportunities!.find((o) => o.id === `opp-ev-${rightId}`);
    assert.equal(rightOpp?.status, 'declined', `选 ${leftId} 后 ${rightId} 应被互斥关闭`);
    assert.ok(!urbanLifeRules.offers(after).some((o) => o.id === `ev-${rightId}-a`), '被关闭方选项不再提供');
    assert.ok(after.life!.causes!.some((c) => c.result?.includes('mutex')), '互斥关闭写因果');

    // 反向:选另一侧关闭左方
    const leftRev = resolveEvent(openGroup(leftId, 2000, 12), `ev-${rightId}-a`);
    assert.equal(leftRev.ok, true);
    if (leftRev.ok) {
      assert.equal(leftRev.state.life!.opportunities!.find((o) => o.id === `opp-ev-${leftId}`)?.status, 'declined');
    }

    // 双方都未选、窗口耗尽:两侧均 missed 而非 declined
    let bothMissed = driveAfterTurn(openGroup(leftId, 2000, 12), 5);
    for (const id of [leftId, rightId]) {
      const opp = bothMissed.life!.opportunities!.find((o) => o.id === `opp-ev-${id}`)!;
      assert.equal(opp.status, 'missed', `未选过窗 ${id} 应 missed`);
    }
  }
});

test('[M2.4] 延迟链引用完整与容量:可回收时满 128 也能写,全保护时整笔拒绝不扣款', () => {
  const state = openGroup('g01', 2000);
  const base = state.life!.causes ?? [];
  // 满 128 且全部被引用:结果应拒绝且不扣现金
  const full = structuredClone(state);
  full.life!.causes = [...(base), ...Array.from({ length: 128 - base.length }, (_, i) => ({
    id: `cause-prot-${i}`, turn: base.at(-1)?.turn ?? 1, kind: 'state' as const, change: [], causeIds: [], visibility: 'public' as const,
  }))];
  full.life!.outcomes = [{
    id: 'out-protect', routeId: 'career', result: 'partial', factIds: [], causeIds: full.life!.causes.map((c) => c.id),
  }];
  const rejected = resolveEvent(full, 'ev-g01-a');
  assert.equal(rejected.ok, false, '因果槽全被保护时不得硬写');
  assert.equal(full.life!.cash, 2000);

  // 可回收:大量无引用旧因果可被回收,写入后引用链完整且可存读
  const recycled = structuredClone(state);
  recycled.life!.causes = [...(base), ...Array.from({ length: 128 - base.length }, (_, i) => ({
    id: `cause-old-${i}`, turn: base.at(-1)?.turn ?? 1, kind: 'state' as const, change: [], causeIds: [], visibility: 'public' as const,
  }))];
  const ok = resolveEvent(recycled, 'ev-g01-a');
  assert.equal(ok.ok, true);
  assert.ok(ok.ok && ok.state.life!.causes!.length <= 128);
  const storage = memStorage();
  assert.equal(saveGame(storage, 'cap', ok.ok ? ok.state : state).ok, true);
});

test('[M2.4] 固定种子确定性、v1 不混入新组、旧 v1 事件生成器不变', async () => {
  const run = async (): Promise<string> => {
    const storage = memStorage();
    const session = new GameSession(deps(storage));
    await session.start('local', false, (s) => ({ ...s, seed: 7, rngState: 7 }), { phase1Rules: true, storyEvents: false });
    for (let i = 0; i < 10; i += 1) {
      const ids = session.getState()!.pending!.choices.map((c) => c.id);
      const pick = ['life:ev-g09-a', 'life:ev-g09-b', 'life:prepare-skill', 'life:socialize'].find((id) => ids.includes(id));
      await session.choose(pick ?? ids.find((id) => id.startsWith('life:')) ?? ids[0]);
    }
    return JSON.stringify(session.getState()!.life);
  };
  assert.equal(await run(), await run(), '固定种子结果完全一致');

  // v1 目录(conctract 1 / urban-v1)不产出新事件选项
  const v1 = createGame(getBuiltinScenario('urban-life')!, 'local', 7, { phase1Rules: true, storyEvents: false });
  v1.life!.contract = 1;
  v1.life!.catalog = 'urban-v1';
  delete v1.life!.opportunities;
  v1.turn = 12;
  assert.ok(!urbanLifeRules.offers(v1).some((o) => o.id.startsWith('ev-')));
  const after = structuredClone(v1);
  after.turn = 13;
  advanceUrbanV2Events(after);
  assert.equal(after.life!.opportunities, undefined, 'v1 afterTurn 不创建 v2 事件机会');
});

test('[M2.4] 真实 GameSession:窗口开启→选 A→中途刷新→报销回访一次,不重复入账', async () => {
  const storage = memStorage();
  const session = new GameSession(deps(storage));
  await session.start('local', false, (s) => ({ ...s, seed: 3, rngState: 3, life: { ...s.life!, cash: 1000 } }),
    { phase1Rules: true, storyEvents: false });
  // 打到第 2 回合开启租房窗口(每次推进由 session 调 afterTurn)
  for (let i = 0; i < 12 && !session.getState()!.pending!.choices.some((c) => c.id === 'life:ev-g09-a'); i += 1) {
    await session.choose('life:socialize');
  }
  assert.ok(session.getState()!.pending!.choices.some((c) => c.id === 'life:ev-g09-a'), '窗口应出现在会话待选中');
  const beforeCash = session.getState()!.life!.cash;
  await session.choose('life:ev-g09-a');
  assert.equal(session.getState()!.life!.cash, beforeCash - 180);
  // 中途存读刷新:开新会话
  const reloadedSession = new GameSession(deps(storage));
  const cashAfterLoad = reloadedSession.getState()!.life!.cash;
  for (let i = 0; i < 5; i += 1) {
    await reloadedSession.choose('life:socialize');
  }
  const finalCash = reloadedSession.getState()!.life!.cash;
  // 报销 +90 恰好发生一次(期间 social 不加现金)
  assert.equal(finalCash, cashAfterLoad + 90, `报销只发生一次(预期 +90,实得 ${finalCash - cashAfterLoad})`);
  const followUps = reloadedSession.getState()!.life!.causes!.filter((c) => c.result?.startsWith('ev-g09-followup'));
  assert.equal(followUps.length, 1);
});

test('[M2.4] b 分支同样触发互斥关闭;exit 只关闭本组且留有退出后果', () => {
  const left = openGroup('g01', 2000);
  const picked = resolveEvent(left, 'ev-g01-b');
  assert.equal(picked.ok, true);
  if (picked.ok) {
    assert.equal(picked.state.life!.opportunities!.find((o) => o.id === 'opp-ev-g02')?.status, 'declined',
      '选 b 分支同样互斥关闭另一方');
  }
  // exit 不关闭互斥对方
  const ex = openGroup('g01', 2000);
  const exited = resolveEvent(ex, 'ev-g01-x');
  assert.equal(exited.ok, true);
  if (exited.ok) {
    const partner = exited.state.life!.opportunities!.find((o) => o.id === 'opp-ev-g02');
    assert.equal(partner?.status, 'offered', '拒绝本组不等于替玩家拒绝另一方');
    assert.ok(exited.state.life!.causes!.some((c) => c.result === 'ev-g01-x-chosen'), '拒绝本身写因果');
  }
});
