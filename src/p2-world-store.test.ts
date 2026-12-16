import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  loadCustomWorldList,
  saveCustomWorldList,
} from './core/world-store.js';
import type { KeyValueStorage } from './core/storage.js';
import { WORLD_SCHEMA_VERSION, type WorldModule } from './core/world-module.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

function card(id = 'world-a', contentVersion = 1): WorldModule {
  return {
    format: 'simulation-game/world',
    schemaVersion: WORLD_SCHEMA_VERSION,
    contentVersion,
    id,
    name: `世界 ${id}`,
    description: '测试世界',
    background: '背景',
    realms: ['开始', '成长', '结束'],
    attributes: [
      { key: 'health', label: '体力' },
      { key: 'spirit', label: '心力' },
      { key: 'comprehension', label: '能力' },
      { key: 'mindset', label: '心态' },
    ],
    playerName: '主角',
    initialAge: 20,
    initialLifespan: 70,
    initialStats: { health: 70, spirit: 40, comprehension: 50, mindset: 50 },
    traits: ['普通'],
    lorebook: [],
    eventPool: [],
    allowBreakthrough: false,
  };
}

test('custom worlds use versioned storage and round-trip', () => {
  const storage = memoryStorage();
  const worlds = [card('world-a'), card('world-b')];
  const saved = saveCustomWorldList(storage, worlds);
  assert.equal(saved.ok, true);
  const raw = storage.map.get('simulation-game:worlds:v1') ?? '';
  assert.match(raw, /simulation-game\/envelope/);
  const loaded = loadCustomWorldList(storage);
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.worlds.map((world) => world.id), ['world-a', 'world-b']);
  assert.equal(loaded.errors.length, 0);
});

test('legacy raw custom-world arrays load and are upgraded in memory', () => {
  const storage = memoryStorage();
  const rawLegacy = {
    version: 1, id: 'legacy-custom', name: '旧自定义世界',
    lorebook: [{ id: 'l1', content: '旧设定', keys: ['旧'], constant: false, enabled: true, order: 1 }],
  };
  storage.map.set('simulation-game:worlds:v1', JSON.stringify([rawLegacy]));
  const loaded = loadCustomWorldList(storage);
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.worlds.length, 1);
  assert.equal(loaded.worlds[0].id, 'legacy-custom');
  assert.equal(loaded.worlds[0].schemaVersion, WORLD_SCHEMA_VERSION);
});

test('bad entries are isolated while valid custom worlds remain usable', () => {
  const storage = memoryStorage();
  const valid = card('good-world');
  storage.map.set('simulation-game:worlds:v1', JSON.stringify([
    valid,
    { ...valid, id: 'bad-world', attributes: [] },
    { id: 'bad-json-shape' },
  ]));
  const loaded = loadCustomWorldList(storage);
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.worlds.map((world) => world.id), ['good-world']);
  assert.ok(loaded.errors.length >= 2);
  assert.match(loaded.errors.join(' '), /bad-world|无效|属性/);
});

test('corrupt custom-world storage reports corrupted without throwing and preserves built-ins', () => {
  const storage = memoryStorage();
  storage.map.set('simulation-game:worlds:v1', '{broken');
  const loaded = loadCustomWorldList(storage);
  assert.equal(loaded.status, 'corrupted');
  assert.deepEqual(loaded.worlds, []);
  assert.match(loaded.error ?? loaded.errors.join(' '), /损坏/);
});

test('custom-world storage recovers from backup when primary is corrupted', () => {
  const storage = memoryStorage();
  assert.equal(saveCustomWorldList(storage, [card('first')]).ok, true);
  assert.equal(saveCustomWorldList(storage, [card('second')]).ok, true);
  storage.map.set('simulation-game:worlds:v1', '{broken');
  const loaded = loadCustomWorldList(storage);
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.worlds.map((world) => world.id), ['first']);
  assert.equal(loaded.recovered, true);
});

test('duplicate ids, reserved builtin ids and save failures are rejected', () => {
  const storage = memoryStorage();
  const dup = saveCustomWorldList(storage, [card('same'), card('same')]);
  assert.equal(dup.ok, false);
  assert.match(dup.error ?? '', /重复/);

  const reserved = saveCustomWorldList(storage, [card('cultivation')]);
  assert.equal(reserved.ok, false);
  assert.match(reserved.error ?? '', /内置|冲突|保留/);
  assert.equal(storage.map.has('simulation-game:worlds:v1'), false);

  const failing: KeyValueStorage = {
    getItem: storage.getItem,
    setItem: () => { throw new Error('quota exceeded'); },
    removeItem: storage.removeItem,
  };
  const failed = saveCustomWorldList(failing, [card('new')]);
  assert.equal(failed.ok, false);
  assert.match(failed.error ?? '', /写入失败|quota/);
});

test('world dependencies are checked against installed built-in and custom worlds', () => {
  const storage = memoryStorage();
  const dependent = { ...card('dependent-world'), dependencies: ['urban-life'] };
  assert.equal(saveCustomWorldList(storage, [dependent]).ok, true);
  const missing = { ...card('missing-dependency'), dependencies: ['not-installed'] };
  const failed = saveCustomWorldList(storage, [missing]);
  assert.equal(failed.ok, false);
  assert.match(failed.error ?? '', /依赖/);
});
