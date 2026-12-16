import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFreeActionResult, createGame } from './core/engine.js';
import { adjudicateAction, parseLocalAction } from './core/free-action.js';
import { cultivationScenario } from './scenarios/cultivation.js';

test('npc companions update their last action and year every year', () => {
  const state = createGame(cultivationScenario, 'local', 7);
  const npc = state.characters.npc_su;
  const actions = new Set<string>();
  for (let year = 2; year <= 9; year++) {
    state.year = year;
    cultivationScenario.evolveYear?.(state, {});
    assert.equal(npc.lastActionYear, year);
    assert.ok(npc.lastAction && npc.lastAction.length > 0);
    actions.add(npc.lastAction);
  }
  assert.ok(actions.size >= 2, 'npc should show varied yearly actions');
});

test('social free action changes target npc affinity and memory', () => {
  const state = createGame(cultivationScenario, 'local', 11);
  const before = state.characters.npc_su.affinity ?? 50;
  const intent = parseLocalAction('去拜访苏晚晴');
  assert.equal(intent.actionType, 'social');
  const { resolution, nextRngState } = adjudicateAction(state, cultivationScenario, intent);
  assert.equal(resolution.allowed, true);
  assert.ok((resolution.effect.npcEffects?.length ?? 0) > 0);

  const next = applyFreeActionResult(state, {
    title: '自由行动 · 交际',
    narration: '你们谈了许久。',
    outcome: resolution.summary,
    effect: resolution.effect,
    action: {
      text: intent.text, intent, check: resolution.check, source: 'local',
    },
  }, nextRngState, cultivationScenario);
  const npc = next.characters.npc_su;
  assert.notEqual(npc.affinity, before);
  assert.ok(npc.memory.some((m) => m.includes('交谈')));
  assert.match(npc.lastAction ?? '', /前来交谈/);
  assert.equal(npc.lastActionYear, next.year);
  assert.match(next.timeline.at(-1)?.outcome ?? '', /苏晚晴 好感/);
});

test('free action targeting a dead npc is rejected without rolling rng', () => {
  const state = createGame(cultivationScenario, 'local', 11);
  state.characters.npc_su.stats.health = 0;
  const intent = parseLocalAction('去拜访苏晚晴');
  const { resolution, nextRngState } = adjudicateAction(state, cultivationScenario, intent);
  assert.equal(resolution.allowed, false);
  assert.match(resolution.check.reasons.join(' '), /不在人世/);
  assert.equal(nextRngState, state.rngState);
  assert.equal(resolution.effect.npcEffects, undefined);
});
