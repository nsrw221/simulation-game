import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import { createGame } from './core/engine.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import type { KeyValueStorage } from './core/storage.js';
import type { LifeResult, WorldState } from './core/types.js';

const scenario = getBuiltinScenario('urban-life')!;

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function sessionDeps() {
  return {
    storage: memoryStorage(),
    saveKey: 'm24-exclusive',
    resolveScenario: () => scenario,
    initialWorldId: 'urban-life',
    createDriver: () => new LocalDriver(),
    lifeRules: urbanLifeRules,
    lifePriority: urbanLifePriority,
  };
}

async function start(seed = 7): Promise<GameSession> {
  const session = new GameSession(sessionDeps());
  const started = await session.start('local', false, (state) => ({
    ...state, seed, rngState: seed,
  }), { phase1Rules: true, storyEvents: true });
  assert.equal(started.ok, true, started.error ?? '');
  return session;
}

async function chooseOk(session: GameSession, choiceId: string): Promise<WorldState> {
  const chosen = await session.choose(choiceId);
  assert.equal(chosen.ok, true, `${choiceId} 失败:${chosen.error ?? ''}`);
  return session.getState()!;
}

function offerOf(state: WorldState, id: string) {
  const offer = urbanLifeRules.offers(state).find((item) => item.id === id);
  assert.ok(offer, `缺少人生选项 ${id}`);
  return offer;
}

function legacyLifeState(seed = 7): WorldState {
  const state = createGame(scenario, 'local', seed, { phase1Rules: true, storyEvents: true });
  state.life = {
    contract: 1,
    catalog: 'urban-v1',
    stories: true,
    goals: [
      { id: 'promotion', status: 'available', since: 0 },
      { id: 'project', status: 'available', since: 0 },
    ],
    cash: 0,
    debt: 0,
    items: {},
    commitments: [],
    work: 'normal',
    history: [],
  };
  return state;
}

async function resolveLife(state: WorldState, choiceId: string): Promise<LifeResult> {
  return urbanLifeRules.resolve(state, {
    runId: state.runId ?? '', turn: state.turn, eventId: 'exclusive-test', choiceId,
  });
}

/**
 * 同一种独立路线机器人(不读取隐藏信息,不改现有正式策略):
 * 先按指定方式筹资,再按可见条件准备/育人脉/履职/规律作息,最后走独立。
 */
async function runIndependentPath(
  funding: 'sign-exclusive' | 'project-advance' | 'self-funded',
  repayDebt = false,
): Promise<{ state: WorldState; picks: string[] }> {
  const session = await start(7);
  const picks: string[] = [];
  if (funding !== 'self-funded') {
    const initial = `life:${funding}`;
    picks.push(initial);
    await chooseOk(session, initial);
  }
  let guard = 0;
  while (guard++ < 100 && session.getState()!.status === 'playing') {
    const state = session.getState()!;
    const choices = state.pending!.choices.map((choice) => choice.id);
    if (choices.includes('life:go-independent')) {
      picks.push('life:go-independent');
      await chooseOk(session, 'life:go-independent');
      break;
    }
    let pick: string;
    if (repayDebt && state.life!.debt > 0
      && state.life!.cash >= Math.min(500, state.life!.debt)
      && choices.includes('life:project-return')) {
      pick = 'life:project-return';
    } else if (state.characters.player.stats.health < 28 && state.life!.cash >= 50
      && choices.includes('life:maintain-health')) {
      pick = 'life:maintain-health';
    } else if (!state.life!.commitments.includes('indie-ready') && state.life!.cash >= 1000
      && choices.includes('life:indie-prep')) {
      pick = 'life:indie-prep';
    } else if (state.characters.player.stats.spirit < 50
      && state.characters.player.stats.health >= 20
      && choices.includes('life:socialize')) {
      pick = 'life:socialize';
    } else if (state.characters.player.stats.comprehension < 55
      && state.characters.player.stats.health >= 20
      && choices.includes('life:prepare-skill')) {
      pick = 'life:prepare-skill';
    } else if (choices.includes('life:steady-work')) {
      pick = 'life:steady-work';
    } else {
      pick = choices.find((id) => !id.startsWith('life:')) ?? choices[0];
    }
    picks.push(pick);
    await chooseOk(session, pick);
  }
  return { state: session.getState()!, picks };
}

test('[ttvmxe] seed7 同种独立机器人:签约/预支不再无债S,自筹仍S', async () => {
  const signed = await runIndependentPath('sign-exclusive');
  const advanced = await runIndependentPath('project-advance');
  const selfFunded = await runIndependentPath('self-funded');

  assert.ok(signed.state.endingRank, '签约路线应已结局并产生评价');
  assert.equal(signed.state.endingRank.rank, 'B', '签约金未清不能直通独立S');
  assert.ok(signed.state.life!.debt > 0, '签约金未清时应保留债务');
  assert.ok(signed.picks.includes('life:sign-exclusive'), '确实走了签约路线');

  assert.equal(advanced.state.endingRank?.rank, 'B', '预支未清仍是负债B');
  assert.ok(advanced.state.life!.debt > 0, '预支路线应保留未清债务');

  assert.equal(selfFunded.state.endingRank?.rank, 'S', '纯自筹独立路线仍应S');
  assert.equal(selfFunded.state.life!.debt, 0, '纯自筹独立路线应无债');
  assert.ok(!selfFunded.picks.includes('life:sign-exclusive') && !selfFunded.picks.includes('life:project-advance'));
});

test('[ttvmxe] 独家签约公开债务与退还补救;清债不冒记项目达成;留任有津贴', async () => {
  const session = await start(7);
  const initial = session.getState()!;
  const signOffer = offerOf(initial, 'sign-exclusive');
  assert.match(signOffer.risks.join('\n'), /1500/, '签约风险必须公开 1500 签约金');
  assert.match(signOffer.risks.join('\n'), /债务/, '签约风险必须公开债务约束');
  assert.match(signOffer.risks.join('\n'), /最高\s*B/, '签约风险必须公开未清上限');
  const keepOffer = offerOf(initial, 'keep-job');
  assert.match(keepOffer.risks.join('\n'), /留任津贴/, '留任必须有可见收益');

  let state = await chooseOk(session, 'life:sign-exclusive');
  assert.equal(state.life!.cash, 1500);
  assert.equal(state.life!.debt, 1500, '签约金应作为待还债务公开记录');
  assert.ok(state.life!.commitments.includes('exclusive-signed'));
  const repayOffer = offerOf(state, 'project-return');
  assert.equal(repayOffer.label, '退还签约金', '没有项目债务时应显示退还签约金补救');
  assert.ok(repayOffer.needs.includes('未清签约金'));
  const projectBefore = state.life!.goals.find((goal) => goal.id === 'project')?.status;

  state = await chooseOk(session, 'life:project-return');
  state = await chooseOk(session, 'life:project-return');
  state = await chooseOk(session, 'life:project-return');
  assert.equal(state.life!.debt, 0, '用项目回款入口可逐步退还签约金');
  assert.equal(state.life!.goals.find((goal) => goal.id === 'project')?.status, projectBefore,
    '仅清签约金不应误记项目目标达成');
  assert.ok(state.life!.commitments.includes('exclusive-signed'), '已签独家协议记录保留,不能反复领签约金');

  const remedied = await runIndependentPath('sign-exclusive', true);
  assert.equal(remedied.state.endingRank?.rank, 'S', '留足并退还签约金后仍可独立S');
  assert.equal(remedied.state.life!.debt, 0);
  assert.ok(remedied.picks.includes('life:project-return'), '补救通过回款返还签约金');
});

test('[ttvmxe] 留任津贴每回合实际增加稳健履职收入 10', async () => {
  const keepSession = await start(7);
  let state = await chooseOk(keepSession, 'life:keep-job');
  assert.ok(state.life!.commitments.includes('stay-kept'));
  const withStay = await resolveLife(state, 'life:steady-work');
  assert.equal(withStay.ok, true);
  const withoutStay = structuredClone(state);
  withoutStay.life!.commitments = withoutStay.life!.commitments.filter((id) => id !== 'stay-kept');
  const without = await resolveLife(withoutStay, 'life:steady-work');
  assert.equal(without.ok, true);
  assert.equal(
    withStay.ok && without.ok ? withStay.state.life!.cash - without.state.life!.cash : NaN,
    10,
    '选择留任后的每次稳健履职应比不留任多 10 现金',
  );
});

test('[tldssc] 旧契约=1签约保留原费用文案与无债务语义', async () => {
  const legacy = legacyLifeState(7);
  const legacySign = offerOf(legacy, 'sign-exclusive');
  assert.deepEqual(legacySign.costs, ['签约获得现金 1500'], 'v1旧文案不能改成绑定独家合作');
  assert.deepEqual(legacySign.risks, ['与留任路线互斥']);

  const signed = await resolveLife(legacy, 'life:sign-exclusive');
  assert.equal(signed.ok, true);
  if (!signed.ok) return;
  assert.equal(signed.state.life!.cash, 1500);
  assert.equal(signed.state.life!.debt, 0, 'v1旧签约不新增签约金债务');
  assert.ok(signed.state.life!.commitments.includes('exclusive-signed'));

  const modernSession = await start(7);
  const modernSign = offerOf(modernSession.getState()!, 'sign-exclusive');
  assert.deepEqual(modernSign.costs, ['绑定独家合作'], 'v2仍使用新文案');
});

test('[tldssc] 同种清偿状态：v1记项目达成；v2无项目方不误记', async () => {
  const base = createGame(scenario, 'local', 7, { phase1Rules: true, storyEvents: true });
  base.life!.cash = 500;
  base.life!.debt = 500;
  base.life!.commitments = ['exclusive-signed'];
  const modern = structuredClone(base);
  const legacy = structuredClone(base);
  legacy.life = {
    contract: 1,
    catalog: 'urban-v1',
    stories: true,
    goals: structuredClone(base.life!.goals),
    cash: 500,
    debt: 500,
    items: {},
    commitments: ['exclusive-signed'],
    work: 'normal',
    history: [],
  };

  const legacyCleared = await resolveLife(legacy, 'life:project-return');
  assert.equal(legacyCleared.ok, true);
  if (!legacyCleared.ok) return;
  assert.equal(legacyCleared.state.life!.debt, 0);
  assert.equal(legacyCleared.state.life!.goals.find((goal) => goal.id === 'project')?.status, 'achieved',
    'v1清偿保持记项目达成,不套用v2项目方条件');

  const modernCleared = await resolveLife(modern, 'life:project-return');
  assert.equal(modernCleared.ok, true);
  if (!modernCleared.ok) return;
  assert.equal(modernCleared.state.life!.debt, 0);
  assert.notEqual(modernCleared.state.life!.goals.find((goal) => goal.id === 'project')?.status, 'achieved',
    'v2没有项目方时清签约金不得记项目达成');
});
