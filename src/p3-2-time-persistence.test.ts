import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import { applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { decodeWorldState, loadGameResult, saveGame } from './core/save.js';
import { GameSession } from './core/session.js';
import type { KeyValueStorage } from './core/storage.js';
import { formatDate, formatGameDate } from './core/time.js';
import type { WorldState } from './core/types.js';
import { getBuiltinScenario } from './scenarios/registry.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

const waitChoice = {
  id: 'wait', label: '静待时机', outcomeText: '日子平静地过去了一段时间。', effect: {},
};

test('[CONTRACT] new world state carries version 3 and day-level time through save/load and turns', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 42);
  assert.equal(state.version, 3);
  assert.equal(state.day, 1);

  state.year = 2;
  state.month = 5;
  state.week = 3;
  state.day = 4;
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', state).ok, true);
  const loaded = loadGameResult(storage, 'save').value;
  assert.equal(loaded?.version, 3);
  assert.equal(loaded?.day, 4);

  const next = applyChoice(loaded!, waitChoice, loaded!.rngState, scenario);
  assert.equal(next.day, 4, 'monthly advance must preserve day offset');
  assert.equal(next.timeline.at(-1)?.day, 4);
  assert.equal(next.log.at(-1)?.day, 4);

  // API 上下文同样带日级时间
  let requestBody = '';
  const api = new ApiDriver({
    baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model',
    fetchImpl: async (_input, init) => {
      requestBody = String(init?.body ?? '');
      return new Response(JSON.stringify({
        choices: [{ message: { content: JSON.stringify({
          title: '测试', narration: '测试叙事', choices: [{ label: '继续', outcomeText: '继续。', effect: {} }],
        }) } }],
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    },
  });
  await api.presentTurn(next, scenario);
  const parsed = JSON.parse(requestBody) as { messages: Array<{ content: string }> };
  const context = JSON.parse(parsed.messages[1].content) as { year: number; month: number; day: number };
  assert.equal(context.year, next.year);
  assert.equal(context.month, next.month);
  assert.equal(context.day, next.day);
});

test('[COMPAT] v2 save migrates missing day fields to first day of the existing week and is idempotent', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  let state = createGame(scenario, 'local', 42);
  state = applyChoice(state, waitChoice, state.rngState, scenario);
  state.year = 2;
  state.month = 5;
  state.week = 3;
  state.day = 6;
  state.characters.player.memory.push('迁移保留记忆');
  state.characters.npc_su.stats.health = 0;
  state.flags.push('migration-probe');
  state.runId = 'legacy-run-42';
  const pendingResolved = await new LocalDriver().presentTurn(state, scenario);
  state.pending = pendingResolved.presentation;
  state.rngState = pendingResolved.nextRngState;

  const legacy = structuredClone(state) as unknown as Record<string, unknown>;
  legacy.version = 2;
  delete legacy.day;
  for (const entry of legacy.timeline as Array<Record<string, unknown>>) delete entry.day;
  for (const entry of legacy.log as Array<Record<string, unknown>>) delete entry.day;

  const storage = memoryStorage();
  storage.map.set('save', JSON.stringify(legacy));
  const loadedResult = loadGameResult(storage, 'save');
  assert.equal(loadedResult.status, 'ok');
  const loaded = loadedResult.value!;
  assert.equal(loaded.version, 3);
  assert.equal(loaded.year, 2);
  assert.equal(loaded.month, 5);
  assert.equal(loaded.week, 3);
  assert.equal(loaded.day, 1, 'missing day must migrate to first day of existing week');
  assert.equal(loaded.runId, 'legacy-run-42');
  assert.deepEqual(loaded.pending, state.pending);
  assert.deepEqual(loaded.characters, state.characters);
  assert.deepEqual(loaded.flags, state.flags);
  assert.equal(loaded.rngState, state.rngState);
  assert.equal(loaded.turn, state.turn);
  assert.equal(loaded.timeline.length, state.timeline.length);
  assert.equal(loaded.log.length, state.log.length);
  assert.equal(loaded.timeline.every((entry) => entry.day === 1), true);
  assert.equal(loaded.log.every((entry) => entry.day === 1), true);

  // 迁移幂等：再次解码与再次写入读回都不改变状态
  const decodedAgain = decodeWorldState(loaded);
  assert.deepEqual(decodedAgain, loaded);
  const storage2 = memoryStorage();
  assert.equal(saveGame(storage2, 'save', loaded).ok, true);
  const loadedAgain = loadGameResult(storage2, 'save').value;
  assert.deepEqual(loadedAgain, loaded);
});

test('[REGRESSION] v3 save requires complete year/month/week/day; invalid day values are rejected', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 42);
  for (const field of ['month', 'week', 'day'] as const) {
    const broken = { ...state } as Record<string, unknown>;
    delete broken[field];
    assert.equal(decodeWorldState(broken), null, `v3 missing ${field}`);
  }
  for (const badDay of [0, 8, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
    assert.equal(decodeWorldState({ ...state, day: badDay }), null, `v3 invalid day ${badDay}`);
  }
  // v2 旧档缺少日字段时仍合法，迁移为 1
  const legacy = { ...state, version: 2 } as Record<string, unknown>;
  delete legacy.day;
  const migrated = decodeWorldState(legacy);
  assert.ok(migrated);
  assert.equal(migrated.version, 3);
  assert.equal(migrated.day, 1);
});

test('[COMPAT] migrated v2 ended save and pending turn do not settle again or duplicate rewards', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const base = createGame(scenario, 'local', 42);
  let ended: WorldState = {
    ...base,
    status: 'ended',
    ending: '【测试结局】',
    endingRank: { rank: 'B', score: 300, title: '测试称号', reason: '测试原因' },
    runId: 'legacy-ended-run',
    timeline: [{
      year: 1, month: 6, week: 2, day: 1, age: 16,
      title: '旧事件', narration: '旧历史', deltas: [],
    }],
  };
  const endedLegacy = structuredClone(ended) as unknown as Record<string, unknown>;
  endedLegacy.version = 2;
  delete endedLegacy.day;
  for (const entry of endedLegacy.timeline as Array<Record<string, unknown>>) delete entry.day;

  const storage = memoryStorage();
  storage.map.set('save', JSON.stringify(endedLegacy));
  let endingCommitCalls = 0;
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => scenario,
    createDriver: () => new LocalDriver(),
    onBeforeEndingCommit: () => { endingCommitCalls++; return { ok: true }; },
  });
  try {
    const loaded = session.getState();
    assert.ok(loaded);
    assert.equal(loaded.version, 3);
    assert.equal(loaded.day, 1);
    assert.equal(loaded.status, 'ended');
    assert.equal(loaded.runId, 'legacy-ended-run');
    assert.equal(loaded.ending, '【测试结局】');
    assert.equal(loaded.endingRank?.rank, 'B');
    assert.equal(loaded.endingRank?.score, 300);
    assert.equal(loaded.timeline.length, 1);
    assert.equal(loaded.timeline[0].day, 1);
    assert.equal(loaded.turn, ended.turn);
    assert.equal(endingCommitCalls, 0, 'loading migrated ended save must not prepare rewards again');
    assert.equal((await session.choose('any')).ok, false);
    assert.equal(endingCommitCalls, 0);
  } finally {
    session.dispose();
  }

  const pendingBase = createGame(scenario, 'local', 42);
  pendingBase.year = 3;
  pendingBase.month = 2;
  pendingBase.week = 2;
  pendingBase.day = 5;
  const presentation = await new LocalDriver().presentTurn(pendingBase, scenario);
  const pendingState: WorldState = { ...pendingBase, pending: presentation.presentation };
  const pendingLegacy = structuredClone(pendingState) as unknown as Record<string, unknown>;
  pendingLegacy.version = 2;
  delete pendingLegacy.day;
  const storage2 = memoryStorage();
  storage2.map.set('save', JSON.stringify(pendingLegacy));
  const session2 = new GameSession({
    storage: storage2, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => scenario,
    createDriver: () => new LocalDriver(),
  });
  try {
    const loaded = session2.getState()!;
    assert.deepEqual(loaded.pending, pendingState.pending);
    assert.equal(loaded.turn, pendingState.turn);
    assert.equal(loaded.rngState, pendingState.rngState);
    assert.equal(loaded.day, 1);
    const beforeTimeline = loaded.timeline.length;
    await session2.resume();
    assert.equal(session2.getState()?.timeline.length, beforeTimeline);
    assert.deepEqual(session2.getState()?.pending, pendingState.pending);
  } finally {
    session2.dispose();
  }
});

test('[CONTRACT] date formatting is day-aware for UI while keeping legacy call signatures', () => {
  assert.equal(formatDate(1, 2, 3, 'week'), '第 1 年 2 月第 3 周');
  assert.equal(formatDate(1, 2, 3, 'week', 4), '第 1 年 2 月第 3 周第 4 日');
  assert.equal(formatGameDate({ year: 1, month: 2, week: 3, day: 4 }, 'week'), '第 1 年 2 月第 3 周第 4 日');
  assert.equal(formatGameDate({ year: 1, month: 2, week: 3, day: 4 }, 'month'), '第 1 年 2 月第 4 日');
  assert.equal(formatGameDate({ year: 1, month: 2, week: 3, day: 1 }, 'month'), '第 1 年 2 月');
  assert.equal(formatGameDate({ year: 2, month: 4, week: 1, day: 1 }, 'quarter'), '第 2 年第 2 季');
  assert.equal(formatGameDate({ year: 2, month: 4, week: 1, day: 1 }, 'year'), '第 2 年');
});
