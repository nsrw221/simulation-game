import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalDriver } from './core/local-driver.js';
import { createGame } from './core/engine.js';
import { LIFE_CHOICE_PREFIX, withLifeOffers } from './core/life-runtime.js';
import { GameSession, type GameSessionDeps } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import type { WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifePriority, urbanLifeRules } from './scenarios/urban-life-v1.js';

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

function qualified(state: WorldState): WorldState {
  state.characters[state.playerId].stats.comprehension = 55;
  if (!state.flags.includes('proven-skill')) state.flags.push('proven-skill');
  return state;
}

function offerIds(state: WorldState): string[] {
  return withLifeOffers({
    eventId: 'urban-overtime', title: 't', narration: 'n',
    choices: [{ id: 'stay', label: '留下', outcomeText: 'o', effect: {} }], source: 'local',
  }, state, urbanLifeRules, urbanLifePriority)
    .choices.filter((choice) => choice.id.startsWith(LIFE_CHOICE_PREFIX))
    .map((choice) => choice.id.slice(LIFE_CHOICE_PREFIX.length))
    .filter((id, index, list) => list.indexOf(id) === index);
}

function blockedOf(state: WorldState, offerId: string): string | undefined {
  return urbanLifeRules.offers(state).find((offer) => offer.id === offerId)?.blocked;
}

test('[M2-B] 未达标时晋升机会给出可知拒绝原因,达标后当回合即可申请', async () => {
  const session = await startUrban();
  const state = session.getState()!;
  assert.equal(blockedOf(state, 'apply-review'), 'need-skill-50');
  assert.ok(!offerIds(state).includes('apply-review'));

  const storage = memoryStorage();
  const session2 = new GameSession(sessionDeps({ storage }));
  const started2 = await session2.start('local', false, qualified, { phase1Rules: true, storyEvents: true });
  assert.equal(started2.ok, true, started2.error ?? '');
  const ready = session2.getState()!;
  assert.equal(blockedOf(ready, 'apply-review'), undefined);
  assert.ok(offerIds(ready).includes('apply-review'), '符合条件当回合必须出现机会');
  const chosen = await session2.choose('life:apply-review');
  assert.equal(chosen.ok, true, chosen.error ?? '');
  const after = session2.getState()!;
  const goal = after.life!.goals.find((item) => item.id === 'promotion')!;
  assert.equal(goal.status, 'pursuing');
  assert.equal(after.timeline.at(-1)?.eventId, 'life-apply-review');
  // 真实 GameSession 存读一致。
  const restored = new GameSession(sessionDeps({ storage }));
  assert.equal(restored.getState()!.life!.goals.find((item) => item.id === 'promotion')!.status, 'pursuing');
});

test('[M2-B] 使用工具改变准备条件:无 proven-skill 也可申请', async () => {
  const session = await startUrban((state) => {
    state.characters[state.playerId].stats.comprehension = 55;
    state.life!.cash = 500;
    return state;
  });
  assert.equal(blockedOf(session.getState()!, 'apply-review'), 'need-proven-skill');
  assert.equal((await session.choose('life:buy-tool')).ok, true);
  assert.equal(session.getState()!.life!.items.workstation, 1);
  assert.equal((await session.choose('life:use-tool')).ok, true);
  assert.equal(session.getState()!.life!.items.workstation, undefined, '恰好用尽删除');
  assert.equal(blockedOf(session.getState()!, 'apply-review'), undefined, 'tool-ready 代替 proven-skill');
});

test('[M2-B] 预支负债并回款:部分回款至清零,无债后拒绝,余额不足拒绝', async () => {
  const session = await startUrban();
  assert.equal((await session.choose('life:project-advance')).ok, true);
  let life = session.getState()!.life!;
  assert.equal(life.cash, 800);
  assert.equal(life.debt, 800);
  assert.ok(life.commitments.includes('project-sponsor'));
  assert.equal(blockedOf(session.getState()!, 'project-advance'), 'already-advanced');

  assert.equal((await session.choose('life:project-return')).ok, true);
  life = session.getState()!.life!;
  assert.equal(life.debt, 300);
  assert.equal(life.cash, 300);
  assert.equal((await session.choose('life:project-return')).ok, true);
  life = session.getState()!.life!;
  assert.equal(life.debt, 0);
  assert.equal(blockedOf(session.getState()!, 'project-return'), 'no-debt');

  // 余额不足:目录 check 拒绝,结算不得扣款。
  const state = (await startUrban()).getState()!;
  state.life!.cash = 0;
  state.life!.debt = 800;
  const gate = urbanLifeRules.check(state, {
    runId: state.runId!, turn: state.turn, eventId: 'urban-overtime', choiceId: 'life:project-return',
  });
  assert.deepEqual(gate, { ok: false, reason: 'insufficient-balance' });
  const settled = urbanLifeRules.resolve(state, {
    runId: state.runId!, turn: state.turn, eventId: 'urban-overtime', choiceId: 'life:project-return',
  });
  assert.equal(settled.ok, false);
  assert.equal(state.life!.debt, 800, '拒绝不得扣款');
  assert.equal(state.life!.cash, 0);
});

test('[M2-B] 独家签约与留任互斥', async () => {
  const session = await startUrban();
  assert.equal((await session.choose('life:sign-exclusive')).ok, true);
  assert.ok(session.getState()!.life!.commitments.includes('exclusive-signed'));
  // 被拒的互斥项不进待选,但 offers 带可知原因;强行提交同样被拒。
  assert.equal(blockedOf(session.getState()!, 'keep-job'), 'mutex-exclusive');
  const rejected = await session.choose('life:keep-job');
  assert.equal(rejected.ok, false);

  const session2 = await startUrban();
  assert.equal((await session2.choose('life:keep-job')).ok, true);
  assert.equal(blockedOf(session2.getState()!, 'sign-exclusive'), 'mutex-stay');
  const rejected2 = await session2.choose('life:sign-exclusive');
  assert.equal(rejected2.ok, false);
});

test('[M2-B] 暂缓冷却后可重申;离职保留非晋升路线', async () => {
  const session = await startUrban((state) => {
    const prepared = qualified(state);
    prepared.life!.goals = [
      { id: 'promotion', status: 'cooldown', since: 0, due: 0 },
      { id: 'project', status: 'available', since: 0 },
    ];
    return prepared;
  });
  const due = session.getState()!;
  assert.equal(blockedOf(due, 'reapply-review'), undefined, '冷却到期可重申');
  assert.equal((await session.choose('life:reapply-review')).ok, true);
  assert.equal(session.getState()!.life!.goals.find((item) => item.id === 'promotion')!.status, 'pursuing');

  const session2 = await startUrban((state) => {
    state.life!.goals = [
      { id: 'promotion', status: 'cooldown', since: 0, due: 99 },
      { id: 'project', status: 'available', since: 0 },
    ];
    return state;
  });
  assert.equal(blockedOf(session2.getState()!, 'reapply-review'), 'cooldown-not-due');

  const session3 = await startUrban();
  assert.equal((await session3.choose('life:resign')).ok, true);
  const after = session3.getState()!;
  assert.equal(after.life!.goals.every((goal) => goal.status === 'expired'), true);
  assert.equal(after.life!.goals.find((goal) => goal.id === 'promotion')!.reason, 'resigned');
  assert.equal(blockedOf(after, 'apply-review'), 'resigned');
  assert.equal(after.status, 'playing', '离职不直接终局,退场走既有结局路径');
});

test('[M2-B] 资格失去时 pursuing 转 expired,补齐后可重申', async () => {
  const session = await startUrban((state) => {
    const prepared = qualified(state);
    prepared.life!.cash = 300;
    prepared.life!.goals = [
      { id: 'promotion', status: 'pursuing', since: 0, due: 2 },
      { id: 'project', status: 'available', since: 0 },
    ];
    prepared.characters[prepared.playerId].stats.comprehension = 10;
    return prepared;
  });
  // 任何目录结算先清扫资格:pursuing 失去条件转 expired。
  assert.equal((await session.choose('life:buy-tool')).ok, true);
  const goal = session.getState()!.life!.goals.find((item) => item.id === 'promotion')!;
  assert.equal(goal.status, 'expired', '失去资格必须转 expired');
  const fixed = session.getState()!;
  fixed.characters[fixed.playerId].stats.comprehension = 60;
  assert.equal(blockedOf(fixed, 'reapply-review'), undefined, '补齐后可重申');
});

test('[M2-B] 总结只按事实生成', async () => {
  const session = await startUrban(qualified);
  await session.choose('life:apply-review');
  await session.choose('life:project-advance');
  const summary = urbanLifeRules.summary(session.getState()!);
  const text = summary.join('\n');
  assert.match(text, /职场新人/, '职级取自事实');
  assert.match(text, /promotion:pursuing/);
  assert.match(text, /cash:800/);
  assert.match(text, /debt:800/);
  assert.doesNotMatch(text, /undefined|null/);
});

test('[M2-B] 优先回调真实排序', () => {
  const scenario = getBuiltinScenario('urban-life')!;
  const state = createGame(scenario, 'local', 7, { phase1Rules: true });
  state.flags.push('proven-skill');
  state.characters[state.playerId].stats.comprehension = 55;
  state.life!.cash = 1000;
  const offers = urbanLifeRules.offers(state);
  assert.ok(offers.length > 1);
  const ordered = urbanLifePriority(state, offers);
  assert.equal(ordered[0].id, 'apply-review', '合格晋升必须优先');
  // 待选追加顺序跟随优先回调。
  const presentation = withLifeOffers({
    eventId: 'urban-overtime', title: 't', narration: 'n',
    choices: [{ id: 'stay', label: '留下', outcomeText: 'o', effect: {} }], source: 'local',
  }, state, urbanLifeRules, urbanLifePriority);
  const firstLife = presentation.choices.find((choice) => choice.id.startsWith(LIFE_CHOICE_PREFIX));
  assert.equal(firstLife?.id, 'life:apply-review');
});
