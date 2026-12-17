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

test('re-saving after backup recovery keeps the valid backup instead of backing up the corrupted primary', () => {
  const storage = memoryStorage();
  const stateA = createGame(cultivationScenario, 'local', 41);
  const stateB = createGame(cultivationScenario, 'local', 42);
  assert.equal(saveGame(storage, 'save', stateA).ok, true);
  assert.equal(saveGame(storage, 'save', stateB).ok, true);
  const goodBackup = storage.map.get('save:backup');
  assert.ok(goodBackup);
  storage.map.set('save', '{broken');

  const recovered = loadGameResult(storage, 'save');
  assert.equal(recovered.status, 'ok');
  assert.equal(recovered.source, 'backup');
  assert.equal(recovered.recovered, true);
  assert.equal(recovered.value?.runId, stateA.runId);

  const stateC = createGame(cultivationScenario, 'local', 43);
  assert.equal(saveGame(storage, 'save', stateC).ok, true);
  assert.equal(storage.map.get('save:backup'), goodBackup);
  assert.equal(loadGameResult(storage, 'save').value?.runId, stateC.runId);

  storage.map.set('save', '{broken-again');
  const again = loadGameResult(storage, 'save');
  assert.equal(again.status, 'ok');
  assert.equal(again.source, 'backup');
  assert.equal(again.value?.runId, stateA.runId);
});

test('re-saving after backup recovery keeps the valid backup when the primary write fails', () => {
  const storage = memoryStorage();
  const stateA = createGame(cultivationScenario, 'local', 41);
  const stateB = createGame(cultivationScenario, 'local', 42);
  assert.equal(saveGame(storage, 'save', stateA).ok, true);
  assert.equal(saveGame(storage, 'save', stateB).ok, true);
  const goodBackup = storage.map.get('save:backup');
  assert.ok(goodBackup);
  storage.map.set('save', '{broken');

  const recovered = loadGameResult(storage, 'save');
  assert.equal(recovered.status, 'ok');
  assert.equal(recovered.source, 'backup');

  const stateC = createGame(cultivationScenario, 'local', 43);
  const failingPrimary: KeyValueStorage = {
    getItem: (key) => storage.getItem(key),
    setItem: (key, value) => {
      if (key === 'save') throw new Error('primary write failed');
      storage.setItem(key, value);
    },
    removeItem: (key) => storage.removeItem(key),
  };
  const saved = saveGame(failingPrimary, 'save', stateC);
  assert.equal(saved.ok, false);
  assert.match(saved.error ?? '', /写入失败|primary write failed/);
  assert.equal(storage.map.get('save:backup'), goodBackup);
  assert.equal(storage.map.get('save'), '{broken');

  const after = loadGameResult(storage, 'save');
  assert.equal(after.status, 'ok');
  assert.equal(after.source, 'backup');
  assert.equal(after.value?.runId, stateA.runId);
});

test('valid primary is not overwritten when backing it up fails', () => {
  const storage = memoryStorage();
  const stateA = createGame(cultivationScenario, 'local', 41);
  const stateB = createGame(cultivationScenario, 'local', 42);
  assert.equal(saveGame(storage, 'save', stateA).ok, true);
  const originalPrimary = storage.map.get('save');
  assert.ok(originalPrimary);

  const failingBackup: KeyValueStorage = {
    getItem: (key) => storage.getItem(key),
    setItem: (key, value) => {
      if (key === 'save:backup') throw new Error('backup write failed');
      storage.setItem(key, value);
    },
    removeItem: (key) => storage.removeItem(key),
  };
  const saved = saveGame(failingBackup, 'save', stateB);
  assert.equal(saved.ok, false);
  assert.match(saved.error ?? '', /backup write failed/);
  assert.equal(storage.map.get('save'), originalPrimary);
  assert.equal(storage.map.has('save:backup'), false);
});
