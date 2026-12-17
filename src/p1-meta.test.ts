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
