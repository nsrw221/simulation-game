import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { saveGame } from './core/save.js';
import { GameSession } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import type { KeyValueStorage } from './core/storage.js';
import { compileWorldModule, importWorldJson } from './core/world-module.js';
import { loadCustomWorldList, saveCustomWorldList } from './core/world-store.js';
import { cultivationScenario } from './scenarios/cultivation.js';
import { urbanWorld } from './scenarios/urban.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

test('a running game keeps its frozen card after the custom card is edited or deleted', () => {
  const customStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  const original = importWorldJson({
    ...structuredClone(urbanWorld),
    id: 'snapshot-world', name: '快照世界·旧版', contentVersion: 1,
  });
  const originalScenario = compileWorldModule(original);
  const state = createGame(originalScenario, 'local', 7);
  state.pending = undefined;
  assert.equal(state.worldSnapshot?.module?.id, 'snapshot-world');
  assert.equal(state.worldSnapshot?.module?.name, '快照世界·旧版');
  assert.equal(saveGame(sessionStorage, 'save', state).ok, true);

  // 编辑自定义世界卡。
  assert.equal(saveCustomWorldList(customStorage, [original]).ok, true);
  const edited = importWorldJson({
    ...structuredClone(original),
    name: '快照世界·新版',
    contentVersion: 2,
    eventPool: original.eventPool.map((event, index) => index === 0 ? { ...event, title: '被修改的新事件' } : event),
  });
  assert.equal(saveCustomWorldList(customStorage, [edited]).ok, true);

  const resolve = (worldId: string, snapshot?: typeof state.worldSnapshot) => {
    if (snapshot?.module) return compileWorldModule(snapshot.module);
    const custom = loadCustomWorldList(customStorage).worlds.find((world) => world.id === worldId);
    return custom ? compileWorldModule(custom) : cultivationScenario;
  };
  const editedSession = new GameSession({
    storage: sessionStorage, saveKey: 'save', initialWorldId: 'snapshot-world',
    resolveScenario: resolve, createDriver: () => new LocalDriver(),
  });
  assert.equal(editedSession.getScenario().title, '快照世界·旧版');
  assert.equal(editedSession.getScenario().eventPool[0].title, originalScenario.eventPool[0].title);
  assert.equal(editedSession.getState()?.worldSnapshot?.contentVersion, 1);
  editedSession.dispose();

  // 删除自定义世界卡后刷新旧局，仍由快照恢复。
  assert.equal(saveCustomWorldList(customStorage, []).ok, true);
  const deletedSession = new GameSession({
    storage: sessionStorage, saveKey: 'save', initialWorldId: 'snapshot-world',
    resolveScenario: resolve, createDriver: () => new LocalDriver(),
  });
  assert.equal(deletedSession.getScenario().title, '快照世界·旧版');
  assert.equal(deletedSession.getState()?.worldSnapshot?.module?.name, '快照世界·旧版');
  deletedSession.dispose();
});

test('old saves without a world snapshot are loaded and fill a snapshot without crashing', () => {
  const customStorage = memoryStorage();
  const sessionStorage = memoryStorage();
  const card = importWorldJson({
    ...structuredClone(urbanWorld),
    id: 'legacy-snapshot-world', name: '旧局世界', contentVersion: 3,
  });
  assert.equal(saveCustomWorldList(customStorage, [card]).ok, true);
  const scenario = compileWorldModule(card);
  const state = createGame(scenario, 'local', 9);
  delete state.worldSnapshot;
  state.pending = undefined;
  assert.equal(saveGame(sessionStorage, 'save', state).ok, true);

  const session = new GameSession({
    storage: sessionStorage, saveKey: 'save', initialWorldId: 'legacy-snapshot-world',
    resolveScenario: (worldId) => {
      const custom = loadCustomWorldList(customStorage).worlds.find((world) => world.id === worldId);
      return custom ? compileWorldModule(custom) : cultivationScenario;
    },
    createDriver: () => new LocalDriver(),
  });
  assert.equal(session.getScenario().title, '旧局世界');
  const filled = session.getState()?.worldSnapshot;
  assert.equal(filled?.source, 'card');
  assert.equal(filled?.module?.id, 'legacy-snapshot-world');
  assert.equal(filled?.contentVersion, 3);
  session.dispose();
});

test('cultivation runs keep a builtin content snapshot', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  assert.equal(state.worldSnapshot?.source, 'builtin');
  assert.equal(state.worldSnapshot?.scenarioId, 'cultivation');
  assert.equal(state.worldSnapshot?.schemaVersion, 2);
  assert.equal(state.worldSnapshot?.content?.title, cultivationScenario.title);
});
