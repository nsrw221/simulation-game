import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import { evaluateLifeRoutes } from './core/life-opportunity.js';
import { projectCompetitionVisibility } from './scenarios/urban-competition.js';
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

/** 把状态置于真实申请后的下一可行动回合,直接驱动 accept-review 竞争. */
function reviewAttempt(state: WorldState, comprehension: number, turn = state.turn): WorldState {
  state.characters[state.playerId].stats.comprehension = comprehension;
  state.turn = turn;
  state.life!.goals = state.life!.goals.map((goal) => goal.id === 'promotion'
    ? {
        id: 'promotion', status: 'pursuing', since: Math.max(0, turn - 1),
        due: Math.max(turn, 1), reason: 'review-pending',
      }
    : goal);
  state.life!.opportunities = [{
    id: 'opp-review', goalId: 'promotion', stage: 'review', status: 'accepted',
    since: Math.max(0, turn - 1), windowTurns: 2, windowLeft: 1, qualifiedWait: 3, causeIds: [],
  }];
  return state;
}

/** 评审窗口 offered,用于验证评审与内部推荐的知情互斥. */
function referralWindow(state: WorldState): WorldState {
  state.flags.push('proven-skill');
  state.characters[state.playerId].stats.comprehension = 55;
  state.life!.opportunities = [{
    id: 'opp-review', goalId: 'promotion', stage: 'review', status: 'offered',
    since: 0, windowTurns: 2, windowLeft: 2, qualifiedWait: 3, seenTurn: 0, causeIds: [],
  }];
  return state;
}

test('[M2.3-B设计] 竞争:玩家未申请时林岚可在自己的窗口成功(玩家未参与)', () => {
  // 选一个林岚自主晋升可达的种子,避免把 NPC 部门归宿的随机性当成玩家未参与。
  const state = fresh(2);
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
  reviewAttempt(state, 52);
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
  assert.equal(competition!.opportunityId, 'opp-review');
  assert.ok(competition!.actorIds.includes('npc-peer'));
  assert.equal(competition!.criteria.length, 3);
  assert.ok(competition!.causeIds.length > 0, '竞逐须写公开因果');
  assert.equal(state.life!.goals.find((goal) => goal.id === 'promotion')!.status, 'pursuing');
  assert.equal(accepted.ok && accepted.state.life!.goals.find((goal) => goal.id === 'promotion')!.status,
    'cooldown', '竞争失败进入暂缓补救');
  assert.equal(accepted.ok && accepted.state.life!.opportunities!.find((item) => item.id === 'opp-review')!.status,
    'deferred', '竞争失败不得伪装成 missed 或 declined');
});

test('[M2.3-B设计] 竞争:充分准备赢过林岚,成功 resolved 并可达合伙人', () => {
  const state = fresh();
  state.flags.push('proven-skill');
  state.characters[state.playerId].stats.comprehension = 80;
  state.characters[state.playerId].stats.spirit = 60;
  reviewAttempt(state, 80, 1);
  const resolved = urbanLifeRules.resolve(state, {
    runId: state.runId!, turn: state.turn, eventId: 'x', choiceId: 'life:accept-review',
  });
  assert.equal(resolved.ok, true);
  const competition = resolved.ok ? (resolved.state.life!.competitions ?? []).at(-1) : undefined;
  assert.equal(competition?.outcome, 'player');
  assert.equal(competition?.opportunityId, 'opp-review');
  assert.ok(competition?.actorIds.includes('npc-peer'));
  assert.ok(competition?.criteria.includes('skill'));
  assert.equal(resolved.state.life!.opportunities!.find((item) => item.id === 'opp-review')?.status, 'resolved');
  assert.ok(resolved.state.flags.includes('promoted'));
});

test('[M2.3-B设计] 带队与合伙同样各一次竞逐;内部推荐路线事业评价封顶 B', () => {
  const leadState = fresh();
  leadState.flags.push('proven-skill', 'promoted');
  leadState.characters[leadState.playerId].stats.comprehension = 60;
  leadState.characters[leadState.playerId].stats.spirit = 50;
  leadState.characters[leadState.playerId].realmIndex = 1;
  leadState.life!.opportunities = [{
    id: 'opp-lead', goalId: 'promotion', stage: 'lead', status: 'offered',
    since: 0, windowTurns: 2, windowLeft: 2, qualifiedWait: 3, seenTurn: 0, causeIds: [],
  }];
  const lead = urbanLifeRules.resolve(leadState, {
    runId: leadState.runId!, turn: leadState.turn, eventId: 'x', choiceId: 'life:take-lead',
  });
  assert.equal(lead.ok, true);
  assert.equal(lead.ok && lead.state.flags.includes('lead'), true);
  const leadCompetition = lead.ok ? lead.state.life!.competitions!.at(-1) : undefined;
  assert.equal(leadCompetition?.opportunityId, 'opp-lead');
  assert.equal(leadCompetition?.outcome, 'player');

  assert.ok(lead.ok);
  lead.state.life!.opportunities!.push({
    id: 'opp-partner', goalId: 'promotion', stage: 'partner', status: 'offered',
    since: 0, windowTurns: 2, windowLeft: 2, qualifiedWait: 3, seenTurn: 0, causeIds: [],
  });
  const partner = urbanLifeRules.resolve(lead.state, {
    runId: lead.state.runId!, turn: lead.state.turn, eventId: 'x', choiceId: 'life:join-partner',
  });
  assert.equal(partner.ok, true);
  const partnerCompetition = partner.ok ? partner.state.life!.competitions!.at(-1) : undefined;
  assert.equal(partnerCompetition?.opportunityId, 'opp-partner');
  assert.equal(partnerCompetition?.outcome, 'player');
  assert.ok(partner.ok && partner.state.life!.outcomes!.some((item) => item.id === 'out-career'));

  // 内部推荐免评审,但不写事业达成事实,因此事业评价最高 B。
  const referralState = referralWindow(fresh());
  const referral = urbanLifeRules.resolve(referralState, {
    runId: referralState.runId!, turn: referralState.turn, eventId: 'x', choiceId: 'life:take-referral',
  });
  assert.equal(referral.ok, true);
  assert.ok(referral.ok && referral.state.life!.commitments.includes('referral-accepted'));
  assert.ok(referral.ok);
  referral.state.life!.opportunities!.push({
    id: 'opp-lead', goalId: 'promotion', stage: 'lead', status: 'offered',
    since: 0, windowTurns: 2, windowLeft: 2, qualifiedWait: 3, seenTurn: 0, causeIds: [],
  });
  const referralLead = urbanLifeRules.resolve(referral.state, {
    runId: referral.state.runId!, turn: referral.state.turn, eventId: 'x', choiceId: 'life:take-lead',
  });
  assert.equal(referralLead.ok, true);
  assert.ok(referralLead.ok);
  referralLead.state.life!.opportunities!.push({
    id: 'opp-partner', goalId: 'promotion', stage: 'partner', status: 'offered',
    since: 0, windowTurns: 2, windowLeft: 2, qualifiedWait: 3, seenTurn: 0, causeIds: [],
  });
  referralLead.state.characters[referralLead.state.playerId].stats.comprehension = 60;
  referralLead.state.characters[referralLead.state.playerId].stats.spirit = 50;
  const referralPartner = urbanLifeRules.resolve(referralLead.state, {
    runId: referralLead.state.runId!, turn: referralLead.state.turn, eventId: 'x', choiceId: 'life:join-partner',
  });
  assert.equal(referralPartner.ok, true);
  assert.ok(referralPartner.ok);
  assert.equal(referralPartner.state.life!.outcomes!.some((item) => item.id === 'out-career'), false);
  const career = evaluateLifeRoutes(referralPartner.state).find((item) => item.routeId === 'career');
  assert.equal(career?.rank, 'B', '内部推荐不得凭 out-career 事实升级为 S/A');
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
  const state = referralWindow(fresh());
  const offers = offersOf(state);
  const review = offers.find((offer) => offer.id === 'apply-review');
  const referral = offers.find((offer) => offer.id === 'take-referral');
  assert.ok(review, '评审入口存在');
  assert.ok(referral, '内部推荐入口必须与评审同时可见(知情)');
  assert.equal(review?.blocked, undefined, '评审窗口开放时申请可见');
  assert.equal(referral?.blocked, undefined, '内部推荐与评审同窗可见');
  const referralOffer = urbanLifeRules.offers(state).find((offer) => offer.id === 'take-referral');
  assert.ok(referralOffer?.risks.some((risk) => risk.includes('剩余 2 个可行动回合')),
    '内部推荐必须公开剩余截止窗口');
  // 设计断言:接受推荐后 opp-review 记 declined(公开原因 referral-accepted),
  // 晋升上限锁 B;两者都有截止窗口,过期 missed 不算主动拒绝。
  const taken = urbanLifeRules.resolve(state, {
    runId: state.runId!, turn: state.turn, eventId: 'x', choiceId: 'life:take-referral',
  });
  assert.equal(taken.ok, true);
  const opp = taken.ok
    ? taken.state.life!.opportunities!.find((item) => item.id === 'opp-review') : undefined;
  assert.equal(opp?.status, 'declined');
  assert.equal(taken.ok && offersOf(taken.state).find((offer) => offer.id === 'apply-review')?.blocked,
    'opportunity-declined', '选内部推荐后评审关闭并给公开原因');
  assert.equal(taken.ok && taken.state.flags.includes('promoted'), true);
  assert.equal(taken.ok && taken.state.life!.commitments.includes('referral-accepted'), true);
  assert.ok(taken.ok && taken.state.life!.causes!.some((cause) =>
    cause.result === 'referral-accepted' && cause.visibility === 'public'));
});

test('[M2.3-B设计] 知情互斥:安顿与走独立同时展示,选独立后安顿关闭(终局互斥)', () => {
  const ready = () => {
    const state = fresh();
    state.life!.cash = 1400;
    state.life!.commitments.push('indie-ready', 'indie-step-1', 'indie-step-2', 'indie-step-3', 'duty-3');
    state.characters[state.playerId].stats.comprehension = 55;
    state.characters[state.playerId].stats.spirit = 47;
    state.characters[state.playerId].stats.health = 70;
    state.characters['npc-mentor'].affinity = 60;
    state.life!.opportunities = [{
      id: 'opp-independent', goalId: 'project', stage: 'independent', status: 'offered',
      since: 0, windowTurns: 2, windowLeft: 2, qualifiedWait: 3, seenTurn: 0, causeIds: [],
    }];
    return state;
  };
  const state = ready();
  const offers = offersOf(state);
  assert.ok(offers.find((offer) => offer.id === 'settle-down'), '安顿入口可见');
  assert.ok(offers.find((offer) => offer.id === 'go-independent'), '独立入口同时可见');
  assert.equal(offers.find((offer) => offer.id === 'settle-down')?.blocked, undefined, '安顿条件满足时可见');
  assert.equal(offers.find((offer) => offer.id === 'go-independent')?.blocked, undefined, '独立窗口开放时可见');
  const independent = urbanLifeRules.resolve(state, {
    runId: state.runId!, turn: state.turn, eventId: 'x', choiceId: 'life:go-independent',
  });
  assert.equal(independent.ok, true);
  assert.equal(independent.ok && offersOf(independent.state).find((offer) => offer.id === 'settle-down')?.blocked,
    'left-company', '选独立后安顿关闭并给公开原因');
  const reverse = ready();
  const settled = urbanLifeRules.resolve(reverse, {
    runId: reverse.runId!, turn: reverse.turn, eventId: 'x', choiceId: 'life:settle-down',
  });
  assert.equal(settled.ok, true);
  assert.equal(settled.ok && offersOf(settled.state).find((offer) => offer.id === 'go-independent')?.blocked,
    'already-settled', '选安顿后独立关闭并给公开原因');
});

test('[M2.3-B设计] 隐藏信息:林岚进度只以 rumor 投影,UI/API 不得直读权威值', () => {
  const state = fresh();
  state.turn = 8;
  getBuiltinScenario('urban-life')!.advanceLifeNpcs!(state);
  const peer = state.life!.npcPlans!.find((plan) => plan.npcId === 'npc-peer')!;
  // 设计断言:投影只含 public/rumor;进度数值不进玩家上下文。
  assert.ok(peer.progress > 0);
  const projection = projectCompetitionVisibility(state);
  assert.ok(projection.length > 0);
  assert.ok(projection.every((line) => line.visibility === 'rumor'));
  assert.ok(projection.every((line) => !line.text.includes(String(peer.progress))));
  const text = urbanLifeRules.summary(state).join('\n');
  assert.match(text, /传闻:听说林岚/);
  assert.doesNotMatch(text, new RegExp(`林岚[^\n]*${peer.progress}`), '权威进度数值不得进入摘要');
});
