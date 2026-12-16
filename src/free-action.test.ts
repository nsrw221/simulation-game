import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver, parseActionIntentPayload } from './core/api-driver.js';
import { applyFreeActionResult, createGame, loadGame, saveGame } from './core/engine.js';
import { adjudicateAction, localActionNarration, parseLocalAction } from './core/free-action.js';
import type { ModeDriver } from './core/driver.js';
import { LocalDriver } from './core/local-driver.js';
import { GameSession } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import { cultivationScenario } from './scenarios/cultivation.js';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

test('local action parser classifies common intents', () => {
  assert.equal(parseLocalAction('闭关修炼吐纳').actionType, 'cultivate');
  assert.equal(parseLocalAction('夜探城主府偷兵符').actionType, 'explore');
  assert.equal(parseLocalAction('去拜访苏晚晴').actionType, 'social');
  assert.equal(parseLocalAction('挑战山门弟子').actionType, 'fight');
  assert.equal(parseLocalAction('随便走走').actionType, 'other');
});

test('free action adjudication is deterministic for a seed and records a roll', () => {
  const state = createGame(cultivationScenario, 'local', 99);
  const intent = parseLocalAction('寻找线索');
  const a = adjudicateAction(state, cultivationScenario, intent);
  const b = adjudicateAction(state, cultivationScenario, intent);
  assert.deepEqual(a, b);
  assert.ok(a.resolution.check.chance > 0 && a.resolution.check.chance < 1);
  assert.ok(a.resolution.check.roll >= 0 && a.resolution.check.roll < 1);
  assert.ok(a.resolution.check.reasons.length > 0);
  assert.notEqual(a.nextRngState, state.rngState);
});

test('world constraint blocks illegal free action and consumes no check roll', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  const result = adjudicateAction(state, cultivationScenario, parseLocalAction('凡人御剑飞行'));
  assert.equal(result.resolution.allowed, false);
  assert.equal(result.resolution.check.outcome, 'failure');
  assert.match(result.resolution.check.reasons.join(' '), /御空|御剑/);
  assert.equal(result.nextRngState, state.rngState);
  assert.ok((result.resolution.effect.stats?.health ?? 0) < 0);
});

test('free action result advances a month, records checks and survives save/load', () => {
  const state = createGame(cultivationScenario, 'local', 42);
  const intent = parseLocalAction('寻找山中的线索');
  const { resolution, nextRngState } = adjudicateAction(state, cultivationScenario, intent);
  const narration = localActionNarration(intent, resolution);
  const next = applyFreeActionResult(state, {
    title: narration.title,
    narration: narration.narration,
    outcome: resolution.summary,
    effect: resolution.effect,
    action: { text: intent.text, intent, check: resolution.check, source: 'local' },
  }, nextRngState, cultivationScenario);
  assert.equal(next.year, state.year);
  assert.equal(next.month, 2);
  assert.equal(next.timeline.length, 1);
  assert.equal(next.timeline[0].action?.text, '寻找山中的线索');
  assert.match(next.timeline[0].outcome ?? '', /判定/);

  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'slot', next).ok, true);
  const restored = loadGame(storage, 'slot');
  assert.deepEqual(restored, next);
});

test('GameSession presents a turn, applies a choice and records a free action', async () => {
  const storage = memoryStorage();
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation', resolveScenario: () => cultivationScenario,
    createDriver: () => new LocalDriver(),
  });
  const started = await session.start('local');
  assert.equal(started.ok, true);
  const first = session.getState();
  assert.ok(first?.pending);
  assert.ok(session.getSnapshot().warning === '');

  const choice = first.pending.choices[0];
  const chosen = await session.choose(choice.id);
  assert.equal(chosen.ok, true);
  const afterChoice = session.getState();
  assert.equal(afterChoice?.year, first.year);
  assert.equal(afterChoice?.month, 2);
  assert.ok(afterChoice?.pending);

  const action = await session.submitAction('寻找山中的线索');
  assert.equal(action.ok, true);
  const afterAction = session.getState();
  assert.equal(afterAction?.year, afterChoice?.year);
  assert.equal(afterAction?.month, 3);
  assert.equal(afterAction?.timeline.at(-1)?.action?.check.stat, 'comprehension');

  const invalid = await session.choose('not-a-real-choice');
  assert.equal(invalid.ok, false);
  assert.equal(session.getState()?.year, afterAction?.year);
  assert.equal(session.getState()?.month, afterAction?.month);
  session.dispose();
});

test('GameSession rejects concurrent commands and late API responses after restart', async () => {
  const storage = memoryStorage();
  const local = new LocalDriver();
  let release!: () => void;
  let started!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const hasStarted = new Promise<void>((resolve) => { started = resolve; });
  const delayed: ModeDriver = {
    mode: 'api',
    async presentTurn(state, scenario, options) {
      started();
      await gate;
      return local.presentTurn(state, scenario, options);
    },
    presentAutoTurn: (state, scenario, options) => local.presentAutoTurn(state, scenario, options),
    interpretAction: (state, scenario, text, options) => local.interpretAction(state, scenario, text, options),
    narrateAction: (state, scenario, intent, resolution, options) => local.narrateAction(state, scenario, intent, resolution, options),
  };
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation', resolveScenario: () => cultivationScenario,
    createDriver: () => delayed,
  });
  const starting = session.start('api', false);
  await hasStarted;
  session.restart();
  release();
  const result = await starting;
  assert.equal(result.ok, false);
  assert.equal(session.getState(), null);
  session.dispose();

  const autoSession = new GameSession({
    storage: memoryStorage(), saveKey: 'save', initialWorldId: 'cultivation', resolveScenario: () => cultivationScenario,
    createDriver: () => new LocalDriver(),
  });
  await autoSession.start('local', true);
  const p1 = autoSession.stepAuto();
  const p2 = autoSession.stepAuto();
  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.ok, true);
  assert.equal(r2.ok, false);
  assert.equal(autoSession.getState()?.year, 1);
  assert.equal(autoSession.getState()?.month, 2);
  autoSession.dispose();
});

test('API free action parsing and interpretation do not trust model numbers', async () => {
  assert.deepEqual(parseActionIntentPayload('{"actionType":"unknown","approach":"试试"}', '试试'), {
    text: '试试', actionType: 'other', approach: '试试',
  });
  const mockFetch: typeof fetch = async (_url, init) => {
    const body = JSON.parse(String(init?.body)) as { messages: Array<{ role: string; content: string }> };
    if (body.messages[0].content.includes('自由行动解析器')) {
      return new Response(JSON.stringify({ choices: [{ message: { content: '{"actionType":"explore","target":"城主府","approach":"潜行调查","effect":{"stats":{"health":999}}}' } }] }), { status: 200 });
    }
    return new Response(JSON.stringify({ choices: [{ message: { content: '{"title":"夜探","narration":"你借着夜色摸进城主府，发现了旧案的线索。"}' } }] }), { status: 200 });
  };
  const driver = new ApiDriver({ baseUrl: 'https://example.com/v1', apiKey: 'k', model: 'm', fetchImpl: mockFetch });
  const state = createGame(cultivationScenario, 'api', 1);
  const intent = await driver.interpretAction(state, cultivationScenario, '夜探城主府偷兵符');
  assert.equal(intent.actionType, 'explore');
  assert.equal(intent.target, '城主府');
  assert.equal('effect' in intent, false);
  const resolution = adjudicateAction(state, cultivationScenario, intent).resolution;
  const narration = await driver.narrateAction(state, cultivationScenario, intent, resolution);
  assert.equal(narration.title, '夜探');
  assert.match(narration.narration, /城主府/);
});

test('API free action failure leaves the turn unchanged and reports warning', async () => {
  const local = new LocalDriver();
  const failing: ModeDriver = {
    mode: 'api',
    presentTurn: (state, scenario, options) => local.presentTurn(state, scenario, options),
    presentAutoTurn: (state, scenario, options) => local.presentAutoTurn(state, scenario, options),
    async interpretAction() { throw new Error('API 不可用'); },
    narrateAction: (state, scenario, intent, resolution, options) => local.narrateAction(state, scenario, intent, resolution, options),
  };
  const session = new GameSession({
    storage: memoryStorage(), saveKey: 'save', initialWorldId: 'cultivation', resolveScenario: () => cultivationScenario,
    createDriver: () => failing,
  });
  await session.start('api', false);
  const before = session.getState()!;
  const result = await session.submitAction('寻找线索');
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /API 不可用/);
  assert.equal(session.getState()?.year, before.year);
  assert.equal(session.getState()?.timeline.length, before.timeline.length);
  assert.match(session.getSnapshot().warning, /API 不可用/);
  session.dispose();
});
