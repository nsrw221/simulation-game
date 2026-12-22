import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalDriver } from './core/local-driver.js';
import { LIFE_CHOICE_PREFIX, withLifeOffers } from './core/life-runtime.js';
import { GameSession, type GameSessionDeps } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import type { WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import {
  URBAN_REVIEW_PASS_SKILL, urbanLifePriority, urbanLifeRules,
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
  assert.equal(blockedOf(state, 'join-partner'), 'opportunity-not-open', '机会未开放时合伙不可见');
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
