import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  applyAutoTurn, attemptBreakthrough, commitGrowthBreakthrough, consolidateGrowth, createGame,
  previewGrowthBreakthrough, trainGrowth,
} from './core/engine.js';
import { adjudicateAction } from './core/free-action.js';
import { nextRandom } from './core/rng.js';
import {
  BREAKTHROUGH_BASE_SUCCESS, BREAKTHROUGH_RETREAT_WEEKS, BREAKTHROUGH_SPIRIT_COSTS,
  CULTIVATION_REQUIREMENTS_UNITS, FAILURE_LIFESPAN_PENALTY, FAILURE_RECOVERY_WEEKS,
  FAILURE_SPIRIT_PENALTY, GROWTH_RULES_VERSION, GROWTH_STAT_CAPACITY, breakthroughChance,
  failureTypeForRoll, isGrowthRulesState,
} from './core/growth-rules.js';
import { decodeWorldState, loadGameResult, saveGame } from './core/save.js';
import { clampGrowthStat, statCapacity } from './core/stat-capacity.js';
import type { KeyValueStorage } from './core/storage.js';
import type { GrowthState, TimeUnit, WorldState } from './core/types.js';
import { cultivationScenario } from './scenarios/cultivation.js';
import { getBuiltinScenario } from './scenarios/registry.js';

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function growthOf(state: WorldState): GrowthState {
  assert.ok(state.growth, 'expected growth state');
  return state.growth;
}

function freshGrowth(seed = 1, unit: TimeUnit = 'month'): WorldState {
  const state = createGame(cultivationScenario, 'local', seed, { growthRules: 'v2' });
  state.timeUnit = unit;
  return state;
}

function setDate(state: WorldState, year: number, month: number, week: number): void {
  state.year = year;
  state.month = month;
  state.week = week;
}

function readyState(seed: number): WorldState {
  const state = freshGrowth(seed);
  const growth = growthOf(state);
  const player = state.characters[state.playerId];
  growth.cultivation = CULTIVATION_REQUIREMENTS_UNITS[player.realmIndex];
  growth.prepared = true;
  growth.consolidated = false;
  growth.breathWeeks = 0;
  player.stats = { health: 80, spirit: 40, comprehension: 50, mindset: 50 };
  return state;
}

function findRoll(min: number, max: number): { seed: number; roll: number } {
  for (let seed = 1; seed < 200000; seed += 1) {
    const { value } = nextRandom(seed);
    if (value >= min && value < max) return { seed, roll: value };
  }
  throw new Error(`没有找到 [${min}, ${max}) 的掷骰`);
}

function ordinary(state: WorldState, nextRngState = state.rngState): WorldState {
  return applyAutoTurn(state, { title: '测试', narration: '测试', effect: {} }, nextRngState, cultivationScenario);
}

function envelope(payload: unknown): string {
  return JSON.stringify({
    format: 'simulation-game/envelope',
    envelopeVersion: 1,
    savedAt: new Date(0).toISOString(),
    payload,
  });
}

test('成长规则与 v2 旧局、非内置世界隔离', () => {
  const legacy = createGame(cultivationScenario, 'local', 1);
  assert.equal(legacy.version, 2);
  assert.equal(isGrowthRulesState(legacy), false);
  assert.equal(legacy.growth, undefined);
  assert.equal(legacy.growthRules, undefined);

  const growth = freshGrowth(1);
  assert.equal(growth.version, 4);
  assert.equal(growth.growthRules, GROWTH_RULES_VERSION);
  assert.equal(isGrowthRulesState(growth), true);
  assert.deepEqual(growthOf(growth), { cultivation: 0, prepared: false, consolidated: false, breathWeeks: 0 });

  for (const worldId of ['urban-life', 'fantasy-adventure']) {
    const scenario = getBuiltinScenario(worldId);
    assert.ok(scenario);
    const state = createGame(scenario, 'local', 2, { growthRules: 'v2' });
    assert.equal(state.version, 2);
    assert.equal(isGrowthRulesState(state), false);
    assert.equal(state.growth, undefined);
  }
});

test('容量表按境界驱动且仅对带显式成长标记的内置修仙局生效', () => {
  const state = freshGrowth(1);
  const player = state.characters[state.playerId];
  for (let realm = 0; realm <= 5; realm += 1) {
    player.realmIndex = realm;
    for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
      assert.equal(statCapacity(state, player, key), GROWTH_STAT_CAPACITY[realm]);
    }
  }
  player.realmIndex = 1;
  const growthNpc = Object.values(state.characters).find((character) => character.id !== state.playerId)!;
  growthNpc.realmIndex = 2;
  assert.equal(statCapacity(state, growthNpc, 'health'), 125);

  const legacy = createGame(cultivationScenario, 'local', 1);
  legacy.characters[legacy.playerId].realmIndex = 4;
  assert.equal(statCapacity(legacy, legacy.characters[legacy.playerId], 'health'), 100);

  const urban = createGame(getBuiltinScenario('urban-life')!, 'local', 1);
  const urbanPlayer = urban.characters[urban.playerId];
  urbanPlayer.realmIndex = 5;
  assert.equal(statCapacity(urban, urbanPlayer, 'health'), 100);

  // 显式标记才切规则分支；仅有版本号不触发。
  const markerOnly = { scenarioId: 'cultivation', version: 4 as const };
  assert.equal(statCapacity(markerOnly, player, 'health'), 100);
  const markerWithVersion = { scenarioId: 'cultivation', version: 4 as const, growthRules: 'v2' as const };
  assert.equal(statCapacity(markerWithVersion, player, 'health'), 110);
});

test('70% 软上限对正向成长线性递减、负向不缩放，旧局保持 100 硬上限', () => {
  const state = freshGrowth(1);
  const player = state.characters[state.playerId];

  player.stats.health = 80;
  assert.equal(clampGrowthStat(state, player, 'health', 90, cultivationScenario), 87);
  assert.equal(clampGrowthStat(state, player, 'health', 110, cultivationScenario), 100);
  assert.equal(clampGrowthStat(state, player, 'health', 70, cultivationScenario), 70);

  player.stats.health = 70;
  assert.equal(clampGrowthStat(state, player, 'health', 80, cultivationScenario), 80);
  player.stats.health = 99;
  assert.equal(clampGrowthStat(state, player, 'health', 100, cultivationScenario), 99);
  player.stats.health = 100;
  assert.equal(clampGrowthStat(state, player, 'health', 110, cultivationScenario), 100);

  // 境界提升后容量是 110，仍按容量软上限处理。
  player.realmIndex = 1;
  player.stats.health = 100;
  assert.equal(clampGrowthStat(state, player, 'health', 110, cultivationScenario), 103);

  const legacy = createGame(cultivationScenario, 'local', 1);
  legacy.characters[legacy.playerId].stats.health = 80;
  assert.equal(
    clampGrowthStat(legacy, legacy.characters[legacy.playerId], 'health', 90, cultivationScenario),
    90,
  );
});

test('v2/v4 存读档兼容：v4 保留修为状态和容量内的高属性，v2 不静默升级', () => {
  const legacy = createGame(cultivationScenario, 'local', 7);
  legacy.characters[legacy.playerId].realmIndex = 1;
  legacy.characters[legacy.playerId].stats.comprehension = 150;
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'legacy', legacy).ok, true);
  const loadedLegacy = loadGameResult(storage, 'legacy').value!;
  assert.equal(loadedLegacy.version, 2);
  assert.equal(isGrowthRulesState(loadedLegacy), false);
  assert.equal(loadedLegacy.growth, undefined);
  assert.equal(loadedLegacy.characters[loadedLegacy.playerId].stats.comprehension, 100);

  const growth = freshGrowth(8);
  const player = growth.characters[growth.playerId];
  player.realmIndex = 1;
  growth.growth!.cultivation = 192;
  growth.growth!.prepared = true;
  growth.growth!.consolidated = true;
  growth.growth!.breathWeeks = 3;
  player.stats = { health: 110, spirit: 109, comprehension: 105, mindset: 110 };
  assert.equal(saveGame(storage, 'growth', growth).ok, true);
  const loadedGrowth = loadGameResult(storage, 'growth').value!;
  assert.equal(loadedGrowth.version, 4);
  assert.equal(loadedGrowth.growthRules, 'v2');
  assert.deepEqual(loadedGrowth.growth, growth.growth);
  assert.deepEqual(loadedGrowth.characters[loadedGrowth.playerId].stats, player.stats);
});

test('v4 解码拒绝缺标记、缺成长字段、损坏恢复记录和非修仙场景', () => {
  const state = structuredClone(freshGrowth(1));
  const raw = JSON.parse(JSON.stringify(state)) as Record<string, unknown>;
  const withoutMarker = structuredClone(raw);
  delete withoutMarker.growthRules;
  assert.equal(decodeWorldState(withoutMarker), null);

  const wrongMarker = structuredClone(raw);
  wrongMarker.growthRules = 'v9';
  assert.equal(decodeWorldState(wrongMarker), null);

  const wrongWorld = structuredClone(raw);
  wrongWorld.scenarioId = 'urban-life';
  assert.equal(decodeWorldState(wrongWorld), null);

  const missingGrowth = structuredClone(raw);
  delete missingGrowth.growth;
  assert.equal(decodeWorldState(missingGrowth), null);

  const recovery = {
    ...raw,
    growth: { cultivation: 0, prepared: false, consolidated: false, breathWeeks: 0, recovery: { kind: 'qi', remainingWeeks: 2 } },
  };
  assert.equal(decodeWorldState(recovery), null);
  const badKind = {
    ...raw,
    growth: { cultivation: 0, prepared: false, consolidated: false, breathWeeks: 0, recovery: { kind: 'unknown', remainingWeeks: 1 } },
  };
  assert.equal(decodeWorldState(badKind), null);
});

test('v3 与大于 4 的存档保留原档并报「版本较新或不受支持」，拒绝覆盖', () => {
  const good = freshGrowth(1);
  const storage = memoryStorage();
  for (const version of [3, 5, 99]) {
    const original = envelope({ ...good, version });
    storage.setItem('save', original);
    storage.setItem('save:backup', envelope(good));
    const loaded = loadGameResult(storage, 'save');
    assert.equal(loaded.status, 'unsupported');
    assert.equal(loaded.value, null);
    assert.match(loaded.error ?? '', /存档版本较新或不受支持/);
    assert.equal(storage.getItem('save'), original, '加载不应改动未知版本原档');

    const saved = saveGame(storage, 'save', good);
    assert.equal(saved.ok, false);
    assert.match(saved.error ?? '', /版本较新或不受支持/);
    assert.equal(storage.getItem('save'), original, '拒写后原档必须仍在');
    assert.equal(storage.getItem('save:backup'), envelope(good));
  }
  assert.equal(decodeWorldState({ ...good, version: 3 }), null);
});

test('五境表驱动：成本、闭关周、基础把握与失败代价按当前境索引生效', () => {
  const success = findRoll(0, 0.2);
  for (let realm = 0; realm < 5; realm += 1) {
    const state = freshGrowth(success.seed);
    const player = state.characters[state.playerId];
    const growth = growthOf(state);
    player.realmIndex = realm;
    const capacity = GROWTH_STAT_CAPACITY[realm];
    player.stats = {
      health: 80,
      spirit: 100,
      comprehension: Math.floor(capacity / 2),
      mindset: Math.floor(capacity / 2),
    };
    growth.cultivation = CULTIVATION_REQUIREMENTS_UNITS[realm];
    growth.prepared = true;
    const preview = previewGrowthBreakthrough(state, cultivationScenario);
    assert.equal(preview.allowed, true);
    assert.equal(preview.chance.base, BREAKTHROUGH_BASE_SUCCESS[realm]);
    assert.equal(preview.spiritCost, BREAKTHROUGH_SPIRIT_COSTS[realm]);
    assert.equal(preview.retreatWeeks, BREAKTHROUGH_RETREAT_WEEKS[realm]);
    assert.equal(preview.failure.spiritPenalty, FAILURE_SPIRIT_PENALTY[realm]);
    assert.equal(preview.failure.lifespanPenalty, FAILURE_LIFESPAN_PENALTY[realm]);
    assert.equal(preview.failure.recoveryWeeks, FAILURE_RECOVERY_WEEKS[realm]);
    assert.equal(
      preview.chance.probability,
      breakthroughChance(player, realm, false).probability,
    );
    const result = commitGrowthBreakthrough(state, cultivationScenario);
    assert.equal(result.ok, true);
    assert.equal(result.success, true);
    assert.equal(result.state.characters[result.state.playerId].realmIndex, realm + 1);
    assert.equal(growthOf(result.state).cultivation, 0);
    assert.equal(growthOf(result.state).prepared, false);
    assert.equal(growthOf(result.state).consolidated, false);
    assert.equal(result.state.rngState, nextRandom(state.rngState).nextState, '每次确认只消耗一枚突破骰');
  }
});

test('多维概率按容量归一、合计限 ±8、巩固 +8 且最终夹取到 95%', () => {
  const zero = breakthroughChance(
    { stats: { health: 80, spirit: 30, comprehension: 50, mindset: 50 } },
    0,
    false,
  );
  assert.equal(zero.base, 0.85);
  assert.equal(zero.statAdjustment, 0);
  assert.equal(zero.probability, 0.85);

  const high = breakthroughChance(
    { stats: { health: 80, spirit: 30, comprehension: 100, mindset: 100 } },
    0,
    false,
  );
  assert.equal(high.comprehensionAdjustment, 0.075);
  assert.equal(high.mindsetAdjustment, 0.05);
  assert.equal(high.statAdjustment, 0.08);
  assert.ok(Math.abs(high.probability - 0.93) < 1e-12);

  const capped = breakthroughChance(
    { stats: { health: 80, spirit: 30, comprehension: 100, mindset: 100 } },
    0,
    true,
  );
  assert.equal(capped.consolidationAdjustment, 0.08);
  assert.ok(Math.abs(capped.unclamped - 1.01) < 1e-12);
  assert.equal(capped.probability, 0.95);
  assert.equal(capped.maximum, 0.95);
  assert.equal(capped.minimum, 0.25);
});

test('失败类型由同一枚骰子的剩余区间按 60/30/10 映射', () => {
  assert.equal(failureTypeForRoll(0.85, 0.85 + 0.15 * 0.1), 'qi');
  assert.equal(failureTypeForRoll(0.85, 0.85 + 0.15 * 0.61), 'meridian');
  assert.equal(failureTypeForRoll(0.85, 0.85 + 0.15 * 0.91), 'heart');
  assert.equal(failureTypeForRoll(0.6, 0.6 + 0.4 * 0.59), 'qi');
  assert.equal(failureTypeForRoll(0.6, 0.6 + 0.4 * 0.3), 'qi');
});

test('法门预检只读；缺项（修为/准备/灵力/气血/恢复/世界/满境）会阻止提交', () => {
  const base = readyState(1);
  const before = structuredClone(base);
  const preview = previewGrowthBreakthrough(base, cultivationScenario);
  assert.deepEqual(base, before);
  assert.equal(preview.allowed, true);
  assert.equal(preview.chance.probability, 0.85);
  assert.equal(preview.discardPending, false);

  const cases: Array<[string, (state: WorldState) => void]> = [
    ['准备', (state) => { growthOf(state).prepared = false; }],
    ['修为', (state) => { growthOf(state).cultivation = 0; }],
    ['灵力', (state) => { state.characters[state.playerId].stats.spirit = 14; }],
    ['气血', (state) => { state.characters[state.playerId].stats.health = 24; }],
    ['恢复', (state) => { growthOf(state).recovery = { kind: 'qi', remainingWeeks: 1 }; }],
    ['最高境界', (state) => { state.characters[state.playerId].realmIndex = 5; }],
  ];
  for (const [label, mutate] of cases) {
    const state = structuredClone(base);
    mutate(state);
    const checked = previewGrowthBreakthrough(state, cultivationScenario);
    assert.equal(checked.allowed, false, label);
    assert.ok(checked.missing.some((item) => item.includes(label)), `${label} 应出现在缺项中`);
    const attempted = commitGrowthBreakthrough(state, cultivationScenario);
    assert.equal(attempted.ok, false);
    assert.equal(attempted.state, state);
  }

  const forbidden = { ...cultivationScenario, allowBreakthrough: false };
  const denied = previewGrowthBreakthrough(base, forbidden);
  assert.equal(denied.allowed, false);
  assert.ok(denied.missing.some((item) => item.includes('世界')));
  assert.equal(commitGrowthBreakthrough(base, forbidden).ok, false);
  assert.throws(() => attemptBreakthrough(base, cultivationScenario), /预览|确认/);
});

test('成功突破消耗已付灵力、推进闭关周、延寿回血并清零修为准备', () => {
  const success = findRoll(0, 0.5);
  const state = readyState(success.seed);
  const player = state.characters[state.playerId];
  const growth = growthOf(state);
  const beforeRng = state.rngState;
  const result = commitGrowthBreakthrough(state, cultivationScenario);
  assert.equal(result.ok, true);
  assert.equal(result.success, true);
  assert.equal(growthOf(state).cultivation, 48, '引擎不应原地修改旧状态');
  assert.equal(result.state.characters[result.state.playerId].realmIndex, 1);
  assert.equal(result.state.characters[result.state.playerId].lifespan, 110);
  assert.equal(result.state.characters[result.state.playerId].stats.spirit, 25);
  assert.equal(growthOf(result.state).cultivation, 0);
  assert.equal(growthOf(result.state).prepared, false);
  assert.equal(growthOf(result.state).consolidated, false);
  assert.equal(growthOf(result.state).recovery, undefined);
  assert.equal(result.state.week, 2);
  assert.equal(result.state.rngState, nextRandom(beforeRng).nextState);
  assert.ok(result.state.timeline.some((entry) => entry.title === '闭关突破' && /成功/.test(entry.outcome ?? '')));
  assert.equal(player.stats.health, 80);
});

test('失败不扣旧 health/mindset，追加灵力寿元并进入对应恢复周；寿元可触发寿终', () => {
  const failure = findRoll(0.85, 1);
  const state = readyState(failure.seed);
  const player = state.characters[state.playerId];
  const result = commitGrowthBreakthrough(state, cultivationScenario);
  assert.equal(result.ok, true);
  assert.equal(result.success, false);
  const failedPlayer = result.state.characters[result.state.playerId];
  const kind = failureTypeForRoll(0.85, failure.roll);
  assert.equal(failedPlayer.stats.spirit, 24);
  assert.equal(failedPlayer.lifespan, 79);
  assert.equal(failedPlayer.stats.health, 80);
  assert.equal(failedPlayer.stats.mindset, 50);
  assert.equal(growthOf(result.state).cultivation, 48);
  assert.equal(growthOf(result.state).prepared, true);
  assert.equal(growthOf(result.state).recovery?.kind, kind);
  assert.equal(growthOf(result.state).recovery?.remainingWeeks, 1);
  assert.equal(result.state.rngState, nextRandom(state.rngState).nextState);
  assert.ok(result.state.timeline.some((entry) => /突破失败/.test(entry.outcome ?? '')));

  const dying = readyState(failure.seed);
  dying.characters[dying.playerId].age = 79;
  dying.characters[dying.playerId].lifespan = 80;
  const dead = commitGrowthBreakthrough(dying, cultivationScenario);
  assert.equal(dead.success, false);
  assert.equal(dead.state.status, 'ended');
  assert.match(dead.state.ending ?? '', /寿终/);
});

test('4 周巩固只在已准备且未巩固时可用，耗 4 周、不累积修为并提升把握', () => {
  const state = freshGrowth(2);
  const player = state.characters[state.playerId];
  const growth = growthOf(state);
  growth.prepared = true;
  player.stats.spirit = 10;
  const beforeRng = state.rngState;
  const first = consolidateGrowth(state, cultivationScenario);
  assert.equal(first.ok, true);
  assert.equal(first.elapsedWeeks, 4);
  assert.equal(first.state.month, 2);
  assert.equal(first.state.week, 1);
  assert.equal(first.state.turn, 1);
  assert.equal(growthOf(first.state).cultivation, 0);
  assert.equal(growthOf(first.state).consolidated, true);
  assert.equal(first.state.rngState, beforeRng);
  assert.equal(first.state.characters[first.state.playerId].stats.spirit, 18);
  assert.equal(consolidateGrowth(first.state, cultivationScenario).ok, false);

  const preview = previewGrowthBreakthrough(first.state, cultivationScenario);
  assert.equal(preview.consolidation.available, false);
  assert.equal(preview.consolidated, true);

  const unprepared = freshGrowth(2);
  assert.equal(consolidateGrowth(unprepared, cultivationScenario).ok, false);
});

test('巩固完成记录按完成时同一属性计算实际把握增益（85→93、93→95）', () => {
  const normal = readyState(2);
  const normalPlayer = normal.characters[normal.playerId];
  assert.equal(
    Number((breakthroughChance(normalPlayer, normalPlayer.realmIndex, false).probability * 100).toFixed(1)),
    85,
  );
  assert.equal(
    Number((breakthroughChance(normalPlayer, normalPlayer.realmIndex, true).probability * 100).toFixed(1)),
    93,
  );
  const normalRng = normal.rngState;
  const normalResult = consolidateGrowth(normal, cultivationScenario);
  assert.equal(normalResult.ok, true);
  assert.match(normalResult.summary ?? '', /提升 8 个百分点/);
  assert.match(normalResult.state.timeline.at(-1)?.outcome ?? '', /提升 8 个百分点/);
  assert.equal(normalResult.state.rngState, normalRng);
  assert.equal(growthOf(normalResult.state).consolidated, true);

  const capped = readyState(2);
  const cappedPlayer = capped.characters[capped.playerId];
  cappedPlayer.stats.comprehension = 100;
  cappedPlayer.stats.mindset = 100;
  assert.equal(
    Number((breakthroughChance(cappedPlayer, cappedPlayer.realmIndex, false).probability * 100).toFixed(1)),
    93,
  );
  assert.equal(
    Number((breakthroughChance(cappedPlayer, cappedPlayer.realmIndex, true).probability * 100).toFixed(1)),
    95,
  );
  const cappedRng = capped.rngState;
  const cappedResult = consolidateGrowth(capped, cultivationScenario);
  assert.equal(cappedResult.ok, true);
  assert.match(cappedResult.summary ?? '', /提升 2 个百分点/);
  assert.match(cappedResult.state.timeline.at(-1)?.outcome ?? '', /提升 2 个百分点/);
  assert.doesNotMatch(cappedResult.summary ?? '', /提升 8 个百分点/);
  assert.equal(cappedResult.state.rngState, cappedRng);
  assert.equal(growthOf(cappedResult.state).consolidated, true);
});

test('巩固跨年时按完成时同一属性记录实际增益，而非起始值或固定 8', () => {
  const state = readyState(2);
  setDate(state, 1, 12, 2);
  const startPlayer = state.characters[state.playerId];
  assert.equal(
    Number((breakthroughChance(startPlayer, startPlayer.realmIndex, false).probability * 100).toFixed(1)),
    85,
  );
  // 内置年度演化会通过同行者赠礼/流言改变悟性或心性；这里固定一次跨年属性变化，锁定完成时取值。
  const crossYearScenario = {
    ...cultivationScenario,
    evolveYear: (yearState: WorldState) => {
      const yearPlayer = yearState.characters[yearState.playerId];
      yearPlayer.stats.comprehension = 100;
      yearPlayer.stats.mindset = 100;
      return [];
    },
  };
  const beforeRng = state.rngState;
  const result = consolidateGrowth(state, crossYearScenario);
  assert.equal(result.ok, true);
  assert.equal(result.elapsedWeeks, 4);
  assert.equal(result.state.year, 2);
  assert.equal(result.state.month, 1);
  assert.equal(result.state.week, 2);
  assert.equal(result.state.status, 'playing');
  assert.equal(result.state.characters[result.state.playerId].age, 17);
  assert.equal(growthOf(result.state).consolidated, true);
  assert.equal(result.state.rngState, beforeRng);
  const completedPlayer = result.state.characters[result.state.playerId];
  assert.equal(
    Number((breakthroughChance(completedPlayer, completedPlayer.realmIndex, false).probability * 100).toFixed(1)),
    93,
  );
  assert.equal(
    Number((breakthroughChance(completedPlayer, completedPlayer.realmIndex, true).probability * 100).toFixed(1)),
    95,
  );
  assert.match(result.summary ?? '', /提升 2 个百分点/);
  assert.doesNotMatch(result.summary ?? '', /提升 8 个百分点/);
});

test('巩固走到 4 周年界却因寿终中断时，只记录中断不写完成增益', () => {
  const state = readyState(2);
  setDate(state, 1, 12, 1);
  const player = state.characters[state.playerId];
  player.age = 79;
  player.lifespan = 80;
  const beforeRng = state.rngState;
  const result = consolidateGrowth(state, cultivationScenario);
  assert.equal(result.ok, true);
  assert.equal(result.elapsedWeeks, 4);
  assert.equal(result.ended, true);
  assert.equal(result.state.status, 'ended');
  assert.match(result.state.ending ?? '', /寿终/);
  assert.equal(result.state.year, 2);
  assert.equal(result.state.month, 1);
  assert.equal(result.state.week, 1);
  assert.equal(result.state.characters[result.state.playerId].age, 80);
  assert.equal(growthOf(result.state).consolidated, false);
  assert.match(result.summary ?? '', /计划 4 周，实际 4 周/);
  assert.doesNotMatch(result.summary ?? '', /提升/);
  assert.doesNotMatch(result.state.timeline.at(-1)?.outcome ?? '', /提升/);
  assert.equal(result.state.rngState, beforeRng);
});

test('专修先完成准备再推进到修为上限，按整周真实耗时且截断溢出', () => {
  const state = freshGrowth(3);
  setDate(state, 1, 1, 1);
  state.characters[state.playerId].stats.spirit = 30;
  const beforeRng = state.rngState;
  const prepared = trainGrowth(state, cultivationScenario);
  assert.equal(prepared.ok, true);
  assert.equal(prepared.elapsedWeeks, 1);
  assert.equal(prepared.target, 'prepared');
  assert.equal(prepared.state.week, 2);
  assert.equal(prepared.state.turn, 1);
  assert.equal(growthOf(prepared.state).prepared, true);
  assert.equal(growthOf(prepared.state).cultivation, 4);
  assert.equal(prepared.state.rngState, beforeRng);
  assert.equal(prepared.state.characters[prepared.state.playerId].stats.spirit, 30);

  const full = trainGrowth(prepared.state, cultivationScenario);
  assert.equal(full.ok, true);
  assert.equal(full.target, 'requirement');
  assert.equal(full.elapsedWeeks, 11);
  assert.equal(full.state.month, 4);
  assert.equal(full.state.week, 1);
  assert.equal(growthOf(full.state).cultivation, 48);
  assert.equal(full.state.turn, 2);
  assert.equal(full.state.rngState, beforeRng);
  assert.equal(full.state.characters[full.state.playerId].stats.spirit, 54);
  assert.equal(trainGrowth(full.state, cultivationScenario).ok, false);

  const almost = readyState(3);
  growthOf(almost).cultivation = 46;
  almost.characters[almost.playerId].stats.spirit = 30;
  const clipped = trainGrowth(almost, cultivationScenario);
  assert.equal(clipped.ok, true);
  assert.equal(clipped.target, 'requirement');
  assert.equal(clipped.elapsedWeeks, 1);
  assert.equal(growthOf(clipped.state).cultivation, 48);
});

test('专修按整周跨月/季/年推进并保留周位置；中途寿终即停，不补足整年', () => {
  const month = freshGrowth(4);
  growthOf(month).prepared = true;
  growthOf(month).cultivation = 8;
  setDate(month, 1, 1, 3);
  month.timeUnit = 'month';
  const monthResult = trainGrowth(month, cultivationScenario);
  assert.equal(monthResult.elapsedWeeks, 10);
  assert.equal(monthResult.state.month, 4);
  assert.equal(monthResult.state.week, 1);

  const quarter = freshGrowth(4);
  growthOf(quarter).prepared = true;
  growthOf(quarter).cultivation = 8;
  setDate(quarter, 1, 1, 3);
  quarter.timeUnit = 'quarter';
  const quarterResult = trainGrowth(quarter, cultivationScenario);
  assert.equal(quarterResult.elapsedWeeks, 10);
  assert.equal(quarterResult.state.month, 4);
  assert.equal(quarterResult.state.week, 1);

  const year = freshGrowth(4);
  growthOf(year).prepared = true;
  growthOf(year).cultivation = 18; // 还差 30 单位，整周需 8 周
  setDate(year, 1, 12, 2);
  year.timeUnit = 'year';
  const yearResult = trainGrowth(year, cultivationScenario);
  assert.equal(yearResult.elapsedWeeks, 8);
  assert.equal(yearResult.state.year, 2);
  assert.equal(yearResult.state.month, 2);
  assert.equal(yearResult.state.week, 2);
  assert.equal(yearResult.state.characters[yearResult.state.playerId].age, 17);

  const dying = freshGrowth(4);
  const player = dying.characters[dying.playerId];
  growthOf(dying).prepared = true;
  setDate(dying, 1, 11, 1);
  player.age = 79;
  player.lifespan = 80;
  const death = trainGrowth(dying, cultivationScenario);
  assert.equal(death.ok, true);
  assert.equal(death.ended, true);
  assert.equal((death.elapsedWeeks ?? 0) < 12, true, '应在年界寿终处提前停止');
  assert.equal(death.state.status, 'ended');
  assert.match(death.state.ending ?? '', /寿终/);
});

test('普通行动按整周覆盖 4/12/48 周、保留月内周位置，修为 +0.5/周、吐纳每 4 周 +8', () => {
  const month = freshGrowth(5);
  setDate(month, 1, 1, 3);
  month.timeUnit = 'month';
  month.characters[month.playerId].stats.spirit = 10;
  const monthResult = ordinary(month);
  assert.equal(monthResult.month, 2);
  assert.equal(monthResult.week, 3, 'month 推进 4 周必须保留周位置');
  assert.equal(monthResult.year, 1);
  assert.equal(growthOf(monthResult).cultivation, 8);
  assert.equal(growthOf(monthResult).breathWeeks, 0);
  assert.equal(monthResult.characters[monthResult.playerId].stats.spirit, 18);

  const quarter = freshGrowth(5);
  setDate(quarter, 1, 1, 2);
  quarter.timeUnit = 'quarter';
  const quarterResult = ordinary(quarter);
  assert.equal(quarterResult.month, 4);
  assert.equal(quarterResult.week, 2);
  assert.equal(growthOf(quarterResult).cultivation, 24);

  const year = freshGrowth(5);
  setDate(year, 1, 1, 2);
  year.timeUnit = 'year';
  const yearResult = ordinary(year);
  assert.equal(yearResult.year, 2);
  assert.equal(yearResult.month, 1);
  assert.equal(yearResult.week, 2);
  assert.equal(yearResult.characters[yearResult.playerId].age, 17);

  const legacy = createGame(cultivationScenario, 'local', 5);
  setDate(legacy, 1, 1, 3);
  legacy.timeUnit = 'month';
  const legacyResult = ordinary(legacy);
  assert.equal(legacyResult.month, 2);
  assert.equal(legacyResult.week, 1, '旧规则月推进仍重置周次');
  assert.equal(legacyResult.growth, undefined);
});

test('吐纳零头跨多个操作累计；恢复周随时间推进自然减少并可阻止再次突破', () => {
  const state = freshGrowth(6, 'week');
  const player = state.characters[state.playerId];
  player.stats.spirit = 10;
  let current = state;
  for (let week = 1; week <= 3; week += 1) {
    current = ordinary(current);
    assert.equal(growthOf(current).breathWeeks, week);
    assert.equal(current.characters[current.playerId].stats.spirit, 10);
  }
  current = ordinary(current);
  assert.equal(growthOf(current).breathWeeks, 0);
  assert.equal(current.characters[current.playerId].stats.spirit, 18);

  const recovering = freshGrowth(6, 'month');
  growthOf(recovering).recovery = { kind: 'heart', remainingWeeks: 5 };
  const afterMonth = ordinary(recovering);
  assert.equal(growthOf(afterMonth).recovery?.remainingWeeks, 1);
  const preview = previewGrowthBreakthrough(afterMonth, cultivationScenario);
  assert.equal(preview.allowed, false);
  assert.ok(preview.missing.some((item) => item.includes('恢复')));
  const afterWeek = ordinary(afterMonth);
  assert.equal(growthOf(afterWeek).recovery, undefined);
});

test('自由行动中修炼的旧无代价回灵在新规则被移除，旧规则保持原样', () => {
  const growth = freshGrowth(7);
  const roll = findRoll(0, 0.4);
  growth.rngState = roll.seed;
  const { resolution } = adjudicateActionForTest(growth, 'cultivate');
  assert.equal(resolution.effect.stats?.spirit, undefined);

  const legacy = createGame(cultivationScenario, 'local', 7);
  legacy.rngState = roll.seed;
  assert.equal(adjudicateActionForTest(legacy, 'cultivate').resolution.effect.stats?.spirit, 8);
});

function adjudicateActionForTest(state: WorldState, actionType: 'cultivate') {
  return adjudicateAction(state, cultivationScenario, {
    text: '修炼',
    actionType,
    approach: '修炼',
  });
}

test('新规则不能直走旧 attemptBreakthrough，普通行动也不附送旧自动突破', () => {
  const state = readyState(1);
  state.autoPlay = true;
  state.timeUnit = 'month';
  const after = ordinary(state);
  assert.equal(after.status, 'playing');
  assert.equal(after.characters[after.playerId].realmIndex, 0);
  assert.equal(growthOf(after).cultivation, 48);
  assert.throws(() => attemptBreakthrough(after, cultivationScenario), /预览|确认/);
});
