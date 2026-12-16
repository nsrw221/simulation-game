import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import { cultivationScenario } from './scenarios/cultivation.js';

const waitChoice = {
  id: 'wait', label: '静待时机', outcomeText: '日子平静地过去了一个月。', effect: {},
};

test('twelve monthly turns roll over into the next year and birthday', () => {
  let state = createGame(cultivationScenario, 'local', 123);
  assert.equal(state.year, 1);
  assert.equal(state.month, 1);
  assert.equal(state.characters.player.age, 16);
  for (let i = 0; i < 11; i++) {
    state = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  }
  assert.equal(state.year, 1);
  assert.equal(state.month, 12);
  assert.equal(state.characters.player.age, 16);
  state = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  assert.equal(state.year, 2);
  assert.equal(state.month, 1);
  assert.equal(state.characters.player.age, 17);
  assert.equal(state.timeline.at(-1)?.month, 1);
  assert.equal(state.log.at(-1)?.month, 1);
});

test('npc yearly evolution only runs on year rollover', () => {
  let state = createGame(cultivationScenario, 'local', 7);
  const initialAction = state.characters.npc_su.lastAction;
  state = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  assert.equal(state.characters.npc_su.lastAction, initialAction);
  assert.equal(state.characters.npc_su.lastActionYear, undefined);
  for (let i = 0; i < 11; i++) {
    state = applyChoice(state, waitChoice, state.rngState, cultivationScenario);
  }
  assert.equal(state.year, 2);
  const npc = state.characters.npc_su;
  assert.equal(npc.lastActionYear, 2);
  assert.notEqual(npc.lastAction, initialAction);
});
