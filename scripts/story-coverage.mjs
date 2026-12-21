#!/usr/bin/env node
/**
 * 故事覆盖离线功能回归。
 *
 * 先在待测工作树执行 npm run build，再从其根目录运行：
 *   node scripts/story-coverage.mjs [--stories] [--turns=N]
 *
 * --turns=N 设置每局最大回合数（正整数，默认 30，保持旧基线口径）；100 用于长局复测。
 * --stories 只给新局传入 createGame options.storyEvents=true；没有该选项的旧构建会忽略它。
 * story-* 主事件与 story-*-return 回访事件都按 STORY_PREFIX 计入独立覆盖与次数。
 *
 * 固定三内置世界 + urban-project（显式 urbanProjectLive），各 200 种子、每局默认最多 30 回合，
 * 走真实 LocalDriver 手动 + 看海路径；从当前目录 dist 读取，不访问网络或付费 API。
 *
 * 指标（每配置汇总 200 局）：
 * - turns：实际回合数；events：非间奏事件次数；interludes：quiet-interlude 次数。
 * - idRepeatRate：同局重复 eventId 的次数 / events。
 * - bodyRepeatRate：同局重复正文（narration）的次数 / events。
 * - near3RepeatRate：同局重复 eventId 且上次同 ID 距本次 <=3 回合的次数 / events。
 * - interludeRate：interludes / turns；endingRate：status=ended 局数 / runs。
 * - fullLength：实际走满指定回合的局（含末回合结局），分母仍排除间奏。
 * - storyEvents：静态 eventPool 中 story- 新事件注册数、实际观测独立 ID 数、总次数与分 ID 次数。
 * - 另对每配置抽查种子 1 与 200 的手动待选，使用普通内存存储 saveGame/loadGameResult
 *   校验状态、待选、随机状态及首个选项结算一致。
 */
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const SEEDS = 200;
const turnsArg = process.argv.find((arg) => arg.startsWith('--turns='));
const MAX_TURNS = turnsArg ? Number(turnsArg.split('=')[1]) : 30;
if (!Number.isInteger(MAX_TURNS) || MAX_TURNS < 1) {
  console.error(`--turns 须为正整数，收到 ${turnsArg}`);
  process.exit(1);
}
const STORY_PREFIX = 'story-';
const STORIES = process.argv.includes('--stories');
const storyOptions = STORIES ? { storyEvents: true } : {};

const load = (name) => import(pathToFileURL(resolve('dist', `${name}.js`)));
const { applyChoice, applyAutoTurn, createGame, loadGameResult, saveGame } = await load('core/engine');
const { LocalDriver, isEventEligible } = await load('core/local-driver');
const { BUILTIN_WORLDS } = await load('scenarios/registry');
const driver = new LocalDriver();

const urban = BUILTIN_WORLDS.find(({ id }) => id === 'urban-life');
assert.ok(urban, 'BUILTIN_WORLDS 缺少 urban-life');
const configs = [
  ...BUILTIN_WORLDS.map(({ id, scenario }) => ({
    world: id,
    scenario,
    options: { growthRules: 'v2', ...storyOptions },
  })),
  {
    world: 'urban-project',
    scenario: urban.scenario,
    options: { growthRules: 'v2', urbanProjectLive: true, ...storyOptions },
  },
];

function memoryStorage() {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
}

function rate(numerator, denominator) {
  return denominator === 0 ? null : Number((numerator / denominator).toFixed(6));
}

function sortedCounts(counts) {
  return Object.fromEntries(
    [...counts.entries()].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  );
}

const worlds = [];

for (const config of configs) {
  const storyCounts = new Map();
  for (const event of config.scenario.eventPool) {
    if (event.id.startsWith(STORY_PREFIX)) storyCounts.set(event.id, storyCounts.get(event.id) ?? 0);
  }
  const registeredStatic = storyCounts.size;
  let turns = 0;
  let events = 0;
  let interludes = 0;
  let idRepeats = 0;
  let bodyRepeats = 0;
  let near3Repeats = 0;
  let endedRuns = 0;
  const full = { runs: 0, events: 0, idRepeats: 0, bodyRepeats: 0 };

  for (let seed = 1; seed <= SEEDS; seed++) {
    let state = createGame(config.scenario, 'local', seed, config.options);
    const eventsBefore = events;
    const seenIds = new Map();
    const seenBodies = new Set();

    while (state.status === 'playing' && state.turn < MAX_TURNS) {
      const pool = [
        ...config.scenario.eventPool,
        ...(config.scenario.buildDynamicEvents?.(state) ?? []),
      ].filter((event) => isEventEligible(state, config.scenario, event));
      const { presentation } = await driver.presentTurn(state, config.scenario);
      const { result, nextRngState } = await driver.presentAutoTurn(state, config.scenario);
      const eventId = presentation.eventId;
      assert.ok(eventId, `${config.world} seed ${seed}: 缺少事件 ID`);
      assert.ok(presentation.choices.length > 0, `${config.world} seed ${seed}: 待选没有选项`);
      assert.equal(result.eventId, eventId, `${config.world} seed ${seed}: 手动与看海事件不一致`);
      assert.ok(
        presentation.choices.some((choice) => choice.outcomeText === result.outcome),
        `${config.world} seed ${seed}: 看海选项不在手动待选中`,
      );

      turns++;
      if (eventId === 'quiet-interlude') {
        interludes++;
      } else {
        assert.ok(
          pool.some((event) => event.id === eventId),
          `${config.world} seed ${seed}: 非间奏事件 ${eventId} 不在合法候选池`,
        );
        events++;
        if (seenIds.has(eventId)) {
          idRepeats++;
          if (state.turn - seenIds.get(eventId) <= 3) near3Repeats++;
        }
        if (seenBodies.has(presentation.narration)) bodyRepeats++;
        seenBodies.add(presentation.narration);
        seenIds.set(eventId, state.turn);
        // story-* 主事件和 story-*-return 回访都按此前缀统计。
        if (eventId.startsWith(STORY_PREFIX)) {
          storyCounts.set(eventId, (storyCounts.get(eventId) ?? 0) + 1);
        }
      }

      state = applyAutoTurn(state, result, nextRngState, config.scenario);
    }
    if (state.status === 'ended') endedRuns++;
    if (state.turn === MAX_TURNS) {
      const count = events - eventsBefore;
      full.runs++;
      full.events += count;
      full.idRepeats += count - seenIds.size;
      full.bodyRepeats += count - seenBodies.size;
    }
  }

  worlds.push({
    world: config.world,
    runs: SEEDS,
    turns,
    events,
    interludes,
    endedRuns,
    idRepeats,
    idRepeatRate: rate(idRepeats, events),
    bodyRepeats,
    bodyRepeatRate: rate(bodyRepeats, events),
    near3Repeats,
    near3RepeatRate: rate(near3Repeats, events),
    interludeRate: rate(interludes, turns),
    endingRate: rate(endedRuns, SEEDS),
    fullLength: {
      ...full,
      idRepeatRate: rate(full.idRepeats, full.events),
      bodyRepeatRate: rate(full.bodyRepeats, full.events),
    },
    storyEvents: {
      registeredStatic,
      observedUnique: [...storyCounts.values()].filter((count) => count > 0).length,
      occurrences: [...storyCounts.values()].reduce((sum, count) => sum + count, 0),
      counts: sortedCounts(storyCounts),
    },
  });
}

const manualPendingSpotChecks = [];
for (const config of configs) {
  for (const seed of [1, SEEDS]) {
    const initial = createGame(config.scenario, 'local', seed, config.options);
    const { presentation, nextRngState } = await driver.presentTurn(initial, config.scenario);
    assert.ok(presentation.eventId, `${config.world} seed ${seed}: 手动待选缺少事件 ID`);
    assert.ok(presentation.choices.length > 0, `${config.world} seed ${seed}: 手动待选缺少选项`);
    const pendingState = { ...initial, pending: presentation, rngState: nextRngState };
    const storage = memoryStorage();
    const saved = saveGame(storage, 'story-coverage-spot', pendingState);
    assert.equal(saved.ok, true, `${config.world} seed ${seed}: 手动待选保存失败 ${saved.error ?? ''}`);
    const loaded = loadGameResult(storage, 'story-coverage-spot');
    assert.equal(loaded.status, 'ok', `${config.world} seed ${seed}: 手动待选读取失败 ${loaded.error ?? ''}`);
    assert.ok(loaded.value, `${config.world} seed ${seed}: 手动待选读取为空`);
    const restored = loaded.value;
    assert.deepEqual(restored, pendingState, `${config.world} seed ${seed}: 存读状态不一致`);
    assert.deepEqual(restored.pending, pendingState.pending, `${config.world} seed ${seed}: 待选不一致`);
    assert.equal(restored.rngState, pendingState.rngState, `${config.world} seed ${seed}: 随机状态不一致`);

    const choice = pendingState.pending.choices[0];
    const originalSettled = applyChoice(pendingState, choice, pendingState.rngState, config.scenario);
    const restoredSettled = applyChoice(restored, choice, restored.rngState, config.scenario);
    assert.deepEqual(restoredSettled, originalSettled, `${config.world} seed ${seed}: 待选结算不一致`);
    manualPendingSpotChecks.push({
      world: config.world,
      seed,
      eventId: presentation.eventId,
      choiceCount: presentation.choices.length,
      ok: true,
    });
  }
}

console.log(JSON.stringify({
  seeds: SEEDS,
  maxTurns: MAX_TURNS,
  storyPrefix: STORY_PREFIX,
  worlds,
  manualPendingSpotChecks,
}, null, 2));
