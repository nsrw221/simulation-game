// v0.7.0 的首年压力用例。运行 npm test 后执行 node scripts/growth-first-year.mjs。
import assert from 'node:assert/strict';
import { GameSession } from '../dist/core/session.js';
import { LocalDriver } from '../dist/core/local-driver.js';
import { getBuiltinScenario } from '../dist/scenarios/registry.js';

async function firstYear(seed, unit, reserve) {
  const store = new Map();
  const session = new GameSession({
    storage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    saveKey: 'probe', initialWorldId: 'cultivation',
    resolveScenario: () => getBuiltinScenario('cultivation'),
    createDriver: () => new LocalDriver(),
  });
  const read = () => session.getSnapshot().state;
  assert.ok((await session.start('local', false, s => ({ ...s, seed, rngState: seed, timeUnit: unit }))).ok);
  const attempts = [];
  let banking = true;
  while (read().status === 'playing' && read().year === 1) {
    const s = read();
    const player = s.characters[s.playerId];
    if (player.stats.spirit >= (banking ? reserve : 30)) {
      assert.ok(session.breakthrough().ok);
      const next = read();
      assert.equal(next.turn, s.turn);
      if (next.status === 'playing') assert.deepEqual(next.pending, s.pending);
      const after = next.characters[s.playerId];
      attempts.push({ turn: s.turn, before: player.stats.spirit, after: after.stats.spirit, realm: after.realmIndex });
      banking = after.stats.spirit < 30;
    } else {
      assert.ok((await session.submitAction('修炼')).ok);
      assert.equal(read().turn, s.turn + 1);
    }
    assert.ok(s.turn <= 48 && attempts.length <= 50, 'unexpected loop');
  }
  return attempts;
}

for (const unit of ['week', 'month', 'quarter', 'year']) {
  for (const reserve of [30, 90]) {
    let ascended = 0, perfect = 0, triple = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const attempts = await firstYear(seed, unit, reserve);
      if (seed === 1 && unit === 'week') console.log(reserve, attempts);
      if (attempts.at(-1)?.realm === 5) {
        ascended++;
        if (attempts.length === 5) perfect++;
      }
      if (attempts.some((a, i) => attempts[i + 2]?.turn === a.turn)) triple++;
    }
    console.log({ unit, reserve, ascended, perfect, triple });
  }
}
