import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import { applyChoice, createGame } from './core/engine.js';
import { isEventEligible, LocalDriver } from './core/local-driver.js';
import { InternalEventMemoryStorage, loadGameResult, saveGame } from './core/save.js';
import { compileWorldModule } from './core/world-module.js';
import { urbanWorld } from './scenarios/urban.js';

function fixture(cooldownTurns = 0) {
  const card = structuredClone(urbanWorld);
  const event = card.eventPool.find(item => item.id === 'urban-overtime')!;
  event.cooldownTurns = cooldownTurns;
  event.condition = { op: 'turnGte', value: 0 };
  event.exitChoiceId = 'leave';
  event.slots = [{
    id: 'review', priority: 0, exclusive: true,
    variants: [{
      id: 'mentor', priority: 1, condition: { op: 'npcPresent', npcId: 'npc-mentor' },
      bodyAppend: '【姓名】递来一个标满红圈的样稿。',
      hideChoiceIds: ['stay'],
      extraChoices: [{
        id: 'revise', label: '逐项校对', outcomeText: '你核完了主管的批注。',
        effect: { stats: { health: -2 }, setFlags: ['reviewed-draft'] },
      }],
    }],
  }];
  const scenario = compileWorldModule(card, { allowInternalEventSchema: true });
  scenario.canPresentEvent = (_, id) => id === event.id;
  const state = createGame(scenario, 'local', 3);
  return { scenario, state, event: scenario.eventPool.find(item => item.id === event.id)! };
}

test('modular local and API turns freeze the same actions, including auto decisions', async () => {
  const { state, scenario, event } = fixture();
  const before = structuredClone(state);
  const local = new LocalDriver();
  let requests = 0;
  const api = new ApiDriver({
    baseUrl: 'https://test.invalid', apiKey: 'test', model: 'test',
    fetchImpl: async () => { requests++; throw new Error('unexpected request'); },
  });
  const turn = await local.presentTurn(state, scenario);
  assert.deepEqual(state, before);
  assert.deepEqual(await api.presentTurn(state, scenario), turn);
  assert.deepEqual(await api.presentAutoTurn(state, scenario), await local.presentAutoTurn(state, scenario));
  assert.match(turn.presentation.narration, /周主管递来一个标满红圈的样稿/);
  assert.deepEqual(turn.presentation.choices.map(c => c.id), ['leave', 'ask', 'revise']);
  const storage = new InternalEventMemoryStorage();
  const pending = { ...state, pending: turn.presentation, rngState: turn.nextRngState };
  assert.ok(saveGame(storage, 's', pending).ok);
  const restored = loadGameResult(storage, 's').value!;
  event.slots = undefined;
  event.condition = { op: 'turnGte', value: 99 };
  assert.deepEqual(await api.presentTurn(restored, scenario), turn);
  assert.deepEqual(await local.presentTurn(restored, scenario), turn);
  assert.equal(requests, 0);
  assert.throws(() => applyChoice(restored, event.choices[0], restored.rngState, scenario), /不属于/);
  const next = applyChoice(restored, { ...turn.presentation.choices[2], effect: {} }, restored.rngState, scenario);
  assert.ok(next.flags.includes('reviewed-draft'));
  assert.equal(next.timeline.at(-1)?.narration, turn.presentation.narration);
  assert.equal(next.turn, 1);
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(api.presentTurn(state, scenario, { signal: ctrl.signal }), /取消/);
});

test('unmatched modules leave the pool before selection and do not leak raw choices', async () => {
  const { state, scenario, event } = fixture();
  event.condition = { op: 'turnGte', value: 1 };
  assert.equal(isEventEligible(state, scenario, event), false);
  const { presentation } = await new LocalDriver().presentTurn(state, scenario);
  assert.equal(presentation.eventId, 'quiet-interlude');
});

test('cooldown counts committed turns across reloads, independently of soft repetition and once', async () => {
  const { state, scenario, event } = fixture(1);
  const driver = new LocalDriver();
  const first = await driver.presentTurn(state, scenario);
  const pending = { ...state, pending: first.presentation, rngState: first.nextRngState };
  assert.ok(isEventEligible(pending, scenario, event));
  const settled = applyChoice(pending, first.presentation.choices[0], pending.rngState, scenario);
  const storage = new InternalEventMemoryStorage();
  assert.ok(saveGame(storage, 's', settled).ok);
  const restored = loadGameResult(storage, 's').value!;
  assert.equal(isEventEligible(restored, scenario, event), false);
  const pause = await driver.presentTurn(restored, scenario);
  assert.equal(pause.presentation.eventId, 'quiet-interlude');
  const later = applyChoice({ ...restored, pending: pause.presentation }, pause.presentation.choices[0], pause.nextRngState, scenario);
  assert.ok(isEventEligible(later, scenario, event));
  assert.equal(isEventEligible(later, scenario, { ...event, once: true }), false);
  assert.equal(isEventEligible(restored, scenario, { ...event, cooldownTurns: 0 }), true);
  const other = later.timeline[1];
  const tail = Array(2000).fill(other);
  const long = { ...later, turn: 2100, timeline: tail };
  event.cooldownTurns = 100;
  tail[1899] = later.timeline[0];
  assert.ok(isEventEligible(long, scenario, event));
  tail[1900] = later.timeline[0];
  assert.equal(isEventEligible(long, scenario, event), false);
  assert.equal(isEventEligible({ ...long, timeline: [other] }, scenario, event), false);
});
