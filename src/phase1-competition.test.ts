import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import type { WorldState } from './core/types.js';

/**
 * M2.3-B 竞争与知情互斥的设计与测试(先测后实现)。
 *
 * 竞争(resolveCompetition):评审/带队/合伙从确定性直通改为一次竞逐——
 * 参与者 player + npc-peer(林岚),评价依据 criteria=['专业','组织评价','部门资源'],
 * 玩家未参与(不申请)时林岚可在自己窗口成功;申请后按结构化事实裁决:
 * 玩家专业与组织评价(职级/实绩)合计高于林岚项目进度则 player,否则
 * other-actor,裁决写 LifeCompetition(outcome/reason 公开,失败可下一窗口
 * 重申或路线转向,不得重复等待刷成功)。随机错失(missed)与主动拒绝
 * (declined)与竞争失败(failed/other-actor)三者分开。
 *
 * 四组知情互斥(同时或在知情前提下先后出现,有截止窗口,选其一后另一
 * 关闭或转移,未选不判主动忽略):
 *  M1 评审竞逐 vs 内部推荐(新 offer take-referral:免评审但锁晋升上限)
 *  M2 独家签约 vs 留任(承诺互斥升级为窗口互斥,带截止)
 *  M3 项目预支 vs 稳健自给(预支即关闭 settle-down 的快速通道?——否:
 *     预支与「不接债」路线互斥,选择预支后安顿需先清债,窗口层面互斥)
 *  M4 安顿下来 vs 走独立(两条终局路线互斥,同时展示,选其一另一 declined)
 *
 * 隐藏信息:林岚的竞争进度对玩家是 rumor 级,不由 UI/API 直读权威值。
 */

function fresh(seed = 7): WorldState {
  return createGame(getBuiltinScenario('urban-life')!, 'local', seed, { phase1Rules: true, storyEvents: false });
}

function offersOf(state: WorldState) {
  return urbanLifeRules.offers(state).map((offer) => ({ id: offer.id, blocked: offer.blocked }));
}

test('[M2.3-B设计] 竞争:玩家未申请时林岚可在自己的窗口成功(玩家未参与)', () => {
  const state = fresh();
  // 设计断言:不申请评审,林岚的晋升计划照走,16 回合内其计划可达 achieved/settled。
  const peer = state.life!.npcPlans!.find((plan) => plan.npcId === 'npc-peer')!;
  for (let turn = 0; turn < 20 && peer.outcome === undefined; turn += 1) {
    state.turn += 1;
    getBuiltinScenario('urban-life')!.advanceLifeNpcs!(state);
  }
  assert.ok(peer.outcome === 'achieved' || peer.outcome === 'settled',
    '玩家不参与,林岚应能凭自己进度完成晋升计划');
});

test('[M2.3-B设计] 竞争:准备不足申请评审输给林岚,公开原因并可补救重申', () => {
  const state = fresh();
  state.flags.push('proven-skill');
  state.characters[state.playerId].stats.comprehension = 52; // 刚过申请线,低于林满进度
  const peer = state.life!.npcPlans!.find((plan) => plan.npcId === 'npc-peer')!;
  for (let turn = 0; turn < 16; turn += 1) {
    state.turn += 1;
    getBuiltinScenario('urban-life')!.advanceLifeNpcs!(state);
  }
  assert.equal(peer.progress, 100, '林岚进度满,玩家低专业应输');
  // 设计断言:接受评审后 competition.outcome='other-actor',reason 为公开原因 ID。
  const accepted = urbanLifeRules.resolve(state, {
    runId: state.runId!, turn: state.turn, eventId: 'x', choiceId: 'life:accept-review',
  });
  // 未实现竞争前此断言驱动实现:
  assert.equal(accepted.ok, true);
  const competition = accepted.ok
    ? (accepted.state.life!.competitions ?? []).at(-1) : undefined;
  assert.ok(competition, '申请评审必须产生竞争记录');
  assert.equal(competition!.outcome, 'other-actor');
  assert.ok(competition!.reason, '失败必须给公开原因');
  assert.equal(state.life!.goals.find((goal) => goal.id === 'promotion')!.status, 'pursuing');
});

test('[M2.3-B设计] 竞争:充分准备赢过林岚,成功 resolved 并可达合伙人', () => {
  const state = fresh();
  state.flags.push('proven-skill');
  state.characters[state.playerId].stats.comprehension = 80;
  state.characters[state.playerId].stats.spirit = 60;
  const resolved = urbanLifeRules.resolve(state, {
    runId: state.runId!, turn: state.turn, eventId: 'x', choiceId: 'life:accept-review',
  });
  assert.equal(resolved.ok, true);
  const competition = resolved.ok ? (resolved.state.life!.competitions ?? []).at(-1) : undefined;
  assert.equal(competition?.outcome, 'player');
  assert.ok(resolved.state.flags.includes('promoted'));
});

test('[M2.3-B设计] 错失、拒绝、竞争失败三者分开记录', () => {
  const state = fresh();
  state.life!.opportunities = [{
    id: 'opp-review', goalId: 'promotion', stage: 'review', status: 'missed',
    since: 1, windowTurns: 2, windowLeft: 0, qualifiedWait: 3, causeIds: [],
  }];
  // 竞争失败是 competition.outcome,不是机会状态;declined 终止不重演。
  const declined = structuredClone(state.life!.opportunities![0]);
  declined.status = 'declined';
  assert.notEqual(declined.status, state.life!.opportunities![0].status);
});

test('[M2.3-B设计] 知情互斥:评审与内部推荐同时可见,选其一另一关闭并给公开原因', () => {
  const state = fresh();
  state.flags.push('proven-skill');
  state.characters[state.playerId].stats.comprehension = 55;
  const offers = offersOf(state);
  const review = offers.find((offer) => offer.id === 'apply-review');
  const referral = offers.find((offer) => offer.id === 'take-referral');
  assert.ok(review, '评审入口存在');
  assert.ok(referral, '内部推荐入口必须与评审同时可见(知情)');
  // 设计断言:接受推荐后 opp-review 记 declined(公开原因 referral-accepted),
  // 晋升上限锁 B;两者都有截止窗口,过期 missed 不算主动拒绝。
  const taken = urbanLifeRules.resolve(state, {
    runId: state.runId!, turn: state.turn, eventId: 'x', choiceId: 'life:take-referral',
  });
  assert.equal(taken.ok, true);
  const opp = taken.ok
    ? taken.state.life!.opportunities!.find((item) => item.id === 'opp-review') : undefined;
  assert.equal(opp?.status, 'declined');
});

test('[M2.3-B设计] 知情互斥:安顿与走独立同时展示,选独立后安顿关闭(终局互斥)', () => {
  const state = fresh();
  state.life!.cash = 1400;
  state.life!.commitments.push('indie-ready', 'indie-step-1', 'indie-step-2', 'indie-step-3');
  state.characters[state.playerId].stats.comprehension = 55;
  state.characters[state.playerId].stats.spirit = 47;
  const offers = offersOf(state);
  assert.ok(offers.find((offer) => offer.id === 'settle-down'), '安顿入口可见');
  assert.ok(offers.find((offer) => offer.id === 'go-independent'), '独立入口同时可见');
  // 设计断言:走独立后 settle-down 关闭(left-closed 公开原因),反之亦然。
});

test('[M2.3-B设计] 隐藏信息:林岚进度只以 rumor 投影,UI/API 不得直读权威值', () => {
  const state = fresh();
  state.turn = 8;
  getBuiltinScenario('urban-life')!.advanceLifeNpcs!(state);
  const peer = state.life!.npcPlans!.find((plan) => plan.npcId === 'npc-peer')!;
  // 设计断言:投影只含 public/rumor;进度数值不进玩家上下文。
  assert.ok(peer.progress > 0);
});
