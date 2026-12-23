import assert from 'node:assert/strict';
import { test } from 'node:test';
import { GameSession } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifePriority, urbanLifeRules } from './scenarios/urban-life-v1.js';

function setup(seed: number) {
  const db = new Map<string, string>();
  const load = () => new GameSession({
    initialWorldId: 'urban-life', saveKey: 'test',
    storage: { getItem: key => db.get(key) ?? null, setItem: (key, value) => { db.set(key, value); }, removeItem: key => { db.delete(key); } },
    resolveScenario: () => getBuiltinScenario('urban-life')!,
    createDriver: () => new LocalDriver(), lifeRules: urbanLifeRules, lifePriority: urbanLifePriority,
  });
  const start = async (auto: boolean) => {
    const session = load();
    assert.ok((await session.start('local', auto, s => ({ ...s, seed, rngState: seed, timeUnit: 'month' }),
      { phase1Rules: true, storyEvents: true })).ok);
    return session;
  };
  return { start, load };
}

async function choose(session: GameSession, id: string) {
  const result = await session.choose('life:' + id);
  assert.ok(result.ok, result.error);
  return session.getState()!;
}

test('在职离职可撤回，刷新保留进度，确认才退场', async () => {
  const { start, load } = setup(1);
  let game = await start(false);
  await choose(game, 'steady-work');
  const notice = await choose(game, 'resign');
  assert.equal(notice.status, 'playing');
  assert.ok(!notice.flags.includes('laid-off'));
  game = load();
  assert.deepEqual(game.getState()!.pending, notice.pending);
  await choose(game, 'socialize');
  assert.equal((await choose(game, 'resign')).status, 'playing');
  assert.equal((await choose(game, 'resign')).status, 'playing');
  const end = await choose(load(), 'resign');
  assert.equal(end.status, 'ended');
  assert.ok(end.flags.includes('laid-off'));
});

test('种子 5 首回合保留直接退场，手动与看海的可执行集合一致', async () => {
  const manual = await setup(5).start(false);
  const auto = await setup(5).start(true);
  const s = manual.getState()!;
  assert.deepEqual(urbanLifeRules.offers(s), urbanLifeRules.offers(auto.getState()!));
  assert.ok((await auto.stepAuto()).ok);
  const resigned = await choose(manual, 'resign');
  assert.equal(auto.getState()!.timeline.at(-1)!.eventId, 'life-resign');
  assert.equal(auto.getState()!.ending, resigned.ending);
});

test('报价随市况变化，待选展示与存读后真实收入一致', async () => {
  const incomes = new Set<number>();
  for (const seed of [1, 2, 3]) {
    const { start, load } = setup(seed);
    const game = await start(false);
    for (let i = 0; i < 3; i++) await choose(game, 'steady-work');
    const before = game.getState()!;
    const offers = urbanLifeRules.offers(before);
    assert.deepEqual(offers, urbanLifeRules.offers({ ...before, autoPlay: true }));
    const income = (await choose(load(), 'steady-work')).life!.cash - before.life!.cash;
    assert.match(offers.find(o => o.id === 'steady-work')!.risks.join(''), new RegExp('收入 ' + income));
    incomes.add(income);
  }
  assert.ok(incomes.size > 1);
});

test('未结清的预支须核对合同，离开不免债', async () => {
  const { start, load } = setup(2);
  const session = await start(false);
  await choose(session, 'project-advance');
  const notice = await choose(session, 'resign');
  assert.equal(notice.pending!.choices.find(c => c.id === 'life:resign')!.label, '核对离职合同');
  const restored = load();
  for (const label of ['办理离职交接', '确认离职']) {
    const state = await choose(restored, 'resign');
    assert.equal(state.pending!.choices.find(c => c.id === 'life:resign')!.label, label);
    assert.equal(state.life!.debt, 800);
  }
  const end = await choose(restored, 'resign');
  assert.equal(end.status, 'ended');
  assert.equal(end.life!.debt, 800);
});

test('订单收缩时首轮可败，补足人脉可在下一窗口重申，报价无重抽', async () => {
  const { start, load } = setup(3);
  const game = await start(false);
  for (let i = 0; i < 4; i++) await choose(game, 'prepare-skill');
  await choose(game, 'apply-review');
  const offers = urbanLifeRules.offers(game.getState()!);
  assert.match(offers.find(o => o.id === 'accept-review')!.risks.join(''), /订单收缩/);
  const restored = load();
  assert.deepEqual(urbanLifeRules.offers(restored.getState()!), offers);
  const lost = await choose(restored, 'accept-review');
  assert.equal(lost.life!.competitions!.at(-1)!.outcome, 'other-actor');
  assert.equal(lost.flags.includes('promoted'), false);
  for (let i = 0; i < 4; i++) await choose(restored, 'socialize');
  await choose(restored, 'reapply-review');
  const won = await choose(restored, 'accept-review');
  assert.equal(won.life!.competitions!.at(-1)!.outcome, 'player');
  assert.ok(won.flags.includes('promoted'));
});

test('带队后工资够小额理财时提前出现双向互斥，可牺牲休整资金选择理财', async () => {
  const { start, load } = setup(1);
  const game = await start(false);
  for (const id of ['prepare-skill', 'prepare-skill', 'prepare-skill', 'prepare-skill',
    'apply-review', 'accept-review', 'socialize', 'socialize', 'take-lead', 'socialize', 'steady-work']) {
    await choose(game, id);
  }
  const state = load().getState()!;
  assert.equal(state.turn, 11);
  for (const id of ['life:ev-g07-b', 'life:ev-g08-b']) {
    assert.ok(state.pending!.choices.some(c => c.id === id), id);
  }
  const after = await choose(load(), 'ev-g07-b');
  assert.equal(after.life!.cash, state.life!.cash - 60);
  assert.equal(after.life!.opportunities!.find(o => o.id === 'opp-ev-g08')?.status, 'declined');
});
