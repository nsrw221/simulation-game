// 先在待测工作区运行 npm test，再从该目录调用此脚本，可跨 worktree 对照。
// 每世界 30 个固定种子，每局最多 30 次看海结算。提前结局保留实际局长。
// 按 eventId 统计局内重复，间奏另计。动态候选不一定由人物触发。
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

const load = name => import(pathToFileURL(resolve('dist', name + '.js')));
const { createGame, applyAutoTurn } = await load('core/engine');
const { LocalDriver, isEventEligible } = await load('core/local-driver');
const { BUILTIN_WORLDS } = await load('scenarios/registry');
const driver = new LocalDriver();
const runs = 30;

for (const { id, scenario } of BUILTIN_WORLDS) {
  const hash = createHash('sha256');
  let turns = 0, unique = 0, repeat = 0, gaps = 0, pauses = 0, dynamic = 0;
  const stages = {};
  for (let seed = 1; seed <= runs; seed++) {
    let state = createGame(scenario, 'local', seed, { growthRules: 'v2' });
    const seen = new Map();
    while (state.turn < 30 && state.status === 'playing') {
      const extra = scenario.buildDynamicEvents?.(state) ?? [];
      const pool = [...scenario.eventPool, ...extra].filter(e => isEventEligible(state, scenario, e));
      const stage = state.characters[state.playerId].realmIndex;
      const counts = stages[stage] ??= { min: Infinity, max: 0 };
      counts.min = Math.min(counts.min, pool.length);
      counts.max = Math.max(counts.max, pool.length);

      const { presentation } = await driver.presentTurn(state, scenario);
      const { result, nextRngState } = await driver.presentAutoTurn(state, scenario);
      const eventId = presentation.eventId;
      assert.ok(eventId && presentation.choices.length);
      assert.equal(result.eventId, eventId);
      assert.ok(presentation.choices.some(c => c.outcomeText === result.outcome));
      if (eventId === 'quiet-interlude') {
        pauses++;
      } else {
        assert.ok(pool.some(e => e.id === eventId));
        if (extra.some(e => e.id === eventId)) dynamic++;
        if (seen.has(eventId)) {
          repeat++;
          gaps += state.turn - seen.get(eventId);
        } else {
          unique++;
        }
        seen.set(eventId, state.turn);
      }
      turns++;
      state = applyAutoTurn(state, result, nextRngState, scenario);
      hash.update(JSON.stringify([seed, presentation, result, nextRngState, state.flags, state.characters[state.playerId].stats]));
    }
  }
  console.log(JSON.stringify({
    id, turns, uniquePerRun: unique / runs, repeatRate: repeat / (unique + repeat || 1),
    avgGap: repeat ? gaps / repeat : null, pauses, dynamic, stages, hash: hash.digest('hex'),
  }));
}
