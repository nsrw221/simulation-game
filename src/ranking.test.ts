import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateEnding, detectRankStyle, resolveRankStyle } from './core/ranking.js';
import { createGame } from './core/engine.js';
import { cultivationScenario } from './scenarios/cultivation.js';

test('detectRankStyle infers style from title and background', () => {
  assert.equal(detectRankStyle('缥缈仙途', '修仙长生'), 'cultivation');
  assert.equal(detectRankStyle('大秦帝国', '一统天下'), 'ancient');
  assert.equal(detectRankStyle('龙与地下城', '精灵法师'), 'fantasy');
  assert.equal(detectRankStyle('都市人生', '现代职场'), 'modern');
});

test('cultivation ascension gets S rank with xian title', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  const player = state.characters.player;
  player.realmIndex = cultivationScenario.realms.length - 1;
  player.stats = { health: 90, spirit: 90, comprehension: 90, mindset: 90 };
  state.ending = '【飞升】历经多年，登临化神。';
  state.status = 'ended';
  const rank = evaluateEnding(state, cultivationScenario);
  assert.equal(rank.rank, 'S');
  assert.ok(rank.score >= 550);
  assert.match(rank.title, /大罗金仙|混元圣人|太乙|玄都|肉身成圣|护法金刚|不坏真身|悟道|通玄|天师|清修|心斋|静虚/);
});

test('death by health loss gets low rank with grim title', () => {
  const state = createGame(cultivationScenario, 'local', 2);
  state.characters.player.stats.health = 0;
  state.ending = '【陨落】气血耗尽。';
  state.status = 'ended';
  const rank = evaluateEnding(state, cultivationScenario);
  assert.match(rank.rank, /C|D/);
  assert.match(rank.title, /身死道消|堕入轮回|化为劫灰|道消神散/);
});

test('ancient style uses emperor posthumous titles', () => {
  const state = createGame(cultivationScenario, 'local', 3);
  const scenario = { ...cultivationScenario, rankStyle: 'ancient' as const };
  state.characters.player.realmIndex = scenario.realms.length - 1;
  state.ending = '【圆满】抵达化神。';
  state.status = 'ended';
  const rank = evaluateEnding(state, scenario);
  assert.match(rank.title, /文皇帝|武皇帝|明皇帝|宣皇帝/);
});

test('fantasy style uses western fantasy titles', () => {
  const state = createGame(cultivationScenario, 'local', 4);
  const scenario = { ...cultivationScenario, rankStyle: 'fantasy' as const };
  state.characters.player.realmIndex = scenario.realms.length - 1;
  state.ending = '【圆满】抵达化神。';
  state.status = 'ended';
  const rank = evaluateEnding(state, scenario);
  assert.match(rank.title, /传奇英雄|圣骑士之王|大法师|龙裔君主/);
});

test('resolveRankStyle prefers explicit config over detection', () => {
  assert.equal(resolveRankStyle({ ...cultivationScenario, rankStyle: 'fantasy' }), 'fantasy');
  assert.equal(resolveRankStyle(cultivationScenario), 'cultivation');
});

test('rank is deterministic for the same seed', () => {
  const state = createGame(cultivationScenario, 'local', 42);
  state.characters.player.realmIndex = cultivationScenario.realms.length - 1;
  state.ending = '【飞升】登临化神。';
  state.status = 'ended';
  const a = evaluateEnding(state, cultivationScenario);
  const b = evaluateEnding(state, cultivationScenario);
  assert.deepEqual(a, b);
});
