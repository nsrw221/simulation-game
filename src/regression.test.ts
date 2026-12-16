import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAutoTurn,
  attemptBreakthrough,
  createGame,
  loadGame,
  saveGame,
  type KeyValueStorage,
} from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { importWorldJson } from './core/world-module.js';
import { cultivationScenario } from './scenarios/cultivation.js';

test('breakthrough into the highest realm ends the game as ascension', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  const player = state.characters.player;
  player.realmIndex = cultivationScenario.realms.length - 2;
  player.stats.comprehension = 100;
  player.stats.mindset = 100;
  // 成功率 95%，最多尝试 50 次避免意外死循环。
  let current = state;
  let done = false;
  for (let i = 0; i < 50 && !done; i++) {
    current.characters.player.stats.spirit = 100;
    const { state: next, success } = attemptBreakthrough(current, cultivationScenario);
    current = next;
    done = success;
  }
  assert.equal(done, true);
  assert.equal(current.status, 'ended');
  assert.match(current.ending ?? '', /飞升/);
});

test('breakthrough with insufficient spirit is a no-op', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  state.characters.player.stats.spirit = 10;
  const { state: next, success } = attemptBreakthrough(state, cultivationScenario);
  assert.equal(success, false);
  assert.deepEqual(next, state);
});

test('pending presentation survives save/load and is not re-rolled', async () => {
  const driver = new LocalDriver();
  const state = createGame(cultivationScenario, 'local', 7);
  const { presentation, nextRngState } = await driver.presentTurn(state, cultivationScenario);
  const withPending = { ...state, rngState: nextRngState, pending: presentation };

  const map = new Map<string, string>();
  const storage: KeyValueStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
  saveGame(storage, 'slot', withPending);
  const restored = loadGame(storage, 'slot');
  assert.ok(restored);
  assert.deepEqual(restored.pending, presentation);

  // 恢复后直接返回原事件，不消耗新的随机步。
  const again = await driver.presentTurn(restored, cultivationScenario);
  assert.deepEqual(again.presentation, presentation);
  assert.equal(again.nextRngState, restored.rngState);
});

test('npc companions evolve over the years and produce news', async () => {
  const driver = new LocalDriver();
  let state = createGame(cultivationScenario, 'local', 2026);
  let sawNews = false;
  let sawRealmGrowth = false;
  for (let i = 0; i < 240 && state.status === 'playing'; i++) {
    const { result, nextRngState } = await driver.presentAutoTurn(state, cultivationScenario);
    state = applyAutoTurn(state, result, nextRngState, cultivationScenario);
    const entry = state.timeline[state.timeline.length - 1];
    if (entry.news?.length) sawNews = true;
    if (state.characters.npc_su.realmIndex > 1) sawRealmGrowth = true;
  }
  assert.ok(sawNews, '40 年内同行者应至少有一次动态');
  assert.ok(sawRealmGrowth, '同行者境界应随时间成长');
});

test('auto breakthrough lets a long spectator game reach an ending', async () => {
  const driver = new LocalDriver();
  let state = createGame(cultivationScenario, 'local', 99);
  for (let i = 0; i < 300 && state.status === 'playing'; i++) {
    const { result, nextRngState } = await driver.presentAutoTurn(state, cultivationScenario);
    state = applyAutoTurn(state, result, nextRngState, cultivationScenario);
  }
  assert.equal(state.status, 'ended');
  assert.ok(state.ending && state.ending.length > 0);
});

test('world module export-import round-trip preserves lore keys and id', () => {
  const mod = importWorldJson({
    version: 1,
    id: 'my-world',
    name: '测试世界',
    lorebook: [{ id: 'a', keys: ['龙', '/魔.+塔/'], content: '设定', constant: false, enabled: true, order: 50 }],
  });
  const again = importWorldJson(JSON.parse(JSON.stringify(mod)));
  assert.equal(again.id, 'my-world');
  assert.deepEqual(again.lorebook[0].keys, ['龙', '/魔.+塔/']);
});

test('custom world id cannot collide with built-in cultivation', () => {
  const mod = importWorldJson({ version: 1, id: 'cultivation', name: '冒名世界', lorebook: [] });
  assert.notEqual(mod.id, 'cultivation');
});
