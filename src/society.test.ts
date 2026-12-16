import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame, loadGame, saveGame } from './core/engine.js';
import { applySocialImpact, getSocialStanding, getSociety } from './core/society.js';
import { checkRequirement } from './core/world-rules.js';
import { compileWorldModule, importWorldJson } from './core/world-module.js';
import type { KeyValueStorage } from './core/storage.js';
import { cultivationScenario } from './scenarios/cultivation.js';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

test('social standing scales from powerless to world-shaking', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  const low = getSocialStanding(state, cultivationScenario);
  assert.equal(low.name, '凡人');
  assert.equal(low.multiplier, 0);
  state.characters.player.realmIndex = 5;
  const high = getSocialStanding(state, cultivationScenario);
  assert.equal(high.name, '化神');
  assert.equal(high.multiplier, 10);
});

test('same event effect has no visible effect for a mortal but big impact for a high-ranking player', () => {
  const lowState = createGame(cultivationScenario, 'local', 1);
  const choice = {
    id: 'decree', label: '颁布新政', outcomeText: '新的政令传向四方。',
    effect: { society: { stability: 5, prosperity: 3 } },
  };
  const low = applyChoice(lowState, choice, lowState.rngState, cultivationScenario);
  assert.equal(getSociety(low).stability, 50);
  assert.equal(getSociety(low).prosperity, 50);
  assert.deepEqual(low.timeline[0].social?.changes, {});
  assert.match(low.timeline[0].social?.summary ?? '', /未对天下局势产生可见影响/);

  const highState = createGame(cultivationScenario, 'local', 1);
  highState.characters.player.realmIndex = 4;
  const high = applyChoice(highState, choice, highState.rngState, cultivationScenario);
  // 元婴层级：倍率 6.4，5 -> 32，3 -> 19。
  assert.equal(getSociety(high).stability, 82);
  assert.equal(getSociety(high).prosperity, 69);
  assert.equal(high.timeline[0].social?.rankName, '元婴');
  assert.deepEqual(high.timeline[0].social?.changes, { stability: 32, prosperity: 19 });
  assert.match(high.timeline[0].social?.summary ?? '', /影响×6\.40/);
});

test('society metrics can gate event requirements', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  state.society = { stability: 70, prosperity: 40 };
  assert.equal(checkRequirement(state, { society: { stability: 70 } }).ok, true);
  assert.equal(checkRequirement(state, { society: { prosperity: 50 } }).ok, false);
  assert.match(checkRequirement(state, { society: { prosperity: 50 } }).reasons.join(' '), /民生低于/);
});

test('applySocialImpact clamps metrics and records multiplier', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  state.characters.player.realmIndex = 5;
  const impact = applySocialImpact(state, cultivationScenario, { stability: 20 });
  assert.equal(state.society?.stability, 100);
  assert.deepEqual(impact?.changes, { stability: 50 });
  assert.equal(impact?.rankName, '化神');
  assert.match(impact?.summary ?? '', /秩序 \+50/);
  assert.equal(state.society?.prosperity, 50);
});

test('custom socialRanks labels status and survives world import/compile', () => {
  const mod = importWorldJson({
    version: 1,
    id: 'modern-tycoon',
    name: '现代财团',
    realms: ['平民', '小康', '中产', '企业家', '垄断巨头'],
    socialRanks: ['平民', '中产', '企业家', '财阀', '垄断巨头'],
    lorebook: [],
  });
  const scenario = compileWorldModule(mod);
  const state = createGame(scenario, 'local', 1);
  state.characters.player.realmIndex = 2;
  const standing = getSocialStanding(state, scenario);
  assert.equal(standing.name, '企业家');
  assert.equal(standing.multiplier, 2.5);
});

test('society metrics and social impact survive save/load', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  state.characters.player.realmIndex = 4;
  const next = applyChoice(state, {
    id: 'decree', label: '颁布新政', outcomeText: '新政推行。',
    effect: { society: { stability: 5 } },
  }, state.rngState, cultivationScenario);
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'slot', next).ok, true);
  const restored = loadGame(storage, 'slot');
  assert.deepEqual(restored, next);
  assert.equal(restored?.society?.stability, 82);
  assert.equal(restored?.timeline.at(-1)?.social?.changes.stability, 32);
});
