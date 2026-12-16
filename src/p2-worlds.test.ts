import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GameSession } from './core/session.js';
import { LocalDriver } from './core/local-driver.js';
import { applyChoice, attemptBreakthrough, checkEnding, createGame } from './core/engine.js';
import { adjudicateAction, parseLocalAction } from './core/free-action.js';
import {
  applyLoadoutToState,
  claimReward,
  emptyMeta,
  ensurePendingReward,
  findPendingReward,
  saveMeta,
  toggleLoadoutTalent,
  type MetaProgress,
} from './core/meta.js';
import { resolveRankStyle } from './core/ranking.js';
import type { KeyValueStorage } from './core/storage.js';
import type { Scenario, WorldState } from './core/types.js';
import { getBuiltinScenario, getBuiltinWorld, BUILTIN_WORLDS } from './scenarios/registry.js';
import { fantasyWorld } from './scenarios/fantasy.js';
import { urbanWorld } from './scenarios/urban.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => map.delete(key),
  };
}

function visibleWorldText(scenario: Scenario): string {
  return JSON.stringify({
    title: scenario.title,
    description: scenario.description,
    attributes: scenario.attributes,
    realms: scenario.realms,
    socialRanks: scenario.socialRanks,
    eventPool: scenario.eventPool,
    hiddenBranches: scenario.hiddenBranches,
    lorebook: scenario.world?.lorebook,
    background: scenario.world?.background,
  });
}

function satisfyRequirement(state: WorldState, requirement: NonNullable<Scenario['hiddenBranches']>[number]['requirement']): void {
  const player = state.characters[state.playerId];
  if (requirement.minRealm !== undefined) player.realmIndex = Math.max(player.realmIndex, requirement.minRealm);
  if (requirement.maxRealm !== undefined && player.realmIndex > requirement.maxRealm) player.realmIndex = requirement.maxRealm;
  if (requirement.minAge !== undefined) player.age = Math.max(player.age, requirement.minAge);
  if (requirement.maxAge !== undefined && player.age > requirement.maxAge) player.age = requirement.maxAge;
  for (const key of ['health', 'spirit', 'comprehension', 'mindset'] as const) {
    const minimum = requirement.stats?.[key];
    if (minimum !== undefined) player.stats[key] = Math.min(100, Math.max(player.stats[key], minimum, 80));
  }
  if (requirement.society) {
    state.society = {
      stability: Math.max(state.society?.stability ?? 50, requirement.society.stability ?? 50),
      prosperity: Math.max(state.society?.prosperity ?? 50, requirement.society.prosperity ?? 50),
    };
  }
  for (const flag of requirement.requiredFlags ?? []) if (!state.flags.includes(flag)) state.flags.push(flag);
  state.flags = state.flags.filter((flag) => !(requirement.excludedFlags ?? []).includes(flag));
  for (const trait of requirement.requiredTraits ?? []) if (!player.traits.includes(trait)) player.traits.push(trait);
  if (requirement.dead) player.stats.health = 0;
}

test('two built-in non-cultivation worlds are registered with distinct rules and attributes', () => {
  assert.equal(urbanWorld.schemaVersion, 2);
  assert.equal(fantasyWorld.schemaVersion, 2);
  assert.ok(urbanWorld.contentVersion >= 1);
  assert.ok(fantasyWorld.contentVersion >= 1);
  assert.deepEqual(BUILTIN_WORLDS.map((world) => world.id), ['cultivation', 'urban-life', 'fantasy-adventure']);
  assert.equal(getBuiltinWorld('urban-life')?.card?.id, 'urban-life');
  assert.equal(getBuiltinScenario('urban-life')?.id, 'urban-life');
  assert.equal(getBuiltinScenario('fantasy-adventure')?.id, 'fantasy-adventure');
  assert.equal(getBuiltinScenario('missing-world'), undefined);

  const urban = getBuiltinScenario('urban-life')!;
  const fantasy = getBuiltinScenario('fantasy-adventure')!;
  assert.equal(urban.allowBreakthrough, false);
  assert.equal(fantasy.allowBreakthrough, false);
  assert.equal(urban.attributes?.length, 4);
  assert.equal(fantasy.attributes?.length, 4);
  assert.notDeepEqual(urban.attributes?.map((attribute) => attribute.label), fantasy.attributes?.map((attribute) => attribute.label));
  assert.notEqual(urban.rankStyle, fantasy.rankStyle);
  assert.ok(urban.eventPool.some((event) => event.requirement || event.once));
  assert.ok(fantasy.eventPool.some((event) => event.requirement || event.once));
  assert.ok(urban.hiddenBranches?.some((branch) => branch.ending === 'immediate'));
  assert.ok(fantasy.hiddenBranches?.some((branch) => branch.ending === 'immediate'));

  assert.doesNotMatch(visibleWorldText(urban), /修仙|灵力|筑基|金丹|元婴|化神|飞升|渡劫|寿元|闭关突破/);
  assert.doesNotMatch(visibleWorldText(fantasy), /修仙|灵力|筑基|金丹|元婴|化神|飞升|渡劫|寿元|闭关突破/);
});

test('world-specific attribute labels reach free-action adjudication', () => {
  const urban = getBuiltinScenario('urban-life')!;
  const fantasy = getBuiltinScenario('fantasy-adventure')!;
  const urbanState = createGame(urban, 'local', 1);
  const fantasyState = createGame(fantasy, 'local', 1);
  const urbanResolution = adjudicateAction(urbanState, urban, parseLocalAction('调查市场')).resolution;
  const fantasyResolution = adjudicateAction(fantasyState, fantasy, parseLocalAction('探索遗迹')).resolution;
  const urbanLabel = urban.attributes?.find((attribute) => attribute.key === 'comprehension')?.label ?? '';
  const fantasyLabel = fantasy.attributes?.find((attribute) => attribute.key === 'comprehension')?.label ?? '';
  assert.ok(urbanLabel);
  assert.ok(fantasyLabel);
  assert.notEqual(urbanLabel, fantasyLabel);
  assert.match(urbanResolution.summary, new RegExp(urbanLabel));
  assert.match(fantasyResolution.summary, new RegExp(fantasyLabel));
});

test('non-cultivation worlds reject the cultivation breakthrough path', () => {
  for (const id of ['urban-life', 'fantasy-adventure']) {
    const scenario = getBuiltinScenario(id)!;
    const state = createGame(scenario, 'local', 1);
    state.characters.player.stats.spirit = 100;
    assert.equal(state.characters.player.realmIndex, 0);
    assert.throws(() => attemptBreakthrough(state, scenario), /突破|支持/);
    assert.equal(state.characters.player.realmIndex, 0);
  }
});

test('conditional world endings are driven by each world card', () => {
  for (const id of ['urban-life', 'fantasy-adventure']) {
    const scenario = getBuiltinScenario(id)!;
    const branch = scenario.hiddenBranches?.find((item) => item.ending === 'immediate');
    assert.ok(branch);
    const state = createGame(scenario, 'local', 1);
    satisfyRequirement(state, branch.requirement);
    checkEnding(state, scenario);
    assert.equal(state.status, 'ended');
    assert.match(state.ending ?? '', new RegExp(branch.title));
    assert.ok(state.endingRank);
  }
});

for (const worldId of ['urban-life', 'fantasy-adventure']) {
  test(`${worldId} completes start -> action -> ending -> reward -> next run`, async () => {
    const scenario = getBuiltinScenario(worldId)!;
    const branch = scenario.hiddenBranches?.find((item) => item.ending === 'immediate')!;
    const storage = memoryStorage();
    let meta = emptyMeta();
    const scope = resolveRankStyle(scenario) as 'modern' | 'fantasy';
    const session = new GameSession({
      storage, saveKey: 'save', initialWorldId: worldId,
      resolveScenario: (id, snapshot) => {
        if (snapshot?.module) return getBuiltinScenario(snapshot.scenarioId) ?? scenario;
        return getBuiltinScenario(id) ?? scenario;
      },
      createDriver: () => new LocalDriver(),
      onBeforeEndingCommit: (ended) => {
        if (!ended.endingRank || !ended.runId) return { ok: false, error: '缺少结局奖励标识。' };
        const ensured = ensurePendingReward(meta, ended.endingRank.rank, scope, ended.runId);
        if (!ensured.created) return { ok: true };
        const saved = saveMeta(storage, ensured.meta);
        if (!saved.ok) return saved;
        meta = ensured.meta;
        return { ok: true };
      },
    });

    const started = await session.start('local', false, (state) => {
      satisfyRequirement(state, branch.requirement);
      return state;
    });
    assert.equal(started.ok, true);
    const run1Id = session.getState()!.runId!;
    assert.equal(session.getState()?.worldSnapshot?.module?.id, worldId);
    assert.equal(session.getState()?.worldSnapshot?.contentVersion, scenario.worldCard?.contentVersion);

    // Free action goes through the rule layer using world attribute labels and hidden ending.
    const action = await session.submitAction(worldId === 'urban-life' ? '调查市场' : '探索遗迹');
    assert.equal(action.ok, true);
    assert.equal(session.getState()?.status, 'ended');
    assert.match(session.getState()?.ending ?? '', new RegExp(branch.title));
    const firstReward = findPendingReward(meta, run1Id);
    assert.ok(firstReward);

    const claimed = claimReward(meta, firstReward.candidateIds.slice(0, firstReward.pickCount), run1Id);
    meta = claimed;
    const talent = meta.talents[0];
    assert.ok(talent);
    meta = toggleLoadoutTalent(meta, talent.uid);
    assert.equal(saveMeta(storage, meta).ok, true);

    assert.equal(session.restart().ok, true);
    const second = await session.start('local', false, (state) => applyLoadoutToState(state, meta));
    assert.equal(second.ok, true);
    const secondState = session.getState()!;
    assert.notEqual(secondState.runId, run1Id);
    assert.equal(secondState.status, 'playing');
    assert.equal(secondState.worldSnapshot?.module?.id, worldId);
    assert.ok(secondState.characters.player.memory.some((line) => line.includes('携带天赋')));
    // The next run uses the same frozen world snapshot until it ends.
    assert.equal(session.getScenario().id, worldId);
    session.dispose();
  });
}
