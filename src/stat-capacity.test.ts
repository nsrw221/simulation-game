import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseTurnPayload } from './core/api-driver.js';
import { applyChoice, applyFreeActionResult, createGame } from './core/engine.js';
import { makeEquipmentInstance } from './core/equipment.js';
import { adjudicateAction, localActionNarration, parseLocalAction } from './core/free-action.js';
import { applyLoadoutToState, emptyMeta } from './core/meta.js';
import { DEFAULT_STAT_CAPACITY, clampGrowthStat, statCapacity } from './core/stat-capacity.js';
import { makeTalentInstance } from './core/talents.js';
import type { Choice, HiddenBranch, Scenario, StatKey, WorldState } from './core/types.js';
import { applyHiddenBranch } from './core/world-rules.js';
import { evolveYear, makeCompanion } from './scenarios/cultivation.js';
import { getBuiltinScenario } from './scenarios/registry.js';

const STAT_KEYS: readonly StatKey[] = ['health', 'spirit', 'comprehension', 'mindset'];

function cultivationState(seed = 1): WorldState {
  const scenario = getBuiltinScenario('cultivation')!;
  return createGame(scenario, 'local', seed);
}

function singleNpcState(
  realmIndex: number,
  stats: WorldState['characters'][string]['stats'],
  seed = 6,
): WorldState {
  const state = cultivationState(seed);
  const npc = makeCompanion({
    id: 'npc_test',
    name: '测试同道',
    age: 20,
    goal: '成为青云宗内门弟子',
    traits: ['勤恳'],
    realmIndex,
    affinity: 50,
  });
  npc.stats = { ...stats };
  npc.lifespan = 130;
  state.characters = { player: state.characters.player, npc_test: npc };
  return state;
}

test('[CONTRACT] unified capacity entry keeps 100 for all built-in worlds, realms and growth stats', () => {
  assert.equal(DEFAULT_STAT_CAPACITY, 100);
  for (const id of ['cultivation', 'urban-life', 'fantasy-adventure']) {
    const scenario = getBuiltinScenario(id)!;
    assert.equal(scenario.statCapacity, undefined);
    const state = createGame(scenario, 'local', 1);
    for (let realm = 0; realm < scenario.realms.length; realm++) {
      state.characters.player.realmIndex = realm;
      for (const key of STAT_KEYS) {
        assert.equal(
          statCapacity(state, state.characters.player, key),
          100,
          `${id}/${realm}/${key}`,
        );
        assert.equal(
          statCapacity({ scenarioId: id }, state.characters.player, key),
          100,
          `${id}/${realm}/${key} minimal state`,
        );
        assert.equal(clampGrowthStat(state, state.characters.player, key, 137), 100);
        assert.equal(clampGrowthStat({ scenarioId: id }, state.characters.player, key, 137), 100);
        assert.equal(clampGrowthStat(state, state.characters.player, key, -7), 0);
      }
    }
  }
  const player = cultivationState().characters.player;
  assert.equal(clampGrowthStat({ scenarioId: 'cultivation' }, player, 'health', 99.6), 100);
  assert.equal(clampGrowthStat({ scenarioId: 'cultivation' }, player, 'health', Number.NaN), 0);
  assert.equal(clampGrowthStat({ scenarioId: 'cultivation' }, player, 'health', Infinity), 0);
});

test('[CONTRACT] optional scene capacity rule receives world and character context', () => {
  const base = getBuiltinScenario('cultivation')!;
  const seen: Array<{ scenarioId: string; characterId: string; key: StatKey; realm: number }> = [];
  const scenario: Scenario = {
    ...base,
    statCapacity(state, character, key) {
      seen.push({
        scenarioId: state.scenarioId,
        characterId: character.id,
        key,
        realm: character.realmIndex,
      });
      if (key === 'comprehension') return character.realmIndex >= 3 ? 160 : 120;
      return 100;
    },
  };
  const state = createGame(base, 'local', 1);
  state.characters.player.realmIndex = 3;
  state.characters.player.stats.comprehension = 115;
  const choice: Choice = {
    id: 'capacity-rule',
    label: '规则测试',
    outcomeText: '规则测试。',
    effect: { stats: { comprehension: 20 } },
  };
  const next = applyChoice(state, choice, state.rngState, scenario);
  assert.equal(next.characters.player.stats.comprehension, 135);
  assert.deepEqual(seen[0], {
    scenarioId: 'cultivation', characterId: 'player', key: 'comprehension', realm: 3,
  });
  assert.equal(statCapacity({ scenarioId: 'cultivation' }, state.characters.player, 'comprehension', scenario), 160);

  const defaultNext = applyChoice(state, choice, state.rngState, base);
  assert.equal(defaultNext.characters.player.stats.comprehension, 100);
});

test('[CONTRACT] core settlement caps growth stats while affinity remains a bounded indicator', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 1);
  state.characters.player.stats = {
    health: 95, spirit: 99, comprehension: 99, mindset: 99,
  };
  state.characters.npc_su.affinity = 95;
  const choice: Choice = {
    id: 'capacity-boundary',
    label: '边界测试',
    outcomeText: '边界测试结算。',
    effect: {
      stats: { health: 20, spirit: 20, comprehension: 20, mindset: 20 },
      npcEffects: [{ npcId: 'npc_su', affinity: 20 }],
    },
  };
  const next = applyChoice(state, choice, state.rngState, scenario);
  assert.deepEqual(next.characters.player.stats, {
    health: 100, spirit: 100, comprehension: 100, mindset: 100,
  });
  assert.equal(next.characters.npc_su.affinity, 100);
});

test('[CONTRACT] hidden-branch growth rewards also clamp through the capacity entry', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 1);
  state.characters.player.stats.comprehension = 90;
  const branch: HiddenBranch = {
    id: 'capacity-hidden',
    title: '容量测试',
    narration: '容量测试。',
    requirement: {},
    reward: { stats: { comprehension: 25 } },
  };
  applyHiddenBranch(state, branch, scenario);
  assert.equal(state.characters.player.stats.comprehension, 100);
  assert.equal(state.flags.includes('secret:capacity-hidden'), true);
});

test('[CONTRACT] equipment and talent loadout still clamps combined growth gains at 100', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 1);
  state.characters.player.stats.health = 95;
  const meta = {
    ...emptyMeta(),
    talents: [
      makeTalentInstance('body-iron', 1, 't1'),
      makeTalentInstance('sword-bone', 1, 't2'),
    ],
    equipment: [makeEquipmentInstance('immortal-peach', 'e1')],
    loadout: { talentUids: ['t1', 't2'], equipmentUid: 'e1' },
  };
  const next = applyLoadoutToState(state, meta);
  assert.equal(next.characters.player.stats.health, 100);
  assert.equal(next.characters.player.stats.comprehension, 54);
  assert.equal(next.characters.player.stats.spirit, 38);
});

test('[CONTRACT] loadout accepts an optional scene capacity rule without changing default calls', () => {
  const base = getBuiltinScenario('cultivation')!;
  const state = createGame(base, 'local', 1);
  state.characters.player.stats.health = 95;
  const meta = {
    ...emptyMeta(),
    talents: [makeTalentInstance('body-iron', 1, 't1')],
    loadout: { talentUids: ['t1'] },
  };
  const defaultNext = applyLoadoutToState(state, meta);
  assert.equal(defaultNext.characters.player.stats.health, 100);
  const scenario: Scenario = {
    ...base,
    statCapacity: (_state, _character, key) => (key === 'health' ? 150 : 100),
  };
  const hookedNext = applyLoadoutToState(state, meta, scenario);
  assert.equal(hookedNext.characters.player.stats.health, 103);
});

test('[CONTRACT] NPC yearly settlement clamps growth gains and breakthrough healing at 100', () => {
  const growing = singleNpcState(5, {
    health: 95, spirit: 95, comprehension: 95, mindset: 95,
  });
  evolveYear(growing);
  assert.deepEqual(growing.characters.npc_test.stats, {
    health: 95, spirit: 100, comprehension: 95, mindset: 95,
  });

  const breaking = singleNpcState(4, {
    health: 95, spirit: 40, comprehension: 50, mindset: 50,
  });
  evolveYear(breaking);
  assert.equal(breaking.characters.npc_test.realmIndex, 5);
  assert.equal(breaking.characters.npc_test.stats.health, 100);
  assert.equal(breaking.characters.npc_test.stats.spirit, 10);

  const grieving = cultivationState(1);
  grieving.characters.player.stats.mindset = 2;
  const elder = grieving.characters.npc_su;
  elder.age = elder.lifespan - 1;
  evolveYear(grieving);
  assert.equal(grieving.characters.player.stats.mindset, 0);
  assert.equal(elder.stats.health, 0);
});

test('[CONTRACT] engine forwards the active scene to yearly NPC settlement capacity', () => {
  const base = getBuiltinScenario('cultivation')!;
  const state = singleNpcState(5, {
    health: 95, spirit: 95, comprehension: 95, mindset: 95,
  });
  state.timeUnit = 'year';
  const scenario: Scenario = {
    ...base,
    statCapacity: (_state, _character, key) => (key === 'spirit' ? 150 : 100),
  };
  const next = applyChoice(state, {
    id: 'year-roll',
    label: '结束本年',
    outcomeText: '一年过去。',
    effect: {},
  }, state.rngState, scenario);
  assert.equal(next.year, 2);
  assert.equal(next.characters.npc_test.stats.spirit, 107);
});

test('[CONTRACT] free-action judgment stays bounded and settles growth stats through capacity', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 1);
  state.characters.player.stats.comprehension = 99;
  state.characters.player.stats.spirit = 99;
  const intent = parseLocalAction('寻找山中的线索');
  const { resolution, nextRngState } = adjudicateAction(state, scenario, intent);
  assert.equal(resolution.check.outcome, 'success');
  assert.equal(resolution.check.chance, 0.746);
  assert.ok(resolution.check.chance >= 0.05 && resolution.check.chance <= 0.95);
  assert.ok(resolution.check.roll >= 0 && resolution.check.roll < 1);

  const narration = localActionNarration(intent, resolution);
  const next = applyFreeActionResult(state, {
    title: narration.title,
    narration: narration.narration,
    outcome: resolution.summary,
    effect: resolution.effect,
    action: {
      text: intent.text, intent, check: resolution.check, source: 'local',
    },
  }, nextRngState, scenario);
  assert.equal(next.characters.player.stats.comprehension, 100);
  assert.equal(next.characters.player.stats.spirit, 100);
  assert.equal(next.characters.player.stats.health, 78);

  const extreme = structuredClone(state);
  extreme.characters.player.stats.comprehension = 1000;
  const capped = adjudicateAction(extreme, scenario, intent);
  assert.equal(capped.resolution.check.chance, 0.95);
});

test('[CONTRACT] API single-increment guard remains ±20 and settlement still respects capacity', () => {
  const parsed = parseTurnPayload(JSON.stringify({
    title: 'API 边界测试',
    narration: 'API 单次增量测试。',
    choices: [
      {
        label: '尝试',
        outcomeText: '结果。',
        effect: { stats: { comprehension: 80, health: -80 } },
      },
      { label: '放弃', outcomeText: '作罢。', effect: {} },
    ],
  }));
  assert.equal(parsed.choices[0].effect.stats?.comprehension, 20);
  assert.equal(parsed.choices[0].effect.stats?.health, -20);

  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 1);
  state.characters.player.stats.comprehension = 95;
  const next = applyChoice(state, parsed.choices[0], state.rngState, scenario);
  assert.equal(next.characters.player.stats.comprehension, 100);
  assert.equal(next.characters.player.stats.health, 60);
});
