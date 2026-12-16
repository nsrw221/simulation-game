import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import { adjudicateAction, parseLocalAction } from './core/free-action.js';
import { attributeLabel } from './core/attributes.js';
import { applyLoadoutToState, emptyMeta, type MetaProgress } from './core/meta.js';
import { makeTalentInstance } from './core/talents.js';
import { makeEquipmentInstance } from './core/equipment.js';
import type { Choice, Scenario } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';

function actualChoice(scenario: Scenario, eventId: string, choiceId: string): Choice {
  const event = scenario.eventPool.find((item) => item.id === eventId);
  assert.ok(event, `missing event ${eventId}`);
  const choice = event.choices.find((item) => item.id === choiceId);
  assert.ok(choice, `missing choice ${eventId}:${choiceId}`);
  return { ...choice, eventId };
}

test('[LEGACY] built-in worlds expose their current four-stat initial values and labels', () => {
  const expected = [
    {
      id: 'cultivation',
      stats: { health: 80, spirit: 30, comprehension: 50, mindset: 50 },
      labels: ['气血', '灵力', '悟性', '心性'],
    },
    {
      id: 'urban-life',
      stats: { health: 70, spirit: 35, comprehension: 45, mindset: 55 },
      labels: ['精力', '人脉', '专业能力', '心态'],
    },
    {
      id: 'fantasy-adventure',
      stats: { health: 75, spirit: 45, comprehension: 40, mindset: 50 },
      labels: ['生命', '战技', '洞察', '意志'],
    },
  ];

  for (const item of expected) {
    const scenario = getBuiltinScenario(item.id);
    assert.ok(scenario, `missing builtin ${item.id}`);
    const state = createGame(scenario, 'local', 1);
    assert.deepEqual(state.characters.player.stats, item.stats, `${item.id} initial stats`);
    const keys = ['health', 'spirit', 'comprehension', 'mindset'] as const;
    assert.deepEqual(
      keys.map((key) => attributeLabel(scenario, key)),
      item.labels,
      `${item.id} labels`,
    );
  }
});

test('[CONTRACT] applyChoice clamps each attribute to its inclusive 0-100 bounds', () => {
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const state = createGame(scenario, 'local', 1);
  const choice = {
    id: 'clamp-check',
    label: '极限测试',
    outcomeText: '所有数值都遇到边界。',
    effect: { stats: { health: 100, spirit: -100, comprehension: 100, mindset: -100 } },
  };

  const next = applyChoice(state, choice, state.rngState, scenario);
  assert.deepEqual(next.characters.player.stats, {
    health: 100,
    spirit: 0,
    comprehension: 100,
    mindset: 0,
  });
});

test('[LEGACY] built-in urban event effects change all four current stat slots', () => {
  const scenario = getBuiltinScenario('urban-life');
  assert.ok(scenario);
  let state = createGame(scenario, 'local', 1);

  const overtime = actualChoice(scenario, 'urban-overtime', 'stay');
  state = applyChoice(state, overtime, state.rngState, scenario);
  assert.deepEqual(state.characters.player.stats, {
    health: 66, spirit: 35, comprehension: 50, mindset: 54,
  });

  const dinner = actualChoice(scenario, 'urban-dinner', 'join');
  state = applyChoice(state, dinner, state.rngState, scenario);
  assert.deepEqual(state.characters.player.stats, {
    health: 64, spirit: 40, comprehension: 50, mindset: 54,
  });
});

test('[LEGACY] fixed-seed free action uses the current comprehension rule and deterministic roll', () => {
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const state = createGame(scenario, 'local', 42);
  const intent = parseLocalAction('寻找山中的线索');
  const { resolution, nextRngState } = adjudicateAction(state, scenario, intent);

  assert.equal(resolution.intent.actionType, 'explore');
  assert.equal(resolution.check.stat, 'comprehension');
  assert.equal(resolution.check.chance, 0.55);
  assert.equal(resolution.check.roll, 0.6011037519201636);
  assert.equal(resolution.check.outcome, 'partial');
  assert.deepEqual(resolution.effect.stats, { comprehension: 1, health: -2 });
  assert.equal(nextRngState, 1831565855);
});

test('[LEGACY] talent carry applies the sword-bone fixed-stat bonus to a new state', () => {
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const state = createGame(scenario, 'local', 1);
  const meta: MetaProgress = {
    ...emptyMeta(),
    talents: [makeTalentInstance('sword-bone', 1, 't1')],
    loadout: { talentUids: ['t1'] },
  };

  const next = applyLoadoutToState(state, meta);
  assert.deepEqual(next.characters.player.stats, {
    health: 82, spirit: 30, comprehension: 54, mindset: 50,
  });
  assert.deepEqual(state.characters.player.stats, {
    health: 80, spirit: 30, comprehension: 50, mindset: 50,
  });
});

test('[LEGACY] equipment carry applies the azure-sword fixed-stat bonus to a new state', () => {
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const state = createGame(scenario, 'local', 1);
  const meta: MetaProgress = {
    ...emptyMeta(),
    equipment: [makeEquipmentInstance('azure-sword', 'e1')],
    loadout: { talentUids: [], equipmentUid: 'e1' },
  };

  const next = applyLoadoutToState(state, meta);
  assert.deepEqual(next.characters.player.stats, {
    health: 80, spirit: 35, comprehension: 53, mindset: 50,
  });
  assert.equal(next.characters.player.lifespan, 80);
});

test('[LEGACY] talent then equipment order is observable and combined bonuses clamp at 100', () => {
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const state = createGame(scenario, 'local', 1);
  const meta: MetaProgress = {
    ...emptyMeta(),
    talents: [
      makeTalentInstance('body-iron', 1, 't1'),
      makeTalentInstance('body-dao', 1, 't2'),
      makeTalentInstance('sword-bone', 1, 't3'),
    ],
    equipment: [makeEquipmentInstance('immortal-peach', 'e1')],
    loadout: { talentUids: ['t1', 't2', 't3'], equipmentUid: 'e1' },
  };

  const next = applyLoadoutToState(state, meta);
  const player = next.characters.player;
  assert.deepEqual(player.stats, {
    health: 100, spirit: 40, comprehension: 54, mindset: 50,
  });
  assert.equal(player.lifespan, 90);
  assert.deepEqual(player.memory.slice(-4), [
    '携带天赋：铁骨铜筋（★1）',
    '携带天赋：不坏道体（★1）',
    '携带天赋：剑骨天成（★1）',
    '携带装备：蟠桃核',
  ]);
});
