import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import { loadGameResult, saveGame } from './core/save.js';
import { GameSession } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import { loadMeta, saveMeta, applyLoadoutToState } from './core/meta.js';
import { loadCustomWorldList, saveCustomWorldList } from './core/world-store.js';
import { compileWorldModule, importWorldJson } from './core/world-module.js';
import type { KeyValueStorage } from './core/storage.js';
import type { WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { resolveScenario } from './ui/world-editor.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

const LEGACY_SAVE_JSON = `{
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
      "traits": ["旧档特质"],
      "memory": ["旧档记忆"]
    }
  },
  "flags": ["legacy-flag"],
  "log": [],
  "timeline": [],
  "status": "playing"
}`;

const LEGACY_V1_CARD_JSON = `{
  "version": 1,
  "id": "legacy-compat-world",
  "name": "旧版兼容世界",
  "description": "固定旧版世界卡",
  "background": "固定旧版背景",
  "realms": ["初", "中", "高"],
  "playerName": "旧档旅人",
  "initialAge": 20,
  "initialLifespan": 70,
  "initialStats": { "health": 61, "spirit": 41, "comprehension": 51, "mindset": 44 },
  "traits": ["旧特质"],
  "lorebook": [
    { "id": "old-lore", "keys": ["旧"], "content": "旧设定", "constant": true, "enabled": true, "order": 1 }
  ],
  "eventPool": [
    {
      "id": "old-event",
      "title": "旧事件",
      "narration": "旧事件描述",
      "weight": 1,
      "choices": [
        { "id": "old-choice", "label": "继续", "outcomeText": "继续前行。", "effect": { "stats": { "health": 3 } } },
        { "id": "old-rest", "label": "休息", "outcomeText": "短暂休息。", "effect": {} }
      ]
    }
  ]
}`;

const SCHEMA_V2_CARD_JSON = `{
  "format": "simulation-game/world",
  "schemaVersion": 2,
  "contentVersion": 4,
  "id": "compat-v2-world",
  "name": "兼容 v2 世界",
  "description": "固定 schema v2 世界卡",
  "author": "tests",
  "background": "固定 v2 背景",
  "realms": ["初段", "中段", "高段"],
  "attributes": [
    { "key": "health", "label": "体力" },
    { "key": "spirit", "label": "心力" },
    { "key": "comprehension", "label": "能力" },
    { "key": "mindset", "label": "心态" }
  ],
  "playerName": "测试者",
  "initialAge": 21,
  "initialLifespan": 72,
  "initialStats": { "health": 69, "spirit": 39, "comprehension": 49, "mindset": 59 },
  "traits": ["固定特质"],
  "lorebook": [
    { "id": "v2-lore", "keys": ["固定"], "content": "固定设定", "constant": false, "enabled": true, "order": 2 }
  ],
  "eventPool": [
    {
      "id": "v2-stage-event",
      "title": "阶段推进",
      "narration": "你可以推进阶段。",
      "weight": 1,
      "choices": [
        { "id": "advance", "label": "推进", "outcomeText": "阶段前进。", "effect": { "stats": { "health": -1 }, "setStage": 1 } },
        { "id": "wait", "label": "等待", "outcomeText": "原地等待。", "effect": {} }
      ]
    }
  ],
  "allowBreakthrough": false,
  "lifespanLabel": "人生"
}`;

const LEGACY_META_JSON = `{
  "version": 1,
  "stardust": 7,
  "talents": [
    { "uid": "old-talent", "defId": "sword-bone", "stars": 2 }
  ],
  "equipment": [
    { "uid": "old-equipment", "defId": "azure-sword" }
  ],
  "loadout": {
    "talentUids": ["old-talent"],
    "equipmentUid": "old-equipment"
  }
}`;

test('[COMPAT] fixed legacy four-stat save without runId or worldSnapshot loads with derived identity', () => {
  const storage = memoryStorage();
  storage.map.set('save', LEGACY_SAVE_JSON);
  const loaded = loadGameResult(storage, 'save');

  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.source, 'legacy');
  assert.ok(loaded.value);
  assert.equal(loaded.value.version, 3);
  assert.equal(loaded.value.month, 1);
  assert.equal(loaded.value.week, 1);
  assert.equal(loaded.value.day, 1);
  assert.equal(loaded.value.runId, 'cultivation:42:3:local');
  assert.equal(loaded.value.worldSnapshot, undefined);
  assert.deepEqual(loaded.value.characters.player.stats, {
    health: 65, spirit: 40, comprehension: 52, mindset: 55,
  });
  assert.equal(loaded.value.characters.player.realmIndex, 1);
  assert.deepEqual(loaded.value.flags, ['legacy-flag']);
});

test('[COMPAT] a session can load the legacy save and fill a builtin snapshot without crashing', () => {
  const storage = memoryStorage();
  storage.map.set('save', LEGACY_SAVE_JSON);
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const session = new GameSession({
    storage,
    saveKey: 'save',
    initialWorldId: 'cultivation',
    resolveScenario: () => scenario,
    createDriver: () => new LocalDriver(),
  });

  assert.equal(session.getState()?.runId, 'cultivation:42:3:local');
  assert.equal(session.getState()?.worldSnapshot?.source, 'builtin');
  assert.equal(session.getState()?.worldSnapshot?.contentVersion, 1);
  assert.equal(session.getState()?.characters.player.stats.comprehension, 52);
  assert.equal(session.getState()?.characters.player.realmIndex, 1);
  session.dispose();
});

test('[COMPAT] fixed schema v1 world card imports with legacy defaults and preserved content', () => {
  const mod = importWorldJson(JSON.parse(LEGACY_V1_CARD_JSON));
  assert.equal(mod.schemaVersion, 2);
  assert.equal(mod.contentVersion, 1);
  assert.equal(mod.id, 'legacy-compat-world');
  assert.deepEqual(mod.realms, ['初', '中', '高']);
  assert.deepEqual(mod.initialStats, {
    health: 61, spirit: 41, comprehension: 51, mindset: 44,
  });
  assert.equal(mod.attributes.length, 4);
  assert.equal(mod.eventPool[0].id, 'old-event');
  assert.equal(mod.eventPool[0].choices[0].effect.stats?.health, 3);
  assert.equal(compileWorldModule(mod).id, 'legacy-compat-world');
});

test('[COMPAT] fixed schema v2 world card exports and reimports to the same canonical card', () => {
  const first = importWorldJson(JSON.parse(SCHEMA_V2_CARD_JSON));
  assert.equal(first.schemaVersion, 2);
  assert.equal(first.contentVersion, 4);
  assert.deepEqual(first.initialStats, {
    health: 69, spirit: 39, comprehension: 49, mindset: 59,
  });
  const exported = JSON.parse(JSON.stringify(first));
  const second = importWorldJson(exported);
  assert.deepEqual(second, first);
  assert.equal(second.eventPool[0].choices[0].effect.setStage, 1);
});

test('[COMPAT] fixed-stat talent and equipment data in a legacy meta archive still loads and applies', () => {
  const storage = memoryStorage();
  storage.map.set('meta', LEGACY_META_JSON);
  const meta = loadMeta(storage, 'meta');
  assert.equal(meta.version, 2);
  assert.deepEqual(meta.talents, [{ uid: 'old-talent', defId: 'sword-bone', stars: 2 }]);
  assert.deepEqual(meta.equipment, [{ uid: 'old-equipment', defId: 'azure-sword' }]);
  assert.deepEqual(meta.loadout, {
    talentUids: ['old-talent'],
    equipmentUid: 'old-equipment',
  });

  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const state = createGame(scenario, 'local', 1);
  const next = applyLoadoutToState(state, meta);
  assert.deepEqual(next.characters.player.stats, {
    health: 84, spirit: 35, comprehension: 60, mindset: 50,
  });
  assert.equal(saveMeta(storage, meta, 'meta-roundtrip').ok, true);
});

test('[COMPAT] a custom-world snapshot restores its old attributes and stage despite card edits', () => {
  const card = importWorldJson(JSON.parse(SCHEMA_V2_CARD_JSON));
  const customStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  assert.equal(saveCustomWorldList(customStorage, [card]).ok, true);
  const originalScenario = compileWorldModule(card);
  let state = createGame(originalScenario, 'local', 1);
  const advance = card.eventPool[0].choices[0];
  state = applyChoice(state, { ...advance, eventId: 'v2-stage-event' }, state.rngState, originalScenario);
  assert.equal(state.characters.player.realmIndex, 1);
  assert.deepEqual(state.characters.player.stats, {
    health: 68, spirit: 39, comprehension: 49, mindset: 59,
  });
  assert.equal(saveGame(sessionStorage, 'save', state).ok, true);

  const edited = importWorldJson({
    ...structuredClone(card),
    contentVersion: 5,
    attributes: card.attributes.map((attribute) => ({ ...attribute, label: `新版${attribute.label}` })),
    initialStats: { health: 40, spirit: 40, comprehension: 40, mindset: 40 },
  });
  assert.equal(saveCustomWorldList(customStorage, [edited]).ok, true);

  const session = new GameSession({
    storage: sessionStorage,
    saveKey: 'save',
    initialWorldId: card.id,
    resolveScenario,
    createDriver: () => new LocalDriver(),
  });
  const restoredScenario = session.getScenario();
  const restoredState = session.getState();
  assert.equal(restoredScenario.id, card.id);
  assert.deepEqual(restoredScenario.attributes?.map((attribute) => attribute.label), [
    '体力', '心力', '能力', '心态',
  ]);
  assert.deepEqual(restoredScenario.worldCard?.initialStats, {
    health: 69, spirit: 39, comprehension: 49, mindset: 59,
  });
  assert.equal(restoredState?.worldSnapshot?.contentVersion, 4);
  assert.equal(restoredState?.characters.player.realmIndex, 1);
  assert.deepEqual(restoredState?.characters.player.stats, {
    health: 68, spirit: 39, comprehension: 49, mindset: 59,
  });
  assert.deepEqual(loadCustomWorldList(customStorage).worlds[0].initialStats, {
    health: 40, spirit: 40, comprehension: 40, mindset: 40,
  });
  session.dispose();
});
