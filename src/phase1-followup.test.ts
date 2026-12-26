import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSession, type GameSessionDeps } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import { REST_CHOICE_ID, REST_EVENT_ID, REST_RECOVERY_HEALTH } from './core/life-runtime.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import { advanceUrbanV2Events, urbanV2EventResolve, URBAN_EVENT_GROUPS } from './scenarios/urban-events-v2.js';
import { createGame } from './core/engine.js';
import type { WorldState } from './core/types.js';
import type { KeyValueStorage } from './core/storage.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => void map.set(k, v), removeItem: (k) => void map.delete(k) };
}

function makeDeps(storage: KeyValueStorage): GameSessionDeps {
  return {
    storage,
    saveKey: 'm24-followup',
    resolveScenario: (worldId) => {
      const scenario = getBuiltinScenario(worldId);
      assert.ok(scenario);
      return scenario;
    },
    initialWorldId: 'urban-life',
    createDriver: () => new LocalDriver(),
    lifeRules: urbanLifeRules,
    lifePriority: urbanLifePriority,
  };
}

test('[A 回访过劳] seed11 回访扣精力归零进入过劳强休,不能作息绕过,刷新不重复且恢复后可行动', async () => {
  const storage = memoryStorage();
  const session = new GameSession(makeDeps(storage));
  const started = await session.start('local', false, (s) => ({ ...s, seed: 11, rngState: 11 }), { phase1Rules: true, storyEvents: false });
  assert.equal(started.ok, true);

  for (const id of [...Array(11).fill('life:prepare-skill'), 'life:project-advance', 'life:keep-job', 'life:ev-g05-x']) {
    const r = await session.choose(id);
    assert.equal(r.ok, true, `choose ${id} should succeed: ${r.error ?? ''}`);
  }

  const afterPenalty = session.getState()!;
  assert.equal(afterPenalty.turn, 14);
  assert.equal(afterPenalty.status, 'playing');
  assert.equal(afterPenalty.ending, undefined, '精力耗尽不得陨落');
  assert.equal(afterPenalty.life?.work, 'overwork', '回访归零必须进入过劳');
  assert.equal(afterPenalty.characters[afterPenalty.playerId].stats.health, 1, '过劳先恢复最低精力下限');
  assert.equal(afterPenalty.life?.until, 15);
  assert.equal(afterPenalty.pending?.eventId, REST_EVENT_ID, '下一待选必须是强制休整');
  assert.ok(afterPenalty.pending?.choices.some((c) => c.id === REST_CHOICE_ID));
  assert.ok(!afterPenalty.pending?.choices.some((c) => c.id === 'life:maintain-health'), '强休待选不得含作息按钮');

  const followupCauses = () => (session.getState()!.life?.causes ?? []).filter((c) => c.result === 'ev-g05-followup-x').length;
  assert.equal(followupCauses(), 1, '回访只结算一次');

  const escaped = await session.choose('life:maintain-health');
  assert.equal(escaped.ok, false, '过劳强休待选不能选作息绕过');
  assert.equal(session.getState()!.turn, 14, '拒绝选项不推进回合');

  const reloaded = new GameSession(makeDeps(storage));
  assert.equal(reloaded.getSnapshot().loadStatus, 'ok');
  assert.deepEqual(reloaded.getState(), session.getState(), '刷新后存档与待选无损一致');
  assert.equal(followupCauses(), 1, '刷新不重复结算回访');

  const rested = await reloaded.choose(REST_CHOICE_ID);
  assert.equal(rested.ok, true, `休整应成功: ${rested.error ?? ''}`);
  const afterRest = reloaded.getState()!;
  assert.equal(afterRest.turn, 15);
  assert.equal(afterRest.life?.work, 'normal');
  assert.equal(afterRest.life?.until, undefined);
  assert.ok(afterRest.characters[afterRest.playerId].stats.health >= REST_RECOVERY_HEALTH);
  assert.equal(afterRest.status, 'playing');
  const nextLifeAction = afterRest.pending?.choices.find((c) => c.id.startsWith('life:') && c.id !== REST_CHOICE_ID)
    ?? afterRest.pending?.choices[0];
  assert.ok(nextLifeAction, '恢复后必须有可行动选项');
  const resumed = await reloaded.choose(nextLifeAction.id);
  assert.equal(resumed.ok, true, `恢复后行动应成功: ${resumed.error ?? ''}`);
  assert.equal(reloaded.getState()!.turn, 16);
});

test('[A 回访过劳] 回访未归零不误入过劳,ended 局回访不改写', async () => {
  const storage = memoryStorage();
  const session = new GameSession(makeDeps(storage));
  await session.start('local', false, (s) => ({ ...s, seed: 11, rngState: 11 }), { phase1Rules: true, storyEvents: false });
  const base = structuredClone(session.getState()!);

  const openAtFour = structuredClone(base);
  openAtFour.turn = 13;
  openAtFour.life!.commitments.push('evp-g05-x-t13');
  openAtFour.life!.causes!.push({
    id: 'cause-ev-g05-x-12-0', turn: 12, kind: 'choice', result: 'ev-g05-x-chosen',
    change: [], visibility: 'public', causeIds: [],
  });
  openAtFour.characters[openAtFour.playerId].stats.health = 6;
  advanceUrbanV2Events(openAtFour);
  assert.equal(openAtFour.characters[openAtFour.playerId].stats.health, 2);
  assert.equal(openAtFour.life!.work, 'normal', '回访后精力仍为正不触发过劳');

  const ended = structuredClone(openAtFour);
  ended.status = 'ended';
  const snapshot = structuredClone(ended);
  advanceUrbanV2Events(ended);
  assert.deepEqual(ended, snapshot, 'ended 局 afterTurn 原样不动');
});



function eventGame(seed = 11, cash = 1000): WorldState {
  const state = createGame(getBuiltinScenario('urban-life')!, 'local', seed, { phase1Rules: true, storyEvents: false });
  state.life!.cash = cash;
  return state;
}

function stepEventWorld(state: WorldState): WorldState {
  const next = structuredClone(state);
  next.turn += 1;
  next.timeline = [...next.timeline, {
    year: next.year, age: next.characters[next.playerId].age, title: 't', narration: 'n', deltas: [],
    eventId: 'life-socialize',
  }];
  advanceUrbanV2Events(next);
  return next;
}

function openEventGroup(id: string, cash = 1000): WorldState {
  const group = URBAN_EVENT_GROUPS.find((g) => g.id === id)!;
  let state = eventGame(11, cash);
  for (let i = 0; i < group.triggerTurn; i += 1) state = stepEventWorld(state);
  return state;
}

function resolveEventDirect(state: WorldState, offerId: string): WorldState {
  const r = urbanV2EventResolve(state, {
    runId: state.runId!, turn: state.turn, eventId: 'ev-window', choiceId: `life:${offerId}`,
  });
  assert.ok(r && r.ok, `resolve ${offerId} should succeed: ${r && !r.ok ? r.reason : 'null'}`);
  return r.state;
}

test('[C D4] 互斥文案明确: x 只拒本组、行动关对方、过窗双方错过,保留旧 label 且不重复期限', () => {
  const state = openEventGroup('g01', 1000);
  const offers = urbanLifeRules.offers(state);
  const x = offers.find((o) => o.id === 'ev-g01-x')!;
  const a = offers.find((o) => o.id === 'ev-g01-a')!;
  assert.equal(x.label, '季度外部集训:本窗口两项不接', 'x 标签保持旧待选兼容');
  assert.equal(a.label, '季度外部集训:自费参训', 'A 标签不变');
  const xText = [...x.costs, ...x.risks].join('；');
  assert.match(xText, /仅.*本组|只.*本组/, 'x 文案明确只放弃本组');
  assert.match(xText, /配对|对方/, 'x 文案说明配对窗口');
  assert.match(xText, /保留|不受影响|仍开放/, 'x 文案明确配对机会仍保留');
  const aText = [...a.costs, ...a.risks].join('；');
  assert.match(aText, /关闭对方|关闭.*配对/, 'A/B 文案说明选择关闭对方');
  assert.match(aText, /过窗|到期未选/, 'A/B 文案说明过窗后果');
  assert.match(aText, /两组|双方|两项/, 'A/B 文案说明过窗双方后果');
  const windowCount = [...a.costs, ...a.risks].filter((s) => s.includes('窗口剩余')).length;
  assert.equal(windowCount, 1, '窗口剩余不再重复出现两次');
  assert.ok(a.risks.some((r) => /剩余|可行动/.test(r)));

  const afterX = resolveEventDirect(state, 'ev-g01-x');
  assert.equal(afterX.life!.opportunities!.find((o) => o.id === 'opp-ev-g01')?.status, 'declined');
  assert.equal(afterX.life!.opportunities!.find((o) => o.id === 'opp-ev-g02')?.status, 'offered', 'x 只拒本组,伙伴仍 offered');

  let timeout = state;
  for (let i = 0; i < 3; i += 1) timeout = stepEventWorld(timeout);
  assert.equal(timeout.life!.opportunities!.find((o) => o.id === 'opp-ev-g01')?.status, 'missed');
  assert.equal(timeout.life!.opportunities!.find((o) => o.id === 'opp-ev-g02')?.status, 'missed', '过窗双方均 missed');
});

test('[C D5] 选择根因 change 记录真实物品/人脉/现金/精力差值且不写零差值项', () => {
  const g5 = openEventGroup('g05', 1000);
  const s5 = resolveEventDirect(g5, 'ev-g05-a');
  const c5 = s5.life!.causes!.find((c) => c.result === 'ev-g05-a-chosen')!;
  const itemEntry = c5.change.find((ch) => ch.path === 'life.items.workstation');
  assert.ok(itemEntry, '根因记录 workstation 物品变化');
  assert.equal(itemEntry!.before, 0);
  assert.equal(itemEntry!.after, 1);
  assert.ok(c5.change.some((ch) => ch.path === 'life.cash' && Number(ch.after) - Number(ch.before) === -200));
  assert.ok(c5.change.every((ch) => ch.before !== ch.after), '不写 before==after 的零差值项');

  const g6 = openEventGroup('g06', 1000);
  const s6 = resolveEventDirect(g6, 'ev-g06-b');
  const c6 = s6.life!.causes!.find((c) => c.result === 'ev-g06-b-chosen')!;
  assert.ok(c6.change.some((ch) => ch.path === 'player.spirit' && Number(ch.after) - Number(ch.before) === -5), '根因记录 spirit -5');
  assert.ok(c6.change.every((ch) => ch.before !== ch.after));

  const xState = openEventGroup('g09', 1000);
  const sx = resolveEventDirect(xState, 'ev-g09-x');
  const cx = sx.life!.causes!.find((c) => c.result === 'ev-g09-x-chosen')!;
  assert.deepEqual(cx.change, [], 'x 无即时数值变化时 change 为空数组');
});

test('[C D6] itemAdd 选项不再把所得写成前置「需购入工具」条件,收益文案保留工具', () => {
  for (const id of ['ev-g05-a', 'ev-g06-a']) {
    const groupId = id === 'ev-g05-a' ? 'g05' : 'g06';
    const st = openEventGroup(groupId, 1000);
    const offer = urbanLifeRules.offers(st).find((o) => o.id === id)!;
    assert.deepEqual(offer.needs, [], `${id} 无前置工具条件`);
    assert.ok(offer.risks.join('；').includes('专业工具 ×1'), `${id} 所得文案含专业工具`);
  }
});

type NetVec = { cash: number; health: number; spirit: number; comp: number; tool: number };
const EFFECT_DELTA: Record<string, Partial<NetVec>> = {
  'skill-plus-5': { comp: 5 }, 'skill-plus-4': { comp: 4 }, 'skill-plus-3': { comp: 3, health: 2 },
  'cash-plus-165': { cash: 165 }, 'cash-plus-138': { cash: 138 }, 'cash-plus-90': { cash: 90 },
  'cash-plus-80': { cash: 80 }, 'cash-plus-60': { cash: 60 }, 'cash-plus-70': { cash: 70 }, 'cash-plus-50': { cash: 50 },
  'cash-plus-260': { cash: 260 },
  'health-plus-8': { health: 8 }, 'health-plus-4': { health: 4 },
  'repair-share': { cash: -60, health: 4 },
  'penalty-health-6': { health: -6 }, 'penalty-health-4': { health: -4 }, 'penalty-rent-50': { cash: -50 }, 'penalty-friend': { spirit: -4 },
};
function netOf(opt: { cashDelta: number; healthDelta: number; spiritDelta?: number; itemAdd?: string; followUp?: { effect: string } }): NetVec {
  const out: NetVec = { cash: opt.cashDelta, health: opt.healthDelta, spirit: opt.spiritDelta ?? 0, comp: 0, tool: opt.itemAdd ? 1 : 0 };
  const fu = opt.followUp ? EFFECT_DELTA[opt.followUp.effect] ?? {} : {};
  for (const k of ['cash', 'health', 'spirit', 'comp', 'tool'] as const) out[k] += fu[k] ?? 0;
  return out;
}
function strictlyDominates(a: NetVec, b: NetVec): boolean {
  return a.cash >= b.cash && a.health >= b.health && a.spirit >= b.spirit && a.comp >= b.comp && a.tool >= b.tool
    && (a.cash > b.cash || a.health > b.health || a.spirit > b.spirit || a.comp > b.comp || a.tool > b.tool);
}

test('[C 平衡] g10/g11 的 A 与 B 不再严格支配,各有取舍维度', () => {
  for (const id of ['g10', 'g11']) {
    const g = URBAN_EVENT_GROUPS.find((x) => x.id === id)!;
    const A = netOf(g.options[0]);
    const B = netOf(g.options[1]);
    assert.equal(strictlyDominates(A, B), false, `${id} A 不得严格支配 B`);
    assert.equal(strictlyDominates(B, A), false, `${id} B 不得严格支配 A`);
  }
  const g10 = URBAN_EVENT_GROUPS.find((g) => g.id === 'g10')!;
  assert.ok(g10.options[0].cashDelta < 0 && g10.options[1].cashDelta === 0, 'g10 保留付费档与免费档区分');
});

test('[t4uicn 配对提示] g09-g12 无配对组 x 不声称配对保留,标签不变', () => {
  for (const id of ['g09', 'g10', 'g11', 'g12']) {
    const st = openEventGroup(id, 1000);
    const g = URBAN_EVENT_GROUPS.find((x) => x.id === id)!;
    const xOffer = urbanLifeRules.offers(st).find((o) => o.id === `ev-${id}-x`)!;
    assert.equal(xOffer.label, `${g.title}:${g.exit.name}`, `${id} label 兼容不变`);
    const text = [...xOffer.costs, ...xOffer.risks].join('；');
    assert.doesNotMatch(text, /配对|对方/, `${id} 无配对不应提及配对窗口保留`);
  }
});

test('[t4uicn 配对提示] g01-x 后伙伴 g02 已关闭信息如实,不再声称本组关闭对方或过窗两组均错过', () => {
  const g1 = openEventGroup('g01', 1000);
  const afterX = resolveEventDirect(g1, 'ev-g01-x');
  assert.equal(afterX.life!.opportunities!.find((o) => o.id === 'opp-ev-g01')?.status, 'declined');
  const offers = urbanLifeRules.offers(afterX);
  const a2 = offers.find((o) => o.id === 'ev-g02-a')!;
  const x2 = offers.find((o) => o.id === 'ev-g02-x')!;
  assert.equal(a2.label, '季度项目奖金:领个人项目奖金');
  assert.equal(x2.label, '季度项目奖金:放弃本次分配');
  const aText = [...a2.costs, ...a2.risks].join('；');
  const xText = [...x2.costs, ...x2.risks].join('；');
  assert.doesNotMatch(aText, /关闭对方|两组均错过/, '伙伴已 declined 后不再声称能关闭对方或两组均错过');
  assert.match(aText, /已关闭|已关闭不再/, 'A/B 提示对方已关闭');
  assert.doesNotMatch(xText, /配对窗口仍保留/, 'x 不再声称配对窗口仍保留');
  assert.match(xText, /已关闭/, 'x 说明配对已关闭');

  // 行为对照: 此时选 g02-a 不再改 g01 状态,也不写假 mutex 因果
  const afterA2 = resolveEventDirect(afterX, 'ev-g02-a');
  assert.equal(afterA2.life!.opportunities!.find((o) => o.id === 'opp-ev-g01')?.status, 'declined');
  assert.ok(!afterA2.life!.causes!.some((c) => c.result === 'mutex-g02-closes-g01' && c.turn === afterX.turn && c.change.some((ch) => ch.path === 'opp-ev-g01.status')), '不写假关闭因果');
});

test('[t4uicn 配对提示] 伙伴仅剩最后1回合时 x 不再误称保留,文案与当轮结算结果一致', async () => {
  const storage = memoryStorage();
  const session = new GameSession(makeDeps(storage));
  await session.start('local', false, (s) => ({ ...s, seed: 20, rngState: 20 }), { phase1Rules: true, storyEvents: false });
  const findOffer = (offerId: string) => urbanLifeRules.offers(session.getState()!).find((o) => o.id === offerId)!;

  while (true) {
    const st = session.getState()!;
    const opp1 = st.life!.opportunities!.find((o) => o.id === 'opp-ev-g01');
    if (opp1?.status === 'offered' && opp1.windowLeft === 1) break;
    const ids = st.pending!.choices.map((c) => c.id);
    const pick = ids.find((id) => !id.startsWith('life:ev-'))!;
    assert.ok(pick, '有可点的非事件选项');
    assert.equal((await session.choose(pick)).ok, true);
  }

  // 中间态 windowLeft=2 对照: x 后对方确实仍开放,应允许写保留
  const twoState = openEventGroup('g01', 1000);
  const twoAfter1 = stepEventWorld(twoState);
  assert.equal(twoAfter1.life!.opportunities!.find((o) => o.id === 'opp-ev-g01')?.windowLeft, 2);
  assert.match([...urbanLifeRules.offers(twoAfter1).find((o) => o.id === 'ev-g01-x')!.costs].join('；'), /保留|不影响/);

  // 最后 1 回合: x 后对方当轮倒计时归零 missed,文案不得声称保留
  const xOffer = findOffer('ev-g01-x');
  const xText = [...xOffer.costs, ...xOffer.risks].join('；');
  assert.doesNotMatch(xText, /配对窗口仍保留/, '最后 1 回合 x 不得声称配对窗口仍保留');
  assert.match(xText, /本轮|本回合|最后/, '文案指出对方窗口本轮到期');
  assert.match(xText, /关闭|错过|到期/, '文案指出对方也会关闭/错过');

  const r = await session.choose('life:ev-g01-x');
  assert.equal(r.ok, true);
  const after = session.getState()!;
  assert.equal(after.life!.opportunities!.find((o) => o.id === 'opp-ev-g01')?.status, 'declined');
  assert.equal(after.life!.opportunities!.find((o) => o.id === 'opp-ev-g02')?.status, 'missed', '实测 x 当轮后伙伴因窗口到期 missed,与文案一致');
});

import { loadGameResult, saveGame } from './core/save.js';

function tickFollowupTurn(state: WorldState): WorldState {
  const next = structuredClone(state);
  next.turn += 1;
  advanceUrbanV2Events(next);
  return next;
}

test('[t53n10 在途兼容] 旧根因无 v2 前缀的在途 g11-a 读档续推仍发 +80 且幂等,不靠人脉差值推断', () => {
  const legacyBase = openEventGroup('g11', 1000);
  const legacy = structuredClone(legacyBase);
  const hp0 = legacy.characters[legacy.playerId].stats.health;
  legacy.life!.cash -= 200;
  legacy.characters[legacy.playerId].stats.health -= 3;
  legacy.characters[legacy.playerId].stats.spirit += 3;
  legacy.life!.commitments.push('evp-g11-a-t26');
  legacy.life!.opportunities!.find((o) => o.id === 'opp-ev-g11')!.status = 'resolved';
  legacy.flags.push('ev-closed-g11');
  // 模拟 6d033b1 根因格式: change 只含 cash 与 health,不含 spirit;id 无 -v2-
  legacy.life!.causes!.push({
    id: 'cause-ev-g11-a-24-0', turn: 24, kind: 'choice', result: 'ev-g11-a-chosen',
    change: [{ path: 'life.cash', before: 1000, after: 800 }, { path: 'player.health', before: hp0, after: hp0 - 3 }],
    visibility: 'public', causeIds: [], actorId: legacy.playerId, choiceId: 'g11-a',
  });

  const st1 = memoryStorage();
  assert.equal(saveGame(st1, 'legacy-inflight', legacy).ok, true, '旧格式在途存档可无损失盘');
  const loadedLegacy = loadGameResult(st1, 'legacy-inflight').value!;
  assert.deepEqual(loadedLegacy, legacy, '旧在途档读盘无损');

  // 先到第 25 回合(未到期待回访)
  const t25Direct = tickFollowupTurn(loadedLegacy);
  assert.equal(t25Direct.life!.cash, 800, '第25回合尚未发 +80');
  assert.ok(t25Direct.life!.commitments.includes('evp-g11-a-t26'));

  // 第 25 回合再次落盘/读档,对比直推与读档续推是否一致
  const stMid = memoryStorage();
  assert.equal(saveGame(stMid, 'legacy-mid', t25Direct).ok, true);
  const t25Reloaded = loadGameResult(stMid, 'legacy-mid').value!;

  const afterDirect = tickFollowupTurn(t25Direct);
  const afterReloaded = tickFollowupTurn(t25Reloaded);
  assert.deepEqual(afterReloaded, afterDirect, '读档续推与直推逐字段一致');
  assert.equal(afterDirect.life!.cash, 880, '旧在途承诺发原定价 +80,不被新文案重定价为 +260');
  assert.ok(!afterDirect.life!.commitments.includes('evp-g11-a-t26'), '到期标记已消费');
  const fuCauses = afterDirect.life!.causes!.filter((c) => c.result === 'ev-g11-followup-a');
  assert.equal(fuCauses.length, 1, '回访因果恰好 1 条');
  assert.deepEqual(fuCauses[0].causeIds, ['cause-ev-g11-a-24-0'], '回访因果仍挂到旧根因 id');
  assert.ok(fuCauses[0].change.some((ch) => ch.path === 'life.cash' && Number(ch.after) - Number(ch.before) === 80));

  // 落盘读档后再调 afterTurn 不重复发奖
  const stAfter = memoryStorage();
  assert.equal(saveGame(stAfter, 'legacy-after', afterReloaded).ok, true);
  const afterAgain = loadGameResult(stAfter, 'legacy-after').value!;
  advanceUrbanV2Events(afterAgain);
  assert.equal(afterAgain.life!.cash, 880, '重复推进/读档不重发');
  assert.equal(afterAgain.life!.causes!.filter((c) => c.result === 'ev-g11-followup-a').length, 1);
});

test('[t53n10 新定价] 新选 g11-a 根因专属 v2 前缀且发 +260,result/marker/choiceId 不变且读档幂等', () => {
  const st = openEventGroup('g11', 1000);
  const chosen = resolveEventDirect(st, 'ev-g11-a');
  const root = chosen.life!.causes!.find((c) => c.result === 'ev-g11-a-chosen')!;
  assert.ok(root, 'result 保持 ev-g11-a-chosen');
  assert.ok(root.id.startsWith('cause-ev-g11-a-v2-'), `新根因 id 带 v2 前缀,实得 ${root.id}`);
  assert.equal(root.choiceId, 'g11-a', 'choiceId 字段保持原格式不变');
  assert.ok(chosen.life!.commitments.includes('evp-g11-a-t26'), '旧 marker 格式不变');

  const t25Direct = tickFollowupTurn(chosen);
  assert.equal(t25Direct.life!.cash, 800, '第25回合尚未发 +260');
  const stMid = memoryStorage();
  assert.equal(saveGame(stMid, 'new-mid', t25Direct).ok, true);
  const t25Reloaded = loadGameResult(stMid, 'new-mid').value!;

  const afterDirect = tickFollowupTurn(t25Direct);
  const afterReloaded = tickFollowupTurn(t25Reloaded);
  assert.deepEqual(afterReloaded, afterDirect);
  assert.equal(afterDirect.life!.cash, 1060, '新选 g11-a 到期发 +260');
  assert.equal(afterDirect.life!.causes!.filter((c) => c.result === 'ev-g11-followup-a').length, 1);
});

test('[t53n10 作用域] 只有 g11-a 新根因加 v2 前缀,其它选项根因 id 格式不变', () => {
  const g5 = resolveEventDirect(openEventGroup('g05', 1000), 'ev-g05-a');
  const r5 = g5.life!.causes!.find((c) => c.result === 'ev-g05-a-chosen')!;
  assert.ok(r5.id.startsWith('cause-ev-g05-a-') && !r5.id.startsWith('cause-ev-g05-a-v2-'), r5.id);

  const g11b = resolveEventDirect(openEventGroup('g11', 1000), 'ev-g11-b');
  const rb = g11b.life!.causes!.find((c) => c.result === 'ev-g11-b-chosen')!;
  assert.ok(rb.id.startsWith('cause-ev-g11-b-') && !rb.id.startsWith('cause-ev-g11-b-v2-'), rb.id);
});
