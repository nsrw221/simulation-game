import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import { emptyMeta } from './core/meta.js';
import { getTalentDef } from './core/talents.js';
import type { WorldState } from './core/types.js';
import {
  STUDIO_BUSINESS_CLOSE_FLAGS,
  canGrantStudioReward,
  claimStudioReward,
  createStudioRewardLedger,
  decodeStudioRewardLedger,
  markStudioRewardReady,
  prepareStudioReward,
  validateStudioReward,
} from './scenarios/studio-reward.js';

const scenario = getBuiltinScenario('urban-life')!;

function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), removeItem: (k: string) => void map.delete(k) };
}

/** 真实规则跑一局到安稳人生终局。 */
async function runRealEnding(runId: string): Promise<WorldState> {
  const storage = memoryStorage();
  const session = new GameSession({
    storage, saveKey: 'w', resolveScenario: () => scenario, initialWorldId: 'urban-life',
    createDriver: () => new LocalDriver(), lifeRules: urbanLifeRules, lifePriority: urbanLifePriority,
  });
  await session.start('local', false, (s) => {
    s.runId = runId;
    s.characters[s.playerId].stats.health = 100;
    s.life!.cash = 400;
    return s;
  }, { phase1Rules: true, storyEvents: false });
  const choose = async (id: string) => {
    const r = await session.choose(id);
    assert.equal(r.ok, true, `${id} should succeed: ${r.ok ? '' : r.error}`);
    return session.getState()!;
  };
  let state = session.getState()!;
  for (let i = 0; i < 12 && (!state.life!.commitments.includes('duty-3') || state.life!.cash < 500); i += 1) {
    state = await choose('life:steady-work');
    if (state.status === 'playing' && state.characters[state.playerId].stats.health < 70) {
      state = await choose('life:maintain-health');
    }
  }
  for (let i = 0; i < 6 && state.status === 'playing' && (state.characters['npc-mentor'].affinity ?? 0) < 60; i += 1) {
    state = await choose('life:care-relation');
  }
  state = await choose('life:settle-down');
  assert.equal(state.status, 'ended');
  session.dispose();
  return state;
}

function cloneWithRun(world: WorldState, runId: string): WorldState {
  const clone = structuredClone(world);
  clone.runId = runId;
  return clone;
}

test('[试验奖励] 真实人生终局生成一次且同输入结果确定（含 id 与候选，不依赖 crypto 随机）', async () => {
  const ended = await runRealEnding('studio-run-a');
  const snapshot = structuredClone(ended);
  const r1 = prepareStudioReward(createStudioRewardLedger(), ended);
  const r2 = prepareStudioReward(createStudioRewardLedger(), ended);
  assert.equal(r1.created, true);
  assert.ok(r1.reward);
  assert.equal(r1.reward!.status, 'prepared');
  assert.deepEqual(r1.reward, r2.reward, '同输入两次生成完全一致');
  assert.deepEqual(ended, snapshot, '生成不改动输入世界');

  const repeat = prepareStudioReward(r1.ledger, ended);
  assert.equal(repeat.created, false, '同 runId 重复生成不重建');
  assert.equal(repeat.ledger.pendingRewards?.length, 1);
  assert.deepEqual(repeat.reward, r1.reward);
  assert.deepEqual(prepareStudioReward(r1.ledger, ended).ledger, r1.ledger);

  const other = prepareStudioReward(r1.ledger, cloneWithRun(ended, 'studio-run-b'));
  assert.equal(other.created, true);
  assert.equal(other.ledger.pendingRewards?.length, 2, '不同 runId 各自入账');
  assert.notEqual(other.reward!.id, r1.reward!.id);
});

test('[试验奖励] 经营转让/破产与未成形或旧契约均不生成奖励', async () => {
  const ended = await runRealEnding('studio-run-guard');

  const playing = cloneWithRun(ended, 'g1');
  playing.status = 'playing';
  playing.ending = undefined;
  playing.endingRank = undefined;
  delete playing.life!.evaluations;
  assert.equal(canGrantStudioReward(playing).ok, false, '进行中（如经营转让/破产但仍续玩）不得领奖');

  for (const flag of STUDIO_BUSINESS_CLOSE_FLAGS) {
    const marked = structuredClone(ended);
    marked.flags.push(flag);
    assert.equal(prepareStudioReward(createStudioRewardLedger(), marked).created, false, `${flag} 标记不生成奖励`);
  }

  const legacy = structuredClone(ended);
  legacy.life!.contract = 1;
  assert.equal(prepareStudioReward(createStudioRewardLedger(), legacy).created, false, '旧契约不生成试验奖励');

  const fresh = structuredClone(legacy);
  fresh.life!.contract = 2;
  fresh.life!.commitments = [];
  fresh.life!.outcomes = [];
  fresh.life!.goals = fresh.life!.goals.map((g) => ({ ...g, status: 'available' }));
  fresh.life!.opportunities = [];
  fresh.life!.competitions = [];
  fresh.flags = fresh.flags.filter((f) => f === 'life-reward-bridged');
  assert.equal(canGrantStudioReward(fresh).ok, false, '三条人生路线均未真实启动不给奖励');
});

test('[试验奖励] 准备→就绪→领取流程、重载防重与纯函数无副作用', async () => {
  const ended = await runRealEnding('studio-run-flow');
  let ledger = createStudioRewardLedger();

  const prepared = prepareStudioReward(ledger, ended);
  ledger = prepared.ledger;
  assert.equal(claimStudioReward(ledger, ended.runId!, [...prepared.reward!.candidateIds].slice(0, prepared.reward!.pickCount)).claimed, false,
    'prepared 状态不可领取');

  // 模拟整包 JSON 往返重载
  ledger = decodeStudioRewardLedger(JSON.parse(JSON.stringify(ledger)))!;
  assert.ok(ledger, '台账可 JSON 往返无损解码');
  const ready = markStudioRewardReady(ledger, ended.runId!);
  assert.equal(ready.changed, true);
  ledger = ready.ledger;
  assert.equal(markStudioRewardReady(ledger, ended.runId!).changed, false, '重复就绪幂等');

  const picked = prepared.reward!.candidateIds.slice(0, prepared.reward!.pickCount);
  const beforeTalents = ledger.talents.length;
  const c1 = claimStudioReward(ledger, ended.runId!, picked);
  assert.equal(c1.claimed, true);
  assert.equal(c1.ledger.talents.length, beforeTalents + prepared.reward!.pickCount);
  assert.ok(c1.ledger.claimedRunIds?.includes(ended.runId!));
  assert.equal(c1.ledger.pendingRewards?.length, 0);

  const c2 = claimStudioReward(c1.ledger, ended.runId!, picked);
  assert.equal(c2.claimed, false, '重复领取幂等不重复加天赋');
  assert.equal(c2.ledger.talents.length, c1.ledger.talents.length);

  // 再生成同 runId 不复活已领奖励
  const again = prepareStudioReward(c2.ledger, ended);
  assert.equal(again.created, false);
  assert.equal(again.ledger.pendingRewards?.length, 0);

  // 不同 ledger 对同一 runId 领取的同输入结果（含实例 uid）确定
  const a1 = claimStudioReward(ledger, ended.runId!, picked);
  assert.deepEqual(a1.ledger, c1.ledger, '同输入领取结果确定');

  // 不触碰正式奖励台账：全程只操作试验 ledger，正式 meta 结构不被引用或改写
  const formalMeta = emptyMeta();
  assert.deepEqual(createStudioRewardLedger(), formalMeta);
});

test('[试验奖励] 越权领取参数拒绝且不改动原台账', async () => {
  const ended = await runRealEnding('studio-run-reject');
  const p = prepareStudioReward(createStudioRewardLedger(), ended);
  const readyLedger = markStudioRewardReady(p.ledger, ended.runId!).ledger;
  const snap = structuredClone(readyLedger);
  assert.throws(() => claimStudioReward(readyLedger, ended.runId!, [p.reward!.candidateIds[0]]).claimed);
  assert.throws(() => claimStudioReward(readyLedger, ended.runId!, p.reward!.candidateIds.slice(0, p.reward!.pickCount).map(() => 'unknown-talent')));
  assert.deepEqual(readyLedger, snap, '拒绝领取不污染台账');
  assert.equal(claimStudioReward(readyLedger, 'nonexistent-run', p.reward!.candidateIds.slice(0, p.reward!.pickCount)).claimed, false);
});

test('[试验奖励] 结构与台账校验拒绝篡改数据', async () => {
  const ended = await runRealEnding('studio-run-validate');
  const p = prepareStudioReward(createStudioRewardLedger(), ended);
  const reward = p.reward!;
  assert.ok(validateStudioReward(reward));
  assert.equal(validateStudioReward({ ...reward, candidateIds: ['bad-id'] }), null);
  assert.equal(validateStudioReward({ ...reward, rank: 'Z' }), null);
  assert.equal(validateStudioReward({ ...reward, pickCount: 0 }), null);
  assert.equal(validateStudioReward({ ...reward, status: 'ready!' }), null);
  assert.equal(validateStudioReward({ ...reward, extra: 1 }), null);
  assert.ok(reward.candidateIds.every((id) => getTalentDef(id)));

  const tampered = structuredClone(p.ledger);
  tampered.pendingRewards![0].candidateIds = ['not-a-talent'];
  assert.equal(decodeStudioRewardLedger(tampered), null);
  assert.ok(decodeStudioRewardLedger(p.ledger));
});
