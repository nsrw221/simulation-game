import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { evaluateCondition } from './core/event-condition.js';
import { GROWTH_RULES_VERSION } from './core/growth-rules.js';
import { statCapacity } from './core/stat-capacity.js';
import { validateWorldCardV2 } from './core/world-schema.js';
import { compileWorldModule, importWorldJson } from './core/world-module.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanWorld } from './scenarios/urban.js';
import type {
  EventPredicate, Scenario, WorldCardParseOptions, WorldModule, WorldState,
} from './core/types.js';

const INTERNAL: WorldCardParseOptions = { allowInternalEventSchema: true };

function growthState(): WorldState {
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  return createGame(scenario, 'local', 1, { growthRules: GROWTH_RULES_VERSION });
}

function ordinaryCardState(): WorldState {
  return createGame(compileWorldModule(urbanWorld), 'local', 1);
}

function cardWithStatThreshold(value: number): WorldModule {
  const card = structuredClone(urbanWorld);
  const event = card.eventPool[0];
  assert.ok(event);
  event.condition = { op: 'statGte', stat: 'health', value };
  return card;
}

test('[B1] world-card schema stays at 0–100 while runtime growth thresholds resolve from capacity', () => {
  const boundary = cardWithStatThreshold(100);
  assert.deepEqual(validateWorldCardV2(boundary, INTERNAL), []);
  assert.doesNotThrow(() => importWorldJson(boundary, INTERNAL));

  const invalid = cardWithStatThreshold(101);
  const errors = validateWorldCardV2(invalid, INTERNAL);
  assert.ok(errors.some((error) => error.includes('eventPool[0].condition.value 必须是 0–100 的数字')));
  assert.throws(
    () => importWorldJson(invalid, INTERNAL),
    /eventPool\[0\]\.condition\.value 必须是 0–100/,
  );
});

test('[B1] ordinary card runtime still rejects stat thresholds above 100', () => {
  const state = ordinaryCardState();
  assert.equal(state.worldSnapshot?.source, 'card');
  const player = state.characters.player;
  assert.ok(player);
  player.stats.health = 100;

  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'health', value: 100 }, state),
    { status: 'matched' },
  );
  const invalid = evaluateCondition({ op: 'statGte', stat: 'health', value: 101 }, state);
  assert.equal(invalid.status, 'invalid');
  if (invalid.status === 'invalid') assert.equal(invalid.path, 'condition.value');
});

test('[B1] v4 growth conditions accept and evaluate high-realm thresholds up to world capacity', () => {
  const state = growthState();
  assert.equal(state.growthRules, GROWTH_RULES_VERSION);
  const player = state.characters.player;
  assert.ok(player);
  player.realmIndex = 5;
  player.stats.health = 180;
  assert.equal(statCapacity(state, player, 'health'), 200);

  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'health', value: 150 }, state),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'health', value: 180 }, state),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'health', value: 200 }, state),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'statLte', stat: 'health', value: 200 }, state),
    { status: 'matched' },
  );

  const invalidGte = evaluateCondition({ op: 'statGte', stat: 'health', value: 201 }, state);
  assert.equal(invalidGte.status, 'invalid');
  if (invalidGte.status === 'invalid') {
    assert.equal(invalidGte.path, 'condition.value');
    assert.ok(invalidGte.error.includes('0–200'));
  }
  const invalidLte = evaluateCondition({ op: 'statLte', stat: 'health', value: 201 }, state);
  assert.equal(invalidLte.status, 'invalid');
});

test('[B1] low realms do not invalidate legal future thresholds inside any', () => {
  const state = growthState();
  const player = state.characters.player;
  assert.ok(player);
  assert.equal(player.realmIndex, 0);
  assert.equal(statCapacity(state, player, 'health'), 100);
  state.flags = ['initial-flag'];

  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'health', value: 150 }, state),
    { status: 'unmatched' },
  );
  const predicate: EventPredicate = {
    op: 'any',
    nodes: [
      { op: 'statGte', stat: 'health', value: 150 },
      { op: 'hasFlag', flag: 'initial-flag' },
    ],
  };
  assert.deepEqual(evaluateCondition(predicate, state), { status: 'matched' });

  const invalidFuture = evaluateCondition({
    op: 'any',
    nodes: [
      { op: 'statGte', stat: 'health', value: 201 },
      { op: 'hasFlag', flag: 'initial-flag' },
    ],
  }, state);
  assert.equal(invalidFuture.status, 'invalid');
});

test('[B1] legacy worlds without the v4 growth marker remain capped at 100', () => {
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const state = createGame(scenario, 'local', 1);
  assert.equal(state.growthRules, undefined);
  const player = state.characters.player;
  assert.ok(player);
  player.realmIndex = 5;
  player.stats.health = 150;

  const result = evaluateCondition({ op: 'statGte', stat: 'health', value: 150 }, state);
  assert.equal(result.status, 'invalid');
  if (result.status === 'invalid') assert.ok(result.error.includes('0–100'));
});

test('[tj44mn] optional scenario without a statCapacity hook keeps the default threshold at 100', () => {
  const scenario = compileWorldModule(urbanWorld);
  const state = createGame(scenario, 'local', 1);
  const player = state.characters.player;
  assert.ok(player);
  player.stats.health = 100;

  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'health', value: 100 }, state, scenario),
    { status: 'matched' },
  );
  const invalid = evaluateCondition({ op: 'statLte', stat: 'health', value: 101 }, state, scenario);
  assert.equal(invalid.status, 'invalid');
  if (invalid.status === 'invalid') assert.ok(invalid.error.includes('0–100'));
});

test('[tj44mn] optional scenario keeps v4 cultivation capacity at 200', () => {
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const state = growthState();
  const player = state.characters.player;
  assert.ok(player);
  player.realmIndex = 5;
  player.stats.health = 180;
  assert.equal(statCapacity(state, player, 'health'), 200);

  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'health', value: 200 }, state, scenario),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'statLte', stat: 'health', value: 200 }, state, scenario),
    { status: 'matched' },
  );
  const invalid = evaluateCondition({ op: 'statGte', stat: 'health', value: 201 }, state, scenario);
  assert.equal(invalid.status, 'invalid');
  if (invalid.status === 'invalid') assert.ok(invalid.error.includes('0–200'));
});

test('[tj44mn] custom Scenario.statCapacity 150 is applied to statGte/statLte thresholds', () => {
  const base = compileWorldModule(urbanWorld);
  const scenario: Scenario = {
    ...base,
    statCapacity: (_state, _character, key) => (key === 'health' ? 150 : 100),
  };
  const state = createGame(base, 'local', 1);
  const player = state.characters.player;
  assert.ok(player);
  player.stats.health = 150;
  assert.equal(statCapacity(state, player, 'health', scenario), 150);

  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'health', value: 150 }, state, scenario),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'statLte', stat: 'health', value: 150 }, state, scenario),
    { status: 'matched' },
  );
  for (const op of ['statGte', 'statLte'] as const) {
    const invalid = evaluateCondition({ op, stat: 'health', value: 151 }, state, scenario);
    assert.equal(invalid.status, 'invalid', `${op} 151`);
    if (invalid.status === 'invalid') assert.ok(invalid.error.includes('0–150'));
  }

  // 不传 scenario 时仍是旧 100 上限；其他属性也不因 health 钩子被放宽。
  const withoutHook = evaluateCondition({ op: 'statGte', stat: 'health', value: 150 }, state);
  assert.equal(withoutHook.status, 'invalid');
  const otherStat = evaluateCondition({ op: 'statGte', stat: 'comprehension', value: 150 }, state, scenario);
  assert.equal(otherStat.status, 'invalid');
});
