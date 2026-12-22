import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  claimReward,
  deleteMeta,
  emptyMeta,
  ensurePendingReward,
  ensurePreparedReward,
  findPendingReward,
  getCurrentPendingReward,
  isRewardClaimed,
  loadMeta,
  loadMetaResult,
  claimReward as markRewardClaimed,
  markPendingRewardReady,
  saveMeta,
  type MetaProgress,
} from './core/meta.js';
import type { KeyValueStorage } from './core/storage.js';
import { makeTalentInstance } from './core/talents.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

test('corrupted meta without backup reports corrupted instead of silently empty', () => {
  const storage = memoryStorage();
  storage.map.set('meta', '{broken');
  const result = loadMetaResult(storage, 'meta');
  assert.equal(result.status, 'corrupted');
  assert.equal(result.value, null);
  assert.match(result.error ?? '', /损坏/);
});

test('reward generation is stored in a queue by runId and never rerolled', () => {
  const first = ensurePendingReward(emptyMeta(), 'A', 'cultivation', 'run-a', () => 0.1);
  assert.equal(first.created, true);
  assert.equal(first.reward?.runId, 'run-a');
  assert.equal(first.meta.pendingRewards?.length, 1);

  const second = ensurePendingReward(first.meta, 'A', 'cultivation', 'run-a', () => 0.9);
  assert.equal(second.created, false);
  assert.deepEqual(second.meta.pendingRewards, first.meta.pendingRewards);
  assert.deepEqual(findPendingReward(second.meta, 'run-a'), first.reward);
  assert.equal(isRewardClaimed(second.meta, 'run-a'), false);

  const storage = memoryStorage();
  assert.equal(saveMeta(storage, first.meta).ok, true);
  const loaded = loadMeta(storage);
  assert.deepEqual(loaded.pendingRewards, first.meta.pendingRewards);
});

test('unclaimed rewards for old runs stay queued when a new run ends', () => {
  let meta = emptyMeta();
  meta = ensurePendingReward(meta, 'A', 'cultivation', 'run-old', () => 0.2).meta;
  meta = ensurePendingReward(meta, 'B', 'cultivation', 'run-new', () => 0.7).meta;
  assert.deepEqual(meta.pendingRewards?.map((reward) => reward.runId), ['run-old', 'run-new']);
  assert.equal(getCurrentPendingReward(meta)?.runId, 'run-old');
});

test('prepared rewards stay hidden and unclaimable until the ending save is confirmed', () => {
  const prepared = ensurePreparedReward(emptyMeta(), 'B', 'cultivation', 'run-failed', () => 0.2);
  assert.equal(prepared.reward?.status, 'prepared');
  assert.equal(prepared.meta.pendingRewards?.[0]?.status, 'prepared');
  assert.equal(getCurrentPendingReward(prepared.meta), undefined);
  assert.throws(
    () => claimReward(prepared.meta, prepared.reward!.candidateIds.slice(0, prepared.reward!.pickCount), 'run-failed'),
    /没有待领取的奖励/,
  );

  let meta = prepared.meta;
  meta = ensurePendingReward(meta, 'C', 'cultivation', 'run-later', () => 0.3).meta;
  assert.equal(getCurrentPendingReward(meta)?.runId, 'run-later');

  meta = markPendingRewardReady(meta, 'run-failed');
  assert.equal(findPendingReward(meta, 'run-failed')?.status, 'ready');
  assert.equal(getCurrentPendingReward(meta)?.runId, 'run-failed');
  const selected = meta.pendingRewards?.[0]?.candidateIds.slice(0, 1) ?? [];
  assert.equal(claimReward(meta, selected, 'run-failed').talents.length, 1);
});

test('claiming with runId is idempotent and does not grant twice', () => {
  let meta = emptyMeta();
  const ensured = ensurePendingReward(meta, 'A', 'cultivation', 'run-claim', () => 0.1);
  meta = ensured.meta;
  const pending = getCurrentPendingReward(meta)!;
  const selected = pending.candidateIds.slice(0, pending.pickCount);

  assert.throws(() => claimReward(meta, [], pending.runId), /需要选择/);
  const claimed = claimReward(meta, selected, pending.runId);
  assert.equal(claimed.talents.length, pending.pickCount);
  assert.equal(isRewardClaimed(claimed, 'run-claim'), true);
  assert.equal(findPendingReward(claimed, 'run-claim'), undefined);
  assert.equal(claimed.pendingRewards?.some((reward) => reward.runId === 'run-claim'), false);

  const repeated = claimReward(claimed, selected, 'run-claim');
  assert.deepEqual(repeated, claimed);
  assert.equal(repeated.talents.length, claimed.talents.length);
});

test('legacy meta migrates pendingReward/runKey and claimedRunKeys', () => {
  const legacy = {
    version: 1,
    stardust: 7,
    talents: [],
    equipment: [],
    loadout: { talentUids: [] },
    pendingReward: {
      id: 'reward-old',
      runKey: 'legacy-run',
      rank: 'B',
      scope: 'cultivation',
      candidateIds: ['sword-bone', 'alchemy-furnace', 'strategy-mind'],
      pickCount: 1,
    },
    claimedRunKeys: ['already-claimed'],
  };
  const storage = memoryStorage();
  storage.map.set('meta', JSON.stringify(legacy));
  const loaded = loadMeta(storage, 'meta');
  assert.equal(loaded.version, 2);
  assert.equal(loaded.pendingRewards?.[0]?.id, 'reward-old');
  assert.equal(loaded.pendingRewards?.[0]?.runId, 'legacy-run');
  assert.equal(loaded.pendingRewards?.[0]?.status, 'ready');
  assert.equal(loaded.claimedRunIds?.includes('already-claimed'), true);
  assert.equal(loaded.stardust, 7);
});

test('meta save and delete use the versioned store and return failures', () => {
  const storage = memoryStorage();
  const meta: MetaProgress = {
    ...emptyMeta(),
    talents: [makeTalentInstance('sword-bone', 1, 't1')],
    loadout: { talentUids: ['t1'] },
  };
  assert.equal(saveMeta(storage, meta).ok, true);
  const loaded = loadMeta(storage);
  assert.deepEqual(loaded.loadout.talentUids, ['t1']);
  assert.equal(deleteMeta(storage).ok, true);
  assert.equal(storage.map.has('simulation-game:meta:v1'), false);
  assert.equal(storage.map.has('simulation-game:meta:v1:backup'), false);

  const failing: KeyValueStorage = {
    ...storage,
    setItem: () => { throw new Error('quota exceeded'); },
  };
  const result = saveMeta(failing, meta);
  assert.equal(result.ok, false);
  assert.match(result.error ?? '', /写入失败/);
});

test('[M2.2-C2] prepared 缺省保持旧行为:档位变化不改未领取准备(旧世界/v1)', () => {
  let meta = emptyMeta();
  const first = ensurePreparedReward(meta, 'S', 'modern', 'run-legacy', () => 0.2);
  const after = ensurePreparedReward(first.meta, 'B', 'modern', 'run-legacy', () => 0.9);
  assert.equal(after.created, false);
  assert.equal(after.reward?.rank, 'S', '缺省不改档,保留旧预备档(原行为)');
  assert.equal(after.meta.pendingRewards!.length, 1);
});

test('[M2.2-C2] prepared 同档重试不重抽,改档重建未领取准备,不碰 ready/已领', () => {
  let meta = emptyMeta();
  const first = ensurePreparedReward(meta, 'S', 'modern', 'run-x', () => 0.2);
  assert.equal(first.created, true);
  // 同档重试:原样返回,不重抽。
  const retry = ensurePreparedReward(first.meta, 'S', 'modern', 'run-x', () => 0.9);
  assert.equal(retry.created, false);
  assert.equal(retry.reward?.id, first.reward?.id);
  assert.equal(retry.meta.pendingRewards!.length, 1);
  // 写失败后玩家改选低档:prepared 按最终档重建,仍只有一条,旧预备档消失。
  const rebuilt = ensurePreparedReward(first.meta, 'B', 'modern', 'run-x', () => 0.5, true);
  assert.equal(rebuilt.created, true);
  assert.equal(rebuilt.reward?.rank, 'B');
  assert.equal(rebuilt.meta.pendingRewards!.length, 1);
  assert.notEqual(rebuilt.meta.pendingRewards![0].id, first.reward?.id);
  assert.equal(rebuilt.meta.pendingRewards![0].status, 'prepared');
  // ready 后改档:不覆盖。
  const ready = markPendingRewardReady(rebuilt.meta, 'run-x');
  const afterReady = ensurePreparedReward(ready, 'S', 'modern', 'run-x', () => 0.1);
  assert.equal(afterReady.created, false);
  assert.equal(afterReady.reward?.rank, 'B');
  assert.equal(afterReady.meta.pendingRewards![0].status, 'ready');
  // 已领:完全不介入。
  const claimed = markRewardClaimed(ready, [ready.pendingRewards![0].candidateIds[0]], 'run-x');
  const afterClaimed = ensurePreparedReward(claimed, 'S', 'modern', 'run-x', () => 0.1);
  assert.equal(afterClaimed.created, false);
  assert.equal(afterClaimed.meta.claimedRunIds?.includes('run-x'), true);
});

test('[M2.2-C2] 结局写失败重试与改选走真实队列:重试不重抽,改选按最终评价重建', async () => {
  const { GameSession } = await import('./core/session.js');
  const { LocalDriver } = await import('./core/local-driver.js');
  const { getBuiltinScenario } = await import('./scenarios/registry.js');
  const { urbanLifeRules, urbanLifePriority } = await import('./scenarios/urban-life-v1.js');
  const { loadMetaResult } = await import('./core/meta.js');
  const mem = () => { const m = new Map<string, string>(); return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
    _map: m,
  }; };
  const storage = mem() as ReturnType<typeof mem> & { _map: Map<string, string> };
  let failSave = false;
  const guarded = {
    getItem: (k: string) => storage.getItem(k),
    setItem: (k: string, v: string) => { if (failSave && (k === 'c2r' || k === 'c2r:backup')) throw new Error('满'); storage.setItem(k, v); },
    removeItem: (k: string) => storage.removeItem(k),
  };
  const deps = {
    storage: guarded, saveKey: 'c2r', initialWorldId: 'urban-life',
    resolveScenario: (id: string) => getBuiltinScenario(id)!,
    createDriver: () => new LocalDriver(),
    lifeRules: urbanLifeRules, lifePriority: urbanLifePriority,
    onBeforeEndingCommit: (state: import('./core/types.js').WorldState) => {
      const meta = loadMetaResult(guarded, 'meta').value ?? emptyMeta();
      const structuredEval = state.life?.contract === 2 && Array.isArray(state.life.evaluations);
      const result = ensurePreparedReward(meta, state.endingRank?.rank ?? 'D', 'modern', state.runId ?? 'run', () => 0.3, structuredEval);
      const saved = saveMeta(guarded, result.meta, 'meta');
      return saved.ok ? { ok: true as const } : { ok: false as const, error: saved.error ?? 'meta 失败' };
    },
    onStateCommitted: (state: import('./core/types.js').WorldState | null) => {
      // 模拟 app:结局落盘成功后把本局准备奖励转 ready 并持久化。
      if (state?.status !== 'ended' || !state.runId) return;
      const current = loadMetaResult(guarded, 'meta').value;
      if (!current) return;
      saveMeta(guarded, markPendingRewardReady(current, state.runId), 'meta');
    },
  };
  const session = new GameSession(deps);
  await session.start('local', false, (s) => {
    s.characters[s.playerId].stats.health = 100;
    s.characters[s.playerId].stats.comprehension = 62;
    s.characters[s.playerId].stats.spirit = 47;
    s.flags.push('proven-skill');
    return s;
  }, { phase1Rules: true, storyEvents: false });
  const pendingHas = (id: string) => session.getState()!.pending!.choices.some((c) => c.id === 'life:' + id);
  for (let i = 0; i < 10 && !pendingHas('apply-review'); i += 1) await session.choose('life:socialize');
  await session.choose('life:apply-review');
  for (let i = 0; i < 10 && !pendingHas('accept-review'); i += 1) await session.choose('life:socialize');
  await session.choose('life:accept-review');
  assert.ok(session.getState()!.flags.includes('promoted'));
  for (let i = 0; i < 10 && !pendingHas('take-lead'); i += 1) await session.choose('life:socialize');
  await session.choose('life:take-lead');
  for (let i = 0; i < 12 && !pendingHas('join-partner'); i += 1) await session.choose('life:socialize');
  // 走到合伙开放:制造主档写失败并触发结局提交,prepared S 已入队但主档保留。
  failSave = true;
  for (let i = 0; i < 10 && !session.getState()!.pending!.choices.some((c) => c.id === 'life:join-partner'); i += 1) {
    await session.choose('life:socialize');
  }
  assert.ok(session.getState()!.pending!.choices.some((c) => c.id === 'life:join-partner'), '合伙应开放');
  const blocked = await session.choose('life:join-partner');
  assert.equal(blocked.ok, false, '主档写失败应阻止结局落盘');
  assert.equal(session.getState()!.status, 'playing', '失败保留原局');
  let meta = loadMetaResult(guarded, 'meta').value!;
  const preparedS = meta.pendingRewards!.find((r) => r.status === 'prepared' && r.rank === 'S');
  assert.ok(preparedS, '写失败前应有 prepared S');
  // 玩家改选离职(评价降为 B):恢复写入后结局落盘,prepared 应按 B 重建且不重复入队。
  failSave = false;
  const runId = session.getState()!.runId ?? 'run';
  const resigned = await session.choose('life:resign');
  assert.equal(resigned.ok, true);
  meta = loadMetaResult(guarded, 'meta').value!;
  const entries = meta.pendingRewards!.filter((r) => r.runId === runId);
  assert.equal(entries.length, 1, '不得重复入队');
  assert.equal(entries[0].rank, 'B', '改选后按最终实际奖励重建(本局事业已启动,非 D)');
  assert.equal(entries[0].status, 'ready', '落盘成功后应转为可领取');
  assert.equal(session.getState()!.endingRank!.rank, 'B');
});
