// 只读复盘。只使用正式随机策略已经记录的可见选项与结算结果。
import { simulateSeedForCheck } from './phase1-strategies.mjs';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const finishes = ['life:join-partner', 'life:settle-down', 'life:go-independent'];
const unfinished = [];
const exits = [];
const outcomes = {};
for (let seed = 1; seed <= 200; seed++) {
  const { summary, trace } = await simulateSeedForCheck('random-seas', seed, 100);
  const { turns } = trace;
  assert.equal(turns.length, summary.turns);
  outcomes[summary.exitReason] = (outcomes[summary.exitReason] ?? 0) + 1;
  if (summary.ended) {
    if (summary.route !== 'none') continue;
    const last = summary.lastAction;
    const kind = !summary.flags.includes('laid-off') ? 'other'
      : last.choiceId === 'life:resign' ? 'resign' : 'unemployment';
    exits.push({ seed, turn: summary.turns, kind, action: last.label, event: last.eventId });
    continue;
  }

  assert.equal(turns.length, 100);
  const tail = turns.slice(-20);
  const offers = (t, ids) => t.visibleOrder.some(c => ids.includes(c.id));
  const count = predicate => tail.filter(predicate).length;
  const before = t => turns[t.turn - 2].after;
  unfinished.push({
    seed,
    finishTurns: count(t => offers(t, finishes)),
    everFinish: turns.some(t => offers(t, finishes)),
    below50Cash: count(t => before(t).life.cash < 50),
    below20Health: count(t => before(t).stats.health < 20),
    lowBoth: count(t => before(t).life.cash < 50 && before(t).stats.health < 20),
    restOffered: count(t => offers(t, ['life:maintain-health'])),
    restChosen: count(t => t.selectedId === 'life:maintain-health'),
    dutyOffered: count(t => offers(t, ['life:steady-work'])),
    dutyChosen: count(t => t.selectedId === 'life:steady-work'),
    onlyChoice: count(t => t.visibleOrder.length === 1),
    minChoices: Math.min(...tail.map(t => t.visibleOrder.length)),
  });
}
const baseline = JSON.parse(readFileSync(new URL('../docs/phase1/cadence-after.json', import.meta.url)));
const expected = baseline.policies.find(p => p.id === 'random-seas').exitReasonCounts;
for (const [key,n] of Object.entries(expected)) assert.equal(outcomes[key] ?? 0,n);
const sums = {};
for (const key of ['finishTurns', 'below50Cash', 'below20Health', 'lowBoth', 'restOffered',
  'restChosen', 'dutyOffered', 'dutyChosen', 'onlyChoice']) {
  sums[key] = {
    turns: unfinished.reduce((total,row) => total + row[key], 0),
    runs: unfinished.filter(row => row[key] > 0).length,
    all20: unfinished.filter(row => row[key] === 20).length,
  };
}
console.log(JSON.stringify({
  outcomes, sums, everFinishRuns: unfinished.filter(row => row.everFinish).length,
  exits, unfinished,
}, null, 2));
