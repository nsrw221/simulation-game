import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import { decodeWorldState, loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import { trueRandom } from './core/talents.js';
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

test('legacy raw save is accepted and upgraded in memory', () => {
  const storage = memoryStorage();
  const state = createGame(cultivationScenario, 'local', 42);
  storage.map.set('save', JSON.stringify(state));
  const loaded = loadGameResult(storage, 'save');
  assert.equal(loaded.source, 'legacy');
  assert.deepEqual(loaded.value, state);
});

test('corrupted primary save automatically recovers the previous backup', () => {
  const storage = memoryStorage();
  const first = createGame(cultivationScenario, 'local', 42);
  assert.equal(saveGame(storage, 'save', first).ok, true);
  const second = { ...first, year: 2, turn: 1 };
  assert.equal(saveGame(storage, 'save', second).ok, true);
  storage.map.set('save', '{broken');

  const recovered = loadGameResult(storage, 'save');
  assert.equal(recovered.source, 'backup');
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.value?.year, 1);
  assert.match(recovered.error ?? '', /备份/);
});

test('backup write failure prevents overwriting the primary save', () => {
  const storage = memoryStorage();
  const original = createGame(cultivationScenario, 'local', 42);
  storage.map.set('save', JSON.stringify(original));
  const failing: KeyValueStorage = {
    getItem: storage.getItem,
    setItem: (key, value) => {
      if (key.endsWith(':backup')) throw new Error('quota exceeded');
      storage.setItem(key, value);
    },
    removeItem: storage.removeItem,
  };
  const result = saveGame(failing, 'save', { ...original, year: 2 });
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /写入失败/);
  assert.deepEqual(JSON.parse(storage.map.get('save')!).year, 1);
});

test('invalid numeric state and missing stats are rejected instead of asserted', () => {
  const state = createGame(cultivationScenario, 'local', 42) as unknown as Record<string, unknown>;
  assert.equal(decodeWorldState({ ...state, rngState: Number.NaN }), null);
  const characters = structuredClone(state.characters) as Record<string, { stats?: unknown }>;
  delete characters.player.stats;
  assert.equal(decodeWorldState({ ...state, characters }), null);
  const storage = memoryStorage();
  const write = saveGame(storage, 'save', { ...createGame(cultivationScenario, 'local', 42), year: -1 });
  assert.equal(write.ok, false);
  assert.equal(storage.map.has('save'), false);
});

test('pending turn is authoritative and rejects forged or stale choices', () => {
  const state = createGame(cultivationScenario, 'local', 42);
  const allowed = {
    id: 'safe', label: '静坐', outcomeText: '恢复少许气血。', effect: { stats: { health: 5 } },
  };
  const current = {
    ...state,
    pending: { title: '休息', narration: '你找到一处静室。', source: 'local' as const, choices: [allowed] },
  };
  const forged = { ...allowed, effect: { stats: { health: 100 } } };
  const next = applyChoice(current, forged, 99, cultivationScenario);
  assert.equal(next.characters.player.stats.health, 85);
  assert.throws(
    () => applyChoice(current, { id: 'unknown', label: '作弊', outcomeText: '', effect: {} }, 99, cultivationScenario),
    /不属于当前回合/,
  );
});

test('true random fails closed when the platform has no secure entropy', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'crypto');
  if (!descriptor?.configurable) return;
  Object.defineProperty(globalThis, 'crypto', { value: undefined, configurable: true, writable: true });
  try {
    assert.throws(() => trueRandom(), /安全随机数/);
  } finally {
    Object.defineProperty(globalThis, 'crypto', descriptor);
  }
});
