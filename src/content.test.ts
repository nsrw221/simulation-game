import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adjudicateAction, localActionNarration, parseLocalAction } from './core/free-action.js';
import { createGame } from './core/engine.js';
import { cultivationScenario } from './scenarios/cultivation.js';

test('built-in event pool has enough variety and immersive descriptions', () => {
  const events = cultivationScenario.eventPool;
  assert.ok(events.length >= 12, `event count ${events.length}`);
  assert.equal(new Set(events.map((event) => event.id)).size, events.length);
  for (const event of events) {
    assert.ok(event.narration.length >= 50, `${event.id} narration too short`);
    assert.ok(event.choices.length >= 2, `${event.id} needs choices`);
    for (const choice of event.choices) {
      assert.ok(choice.label.length >= 4, `${event.id}/${choice.id} label too short`);
      assert.ok(choice.outcomeText.length >= 30, `${event.id}/${choice.id} outcome too short`);
    }
  }
});

test('local free action narration provides concrete multi-sentence prose', () => {
  const state = createGame(cultivationScenario, 'local', 42);
  const texts: string[] = [];
  for (const input of ['寻找山中的线索', '找一间静室打坐修炼', '去拜访莫老樵', '休息一晚']) {
    const intent = parseLocalAction(input);
    const { resolution } = adjudicateAction(state, cultivationScenario, intent);
    const narration = localActionNarration(intent, resolution);
    texts.push(narration.narration);
    assert.ok(narration.narration.length >= 35, `${input} narration is too short`);
  }
  assert.ok(new Set(texts).size >= 3);
});
