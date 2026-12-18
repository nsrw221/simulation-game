// npm test && node scripts/companion-replay.mjs
// 同一脚本可在 508d006 编译产物上复测。只读取本地规则，不使用玩家存档。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { applyAutoTurn, createGame } from '../dist/core/engine.js';
import { LocalDriver } from '../dist/core/local-driver.js';
import { GameSession } from '../dist/core/session.js';
import { classifyCompanionGoal } from '../dist/scenarios/cultivation.js';
import { getBuiltinScenario } from '../dist/scenarios/registry.js';

const scenario = getBuiltinScenario('cultivation');
const trace = createHash('sha256');
const record = value => trace.update(JSON.stringify(value) + '\n');
const scenes = new Map();
const counts = new Map();
let interludes = 0;

// 排除每局随机标识、静态世界定义和展示文本。待选在生成时单独采集。
function recordState({ runId, worldSnapshot, log, timeline, pending, ...state }) {
  record(state);
}

class ReplayDriver extends LocalDriver {
  async presentTurn(state, scenario, options) {
    const turn = await super.presentTurn(state, scenario, options);
    const { eventId, title, choices } = turn.presentation;
    record([eventId, turn.nextRngState, choices.map(({ id, effect }) => [id, effect])]);
    if (eventId === 'quiet-interlude') interludes++;
    if (eventId === 'companion-request') {
      const npc = state.characters[choices[0].effect.npcEffects[0].npcId];
      const motive = classifyCompanionGoal(npc.goal);
      const realm = state.characters[state.playerId].realmIndex;
      const key = motive + '/' + (realm < 2 ? 'early' : realm === 2 ? 'foundation' : 'advanced');
      counts.set(motive, (counts.get(motive) ?? 0) + 1);
      if (!scenes.has(key)) scenes.set(key, new Set());
      scenes.get(key).add(title);
    }
    return turn;
  }
}

const driver = new ReplayDriver();
for (let seed = 1; seed <= 24; seed++) {
  let state = createGame(scenario, 'local', seed);
  for (let i = 0; i < 150 && state.status === 'playing'; i++) {
    const { result, nextRngState } = await driver.presentAutoTurn(state, scenario);
    record(result.effect);
    state = applyAutoTurn(state, result, nextRngState, scenario);
    recordState(state);
  }
}
console.log('月推进看海', Object.fromEntries(counts), '间奏', interludes,
  '情境', scenes.size, '标题', new Set([...scenes.values()].flatMap(set => [...set])).size);
assert.equal(scenes.size, 9);
assert.deepEqual(Object.fromEntries(counts), { cultivation: 29, guard: 25, livelihood: 8 });

async function manual(seed, target, expected) {
  const storage = new Map();
  const session = new GameSession({
    storage: {
      getItem: key => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
      removeItem: key => storage.delete(key),
    },
    saveKey: 'replay', initialWorldId: scenario.id,
    resolveScenario: () => scenario, createDriver: () => driver,
  });
  const start = await session.start('local', false, state => ({
    ...state, seed, rngState: seed, timeUnit: 'year',
  }));
  assert.ok(start.ok, start.error);
  for (let i = 1; i <= Math.max(...Object.keys(expected)); i++) {
    const { pending } = session.getState();
    const choice = pending.choices[0];
    if (expected[i]) {
      assert.equal(pending.eventId, 'companion-request');
      assert.equal(choice.id, expected[i]);
      console.log({ seed, target, turn: i, title: pending.title });
    }
    const result = await session.choose(choice.id);
    assert.ok(result.ok, result.error);
    const state = session.getState();
    recordState(state);
    const player = state.characters[state.playerId];
    if (state.status === 'playing' && player.stats.spirit >= 30 && player.realmIndex < target) {
      const attempt = session.breakthrough();
      assert.ok(attempt.ok, attempt.error);
      recordState(session.getState());
    }
  }
  session.dispose();
}

await manual(3, 0, { 33: 'join-trip', 56: 'help-inquire' });
await manual(2, 2, { 55: 'help-inquire', 71: 'join-trip' });
await manual(1, 3, { 24: 'help-inquire' });
await manual(3, 3, { 59: 'join-trip' });
assert.equal(scenes.size, 15);
const digest = trace.digest('hex');
console.log('全部情境', scenes.size, '规则轨迹', digest);
assert.equal(digest, '34a0a10be8226c8ee04230f56ba0f7d751a80c63e64bc39d8c058beab8944d1c',
  '与 v0.7.1 的选项、效果、随机或结算轨迹不一致');

// 在接入后的版本追加 --scenes，同时核验每次求助的实际标题。
if (process.argv.includes('--scenes')) {
  const titles = {
    cultivation: ['行气关口', '稳脉之法', '凝丹养婴'],
    exploration: ['近郊旧路', '遗迹机关', '秘境探幽'],
    livelihood: ['守铺帮工', '药铺进货', '灵材贸易'],
    relationship: ['渡口打听', '故人回信', '南地寻亲'],
    guard: ['门槛闲话', '守山见闻', '局势对谈'],
  };
  for (const [motive, names] of Object.entries(titles)) {
    for (const [index, band] of ['early', 'foundation', 'advanced'].entries()) {
      const key = motive + '/' + band;
      assert.ok(scenes.has(key), key);
      for (const title of scenes.get(key)) assert.equal(title.split(' · ')[2], names[index], key);
    }
  }
}
