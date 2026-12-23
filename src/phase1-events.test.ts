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
  advanceUrbanV2Events, getUrbanEventFeedbackLines,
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

test('[M2.4返修] 成本文案与实际结算一致:定存/借款利息、回血不加钱、通用生成文案', () => {
  // g07-a 定存 150 → 回访 +165(净 +15)
  const s7 = openGroup('g07', 2000);
  const r7 = resolveEvent(s7, 'ev-g07-a');
  assert.equal(r7.ok, true);
  const l7 = r7.ok ? r7.state.life!.cash : 0;
  const after7 = driveAfterTurn(r7.ok ? r7.state : s7, 4);
  assert.equal(after7.life!.cash, l7 + 165, '定存回访本息 165');

  const s8 = openGroup('g08', 2000);
  const r8 = resolveEvent(s8, 'ev-g08-a');
  assert.ok(r8.ok);
  const after8 = driveAfterTurn(r8.ok ? r8.state : s8, 4);
  assert.equal(after8.life!.cash, 2000 - 120 + 138, '借款回访本息 138');

  // g03-a 标注居住回血 → 回访加精力不加现金
  const s3 = openGroup('g03', 2000);
  const cash0 = s3.life!.cash;
  const r3 = resolveEvent(s3, 'ev-g03-a');
  assert.ok(r3.ok);
  const after3 = driveAfterTurn(r3.ok ? r3.state : s3, 4);
  assert.equal(after3.life!.cash, cash0 - 120, '整租回血组回访不得加现金');
  assert.ok(after3.characters[after3.playerId].stats.health >= 70, '精力确实增加回血');

  // 通用:所有 offer 文案不出现无实际支撑的 item 名称,risks 含效果数值或明确后果
  const all = openGroup('g09', 5000);
  for (const offer of urbanLifeRules.offers(all).filter((o) => o.id.startsWith('ev-'))) {
    assert.ok(offer.risks.some((r) => /现金|精力|人脉|收益|后果|回访|无/.test(r)));
  }
});

test('[M2.4返修] 过窗双方 windowLeft 清零,已拒绝伙伴不被改写也不写假关闭', () => {
  // 先拒绝 g01,再让 g02 过窗:g01 保持 declined 且不产生 g01 的 missed 因果
  const state = openGroup('g01', 2000);
  const exited = resolveEvent(state, 'ev-g01-x');
  assert.ok(exited.ok);
  const after = driveAfterTurn(exited.ok ? exited.state : state, 5);
  const o1 = after.life!.opportunities!.find((o) => o.id === 'opp-ev-g01')!;
  const o2 = after.life!.opportunities!.find((o) => o.id === 'opp-ev-g02')!;
  assert.equal(o1.status, 'declined');
  assert.equal(o2.status, 'missed');
  assert.equal(o2.windowLeft, 0, '过窗 windowLeft 清零');
  assert.ok(!after.life!.causes!.some((c) => c.result === 'window-missed-g01'),
    '已拒绝伙伴不得写 missed/假关闭因果');
  assert.ok(after.life!.causes!.some((c) => c.result === 'window-missed-g02'));
});

test('[tei8x7复验] 伙伴已由 x 退出关闭后,选对方 A/B 不改其状态也不写假关闭因果', () => {
  const state = openGroup('g01', 2000);
  const exited = resolveEvent(state, 'ev-g01-x');
  assert.ok(exited.ok);
  const after = driveAfterTurn(exited.ok ? exited.state : state, 1);
  const o1Before = after.life!.opportunities!.find((o) => o.id === 'opp-ev-g01')!;
  assert.equal(o1Before.status, 'declined');
  assert.equal(after.life!.opportunities!.find((o) => o.id === 'opp-ev-g02')!.status, 'offered');

  const picked = resolveEvent(after, 'ev-g02-a');
  assert.ok(picked.ok);
  const next = picked.ok ? picked.state : after;
  assert.equal(next.life!.opportunities!.find((o) => o.id === 'opp-ev-g01')!.status, 'declined');
  assert.ok(!next.life!.causes!.some((c) => c.result === 'mutex-g02-closes-g01'),
    '伙伴并非因本次选择由 offered 关闭,不得写 mutex 假关闭因果');
  assert.ok(next.life!.causes!.some((c) => c.result === 'ev-g02-a-chosen'), '本次选择自身因果仍完整');

  // 对照:伙伴仍 offered 时选对方 A/B 必须写真实关闭因果
  const openState = openGroup('g01', 2000);
  const closed = resolveEvent(openState, 'ev-g02-a');
  assert.ok(closed.ok);
  const closedLife = closed.ok ? closed.state.life! : openState.life!;
  assert.equal(closedLife.opportunities!.find((o) => o.id === 'opp-ev-g01')!.status, 'declined');
  const mutexCauses = closedLife.causes!.filter((c) => c.result === 'mutex-g02-closes-g01');
  assert.equal(mutexCauses.length, 1, '真实互斥关闭只写一条因果');
  assert.deepEqual(mutexCauses[0].change, [{ path: 'opp-ev-g01.status', before: 'offered', after: 'declined' }]);
});

test('[M2.4返修] ended 后不改任何状态;旧局晚入场不补开过期窗口', () => {
  const endedState = driveAfterTurn(newGame(5, 1000), 4);
  endedState.status = 'ended';
  endedState.ending = '【测试结局】';
  const before = JSON.stringify(endedState);
  advanceUrbanV2Events(endedState);
  assert.equal(JSON.stringify(endedState), before, 'ended 后 afterTurn 完全不改状态');

  // 旧 v2 局(晚入场 turn=50,无窗口记录)跑 afterTurn 不补开旧触发窗口
  const late = newGame(5, 1000);
  late.turn = 50;
  late.timeline = [...late.timeline, {
    year: 5, age: 28, title: 't', narration: 'n', deltas: [], eventId: 'life-socialize',
  }];
  advanceUrbanV2Events(late);
  assert.ok(!late.life!.opportunities!.some((o) => o.id.startsWith('opp-ev-')), '旧局晚入场不得补开窗口');
});

test('[M2.4返修] 16机会/16承诺/128因果满载可存读,回访根因受保护、回访原子、未知标记不崩不奖', () => {
  const base = openGroup('g09', 1000);
  const r = resolveEvent(base, 'ev-g09-a');
  assert.ok(r.ok);
  let st = r.ok ? r.state : base;

  // 塞满 16 机会(非 ev 的补足,保留我们待回访根因引用)、16 承诺、128 因果
  st.life!.opportunities = [
    ...st.life!.opportunities!,
    ...Array.from({ length: 16 - st.life!.opportunities!.length }, (_, i) => ({
      id: `career-fill-${i}`, goalId: 'project', stage: 'review' as const, status: 'resolved' as const,
      since: 1, windowTurns: 1, windowLeft: 0, qualifiedWait: 0, causeIds: [],
    })),
  ];
  st.life!.commitments = [...st.life!.commitments];
  for (let i = 0; st.life!.commitments.length < 16; i += 1) st.life!.commitments.push(`filler-c${i}`);
  // 128 因果:一半无引用可回收(保留我们根因在),另一半无引用
  const rootIds = new Set(st.life!.causes!.map((c) => c.id));
  for (let i = 0; st.life!.causes!.length < 128; i += 1) {
    st.life!.causes!.push({ id: `pad-cause-${i}`, turn: 1, kind: 'state', change: [], causeIds: [], visibility: 'public' });
  }
  // 无引用填充 turn 需非递减 → 用当前最后一回合
  for (const c of st.life!.causes!) c.turn = Math.max(1, Math.min(st.turn, c.turn));
  st.life!.causes!.sort((a, b) => a.turn - b.turn);
  void rootIds;

  // 直接跑 afterTurn 触发回访(经过满载因果,根因被保护)
  st.turn += 4;
  advanceUrbanV2Events(st);
  const followUps = st.life!.causes!.filter((c) => c.result?.startsWith('ev-g09-followup'));
  assert.equal(followUps.length, 1, '满载下回访仍完成且只一次');
  assert.equal(followUps[0].causeIds.length, 1, '回访引用根因不丢失');
  const storage = memStorage();
  assert.equal(saveGame(storage, 'full', st).ok, true, `满载后可存读:${JSON.stringify(st.life!.commitments)}`);
  assert.equal(loadGameResult(storage, 'full').status, 'ok');

  // 回访原子:128 全被 outcome 引用无法回收 → 回访不发奖、不消费标记,下回合释放后可成功
  // 将因果塞到 128 且全部引用在一条保护因果上,且先移除可回收的窗口根因以外的引用项
  const b2 = resolveEvent(base, 'ev-g09-a');
  assert.ok(b2.ok);
  let at = b2.ok ? b2.state : base;
  const rootC = at.life!.causes!.find((c) => c.result === 'ev-g09-a-chosen')!;
  // 保留 root 与已有因果,其余替换为被保护的 128 条
  const keep = at.life!.causes!.filter((c) => c.kind === 'choice' || c.kind === 'opportunity');
  at.life!.causes = [...keep];
  for (let i = 0; at.life!.causes.length < 128; i += 1) {
    at.life!.causes.push({ id: `lock-c-${i}`, turn: st.turn, kind: 'state', change: [], causeIds: [], visibility: 'public' });
  }
  // 用多条保护结果引用全部因果
  at.life!.outcomes = [{
    id: 'out-lock', routeId: 'career', result: 'partial', factIds: [], causeIds: at.life!.causes.map((c) => c.id),
  }];
  // 把唯一回访标记放进去
  at.life!.commitments = [at.life!.commitments.find((c) => c.startsWith('evp-'))!];
  at.turn = Number(at.life!.commitments[0].split('-t')[1]) + 1;
  const cashBefore = at.life!.cash;
  advanceUrbanV2Events(at);
  assert.equal(at.life!.cash, cashBefore, '无槽可写因果时不得先发奖');
  assert.ok(at.life!.commitments.some((c) => c.startsWith('evp-')), '失败时保留标记下回合重试');

  // 未知 evp-g99-a-t1 标记:不崩溃、不发钱
  const unk = newGame(5, 500);
  unk.life!.commitments.push('evp-g99-a-t1');
  unk.turn = 5;
  advanceUrbanV2Events(unk);
  assert.equal(unk.life!.cash, 500, '未知标记不发钱');
  assert.ok(!unk.life!.commitments.includes('evp-g99-a-t1'), '未知标记被清理');

  // 拒绝项同权限槽:4 个延迟标记满时 x 拒绝也拒绝
  const slotFull = openGroup('g09', 1000);
  slotFull.life!.commitments = ['evp-g07-a-t99', 'evp-g08-a-t99', 'evp-g10-a-t99', 'evp-g11-a-t99'];
  assert.deepEqual(urbanLifeRules.check(slotFull, {
    runId: slotFull.runId!, turn: slotFull.turn, eventId: 'x', choiceId: 'life:ev-g09-x',
  }), { ok: false, reason: 'follow-up-capacity-full' });
});

test('[M2.4返修] UI 中文反馈接口:显示实际变化且不暴露内部标记,summary 可见', () => {
  const base = openGroup('g09', 1000);
  const r = resolveEvent(base, 'ev-g09-a');
  assert.ok(r.ok);
  const after = driveAfterTurn(r.ok ? r.state : base, 4);
  const lines = getUrbanEventFeedbackLines(after, 3);
  assert.ok(lines.length >= 1);
  assert.match(lines[0], /现金 \+90/);
  for (const line of lines) {
    assert.ok(!/evp-|cause-|opp-ev|ev-g/.test(line), `不得暴露内部标记:${line}`);
  }
  const summary = urbanLifeRules.summary(after).join('\n');
  assert.match(summary, /回访反馈:.*现金/);
});
