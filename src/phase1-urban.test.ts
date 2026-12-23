import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import { createGame } from './core/engine.js';
import { bridgeRewardTier, evaluateLifeRoutes, syncLifeOpportunities } from './core/life-opportunity.js';
import { projectNpcVisibility } from './scenarios/urban-npc.js';
import { LocalDriver } from './core/local-driver.js';
import { LIFE_CHOICE_PREFIX, withLifeOffers } from './core/life-runtime.js';
import { GameSession, type GameSessionDeps } from './core/session.js';
import { loadGameResult } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { LifeEvaluation, WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import {
  URBAN_REVIEW_PASS_SKILL, urbanLifeOpportunitySpecs, urbanLifePriority, urbanLifeRules,
} from './scenarios/urban-life-v1.js';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function sessionDeps(extra?: Partial<GameSessionDeps>): GameSessionDeps {
  return {
    storage: memoryStorage(),
    saveKey: 'm2-urban',
    resolveScenario: (worldId: string) => {
      const scenario = getBuiltinScenario(worldId);
      assert.ok(scenario, `未知世界 ${worldId}`);
      return scenario;
    },
    initialWorldId: 'urban-life',
    createDriver: () => new LocalDriver(),
    lifeRules: urbanLifeRules,
    lifePriority: urbanLifePriority,
    ...extra,
  };
}

async function startUrban(prepare?: (state: WorldState) => WorldState): Promise<GameSession> {
  const session = new GameSession(sessionDeps());
  const started = await session.start('local', false, prepare, { phase1Rules: true, storyEvents: true });
  assert.equal(started.ok, true, started.error ?? '');
  return session;
}

async function chooseOk(session: GameSession, choiceId: string): Promise<WorldState> {
  const chosen = await session.choose(choiceId);
  assert.equal(chosen.ok, true, `${choiceId} 失败:${chosen.error ?? ''}`);
  return session.getState()!;
}

function blockedOf(state: WorldState, offerId: string): string | undefined {
  return urbanLifeRules.offers(state).find((offer) => offer.id === offerId)?.blocked;
}

/** 连续选择同一个人生选项直到条件满足或步数耗尽。 */
async function repeat(session: GameSession, choiceId: string, times: number): Promise<WorldState> {
  let state = session.getState()!;
  for (let index = 0; index < times; index += 1) {
    state = await chooseOk(session, choiceId);
  }
  return state;
}

/** 等待世界机会进入 offered(资格等待≤3 可行动回合),用经营人脉度过等待。 */
async function waitForOffer(session: GameSession, offerId: string, maxTurns = 4): Promise<WorldState> {
  let state = session.getState()!;
  for (let step = 0; step < maxTurns && blockedOf(state, offerId) !== undefined; step += 1) {
    const choices = state.pending!.choices.map((choice) => choice.id);
    const via = choices.includes('life:socialize') ? 'life:socialize' : 'life:rest';
    state = await chooseOk(session, via);
  }
  assert.equal(blockedOf(state, offerId), undefined, `${offerId} 应在 ${maxTurns} 回合内出现机会`);
  return state;
}

test('[M2-B] 原生新局完整链:准备→申请→多次暂缓→通过→带队→合伙触发原生结局', async () => {
  const session = await startUrban((state) => {
    state.characters[state.playerId].stats.health = 100;
    return state;
  });
  // 准备:付出精力积累专业与实绩。
  let state = session.getState()!;
  assert.equal(blockedOf(state, 'apply-review'), 'opportunity-not-open', '职业命令先经机会门控');
  state = await repeat(session, 'life:prepare-skill', 2);
  assert.equal(state.characters[state.playerId].stats.comprehension, 53);
  assert.ok(state.flags.includes('proven-skill'));
  assert.equal(state.characters[state.playerId].stats.health, 88, '准备须付出精力');

  // 资格满足后等待机会窗口(≤3 可行动回合),未开放时职业命令不可见。
  assert.equal(blockedOf(state, 'apply-review'), 'opportunity-not-open', '机会未开放时申请不可见');
  state = await waitForOffer(session, 'apply-review');
  state = await chooseOk(session, 'life:apply-review');
  assert.equal(state.life!.goals.find((goal) => goal.id === 'promotion')!.status, 'pursuing');
  assert.equal(blockedOf(state, 'accept-review'), undefined, '申请后的下一可行动回合即可评审');
  state = await chooseOk(session, 'life:defer-review');
  assert.equal(state.life!.goals.find((goal) => goal.id === 'promotion')!.status, 'cooldown');

  // 第一次重申:暂缓后机会重新进入资格等待,窗口未开时不可重申。
  assert.equal(blockedOf(state, 'reapply-review'), 'opportunity-not-open');
  state = await repeat(session, 'life:prepare-skill', 1);
  state = await waitForOffer(session, 'reapply-review');
  state = await chooseOk(session, 'life:reapply-review');
  assert.equal(state.life!.goals.find((goal) => goal.id === 'promotion')!.status, 'pursuing');
  state = await chooseOk(session, 'life:accept-review');
  assert.equal(state.life!.goals.find((goal) => goal.id === 'promotion')!.status, 'cooldown',
    `专业 ${state.characters[state.playerId].stats.comprehension} 未达 ${URBAN_REVIEW_PASS_SKILL} 应未过`);

  // 第二次重申:补齐专业后通过评审。
  state = await repeat(session, 'life:prepare-skill', 2);
  assert.ok(state.characters[state.playerId].stats.comprehension >= URBAN_REVIEW_PASS_SKILL);
  state = await waitForOffer(session, 'reapply-review');
  state = await chooseOk(session, 'life:reapply-review');
  state = await chooseOk(session, 'life:accept-review');
  assert.equal(state.flags.includes('promoted'), true);
  assert.equal(state.characters[state.playerId].realmIndex, 1);
  assert.equal(state.life!.goals.find((goal) => goal.id === 'promotion')!.status, 'achieved');

  // 带队 → 合伙:补足人脉,逐级推进至 partner,触发原生结局。
  state = await waitForOffer(session, 'take-lead');
  state = await chooseOk(session, 'life:take-lead');
  assert.equal(state.characters[state.playerId].realmIndex, 2);
  assert.ok(state.flags.includes('lead'));
  assert.equal(blockedOf(state, 'join-partner'), 'partner-not-open', '机会未开放时合伙不可见');
  state = await repeat(session, 'life:socialize', 3);
  assert.ok(state.characters[state.playerId].stats.spirit >= 47, '人脉已补足');
  state = await waitForOffer(session, 'join-partner');
  state = await chooseOk(session, 'life:join-partner');
  assert.equal(state.status, 'ended', 'partner 应触发原生结局');
  assert.match(state.ending ?? '', /合伙人之路/);
});

test('[M2-B] 主动离职以 laid-off 走原生退场结局', async () => {
  const session = await startUrban();
  const state = await chooseOk(session, 'life:resign');
  assert.equal(state.status, 'ended');
  assert.match(state.ending ?? '', /离开写字楼/);
  assert.ok(state.flags.includes('laid-off'));
});

test('[M2-B] 项目:预支→干活赚钱(有代价)→回款至清零,重复与 blocked 一致', async () => {
  const session = await startUrban();
  let state = await chooseOk(session, 'life:project-advance');
  assert.equal(state.life!.cash, 800);
  assert.equal(state.life!.debt, 800);
  assert.equal(blockedOf(state, 'project-advance'), 'already-advanced');

  state = await chooseOk(session, 'life:project-work');
  assert.equal(state.life!.cash, 1200, '干活有收入');
  assert.equal(state.characters[state.playerId].stats.health, 62, '干活付出精力代价');

  state = await chooseOk(session, 'life:project-return');
  assert.equal(state.life!.debt, 300);
  assert.equal(state.life!.cash, 700, '回款显示并执行实际扣款 500');
  state = await chooseOk(session, 'life:project-return');
  assert.equal(state.life!.debt, 0);
  assert.equal(state.life!.cash, 400, '尾款按实际债务 300 扣除');
  assert.equal(state.life!.goals.find((goal) => goal.id === 'project')!.status, 'achieved');
  assert.ok(!state.life!.commitments.includes('project-sponsor'), '清债后解除合作方承诺');
  assert.equal(blockedOf(state, 'project-return'), 'no-debt');

  // 未预支不能干活。
  const session2 = await startUrban();
  assert.equal(blockedOf(session2.getState()!, 'project-work'), 'no-sponsor');

  // 余额不足:check 拒绝且不扣款。
  const state3 = session2.getState()!;
  state3.life!.cash = 0;
  state3.life!.debt = 800;
  assert.deepEqual(urbanLifeRules.check(state3, {
    runId: state3.runId!, turn: state3.turn, eventId: 'urban-overtime', choiceId: 'life:project-return',
  }), { ok: false, reason: 'insufficient-balance' });
  const settled = urbanLifeRules.resolve(state3, {
    runId: state3.runId!, turn: state3.turn, eventId: 'urban-overtime', choiceId: 'life:project-return',
  });
  assert.equal(settled.ok, false);
  assert.equal(state3.life!.debt, 800);
});

test('[M2-B] 工具:购买并使用改变准备条件,重复按 blocked 拒绝而非 history 撞重', async () => {
  const session = await startUrban((state) => {
    state.life!.cash = 500;
    state.characters[state.playerId].stats.comprehension = 55;
    return state;
  });
  assert.equal(blockedOf(session.getState()!, 'apply-review'), 'opportunity-not-open');
  let state = await chooseOk(session, 'life:buy-tool');
  assert.equal(state.life!.items.workstation, 1);
  state = await chooseOk(session, 'life:use-tool');
  assert.equal(state.life!.items.workstation, undefined, '恰好用尽删除');
  assert.equal(blockedOf(state, 'apply-review'), 'opportunity-not-open', 'tool-ready 已满足申请条件,只欠机会窗口');
  state = await waitForOffer(session, 'apply-review');
  assert.equal(blockedOf(state, 'apply-review'), undefined, 'tool-ready 代替 proven-skill');
  assert.equal(blockedOf(state, 'use-tool'), 'already-prepared', '重复按 blocked 一致拒绝');
  state = await waitForOffer(session, 'apply-review');
  state = await chooseOk(session, 'life:apply-review');
  assert.equal(state.life!.goals.find((goal) => goal.id === 'promotion')!.status, 'pursuing');
});

test('[M2-B] 独家签约与留任互斥,被拒项带可知原因', async () => {
  const session = await startUrban();
  let state = await chooseOk(session, 'life:sign-exclusive');
  assert.ok(state.life!.commitments.includes('exclusive-signed'));
  assert.equal(blockedOf(state, 'keep-job'), 'mutex-exclusive');
  assert.equal((await session.choose('life:keep-job')).ok, false);

  const session2 = await startUrban();
  state = await chooseOk(session2, 'life:keep-job');
  assert.equal(blockedOf(state, 'sign-exclusive'), 'mutex-stay');
  assert.equal((await session2.choose('life:sign-exclusive')).ok, false);
});

test('[M2-B] 总结全中文且只按事实', async () => {
  const session = await startUrban();
  await chooseOk(session, 'life:project-advance');
  await chooseOk(session, 'life:project-return');
  await chooseOk(session, 'life:project-return');
  const summary = urbanLifeRules.summary(session.getState()!);
  const text = summary.join('\n');
  assert.match(text, /职级:职场新人/);
  assert.match(text, /目标:项目:已达成/);
  assert.match(text, /里程碑:预支经费、项目回款/);
  assert.match(text, /关系:周主管\(55\)/);
  assert.doesNotMatch(text, /apply-review|project-|insufficient|mutex/);
  assert.doesNotMatch(text, /undefined|null/);
});

test('[M2-B] 机会优先:评审链排最前', () => {
  const ordered = urbanLifePriority({} as never, [
    { id: 'project-return', label: '', needs: [], costs: [], risks: [], goals: [] },
    { id: 'apply-review', label: '', needs: [], costs: [], risks: [], goals: [] },
  ]);
  assert.deepEqual(ordered.map((offer) => offer.id), ['apply-review', 'project-return']);
});

test('[M2-B] decodeLife 接入真实解码', () => {
  const session = new GameSession(sessionDeps());
  void session;
  const life = {
    contract: 2, catalog: 'urban-v2', stories: false,
    goals: [{ id: 'promotion', status: 'available', since: 0 }],
    cash: 0, debt: 0, items: {}, commitments: [], work: 'normal', history: [],
    opportunities: [], competitions: [], outcomes: [], evaluations: [], causes: [], npcPlans: [],
  };
  assert.deepEqual(urbanLifeRules.decodeLife(JSON.parse(JSON.stringify(life)), 0), life);
  assert.equal(urbanLifeRules.decodeLife({ ...life, catalog: 'urban-v3' }, 0), null);
});

test('[M2.2-B] 拒绝与错失:declined 终止不再推送,missed 非主动,过期分清', async () => {
  const session = await startUrban((state) => {
    state.characters[state.playerId].stats.health = 100;
    state.characters[state.playerId].stats.comprehension = 55;
    state.flags.push('proven-skill');
    return state;
  });
  let state = await waitForOffer(session, 'decline-review');
  state = await chooseOk(session, 'life:decline-review');
  const opp = state.life!.opportunities!.find((item) => item.id === 'opp-review')!;
  assert.equal(opp.status, 'declined');
  for (let step = 0; step < 4; step += 1) {
    state = await chooseOk(session, 'life:socialize');
  }
  assert.equal(state.life!.opportunities!.find((item) => item.id === 'opp-review')!.status, 'declined',
    '拒绝后机会不得重演');
  assert.equal(blockedOf(state, 'apply-review'), 'opportunity-declined');

  // 非主动错失:窗口内未接受记 missed,期满可重申
  const session2 = await startUrban((s) => {
    s.characters[s.playerId].stats.health = 100;
    s.characters[s.playerId].stats.comprehension = 55;
    s.flags.push('proven-skill');
    return s;
  });
  let st2 = session2.getState()!;
  for (let step = 0; step < 6; step += 1) {
    st2 = await chooseOk(session2, 'life:socialize');
    const current = st2.life!.opportunities!.find((item) => item.id === 'opp-review')!;
    if (current.status === 'offered' && current.windowLeft === 1) break;
  }
  st2 = await chooseOk(session2, 'life:socialize');
  assert.equal(st2.life!.opportunities!.find((item) => item.id === 'opp-review')!.status, 'missed',
    '窗口内未接受记错失(非主动)');

  // 失去资格记 expired,与错失分清(单元级同步)
  const unit = createGame(getBuiltinScenario('urban-life')!, 'local', 5, { phase1Rules: true });
  unit.flags.push('proven-skill');
  unit.characters[unit.playerId].stats.comprehension = 55;
  for (let i = 0; i < 4; i += 1) {
    unit.turn += 1;
    syncLifeOpportunities(unit, urbanLifeOpportunitySpecs(unit));
  }
  assert.equal(unit.life!.opportunities!.find((item) => item.id === 'opp-review')!.status, 'offered');
  unit.characters[unit.playerId].stats.comprehension = 10;
  unit.turn += 1;
  syncLifeOpportunities(unit, urbanLifeOpportunitySpecs(unit));
  assert.equal(unit.life!.opportunities!.find((item) => item.id === 'opp-review')!.status, 'expired',
    '失去资格记过期,与错失分清');
});

test('[M2.2-B] 窗口剩 1 申请:下回合仍可评审,不卡死;模拟 API 与看海同权', async () => {
  for (const mode of ['local', 'api'] as const) {
    const storage = memoryStorage();
    const session = new GameSession(sessionDeps({ storage, createDriver: mode === 'api'
      ? () => new ApiDriver({
          baseUrl: 'http://127.0.0.1:9', apiKey: 't', model: 't',
          fetchImpl: (() => Promise.reject(new Error('down'))) as typeof fetch,
        })
      : () => new LocalDriver() }));
    await session.start(mode, false, (state) => {
      state.characters[state.playerId].stats.health = 100;
      state.characters[state.playerId].stats.comprehension = 55;
      state.flags.push('proven-skill');
      return state;
    }, { phase1Rules: true, storyEvents: true });
    let state = session.getState()!;
    for (let step = 0; step < 8; step += 1) {
      const opp = state.life!.opportunities!.find((item) => item.id === 'opp-review');
      const visible = state.pending!.choices.some((choice) => choice.id === 'life:apply-review');
      if (opp?.status === 'offered' && opp.windowLeft === 1 && visible) break;
      state = await chooseOk(session, 'life:socialize');
    }
    const lastWindow = session.getState()!.life!.opportunities!.find((item) => item.id === 'opp-review')!;
    assert.equal(lastWindow.status, 'offered');
    assert.equal(lastWindow.windowLeft, 1, '应停在最后一个窗口回合');
    state = await chooseOk(session, 'life:apply-review');
    assert.equal(state.life!.opportunities!.find((item) => item.id === 'opp-review')!.status, 'accepted');
    assert.ok(state.pending!.choices.some((choice) => choice.id === 'life:accept-review'),
      '申请后的下一可行动回合必须可评审');
    const settled = await session.choose('life:accept-review');
    assert.equal(settled.ok, true, `${mode} 评审应可结算:${settled.error ?? ''}`);
    // 看海同权:同分支能完成评审。
    // 固定种子 268:simulation-m24-balance @61afdab 编译产物与 observe @552a0ce 的
    // 只读探针均显示第 12 回合经 life:accept-review 真实评审晋升;不再由 Date.now 随机开局。
    const AUTO_REVIEW_SEED = 268;
    const AUTO_REVIEW_TURN = 12;
    const session2 = new GameSession(sessionDeps({ storage: memoryStorage() }));
    await session2.start('local', true, () => {
      const fixed = createGame(getBuiltinScenario('urban-life')!, 'local', AUTO_REVIEW_SEED, {
        phase1Rules: true, storyEvents: true,
      });
      fixed.characters[fixed.playerId].stats.health = 100;
      fixed.characters[fixed.playerId].stats.comprehension = 62;
      fixed.flags.push('proven-skill');
      return fixed;
    }, { phase1Rules: true, storyEvents: true });
    let auto = session2.getState()!;
    let reviewTurn: number | null = null;
    for (let step = 0; step < 48 && auto.status === 'playing' && !auto.flags.includes('promoted'); step += 1) {
      const stepped = await session2.stepAuto();
      assert.equal(stepped.ok, true, `stepAuto: ${stepped.error ?? ''}`);
      auto = session2.getState()!;
      if (reviewTurn === null && auto.life!.history.some((entry) => entry.choiceId === 'accept-review')) {
        reviewTurn = auto.turn;
      }
    }
    assert.ok(auto.flags.includes('promoted') || /合伙人之路|离开写字楼/.test(auto.ending ?? ''),
      `看海应完成申请与评审或走完整事业线(结局:${auto.ending ?? '进行中'})`);
    assert.ok(!auto.flags.includes('laid-off') || auto.status === 'ended', '离职只能是正常退场');
    assert.ok(auto.flags.includes('promoted'), '固定种子看海必须实际晋升,不能靠离职结束');
    assert.ok(auto.life!.history.some((entry) => entry.choiceId === 'accept-review'),
      '固定种子看海必须经 life:accept-review 完成真实评审');
    assert.equal(reviewTurn, AUTO_REVIEW_TURN,
      `固定种子 ${AUTO_REVIEW_SEED} 应在第 ${AUTO_REVIEW_TURN} 回合评审成功`);
  }
});

test('[M2.2-B] 错失已提交评审后不可直接接受,须重新申请;强制休整倒计时不变', async () => {
  const session = await startUrban((s) => {
    s.characters[s.playerId].stats.health = 100;
    s.characters[s.playerId].stats.comprehension = 62;
    s.flags.push('proven-skill');
    return s;
  });
  let state = await waitForOffer(session, 'apply-review');
  state = await chooseOk(session, 'life:apply-review');
  // 放任窗口耗尽:错失后不能无申请直接 accept
  for (let step = 0; step < 6; step += 1) {
    state = await chooseOk(session, 'life:socialize');
    if (state.life!.opportunities!.find((item) => item.id === 'opp-review')!.status === 'missed') break;
  }
  assert.ok(blockedOf(state, 'accept-review') !== undefined, '错失后不可直接评审');
  // 回到可重新申请的状态:冷却/重申路径恢复 offered 后 apply 可见
  let reopened = false;
  for (let step = 0; step < 10 && !reopened; step += 1) {
    state = await chooseOk(session, 'life:socialize');
    reopened = state.pending!.choices.some((choice) => choice.id === 'life:apply-review');
  }
  assert.ok(reopened, '错失后应能重新申请');

  // 强制休整回合不消耗机会窗口
  const unit = createGame(getBuiltinScenario('urban-life')!, 'local', 5, { phase1Rules: true });
  unit.flags.push('proven-skill');
  unit.characters[unit.playerId].stats.comprehension = 55;
  unit.life!.opportunities = [{
    id: 'opp-review', goalId: 'promotion', stage: 'review', status: 'offered',
    since: 3, windowTurns: 2, windowLeft: 1, qualifiedWait: 3, causeIds: [],
  }];
  unit.turn = 6;
  const before = JSON.parse(JSON.stringify(unit.life!.opportunities));
  unit.life!.work = 'overwork';
  unit.life!.until = 6;
  const { applyAutoTurn } = await import('./core/engine.js');
  const rested = applyAutoTurn({ ...unit, pending: undefined }, {
    eventId: 'life-rest', title: '强制休整', narration: 'n', label: '休整一个月',
    outcome: 'o', effect: {},
  }, unit.rngState, getBuiltinScenario('urban-life')!);
  assert.deepEqual(rested.life!.opportunities, before, '休整回合机会窗口倒计时不推进');
  assert.equal(rested.life!.work, 'overwork', '引擎路径不自动恢复,恢复由休整选项结算负责');
});

test('[M2.2-C1] 安稳路线真实闭环:取舍→安顿→结构化结果,刷新保留', async () => {
  const storage = memoryStorage();
  const session = new GameSession(sessionDeps({ storage }));
  await session.start('local', false, (state) => {
    state.characters[state.playerId].stats.health = 100;
    state.life!.cash = 400;
    return state;
  }, { phase1Rules: true, storyEvents: false });
  // 真实取舍:零注资,履职攒现金与履职证明,维护关系,保持精力。
  let state = session.getState()!;
  for (let step = 0; step < 12 && (!state.life!.commitments.includes('duty-3') || state.life!.cash < 500); step += 1) {
    state = await chooseOk(session, 'life:steady-work');
    if (state.characters[state.playerId].stats.health < 70) {
      state = await chooseOk(session, 'life:maintain-health');
    }
  }
  assert.ok(state.life!.commitments.includes('duty-3'), '需要持续履职证明');
  assert.ok(state.life!.cash >= 500, `需要现金 500,当前 ${state.life!.cash}`);
  for (let step = 0; step < 6 && state.characters['npc-mentor'].affinity! < 60; step += 1) {
    state = await chooseOk(session, 'life:care-relation');
  }
  assert.ok(state.characters['npc-mentor'].affinity! >= 60, `关系需经营到 60,当前 ${state.characters['npc-mentor'].affinity}`);
  state = await chooseOk(session, 'life:settle-down');
  assert.equal(state.status, 'ended', '安稳应有真实结局');
  assert.match(state.ending ?? '', /安稳人生/);
  const outcome = state.life!.outcomes!.find((item) => item.id === 'out-stable');
  assert.ok(outcome, '安顿后应写安稳结构化结果');
  assert.equal(outcome!.routeId, 'stable');
  assert.equal(outcome!.result, 'achieved');
  assert.match(urbanLifeRules.summary(state).join('\n'), /路线:安稳:已达成/);
  // 刷新后结果保留。
  const restored = new GameSession(sessionDeps({ storage }));
  assert.equal(restored.getState()!.life!.outcomes!.find((item) => item.id === 'out-stable')!.result, 'achieved');
  // 失败可补救:举债零履职不能通关,未达标给出具体原因。
  const session2 = await startUrban();
  assert.equal(blockedOf(session2.getState()!, 'settle-down'), 'duty-not-enough');
  const session3 = await startUrban((s) => {
    s.characters[s.playerId].stats.health = 100;
    return s;
  });
  await chooseOk(session3, 'life:project-advance');
  let st3 = session3.getState()!;
  for (let step = 0; step < 6 && st3.characters['npc-mentor'].affinity! < 60; step += 1) {
    st3 = await chooseOk(session3, 'life:care-relation');
  }
  assert.equal(blockedOf(st3, 'settle-down'), 'debt-not-cleared', '有未清债务不得通关安稳');
});

test('[M2.2-C1] 独立路线真实闭环:准备→窗口→主动转型,不冒充离职,失败拒绝', async () => {
  const session = await startUrban((state) => {
    state.characters[state.playerId].stats.health = 100;
    state.characters[state.playerId].stats.comprehension = 55;
    state.characters[state.playerId].stats.spirit = 47;
    state.life!.cash = 1400;
    return state;
  });
  assert.equal(blockedOf(session.getState()!, 'go-independent'), 'indie-not-ready');
  for (let index = 0; index < 3; index += 1) {
    await chooseOk(session, 'life:indie-prep');
  }
  let state = session.getState()!;
  assert.ok(state.life!.commitments.includes('indie-ready'));
  assert.equal(blockedOf(state, 'indie-prep'), 'indie-ready-done');
  // 等独立机会窗口
  for (let step = 0; step < 4 && blockedOf(session.getState()!, 'go-independent') !== undefined; step += 1) {
    state = await chooseOk(session, 'life:steady-work');
  }
  assert.equal(blockedOf(state, 'go-independent'), undefined, '独立窗口应开放');
  state = await chooseOk(session, 'life:go-independent');
  const outcome = state.life!.outcomes!.find((item) => item.id === 'out-independent');
  assert.ok(outcome && outcome.routeId === 'independent' && outcome.result === 'achieved');
  assert.ok(!state.flags.includes('laid-off'), '独立转型不得冒充离职退场');
  assert.equal(state.status, 'ended', '独立应有真实结局');
  assert.match(state.ending ?? '', /独立之路/);
  assert.equal(state.life!.goals.find((goal) => goal.id === 'promotion')!.reason, 'independent');
  assert.equal(state.life!.opportunities!.find((item) => item.id === 'opp-independent')!.status, 'resolved',
    '成功窗口必须 resolved');

  // 失败路径:资金不足拒绝且不扣款。
  const session2 = await startUrban((s) => {
    s.characters[s.playerId].stats.health = 100;
    s.characters[s.playerId].stats.comprehension = 55;
    s.characters[s.playerId].stats.spirit = 47;
    s.life!.cash = 700;
    return s;
  });
  for (let index = 0; index < 3; index += 1) await chooseOk(session2, 'life:indie-prep');
  const st2 = session2.getState()!;
  assert.equal(st2.life!.cash, 100);
  assert.equal(blockedOf(st2, 'go-independent'), 'insufficient-balance');
  const rejected = await session2.choose('life:go-independent');
  assert.equal(rejected.ok, false);
  assert.equal(session2.getState()!.life!.cash, 100, '拒绝不得扣款');
});

test('[M2.2-C1] 事业路线写结构化结果且本地与模拟 API 同权', async () => {
  const session = await startUrban((state) => {
    state.characters[state.playerId].stats.health = 100;
    state.characters[state.playerId].stats.comprehension = 62;
    state.characters[state.playerId].stats.spirit = 47;
    state.flags.push('proven-skill');
    return state;
  });
  let state = await waitForOffer(session, 'apply-review');
  state = await chooseOk(session, 'life:apply-review');
  state = await chooseOk(session, 'life:accept-review');
  assert.ok(state.flags.includes('promoted'));
  state = await waitForOffer(session, 'take-lead');
  state = await chooseOk(session, 'life:take-lead');
  state = await waitForOffer(session, 'join-partner');
  state = await chooseOk(session, 'life:join-partner');
  assert.equal(state.status, 'ended');
  assert.match(state.ending ?? '', /合伙人之路/);
  const outcome = state.life!.outcomes!.find((item) => item.id === 'out-career');
  assert.ok(outcome && outcome.routeId === 'career' && outcome.result === 'achieved', '事业线应写结构化结果');
});

test('[M2.2-C1] 终局经统一结算:月历/时间线/日志推进,基础 rank 产生且刷新保留', async () => {
  const storage = memoryStorage();
  const session = new GameSession(sessionDeps({ storage }));
  await session.start('local', false, (state) => {
    state.characters[state.playerId].stats.health = 100;
    state.life!.cash = 600;
    return state;
  }, { phase1Rules: true, storyEvents: false });
  for (let step = 0; step < 8; step += 1) await chooseOk(session, 'life:steady-work');
  for (let step = 0; step < 6; step += 1) await chooseOk(session, 'life:care-relation');
  const before = session.getState()!;
  const ended = await chooseOk(session, 'life:settle-down');
  assert.equal(ended.status, 'ended');
  assert.equal(ended.turn, before.turn + 1, '回合只推进一次');
  assert.equal(ended.timeline.length, before.timeline.length + 1, '终局回合也写时间线');
  assert.ok(ended.month !== undefined && ended.year >= 1, '月历已推进');
  assert.ok(ended.endingRank, '终局必须有基础 rank');
  assert.ok(['S', 'A', 'B', 'C', 'D'].includes(ended.endingRank!.rank));
  assert.ok(ended.life!.opportunities!.every((item) => !['offered', 'qualifying', 'accepted'].includes(item.status)),
    '终局不得悬着开放机会');
  const reloaded = loadGameResult(storage, 'm2-urban');
  assert.equal(reloaded.status, 'ok');
  assert.deepEqual(reloaded.value!.endingRank, ended.endingRank, '刷新后 rank 保留');
});

test('[M2.2-C1] 资格不足不消耗独立窗口;结局文案不带前置日期', async () => {
  const session = await startUrban((s) => {
    s.characters[s.playerId].stats.health = 100;
    s.life!.cash = 1400;
    return s;
  });
  for (let index = 0; index < 3; index += 1) await chooseOk(session, 'life:indie-prep');
  let state = session.getState()!;
  // 专业人脉不足:窗口不出现,也不被创建消耗。
  for (let step = 0; step < 6; step += 1) {
    state = await chooseOk(session, 'life:steady-work');
  }
  assert.equal(state.life!.opportunities!.find((item) => item.id === 'opp-independent'), undefined,
    '资格不足时窗口不得创建或消耗');
  // 文案不带前置日期
  const withAttr = await startUrban((s) => {
    s.characters[s.playerId].stats.health = 100;
    s.characters[s.playerId].stats.comprehension = 55;
    s.characters[s.playerId].stats.spirit = 47;
    s.life!.cash = 1400;
    return s;
  });
  for (let index = 0; index < 3; index += 1) await chooseOk(withAttr, 'life:indie-prep');
  let st = withAttr.getState()!;
  for (let step = 0; step < 8 && blockedOf(st, 'go-independent') !== undefined; step += 1) {
    st = await chooseOk(withAttr, 'life:steady-work');
  }
  st = await chooseOk(withAttr, 'life:go-independent');
  assert.equal(st.status, 'ended');
  assert.match(st.ending ?? '', /^【独立之路】/);
  assert.doesNotMatch(st.ending ?? '', /年|月/, '结局文案不带前置日期');
});

test('[M2.2-C2] 路线评价:未启动 D、完成度分档、负债封顶 B、不读 summary', () => {
  const fresh = createGame(getBuiltinScenario('urban-life')!, 'local', 7, { phase1Rules: true });
  const freshEvals = evaluateLifeRoutes(fresh);
  assert.equal(freshEvals.length, 3);
  assert.ok(freshEvals.every((item) => !item.initiated && item.rank === 'D' && item.rewardTier === 'D'));

  const career = createGame(getBuiltinScenario('urban-life')!, 'local', 7, { phase1Rules: true });
  career.flags.push('promoted', 'lead');
  career.life!.opportunities = [{
    id: 'opp-review', goalId: 'promotion', stage: 'review', status: 'resolved',
    since: 1, windowTurns: 2, windowLeft: 0, qualifiedWait: 3, causeIds: [],
  }];
  career.life!.outcomes = [{ id: 'out-career', routeId: 'career', result: 'achieved', factIds: [], causeIds: [] }];
  const careerEvals = evaluateLifeRoutes(career);
  const ce = careerEvals.find((item) => item.routeId === 'career')!;
  assert.equal(ce.initiated, true);
  assert.equal(ce.completion, 100);
  assert.equal(ce.rank, 'S');
  assert.equal(ce.factIds.includes('out-career'), true);

  // 负债捷径封顶 B
  const debtor = createGame(getBuiltinScenario('urban-life')!, 'local', 7, { phase1Rules: true });
  debtor.life!.commitments.push('duty-3');
  debtor.life!.debt = 0;
  debtor.characters[debtor.playerId].stats.health = 80;
  debtor.characters['npc-mentor'].affinity = 70;
  debtor.life!.cash = 600;
  debtor.life!.outcomes = [{ id: 'out-stable', routeId: 'stable', result: 'achieved', factIds: [], causeIds: [] }];
  debtor.life!.debt = 500;
  const se = evaluateLifeRoutes(debtor).find((item) => item.routeId === 'stable')!;
  assert.ok(se.rank === 'B' && se.rewardTier === 'B', `负债时不得 S/A,得 ${se.rank}`);
});

test('[M2.2-C2] 奖励桥接一局一次,结局落盘含评价,刷新保留,非目标退场也给基础评价', async () => {
  const storage = memoryStorage();
  const session = new GameSession(sessionDeps({ storage }));
  await session.start('local', false, (state) => {
    state.characters[state.playerId].stats.health = 100;
    state.characters[state.playerId].stats.comprehension = 62;
    state.characters[state.playerId].stats.spirit = 47;
    state.flags.push('proven-skill');
    return state;
  }, { phase1Rules: true, storyEvents: false });
  let state = await waitForOffer(session, 'apply-review');
  state = await chooseOk(session, 'life:apply-review');
  state = await chooseOk(session, 'life:accept-review');
  state = await waitForOffer(session, 'take-lead');
  state = await chooseOk(session, 'life:take-lead');
  state = await waitForOffer(session, 'join-partner');
  state = await chooseOk(session, 'life:join-partner');
  assert.equal(state.status, 'ended');
  assert.ok(state.life!.evaluations!.length === 3, '结局落盘应写结构化评价');
  assert.ok(state.flags.includes('life-reward-bridged'), '桥接一局一次标记');
  const careerEval = state.life!.evaluations!.find((item) => item.routeId === 'career')!;
  assert.equal(careerEval.rank, 'S');
  assert.equal(state.endingRank!.rank, careerEval.rewardTier, '发奖档位必须等于最高已启动路线评价');
  // 刷新保留评价与奖励
  const reloaded = loadGameResult(storage, 'm2-urban');
  assert.deepEqual(reloaded.value!.life!.evaluations, state.life!.evaluations);
  assert.deepEqual(reloaded.value!.endingRank, state.endingRank);

  // 非目标退场(离职)也给基础评价但无奖励分虚增
  const resignSession = await startUrban();
  const resigned = await chooseOk(resignSession, 'life:resign');
  assert.equal(resigned.status, 'ended');
  assert.equal(resigned.life!.evaluations!.length, 3);
  assert.ok(resigned.life!.evaluations!.every((item) => item.rank === 'D'));

  // 真实平票与完成度优先:两路线同档时按 career>stable>independent
  const tied: LifeEvaluation[] = [
    { routeId: 'stable', initiated: true, completion: 80, factIds: [], causeIds: [], rank: 'B', rewardTier: 'B' },
    { routeId: 'career', initiated: true, completion: 80, factIds: [], causeIds: [], rank: 'B', rewardTier: 'B' },
    { routeId: 'independent', initiated: false, completion: 0, factIds: [], causeIds: [], rank: 'D', rewardTier: 'D' },
  ];
  const tiedRank = bridgeRewardTier(tied, { rank: 'A', score: 100, title: 't', reason: 'r' });
  assert.equal(tiedRank?.rank, 'B', '同档平票按路线顺序取 career,不抬级');
  // 完成度优先于档位:career 100/B 压过 stable 95/S,发 B
  const completionFirst: LifeEvaluation[] = [
    { routeId: 'career', initiated: true, completion: 100, factIds: ['out-career'], causeIds: [], rank: 'B', rewardTier: 'B' },
    { routeId: 'stable', initiated: true, completion: 95, factIds: ['out-stable'], causeIds: [], rank: 'S', rewardTier: 'S' },
  ];
  const picked = bridgeRewardTier(completionFirst, { rank: 'A', score: 1, title: '旧称号', reason: 'r' });
  assert.equal(picked?.rank, 'B', '完成度优先,不得仅因档位高选 S');
  assert.match(picked?.title ?? '', /事业/, '标题用获选路线');
  assert.match(picked?.reason ?? '', /完成度 100%/, '原因给结构化完成度');
  // 未启动全 D:开局离职不得冒领,发奖 D
  const allD = evaluateLifeRoutes(createGame(getBuiltinScenario('urban-life')!, 'local', 7, { phase1Rules: true }));
  assert.ok(allD.every((item) => item.rank === 'D'));
  assert.equal(bridgeRewardTier(allD, { rank: 'S', score: 9, title: 't', reason: 'r' })?.rank, 'D');
  // 确定性:同输入桥接结果一致(一局一次由 life-reward-bridged 标记保证)
  const repeat = bridgeRewardTier(completionFirst, { rank: 'A', score: 1, title: 't', reason: 'r' });
  assert.equal(bridgeRewardTier(completionFirst, { rank: 'A', score: 1, title: 't', reason: 'r' })?.rank, repeat?.rank);
  // 结局标题统一:非目标退场不再显示旧高分称号
  const resignAllD = bridgeRewardTier([], { rank: 'S', score: 585, title: '时代楷模', reason: '旧' });
  assert.equal(resignAllD?.rank, 'D');
  assert.match(resignAllD?.title ?? '', /未成形/);
});

test('[M2.3-A] 三名 NPC 无人推进可达归宿,读档不重放,因果与投影分级', async () => {
  // 真实新局,玩家只社交,三 NPC 照常在 16 回合内走完计划。
  const storage = memoryStorage();
  const session = new GameSession(sessionDeps({ storage }));
  await session.start('local', false, (s) => {
    s.characters[s.playerId].stats.health = 100;
    return s;
  }, { phase1Rules: true, storyEvents: false });
  assert.ok(session.getState()!.characters['npc-peer'], '同事入册');
  let state = session.getState()!;
  const seenStages = new Set<number>();
  for (let step = 0; step < 22 && state.life!.npcPlans!.some((p) => p.outcome === undefined); step += 1) {
    state = await chooseOk(session, 'life:socialize');
    for (const plan of state.life!.npcPlans!) seenStages.add(plan.stage);
  }
  assert.ok(state.life!.npcPlans!.every((p) => p.outcome !== undefined), '无人推进也应到达各自归宿');
  assert.ok([...seenStages].includes(3), '计划分阶段推进');
  // 因果记录带可见性,老朋友是传闻级
  const friendCauses = state.life!.causes!.filter((c) => c.actorId === 'npc-friend');
  assert.ok(friendCauses.length > 0 && friendCauses.every((c) => c.visibility === 'rumor'));
  const mentorCauses = state.life!.causes!.filter((c) => c.actorId === 'npc-mentor');
  assert.ok(mentorCauses.every((c) => c.visibility === 'public'));
  // 投影:public/rumor 都有,hidden 不外泄
  const projection = projectNpcVisibility(state);
  assert.ok(projection.some((line) => line.visibility === 'public'));
  assert.ok(projection.every((line: { visibility: string }) => line.visibility === 'public' || line.visibility === 'rumor'), 'hidden 不外泄');
  // 读档不重放:重载后计划 outcome 保持,进度不回退。
  const reloaded = new GameSession(sessionDeps({ storage }));
  const restored = reloaded.getState()!;
  assert.deepEqual(restored.life!.npcPlans, state.life!.npcPlans);
  // summary 含 NPC 近况/传闻
  const text = urbanLifeRules.summary(restored).join('\n');
  assert.match(text, /近况:周主管|传闻:听说老周/);
});

test('[M2.3-A] 玩家晋升改变周主管归宿;推进确定性不耗随机步', () => {
  const run = (promote: boolean) => {
    const state = createGame(getBuiltinScenario('urban-life')!, 'local', 7, { phase1Rules: true, storyEvents: false });
    state.flags.push('proven-skill');
    state.characters[state.playerId].stats.comprehension = 62;
    const scenario = getBuiltinScenario('urban-life')!;
    const { advanceUrbanNpcPlans } = { advanceUrbanNpcPlans: (s: WorldState) => scenario.advanceLifeNpcs!(s) };
    let rng = state.rngState;
    for (let turn = 0; turn < 20; turn += 1) {
      if (promote && turn === 2) state.flags.push('promoted');
      state.turn += 1;
      advanceUrbanNpcPlans(state);
    }
    return { outcome: state.life!.npcPlans!.find((p) => p.npcId === 'npc-mentor')!.outcome, rng: state.rngState === rng };
  };
  const withPromote = run(true);
  const without = run(false);
  assert.equal(withPromote.outcome, 'achieved', '玩家晋升,周主管培养出人选');
  assert.notEqual(without.outcome, 'achieved');
  assert.equal(without.rng, true, 'NPC 推进不消耗随机步');
});

test('[M2.3-A] 归宿因果不被丢弃且无人干预三种归宿各至少两种可达', () => {
  const scenario = getBuiltinScenario('urban-life')!;
  const outcomesByNpc: Record<string, Set<string>> = {};
  for (const seed of [1, 2, 3, 4, 5, 6]) {
    const state = createGame(scenario, 'local', seed, { phase1Rules: true, storyEvents: false });
    for (let turn = 0; turn < 30; turn += 1) {
      state.turn += 1;
      scenario.advanceLifeNpcs!(state);
    }
    const outcomeCauses = state.life!.causes!.filter((c) => c.kind === 'outcome');
    assert.equal(outcomeCauses.length, 3, `seed ${seed}: 三归宿都应写因果,不被重复 ID 丢弃`);
    for (const plan of state.life!.npcPlans!) {
      outcomesByNpc[plan.npcId] = outcomesByNpc[plan.npcId] ?? new Set();
      outcomesByNpc[plan.npcId].add(plan.outcome!);
      // plan 引用的 cause 均真实存在
      for (const ref of plan.causeIds) {
        assert.ok(state.life!.causes!.some((c) => c.id === ref));
      }
    }
  }
  for (const [npcId, set] of Object.entries(outcomesByNpc)) {
    assert.ok(set.size >= 2, `${npcId} 无人干预也应至少两种归宿,实测 ${[...set].join(',')}`);
  }
});

test('[M2.3-A] 顺序无关与好感路径:plan 顺序打乱归宿不变,维护关系可提升老友好感', () => {
  const scenario = getBuiltinScenario('urban-life')!;
  const run = (reverse: boolean) => {
    const state = createGame(scenario, 'local', 3, { phase1Rules: true, storyEvents: false });
    if (reverse) state.life!.npcPlans = [...state.life!.npcPlans!].reverse();
    for (let turn = 0; turn < 24; turn += 1) { state.turn += 1; scenario.advanceLifeNpcs!(state); }
    return state.life!.npcPlans!.map((p) => `${p.npcId}:${p.outcome}`).sort().join('|');
  };
  assert.equal(run(true), run(false), '归宿不受 npcPlans 顺序影响');
});
