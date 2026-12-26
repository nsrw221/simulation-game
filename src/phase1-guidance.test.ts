import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from './core/engine.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanGuidance } from './ui/app.js';

function start() {
  return createGame(getBuiltinScenario('urban-life')!, 'local', 5, { phase1Rules: true });
}

test('独立筹资只计剩余准备和启动款，清债单列，不保证高评', () => {
  const s = start();
  assert.match(urbanGuidance(s).funding, /还差 1400/);
  s.life!.commitments.push('indie-step-1');
  s.life!.cash = 600;
  s.life!.debt = 800;
  assert.match(urbanGuidance(s).funding, /还差 600/);
  assert.match(urbanGuidance(s).funding, /另需 800.*最高 B/);
  s.life!.cash = 1200;
  s.life!.debt = 0;
  assert.match(urbanGuidance(s).funding, /资金已足/);
  assert.doesNotMatch(urbanGuidance(s).funding, /最高 B|评级 S/);
});

test('精力预警区分缺款、作息和强休，恢复即消退', () => {
  const s = start();
  s.characters[s.playerId].stats.health = 6;
  assert.match(urbanGuidance(s).energy, /还差 50/);
  s.life!.cash = 50;
  assert.match(urbanGuidance(s).energy, /规律作息.*50.*8/);
  s.life!.work = 'overwork';
  assert.match(urbanGuidance(s).energy, /休整.*20/);
  s.life!.work = 'normal';
  s.characters[s.playerId].stats.health = 20;
  assert.equal(urbanGuidance(s).energy, '');
});

test('旧局和结局不显示筹资与恢复建议', () => {
  const s = start();
  s.life!.contract = 1;
  assert.deepEqual(urbanGuidance(s), { funding: '', energy: '' });
  s.life!.contract = 2;
  s.status = 'ended';
  assert.deepEqual(urbanGuidance(s), { funding: '', energy: '' });
});
