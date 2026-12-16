import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import { nextRandom } from './core/rng.js';
import { checkConstraint, checkRequirement, matchHiddenBranch } from './core/world-rules.js';
import { cultivationScenario } from './scenarios/cultivation.js';
import { ApiDriver, parseAutoPayload } from './core/api-driver.js';

test('checkRequirement enforces realm, flags and stats', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  const req = { minRealm: 1, requiredFlags: ['sect-member'], stats: { mindset: 60 } };
  assert.equal(checkRequirement(state, req).ok, false);
  state.characters.player.realmIndex = 1;
  state.flags.push('sect-member');
  state.characters.player.stats.mindset = 70;
  assert.equal(checkRequirement(state, req).ok, true);
});

test('mortal flight violates world constraint until realm 2', () => {
  const state = createGame(cultivationScenario, 'local', 3);
  const choice = {
    id: 'fly', label: '御剑飞行赶去东方', outcomeText: '你祭起飞剑踏空而行。',
    effect: { stats: { spirit: 12, health: 2 } },
  };
  assert.equal(checkConstraint(state, { label: choice.label, outcomeText: choice.outcomeText }, cultivationScenario.worldRules).ok, false);
  const next = applyChoice(state, choice, 10, cultivationScenario);
  // 凡人强御虚空被规则反噬，扣气血而不是获得气血。
  assert.ok(next.characters.player.stats.health < state.characters.player.stats.health);
  assert.equal(next.characters.player.stats.spirit, state.characters.player.stats.spirit);

  // 筑基后约束解除，正常获得收益。
  const cultivator = structuredClone(state);
  cultivator.characters.player.realmIndex = 2;
  const allowed = applyChoice(cultivator, choice, 10, cultivationScenario);
  assert.ok(allowed.characters.player.stats.spirit > cultivator.characters.player.stats.spirit);
});

test('hidden branch sword-heart unlocks and adds rank bonus', () => {
  const state = createGame(cultivationScenario, 'local', 5);
  state.characters.player.realmIndex = 1;
  state.flags.push('sect-member');
  state.characters.player.stats.mindset = 70;
  state.characters.player.stats.comprehension = 60;
  const branch = matchHiddenBranch(state, cultivationScenario);
  assert.equal(branch?.id, 'sword-heart');

  const next = applyChoice(state, {
    id: 'rest', label: '静坐', outcomeText: '静心一日。', effect: {},
  }, nextRandom(5).nextState, cultivationScenario);
  assert.ok(next.flags.includes('secret:sword-heart'));
  assert.equal(next.timeline[next.timeline.length - 1].secret, '剑心通明');
});

test('hidden ending reincarnation triggers on health 0 with high mindset', () => {
  const state = createGame(cultivationScenario, 'local', 6);
  state.characters.player.stats.health = 10;
  state.characters.player.stats.mindset = 60;
  const next = applyChoice(state, {
    id: 'sacrifice', label: '舍身护山', outcomeText: '你以血肉之躯挡下了山崩。',
    effect: { stats: { health: -30 } },
  }, 10, cultivationScenario);
  assert.equal(next.status, 'ended');
  assert.match(next.ending ?? '', /轮回逆命/);
  assert.ok(next.endingRank?.secretTitle);
});

test('api driver receives world rules and parses setFlags', () => {
  const parsed = parseAutoPayload('{"title":"奇遇","narration":"你推开石门","effect":{"setFlags":["cave-secret","inheritance"],"stats":{"spirit":5}}}');
  assert.deepEqual(parsed.effect.setFlags, ['cave-secret', 'inheritance']);
});
