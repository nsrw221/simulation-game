import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { makeEquipmentInstance } from './core/equipment.js';
import { LocalDriver } from './core/local-driver.js';
import {
  applyLoadoutToState,
  setLoadoutEquipment,
  type MetaProgress,
} from './core/meta.js';
import { loadGameResult, saveGame } from './core/save.js';
import { GameSession } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import {
  SYNTHESIS_RATES,
  getTalentDef,
  makeTalentInstance,
  synthesizeTalents,
} from './core/talents.js';
import type { Scenario, ScenarioEvent } from './core/types.js';
import { checkRequirement } from './core/world-rules.js';
import { cultivationScenario } from './scenarios/cultivation.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

const LEGACY_NO_PERSONALITY_SAVE_JSON = `{
  "version": 1,
  "scenarioId": "cultivation",
  "mode": "local",
  "seed": 42,
  "rngState": 42,
  "year": 2,
  "turn": 3,
  "playerId": "player",
  "characters": {
    "player": {
      "id": "player",
      "name": "旧档修士",
      "age": 17,
      "lifespan": 80,
      "realmIndex": 1,
      "stats": { "health": 65, "spirit": 40, "comprehension": 52, "mindset": 55 },
      "traits": ["旧档特质", "谨慎"],
      "goal": "找回失落的旧卷",
      "memory": ["旧档记忆", "师父的嘱托"]
    }
  },
  "flags": [],
  "log": [],
  "timeline": [],
  "status": "playing"
}`;

const LEGACY_TRAITS = ['旧档特质', '谨慎'];
const LEGACY_GOAL = '找回失落的旧卷';
const LEGACY_MEMORY = ['旧档记忆', '师父的嘱托'];

const TRAIT_EVENT: ScenarioEvent = {
  id: 'legacy-trait-event',
  title: '旧档特质机缘',
  narration: '只有带着旧档特质的修士才能看见这条山道。',
  weight: 1,
  requirement: { requiredTraits: ['旧档特质'] },
  choices: [
    {
      id: 'follow',
      label: '沿山道前行',
      outcomeText: '你沿着旧日山道向前走去。',
      effect: { stats: { comprehension: 1 }, addMemory: '旧档特质引路' },
    },
    { id: 'wait', label: '原地等候', outcomeText: '你在原地等了一会儿。', effect: {} },
  ],
};

const TRAIT_SCENARIO: Scenario = { ...cultivationScenario, eventPool: [TRAIT_EVENT] };

test('[P3.1-C] a legacy character without dynamic personality keeps traits, goal and memory through real save/load', () => {
  const storage = memoryStorage();
  storage.map.set('save', LEGACY_NO_PERSONALITY_SAVE_JSON);

  const legacy = loadGameResult(storage, 'save');
  assert.equal(legacy.status, 'ok');
  assert.equal(legacy.source, 'legacy');
  assert.ok(legacy.value);
  const player = legacy.value.characters.player;
  assert.deepEqual(player.traits, LEGACY_TRAITS);
  assert.equal(player.goal, LEGACY_GOAL);
  assert.deepEqual(player.memory, LEGACY_MEMORY);

  assert.equal(saveGame(storage, 'roundtrip', legacy.value).ok, true);
  const roundtrip = loadGameResult(storage, 'roundtrip');
  assert.equal(roundtrip.status, 'ok');
  assert.equal(roundtrip.source, 'primary');
  assert.ok(roundtrip.value);
  const restored = roundtrip.value.characters.player;
  assert.deepEqual(restored.traits, LEGACY_TRAITS);
  assert.equal(restored.goal, LEGACY_GOAL);
  assert.deepEqual(restored.memory, LEGACY_MEMORY);
});

test('[P3.1-C] fixed-seed requiredTraits event triggers for a legacy trait and cannot trigger without it', async () => {
  const traitStorage = memoryStorage();
  traitStorage.map.set('save', LEGACY_NO_PERSONALITY_SAVE_JSON);
  const loaded = loadGameResult(traitStorage, 'save');
  assert.ok(loaded.value);
  const state = loaded.value;
  assert.equal(state.seed, 42);
  assert.equal(state.rngState, 42);
  assert.deepEqual(checkRequirement(state, TRAIT_EVENT.requirement), { ok: true, reasons: [] });

  const driver = new LocalDriver();
  const triggered = await driver.presentTurn(state, TRAIT_SCENARIO);
  assert.equal(triggered.presentation.eventId, TRAIT_EVENT.id);
  assert.deepEqual(triggered.presentation.choices.map((choice) => choice.id), ['follow', 'wait']);

  const missingStorage = memoryStorage();
  const missingState = structuredClone(state);
  missingState.characters.player.traits = ['谨慎'];
  assert.equal(saveGame(missingStorage, 'save', missingState).ok, true);
  const missingLoaded = loadGameResult(missingStorage, 'save');
  assert.ok(missingLoaded.value);
  const missing = missingLoaded.value;
  assert.equal(missing.seed, state.seed);
  assert.equal(missing.rngState, state.rngState);
  assert.equal(checkRequirement(missing, TRAIT_EVENT.requirement).ok, false);

  const blocked = await driver.presentTurn(missing, TRAIT_SCENARIO);
  assert.equal(blocked.presentation.eventId, 'quiet-interlude');
  assert.notEqual(blocked.presentation.eventId, TRAIT_EVENT.id);
});

test('[P3.1-C] a legacy character can continue one turn and keep traits, goal and memory after session writes', async () => {
  const storage = memoryStorage();
  storage.map.set('save', LEGACY_NO_PERSONALITY_SAVE_JSON);
  const session = new GameSession({
    storage,
    saveKey: 'save',
    initialWorldId: 'cultivation',
    resolveScenario: () => TRAIT_SCENARIO,
    createDriver: () => new LocalDriver(),
  });
  try {
    const loaded = session.getState();
    assert.ok(loaded);
    assert.equal(loaded.turn, 3);
    assert.deepEqual(loaded.characters.player.traits, LEGACY_TRAITS);
    assert.equal(loaded.characters.player.goal, LEGACY_GOAL);
    assert.deepEqual(loaded.characters.player.memory, LEGACY_MEMORY);

    const resumed = await session.resume();
    assert.equal(resumed.ok, true);
    assert.equal(session.getState()?.pending?.eventId, TRAIT_EVENT.id);

    const chosen = await session.choose('follow');
    assert.equal(chosen.ok, true);
    const after = session.getState();
    assert.ok(after);
    assert.equal(after.turn, 4);
    assert.equal(after.year, 2);
    assert.equal(after.month, 2);
    assert.deepEqual(after.characters.player.traits, LEGACY_TRAITS);
    assert.equal(after.characters.player.goal, LEGACY_GOAL);
    assert.ok(after.characters.player.memory.includes(LEGACY_MEMORY[0]));
    assert.ok(after.characters.player.memory.includes(LEGACY_MEMORY[1]));
    assert.ok(after.characters.player.memory.some((line) => line.includes('旧档特质引路')));
  } finally {
    session.dispose();
  }

  const reloaded = loadGameResult(storage, 'save');
  assert.equal(reloaded.status, 'ok');
  assert.equal(reloaded.source, 'primary');
  assert.ok(reloaded.value);
  const player = reloaded.value.characters.player;
  assert.deepEqual(player.traits, LEGACY_TRAITS);
  assert.equal(player.goal, LEGACY_GOAL);
  assert.ok(player.memory.includes(LEGACY_MEMORY[0]));
  assert.ok(player.memory.includes(LEGACY_MEMORY[1]));
  assert.ok(player.memory.some((line) => line.includes('旧档特质引路')));
  assert.equal(reloaded.value.turn, 4);
});

test('[P3.1-C] synthesis uses exact success boundaries for all four star tiers', () => {
  assert.deepEqual(SYNTHESIS_RATES, { 1: 0.75, 2: 0.5, 3: 0.3, 4: 0.15 });
  for (const stars of [1, 2, 3, 4] as const) {
    const rate = SYNTHESIS_RATES[stars];
    const a = makeTalentInstance('sword-bone', stars, `a-${stars}`);
    const b = makeTalentInstance('sword-azure', stars, `b-${stars}`);
    const below = synthesizeTalents([a, b], a.uid, b.uid, () => rate - 1e-12);
    assert.equal(below.result.success, true, `★${stars}: roll just below ${rate} should succeed`);
    assert.equal(below.result.rate, rate);
    assert.equal(below.result.result?.stars, stars + 1);
    assert.equal(below.result.stardustGained, 0);

    const atBoundary = synthesizeTalents([a, b], a.uid, b.uid, () => rate);
    assert.equal(atBoundary.result.success, false, `★${stars}: roll equal to ${rate} should fail`);
    assert.equal(atBoundary.result.rate, rate);
    assert.equal(atBoundary.result.result, undefined);
  }
});

test('[P3.1-C] failed synthesis consumes both talents at every star tier and returns full stardust', () => {
  const cases = [
    { stars: 1 as const, stardust: 40 },
    { stars: 2 as const, stardust: 80 },
    { stars: 3 as const, stardust: 120 },
    { stars: 4 as const, stardust: 160 },
  ];
  for (const { stars, stardust } of cases) {
    const a = makeTalentInstance('sword-bone', stars, `fail-a-${stars}`);
    const b = makeTalentInstance('sword-azure', stars, `fail-b-${stars}`);
    const untouched = makeTalentInstance('alchemy-furnace', 1, `keep-${stars}`);
    const rate = SYNTHESIS_RATES[stars];
    const failed = synthesizeTalents([untouched, a, b], a.uid, b.uid, () => rate);
    assert.equal(failed.result.success, false, `★${stars} failure at boundary`);
    assert.equal(failed.result.rate, rate);
    assert.deepEqual(failed.result.consumed, [a, b]);
    assert.equal(failed.result.result, undefined);
    assert.equal(failed.result.stardustGained, stardust);
    assert.deepEqual(failed.inventory, [untouched]);
    assert.equal(failed.inventory.some((talent) => talent.uid === a.uid || talent.uid === b.uid), false);
  }
});

test('[P3.1-C] successful synthesis rerolls a same-category definition on the second draw', () => {
  const a = makeTalentInstance('strategy-mind', 1, 'reroll-a');
  const b = makeTalentInstance('strategy-emperor', 1, 'reroll-b');
  // 固定候选顺序，加入其他类别作干扰，避免将来扩充天赋池影响断言。
  const defs = ['strategy-mind', 'strategy-emperor', 'strategy-biz', 'alchemy-root']
    .map(id => getTalentDef(id)!);
  const roll = (second: number) => {
    const draws = [0, second];
    return synthesizeTalents([a, b], a.uid, b.uid, () => draws.shift()!, defs);
  };
  const lowest = roll(0);
  assert.equal(lowest.result.success, true);
  assert.equal(lowest.result.result?.defId, 'strategy-mind');
  assert.equal(getTalentDef(lowest.result.result!.defId)?.category, 'strategy');

  const rerolled = roll(0.99);
  assert.equal(rerolled.result.success, true);
  assert.equal(rerolled.result.category, 'strategy');
  assert.equal(getTalentDef(rerolled.result.result!.defId)?.category, 'strategy');
  assert.equal(rerolled.result.result?.defId, 'strategy-biz');
  assert.equal(rerolled.result.result?.stars, 2);
  assert.equal(rerolled.inventory.length, 1);
  assert.deepEqual(rerolled.result.consumed, [a, b]);
  assert.notEqual(lowest.result.result?.defId, rerolled.result.result?.defId);
});

test('[P3.1-C] replacing loadout equipment applies only the single equipped item', () => {
  const sword = makeEquipmentInstance('azure-sword', 'equip-sword');
  const armor = makeEquipmentInstance('talisman-armor', 'equip-armor');
  let meta: MetaProgress = {
    version: 2,
    stardust: 0,
    talents: [],
    equipment: [sword, armor],
    loadout: { talentUids: [] },
  };
  const base = createGame(cultivationScenario, 'local', 1);

  meta = setLoadoutEquipment(meta, sword.uid);
  assert.equal(meta.loadout.equipmentUid, sword.uid);
  const withSword = applyLoadoutToState(base, meta);
  assert.deepEqual(withSword.characters.player.stats, {
    health: 80, spirit: 35, comprehension: 53, mindset: 50,
  });
  assert.equal(withSword.characters.player.lifespan, 80);
  assert.ok(withSword.characters.player.memory.some((line) => line.includes('青云剑')));
  assert.equal(withSword.characters.player.memory.some((line) => line.includes('护身宝甲')), false);

  meta = setLoadoutEquipment(meta, armor.uid);
  assert.equal(meta.loadout.equipmentUid, armor.uid);
  assert.equal(meta.equipment.length, 2);
  const withArmor = applyLoadoutToState(base, meta);
  assert.deepEqual(withArmor.characters.player.stats, {
    health: 90, spirit: 33, comprehension: 50, mindset: 50,
  });
  assert.equal(withArmor.characters.player.lifespan, 85);
  assert.ok(withArmor.characters.player.memory.some((line) => line.includes('护身宝甲')));
  assert.equal(withArmor.characters.player.memory.some((line) => line.includes('青云剑')), false);
  assert.equal(
    withArmor.characters.player.memory.filter((line) => line.startsWith('携带装备：')).length,
    1,
  );
  assert.deepEqual(base.characters.player.stats, {
    health: 80, spirit: 30, comprehension: 50, mindset: 50,
  });
  assert.equal(base.characters.player.lifespan, 80);
});

test('[P3.1-C] pending local choices keep builtin -25 effects across reload and settlement', async () => {
  const penaltyScenario: Scenario = {
    ...cultivationScenario,
    title: '待选回合保真测试',
    buildDynamicEvents: undefined, resolveDynamicEvent: undefined,
    eventPool: [{
      id: 'penalty-probe',
      title: '反噬考验',
      narration: '你必须承受一次代价沉重的压迫。',
      weight: 1,
      choices: [
        {
          id: 'force',
          label: '硬撑过去',
          outcomeText: '你强行稳住了经脉，却付出了代价。',
          effect: { stats: { health: -25 } },
        },
        { id: 'rest', label: '原地调息', outcomeText: '你调息片刻，暂时无事。', effect: {} },
      ],
    }],
  };
  const storage = memoryStorage();
  const resolve = () => penaltyScenario;
  const first = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: resolve, createDriver: () => new LocalDriver(),
  });
  try {
    assert.equal((await first.start('local')).ok, true);
    assert.equal(first.getState()?.pending?.choices[0].effect.stats?.health, -25);
  } finally {
    first.dispose();
  }

  const reopened = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: resolve, createDriver: () => new LocalDriver(),
  });
  try {
    const loaded = reopened.getState();
    assert.ok(loaded?.pending);
    assert.equal(loaded.pending.choices[0].effect.stats?.health, -25);
    const healthBefore = loaded.characters.player.stats.health;
    const chosen = await reopened.choose('force');
    assert.equal(chosen.ok, true);
    assert.equal(reopened.getState()?.characters.player.stats.health, healthBefore - 25);
  } finally {
    reopened.dispose();
  }
});
