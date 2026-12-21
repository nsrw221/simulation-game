import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { resolveModularEvent } from './core/event-composition.js';
import { isEventEligible, LocalDriver } from './core/local-driver.js';
import { compileWorldModule } from './core/world-module.js';
import { urbanWorld } from './scenarios/urban.js';
import type {
  Choice, ChoiceEffect, Scenario, ScenarioEvent, WorldState,
} from './core/types.js';

const baseScenario = compileWorldModule(structuredClone(urbanWorld));

function option(id: string, effect: ChoiceEffect = {}): Choice {
  return { id, label: `行动-${id}`, outcomeText: `结果-${id}。`, effect };
}

function makeEvent(overrides: Partial<ScenarioEvent> = {}): ScenarioEvent {
  return {
    id: 'capacity-event',
    title: '容量贯通测试',
    narration: '底稿。',
    weight: 1,
    choices: [option('stay'), option('leave')],
    ...overrides,
  };
}

function makeState(): WorldState {
  const state = createGame(baseScenario, 'local', 1);
  state.characters.player.stats.health = 150;
  return state;
}

function withCapacity(events: ScenarioEvent[]): Scenario {
  return {
    ...baseScenario,
    eventPool: events,
    statCapacity: (_state, _character, key) => (key === 'health' ? 150 : 100),
  };
}

function withoutCapacity(events: ScenarioEvent[]): Scenario {
  return { ...baseScenario, eventPool: events };
}

test('[tzemxa] LocalDriver passes scenario capacity into event conditions in manual and auto turns', async () => {
  const event = makeEvent({
    condition: { op: 'statGte', stat: 'health', value: 150 },
    narration: '只有自定义容量世界能看到的高阈值事件。',
  });
  const state = makeState();
  const hooked = withCapacity([event]);
  const plain = withoutCapacity([event]);

  assert.equal(resolveModularEvent(event, state), null, '两参数旧调用仍按默认 100');
  assert.equal(resolveModularEvent(event, state, hooked)?.id, event.id);
  assert.equal(isEventEligible(state, hooked, event), true);
  assert.equal(isEventEligible(state, plain, event), false);

  const driver = new LocalDriver();
  const manual = await driver.presentTurn(state, hooked);
  assert.equal(manual.presentation.eventId, event.id);
  const auto = await driver.presentAutoTurn(state, hooked);
  assert.equal(auto.result.eventId, event.id);

  const oldManual = await driver.presentTurn(state, plain);
  assert.equal(oldManual.presentation.eventId, 'quiet-interlude');
  const oldAuto = await driver.presentAutoTurn(state, plain);
  assert.equal(oldAuto.result.eventId, 'quiet-interlude');
});

test('[tzemxa] capacity scenario reaches slot and participant conditions', () => {
  const state = makeState();
  const npcName = state.characters['npc-mentor']?.name;
  assert.ok(npcName);
  const participantCondition = {
    op: 'all' as const,
    nodes: [
      { op: 'npcPresent' as const, npcId: 'npc-mentor' },
      { op: 'statGte' as const, stat: 'health' as const, value: 150 },
    ],
  };
  const event = makeEvent({
    slots: [{
      id: 'capacity-slot',
      priority: 10,
      exclusive: true,
      variants: [{
        id: 'capacity-variant',
        priority: 0,
        condition: participantCondition,
        bodyAppend: '【姓名】确认了这一条高容量条件。',
        extraChoices: [option('capacity-choice')],
      }],
    }],
  });
  const hooked = withCapacity([event]);

  const resolved = resolveModularEvent(event, state, hooked);
  assert.ok(resolved, '带场景时应解析高容量槽与参与者条件');
  assert.match(resolved.narration, new RegExp(npcName));
  assert.deepEqual(resolved.choices.map((choice) => choice.id), ['stay', 'leave', 'capacity-choice']);
  assert.equal(resolveModularEvent(event, state), null, '旧两参数调用不应解析该槽');

  const eventLevel = makeEvent({
    condition: participantCondition,
    narration: '【姓名】也满足了事件级高容量条件。',
  });
  const eventLevelResolved = resolveModularEvent(eventLevel, state, withCapacity([eventLevel]));
  assert.ok(eventLevelResolved);
  assert.match(eventLevelResolved.narration, new RegExp(npcName));
  assert.equal(resolveModularEvent(eventLevel, state), null);
});

test('[tzemxa] two-argument old calls keep the default 100 threshold behavior', () => {
  const state = makeState();
  const atDefaultLimit = makeEvent({
    condition: { op: 'statGte', stat: 'health', value: 100 },
  });
  const aboveDefaultLimit = makeEvent({
    condition: { op: 'statGte', stat: 'health', value: 150 },
  });

  assert.equal(resolveModularEvent(atDefaultLimit, state)?.id, atDefaultLimit.id);
  assert.equal(resolveModularEvent(aboveDefaultLimit, state), null);

  const plain = withoutCapacity([atDefaultLimit]);
  assert.equal(isEventEligible(state, plain, atDefaultLimit), true);
});
