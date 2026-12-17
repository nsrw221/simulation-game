import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import type { ModeDriver } from './core/driver.js';
import {
  applyLoadoutToState,
  claimReward,
  emptyMeta,
  ensurePendingReward,
  ensurePreparedReward,
  findPendingReward,
  getCurrentPendingReward,
  loadMeta,
  markPendingRewardReady,
  saveMeta,
  toggleLoadoutTalent,
  type MetaProgress,
} from './core/meta.js';
import { loadGame, loadGameResult } from './core/save.js';
import type { KeyValueStorage, StorageWriteResult } from './core/storage.js';
import type { Scenario, WorldState } from './core/types.js';
import { cultivationScenario } from './scenarios/cultivation.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string>; log: string[] } {
  const map = new Map<string, string>();
  const log: string[] = [];
  return {
    map,
    log,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { log.push(key); map.set(key, value); },
    removeItem: (key) => map.delete(key),
  };
}

const shortLifeScenario: Scenario = {
  ...cultivationScenario,
  createInitialState(mode, seed) {
    const state = cultivationScenario.createInitialState(mode, seed);
    const player = state.characters[state.playerId];
    player.age = 1000;
    player.lifespan = 1;
    return state;
  },
};

function makeRewardHook(
  storage: KeyValueStorage,
  getMeta: () => MetaProgress,
  setMeta: (meta: MetaProgress) => void,
) {
  return (ended: WorldState): StorageWriteResult => {
    if (!ended.endingRank || !ended.runId) return { ok: false, error: '结局缺少奖励标识。' };
    const ensured = ensurePendingReward(getMeta(), ended.endingRank.rank, 'cultivation', ended.runId);
    if (!ensured.created) return { ok: true };
    const saved = saveMeta(storage, ensured.meta);
    if (!saved.ok) return saved;
    setMeta(ensured.meta);
    return { ok: true };
  };
}

test('session start reports save failure and keeps no phantom game', async () => {
  const inner = memoryStorage();
  const failing: KeyValueStorage = {
    getItem: (key) => inner.getItem(key),
    setItem: () => { throw new Error('quota exceeded'); },
    removeItem: (key) => { inner.removeItem(key); },
  };
  const session = new GameSession({
    storage: failing, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => cultivationScenario, createDriver: () => new LocalDriver(),
  });
  const result = await session.start('local');
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /写入失败|quota/);
  assert.equal(session.getState(), null);
  assert.match(session.getSnapshot().warning, /写入失败|quota/);
  session.dispose();
});

test('corrupted save is exposed, blocks starting, and can be reset', async () => {
  const storage = memoryStorage();
  storage.map.set('save', '{broken');
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => cultivationScenario, createDriver: () => new LocalDriver(),
  });
  assert.equal(session.getSnapshot().loadStatus, 'corrupted');
  assert.equal(session.getState(), null);
  assert.match(session.getSnapshot().warning, /损坏/);
  const blocked = await session.start('local');
  assert.equal(blocked.ok, false);
  assert.match(blocked.error ?? '', /损坏/);
  assert.equal(session.getState(), null);

  assert.equal(session.restart().ok, true);
  assert.equal(session.getSnapshot().loadStatus, 'empty');
  assert.equal(session.getSnapshot().warning, '');
  assert.equal(storage.map.has('save'), false);
  session.dispose();
});

test('ending reward is persisted to meta before the single-run save', async () => {
  const storage = memoryStorage();
  let meta = emptyMeta();
  let hookState: WorldState | undefined;
  let hookCalls = 0;
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => shortLifeScenario, createDriver: () => new LocalDriver(),
    onBeforeEndingCommit: (ended) => {
      hookCalls++;
      hookState = ended;
      return makeRewardHook(storage, () => meta, (next) => { meta = next; })(ended);
    },
  });
  assert.equal((await session.start('local')).ok, true);
  const pending = session.getState()?.pending;
  assert.ok(pending);
  storage.log.length = 0;
  const chosen = await session.choose(pending.choices[0].id);
  assert.equal(chosen.ok, true);
  const ended = session.getState();
  assert.equal(ended?.status, 'ended');
  assert.equal(hookCalls, 1);
  assert.equal(hookState?.runId, ended?.runId);
  assert.ok(ended?.runId);
  assert.equal(getCurrentPendingReward(meta)?.runId, ended?.runId);
  const metaIndex = storage.log.indexOf('simulation-game:meta:v1');
  const saveIndex = storage.log.indexOf('save');
  assert.ok(metaIndex >= 0, 'meta queue must be written');
  assert.ok(saveIndex >= 0, 'single-run save must be written');
  assert.ok(metaIndex < saveIndex, 'meta reward queue must be written before the run save');
  assert.equal(loadMeta(storage).pendingRewards?.[0]?.runId, ended?.runId);
  session.dispose();
});

test('ending hook failure keeps the previous run save unchanged', async () => {
  const storage = memoryStorage();
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => shortLifeScenario, createDriver: () => new LocalDriver(),
    onBeforeEndingCommit: () => ({ ok: false, error: '奖励队列写入失败' }),
  });
  assert.equal((await session.start('local')).ok, true);
  const before = session.getState()!;
  const pending = before.pending!;
  const chosen = await session.choose(pending.choices[0].id);
  assert.equal(chosen.ok, false);
  assert.match(chosen.error ?? '', /奖励队列写入失败/);
  assert.equal(session.getState()?.turn, before.turn);
  assert.equal(session.getState()?.status, 'playing');
  assert.equal(loadGame(storage, 'save')?.status, 'playing');
  session.dispose();
});

test('single-run save failure after meta write is retryable without duplicating the reward', async () => {
  const inner = memoryStorage();
  let failRunSave = false;
  const storage: KeyValueStorage = {
    getItem: (key) => inner.getItem(key),
    removeItem: (key) => { inner.removeItem(key); },
    setItem: (key, value) => {
      if (failRunSave && key === 'save') throw new Error('quota exceeded');
      inner.setItem(key, value);
    },
  };
  let meta = emptyMeta();
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => shortLifeScenario, createDriver: () => new LocalDriver(),
    onBeforeEndingCommit: (ended) => makeRewardHook(storage, () => meta, (next) => { meta = next; })(ended),
  });
  assert.equal((await session.start('local')).ok, true);
  const before = session.getState()!;
  const pending = before.pending!;
  failRunSave = true;
  const failed = await session.choose(pending.choices[0].id);
  assert.equal(failed.ok, false);
  assert.match(failed.error ?? '', /写入失败|quota/);
  assert.equal(session.getState()?.status, 'playing');
  assert.equal(getCurrentPendingReward(meta)?.runId, before.runId);

  failRunSave = false;
  const retried = await session.choose(pending.choices[0].id);
  assert.equal(retried.ok, true);
  assert.equal(session.getState()?.status, 'ended');
  assert.equal(meta.pendingRewards?.length, 1);
  assert.equal(loadMeta(inner, 'simulation-game:meta:v1').pendingRewards?.length, 1);
  session.dispose();
});

test('a failed ending save leaves its prepared reward hidden from a later ending', async () => {
  const inner = memoryStorage();
  let failRunSave = false;
  const storage: KeyValueStorage = {
    getItem: (key) => inner.getItem(key),
    removeItem: (key) => { inner.removeItem(key); },
    setItem: (key, value) => {
      if (failRunSave && key === 'save') throw new Error('quota exceeded');
      inner.setItem(key, value);
    },
  };
  let meta = emptyMeta();
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => shortLifeScenario, createDriver: () => new LocalDriver(),
    onBeforeEndingCommit: (ended) => {
      if (!ended.endingRank || !ended.runId) return { ok: false, error: '结局缺少奖励标识。' };
      const ensured = ensurePreparedReward(meta, ended.endingRank.rank, 'cultivation', ended.runId);
      if (!ensured.created) return { ok: true };
      const saved = saveMeta(storage, ensured.meta);
      if (saved.ok) meta = ensured.meta;
      return saved;
    },
    onStateCommitted: (committed) => {
      if (committed?.status !== 'ended' || !committed.runId) return;
      const next = markPendingRewardReady(meta, committed.runId);
      if (next === meta) return;
      const saved = saveMeta(storage, next);
      if (saved.ok) meta = next;
    },
  });
  try {
    assert.equal((await session.start('local')).ok, true);
    const firstRunId = session.getState()!.runId!;
    const firstPending = session.getState()!.pending!;
    failRunSave = true;
    const failed = await session.choose(firstPending.choices[0].id);
    assert.equal(failed.ok, false);
    assert.equal(session.getState()?.status, 'playing');
    const prepared = findPendingReward(meta, firstRunId)!;
    assert.equal(prepared.status, 'prepared');
    assert.equal(getCurrentPendingReward(meta), undefined);
    assert.throws(
      () => claimReward(meta, prepared.candidateIds.slice(0, prepared.pickCount), firstRunId),
      /没有待领取的奖励/,
    );

    failRunSave = false;
    assert.equal((await session.start('local')).ok, true);
    const secondRunId = session.getState()!.runId!;
    const secondPending = session.getState()!.pending!;
    assert.equal((await session.choose(secondPending.choices[0].id)).ok, true);
    assert.equal(session.getState()?.status, 'ended');
    assert.equal(getCurrentPendingReward(meta)?.runId, secondRunId);
    assert.equal(findPendingReward(meta, firstRunId)?.status, 'prepared');
    assert.throws(
      () => claimReward(meta, prepared.candidateIds.slice(0, prepared.pickCount), firstRunId),
      /没有待领取的奖励/,
    );
  } finally {
    session.dispose();
  }
});

test('two consecutive runs keep rewards, claim idempotently, and carry loadout effects', async () => {
  const storage = memoryStorage();
  let meta = emptyMeta();
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => shortLifeScenario, createDriver: () => new LocalDriver(),
    onBeforeEndingCommit: (ended) => makeRewardHook(storage, () => meta, (next) => { meta = next; })(ended),
  });

  // Run 1: start -> free action -> ending.
  assert.equal((await session.start('local')).ok, true);
  const run1Id = session.getState()!.runId!;
  assert.equal((await session.submitAction('在山中散步')).ok, true);
  assert.equal(session.getState()?.status, 'ended');
  const reward1 = findPendingReward(meta, run1Id);
  assert.ok(reward1);
  const selected1 = reward1.candidateIds.slice(0, reward1.pickCount);
  const claimed = claimReward(meta, selected1, run1Id);
  assert.equal(claimReward(claimed, selected1, run1Id).talents.length, claimed.talents.length);
  meta = claimed;
  const claimedTalent = meta.talents[meta.talents.length - 1];
  assert.ok(claimedTalent);
  meta = toggleLoadoutTalent(meta, claimedTalent.uid);
  assert.equal(meta.loadout.talentUids.includes(claimedTalent.uid), true);
  assert.equal(saveMeta(storage, meta).ok, true);

  // Run 2: new game with loadout, auto mode, then ending and claiming.
  assert.equal(session.restart().ok, true);
  const run2Start = await session.start('local', true, (next) => applyLoadoutToState(next, meta));
  assert.equal(run2Start.ok, true);
  const run2State = session.getState()!;
  assert.notEqual(run2State.runId, run1Id);
  assert.ok(run2State.characters.player.memory.some((line) => line.includes('携带天赋')));
  const base2 = shortLifeScenario.createInitialState('local', run2State.seed);
  const statKeys = ['health', 'spirit', 'comprehension', 'mindset'] as const;
  assert.ok(statKeys.some((key) => run2State.characters.player.stats[key] > base2.characters.player.stats[key]));
  assert.equal((await session.stepAuto()).ok, true);
  assert.equal(session.getState()?.status, 'ended');
  assert.ok(findPendingReward(meta, run2State.runId!));
  assert.equal(meta.pendingRewards?.some((reward) => reward.runId === run1Id), false);
  assert.equal(meta.claimedRunIds?.includes(run1Id), true);
  const reward2 = findPendingReward(meta, run2State.runId!)!;
  meta = claimReward(meta, reward2.candidateIds.slice(0, reward2.pickCount), run2State.runId);
  assert.equal(meta.claimedRunIds?.includes(run2State.runId!), true);
  assert.equal(saveMeta(storage, meta).ok, true);
  session.dispose();
});

function driverWithSecondTurnFailure(inner = new LocalDriver()): ModeDriver {
  let turnCalls = 0;
  return {
    mode: 'local',
    async presentTurn(state, _scenario, _options) {
      turnCalls++;
      if (turnCalls > 1) throw new Error('下一回合网络不可用');
      return {
        nextRngState: state.rngState,
        presentation: {
          eventId: 'probe-next-failure',
          title: '下一回合失败探针',
          narration: '先完成这一回合。',
          source: 'local',
          choices: [
            { id: 'continue', label: '继续', outcomeText: '你继续前行。', effect: { stats: { comprehension: 1 } } },
            { id: 'rest', label: '休息', outcomeText: '你停下来休息。', effect: {} },
          ],
        },
      };
    },
    presentAutoTurn: (state, scenario, options) => inner.presentAutoTurn(state, scenario, options),
    interpretAction: (state, scenario, text, options) => inner.interpretAction(state, scenario, text, options),
    narrateAction: (state, scenario, intent, resolution, options) =>
      inner.narrateAction(state, scenario, intent, resolution, options),
  };
}

test('committed choice stays successful when loading the next turn fails', async () => {
  const storage = memoryStorage();
  const driver = driverWithSecondTurnFailure();
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => cultivationScenario,
    createDriver: () => driver,
  });
  try {
    assert.equal((await session.start('local')).ok, true);
    const before = session.getState()!;
    const result = await session.choose('continue');
    assert.equal(result.ok, true);
    assert.match(session.getSnapshot().warning, /本回合已保存，但下一回合加载失败/);
    assert.equal(session.getState()?.pending, undefined);
    assert.equal(session.getState()?.turn, before.turn + 1);
  } finally {
    session.dispose();
  }
});

test('committed free action stays successful when loading the next turn fails', async () => {
  const storage = memoryStorage();
  const driver = driverWithSecondTurnFailure();
  const session = new GameSession({
    storage, saveKey: 'save', initialWorldId: 'cultivation',
    resolveScenario: () => cultivationScenario,
    createDriver: () => driver,
  });
  try {
    assert.equal((await session.start('local')).ok, true);
    const before = session.getState()!;
    const result = await session.submitAction('在山中散步');
    assert.equal(result.ok, true);
    assert.match(session.getSnapshot().warning, /本回合已保存，但下一回合加载失败/);
    assert.equal(session.getState()?.pending, undefined);
    assert.equal(session.getState()?.turn, before.turn + 1);
  } finally {
    session.dispose();
  }
});
