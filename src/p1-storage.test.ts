import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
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

test('empty save reports empty instead of corrupted', () => {
  const result = loadGameResult(memoryStorage(), 'save');
  assert.equal(result.status, 'empty');
  assert.equal(result.value, null);
  assert.equal(result.recovered, false);
});

test('corrupted primary without backup reports corrupted and an explicit error', () => {
  const storage = memoryStorage();
  storage.map.set('save', '{broken');
  const result = loadGameResult(storage, 'save');
  assert.equal(result.status, 'corrupted');
  assert.equal(result.value, null);
  assert.equal(result.recovered, false);
  assert.match(result.error ?? '', /损坏/);
});

test('corrupted primary and corrupted backup report corrupted', () => {
  const storage = memoryStorage();
  storage.map.set('save', '{broken');
  storage.map.set('save:backup', '{"also":"broken"');
  const result = loadGameResult(storage, 'save');
  assert.equal(result.status, 'corrupted');
  assert.equal(result.value, null);
  assert.match(result.error ?? '', /损坏/);
});

test('legacy save without runId receives a stable runId and keeps it after saving', () => {
  const storage = memoryStorage();
  const state = createGame(cultivationScenario, 'local', 42);
  const legacy = { ...state } as Record<string, unknown>;
  delete legacy.runId;
  storage.map.set('save', JSON.stringify(legacy));

  const first = loadGameResult(storage, 'save');
  assert.equal(first.status, 'ok');
  assert.equal(first.source, 'legacy');
  assert.ok(first.value?.runId);
  assert.equal(first.value?.runId, `${state.scenarioId}:${state.seed}:${state.turn}:${state.mode}`);
  assert.equal(first.value?.year, state.year);

  const second = loadGameResult(storage, 'save');
  assert.equal(second.value?.runId, first.value?.runId);

  assert.equal(saveGame(storage, 'save', first.value!).ok, true);
  const third = loadGameResult(storage, 'save');
  assert.equal(third.value?.runId, first.value?.runId);
});

test('new games receive distinct runIds and persisted saves preserve them', () => {
  const first = createGame(cultivationScenario, 'local', 42);
  const second = createGame(cultivationScenario, 'local', 42);
  assert.ok(first.runId);
  assert.ok(second.runId);
  assert.notEqual(first.runId, second.runId);

  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', first).ok, true);
  const loaded = loadGameResult(storage, 'save');
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.value?.runId, first.runId);
});
