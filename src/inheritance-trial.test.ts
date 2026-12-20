import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inheritanceTrial } from './scenarios/inheritance-trial.js';
import { cultivationScenario } from './scenarios/cultivation.js';
import { LocalDriver } from './core/local-driver.js';
import { ApiDriver } from './core/api-driver.js';
import { applyChoice, createGame, decideGrowthAutoAction, trainGrowth, commitGrowthBreakthrough } from './core/engine.js';
import { InternalEventMemoryStorage, saveGame, loadGameResult } from './core/save.js';
import type { WorldState } from './core/types.js';

const driver = new LocalDriver();
const scenario = inheritanceTrial();
const ROUTE_CHOICES: Record<string, string> = {
  'herb-valley': 'sneak', 'sect-invite': 'join', 'inner-demon': 'meditate', 'world-event': 'cultivate',
  'old-friend': 'drink', 'rival-duel': 'yield', 'market-day': 'browse', 'mountain-rain': 'sleep',
  'sect-duty': 'inspect', 'sect-exam': 'watch', 'refugees': 'call', 'night-sword': 'listen',
  'quiet-interlude': 'rest', 'mortal-labor': 'work', 'roadside-tomb': 'offer',
  'beggar-alms': 'teach-water', 'broken-umbrella': 'share-umbrella', 'bottleneck': 'slow-down',
  'night-cold-pond': 'step-back', 'dream-wander': 'meditate-dream', 'sword-rust': 'sheath',
  'caravan-escort': 'escort', 'wolf-trail': 'warn-village', 'ferry-crossing': 'wait-tide',
  'traveler-news': 'listen-close', 'sect-meal': 'join-talk', 'sect-night-watch': 'check',
  'sect-library': 'copy-carefully', 'sect-rival-taunt': 'laugh-off', 'sect-elder-advice': 'own-way',
  'old-friend-letter': 'reply', 'su-sparring-note': 'decline-spar', 'beast-cub': 'release',
  'spirit-vein': 'share', 'hermit-hut': 'ask-dao', 'tribulation': 'array',
};

// 使用正式专修、突破和结算路径。只指定决策，不写境界、好感或剧情旗标。
async function reachRequest(seed: number, study: string, goal: number, firstDecision?: string) {
  let state = createGame(scenario, 'local', seed, { growthRules: 'v2' });
  let previous = false;
  const decisions: Record<string, string> = {
    ...ROUTE_CHOICES, 'ancient-cave': 'seal', 'cave-return': 'share',
    'inheritance-study': study, 'companion-request': 'decline',
  };
  while (state.turn < 160 && state.status === 'playing') {
    if (state.characters.player.realmIndex < goal) {
      const step = decideGrowthAutoAction(state, scenario);
      if (step !== 'ordinary') {
        const result = step === 'train' ? trainGrowth(state, scenario) : commitGrowthBreakthrough(state, scenario);
        assert.ok(result.ok, result.error);
        state = result.state;
        continue;
      }
    }
    const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
    const pending = { ...state, pending: presentation, rngState: nextRngState };
    const id = presentation.eventId!;
    const request = state.flags.some(f => f.startsWith('study-')) && id === 'companion-request'
      && presentation.choices.some(c => c.id === 'decline' && c.effect.npcEffects?.some(n => n.npcId === 'npc_su'));
    if (request && (!firstDecision || previous)) return pending;
    if (request) {
      state = choose(pending, firstDecision!);
      previous = true;
    } else {
      const choice = presentation.choices.find(c => c.id === decisions[id]) ?? presentation.choices[0];
      state = applyChoice(pending, choice, nextRngState, scenario);
    }
  }
  throw new Error('未走到预期求助');
}

function choose(state: WorldState, id: string) {
  const choice = state.pending!.choices.find(c => c.id === id);
  assert.ok(choice, id);
  return applyChoice(state, choice, state.rngState, scenario);
}

test('青灯拆篇后同一种子与同一求助人按选择开放不同代价的行动', async () => {
  const cross = await reachRequest(2, 'cross-check', 3);
  const split = await reachRequest(2, 'split-work', 3);
  const kept = await reachRequest(2, 'keep-core', 3);
  assert.deepEqual([cross, split, kept].map(s => s.characters.npc_su.affinity), [53, 51, 46]);
  for (const state of [cross, split, kept]) {
    assert.equal(state.turn, 22);
    assert.equal(state.version, 4);
    assert.ok(state.flags.includes('shared-inheritance'));
    assert.equal(state.timeline.filter(t => t.eventId === 'inheritance-study').length, 1);
    const storage = new InternalEventMemoryStorage();
    const saved = saveGame(storage, 's', state);
    assert.ok(saved.ok, saved.error);
    const loaded = loadGameResult(storage, 's').value!;
    assert.deepEqual((await driver.presentTurn(loaded, scenario)).presentation, state.pending);
  }
  const shared = 'use-shared-inheritance';
  assert.equal(cross.pending.choices.filter(c => c.id === shared).length, 1);
  const after = choose(cross, shared);
  assert.equal(after.characters.player.stats.spirit, cross.characters.player.stats.spirit - 3);
  assert.ok(after.flags.includes('study-closed'));
  const verified = choose(cross, 'verify-passage');
  assert.ok(verified.flags.includes('study-verified'));
  assert.equal(verified.characters.player.stats.spirit, cross.characters.player.stats.spirit - 3);
  assert.ok(!split.pending.choices.some(c => c.id === shared));
  assert.ok(choose(split, 'exchange-notes').flags.includes('study-closed'));
  assert.deepEqual(kept.pending.choices.map(c => c.id), ['decline', 'return-core', 'keep-separate']);
  assert.equal(cultivationScenario.eventPool.find(e => e.id === 'inheritance-study')!.choices[0].effect.setFlags, undefined);
  const api = new ApiDriver({ baseUrl: 'https://test.invalid', apiKey: 'test', model: 'test',
    fallbackToLocal: false, fetchImpl: async () => { throw new Error('unexpected API'); } });
  assert.deepEqual((await api.presentTurn(kept, scenario)).presentation, kept.pending);
  assert.deepEqual(await api.presentTurn(after, scenario), await driver.presentTurn(after, scenario));
});

test('筑基尚不能亲试金丹难段', async () => {
  const state = await reachRequest(2, 'cross-check', 2);
  assert.equal(state.characters.player.realmIndex, 2);
  assert.ok(state.pending.choices.some(c => c.id === 'use-shared-inheritance'));
  assert.ok(!state.pending.choices.some(c => c.id === 'verify-passage'));
});

test('交还总纲后再会可合校，决定各读各的不会反复索取或兑现', async () => {
  const returned = await reachRequest(41, 'keep-core', 3, 'return-core');
  const separate = await reachRequest(41, 'keep-core', 3, 'keep-separate');
  assert.ok(returned.flags.includes('study-returned'));
  assert.ok(returned.pending.choices.some(c => c.id === 'use-shared-inheritance'));
  assert.ok(separate.flags.includes('study-closed'));
  assert.deepEqual(separate.pending.choices.map(c => c.id), ['share-all', 'share-brief', 'decline']);
});

test('苏晚晴死亡关闭后续合作，已呈现的选择不重抽也不改变死者记忆', async () => {
  const pending = await reachRequest(2, 'cross-check', 3);
  // 单独模拟待选之后的死亡边界，不用于证明路线可达。
  const su = pending.characters.npc_su;
  su.stats.health = 0;
  const before = structuredClone(su);
  assert.deepEqual((await driver.presentTurn(pending, scenario)).presentation, pending.pending);
  const next = choose(pending, 'use-shared-inheritance');
  assert.deepEqual(next.characters.npc_su.memory, before.memory);
  assert.equal(next.characters.npc_su.affinity, before.affinity);
  assert.equal(scenario.canPresentEvent!(next, 'inheritance-study'), false);
  for (const event of scenario.buildDynamicEvents!(next)) {
    const result = scenario.resolveDynamicEvent!(next, event, next.rngState);
    assert.ok(!result?.presentation.choices.some(c => c.effect.npcEffects?.some(n => n.npcId === 'npc_su')));
  }
});
