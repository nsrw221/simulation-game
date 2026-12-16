import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyFreeActionResult, createGame } from './core/engine.js';
import { adjudicateAction, parseLocalAction } from './core/free-action.js';
import { loadGame, saveGame, type KeyValueStorage } from './core/engine.js';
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

test('npc relationships evolve and emergent npcs can appear', () => {
  const state = createGame(cultivationScenario, 'local', 7);
  assert.equal(state.characters.npc_su.relationships?.npc_mo, 55);
  assert.equal(state.characters.npc_mo.relationships?.npc_su, 55);

  let relationshipChanged = false;
  let emergentNamed = '';
  for (let year = 2; year <= 40; year++) {
    state.year = year;
    const before: number | undefined = state.characters.npc_su.relationships?.npc_mo;
    const news = cultivationScenario.evolveYear?.(state, {}) ?? [];
    if (state.characters.npc_su.relationships?.npc_mo !== before) relationshipChanged = true;
    const newcomer = Object.values(state.characters).find((c) => c.id.startsWith('npc_') &&
      !['npc_su', 'npc_mo'].includes(c.id));
    if (newcomer && !emergentNamed) {
      emergentNamed = newcomer.name;
      assert.ok(Object.keys(newcomer.relationships ?? {}).length >= 1);
      assert.equal(newcomer.lastActionYear, year);
      assert.ok(news.some((line) => line.includes(newcomer.name)));
    }
  }
  assert.equal(relationshipChanged, true);
  assert.notEqual(emergentNamed, '');
});

test('relationships survive save and load', () => {
  const state = createGame(cultivationScenario, 'local', 7);
  state.characters.npc_su.relationships = { npc_mo: 72 };
  const map = new Map<string, string>();
  const storage: KeyValueStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
  assert.equal(saveGame(storage, 'slot', state).ok, true);
  const loaded = loadGame(storage, 'slot');
  assert.equal(loaded?.characters.npc_su.relationships?.npc_mo, 72);
});
