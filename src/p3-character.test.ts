import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import { applyChoice, attemptBreakthrough, createGame } from './core/engine.js';
import { isCharacterDead } from './core/rules.js';
import { LocalDriver, isEventEligible } from './core/local-driver.js';
import { loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { Scenario, WorldState } from './core/types.js';
import { restoreBuiltinScenario } from './core/world-module.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { INITIAL_COMPANIONS, makeCompanion, proposeCompanionYearlyAction } from './scenarios/cultivation.js';

const SAFE_CHOICES: Record<string, string> = {
  'herb-valley': 'sneak',
  'sect-invite': 'join',
  'inner-demon': 'meditate',
  'world-event': 'cultivate',
  'old-friend': 'drink',
  'rival-duel': 'yield',
  'market-day': 'browse',
  'mountain-rain': 'sleep',
  'sect-duty': 'inspect',
  'sect-exam': 'watch',
  'refugees': 'call',
  'night-sword': 'listen',
  'quiet-interlude': 'rest',
};

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

async function playSharedRoute(seed: number, studyChoice: 'cross-check' | 'split-work' | 'keep-core') {
  const scenario = getBuiltinScenario('cultivation');
  assert.ok(scenario);
  const driver = new LocalDriver();
  let state = createGame(scenario, 'local', seed);
  const route: string[] = [];
  let studyBeforeAffinity = 0;

  for (let step = 0; step < 120 && state.status === 'playing'; step++) {
    while (state.characters.player.realmIndex < 2
      && state.characters.player.stats.spirit >= 30
      && state.characters.player.stats.health > 20) {
      const result = attemptBreakthrough(state, scenario);
      state = result.state;
      route.push(`breakthrough:${state.characters.player.realmIndex}:${result.success ? 'success' : 'failure'}`);
      if (!result.success) break;
    }
    const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
    const eventId = presentation.eventId ?? '';
    const choiceId = eventId === 'ancient-cave' ? 'seal'
      : eventId === 'cave-return' ? 'share'
        : eventId === 'inheritance-study' ? studyChoice
          : SAFE_CHOICES[eventId] ?? presentation.choices[0].id;
    const choice = presentation.choices.find((item) => item.id === choiceId);
    assert.ok(choice, `missing choice ${eventId}:${choiceId}`);
    if (eventId === 'inheritance-study') studyBeforeAffinity = state.characters.npc_su.affinity ?? 50;
    route.push(`${eventId}:${choice.id}`);
    state = applyChoice(state, choice, nextRngState, scenario);
    if (eventId === 'inheritance-study') return { state, route, scenario, studyBeforeAffinity };
  }
  throw new Error(`seed ${seed} did not reach inheritance-study: ${route.join(' -> ')}`);
}

test('[CONTRACT] character death predicate unifies health and lifespan retirement', () => {
  const npc = makeCompanion(INITIAL_COMPANIONS[0]);
  assert.equal(isCharacterDead(npc), false);
  assert.equal(isCharacterDead({ ...npc, stats: { ...npc.stats, health: 0 } }), true);
  assert.equal(isCharacterDead({ ...npc, lastAction: '寿元已尽，安然坐化。' }), true);
});

test('[CONTRACT] companion static templates stay isolated from runtime state', () => {
  const state = createGame(getBuiltinScenario('cultivation')!, 'local', 42);
  const su = state.characters.npc_su;
  su.affinity = 90;
  su.traits.push('测试特质');
  su.memory.push('局内记忆');
  su.relationships!.npc_mo = 99;
  su.stats.health = 1;

  const template = INITIAL_COMPANIONS.find((item) => item.id === 'npc_su')!;
  assert.deepEqual(template.traits, ['好胜', '重情']);
  assert.deepEqual(template.relationships, { npc_mo: 55 });
  assert.equal(template.affinity, undefined);
  const fresh = makeCompanion(template);
  assert.equal(fresh.affinity, 50);
  assert.equal(fresh.stats.health, 80);
  assert.deepEqual(fresh.memory, []);
});

test('[CONTRACT] companion yearly proposals separate decision from settlement', () => {
  const state = createGame(getBuiltinScenario('cultivation')!, 'local', 7);
  const player = state.characters.player;
  const su = state.characters.npc_su;

  assert.equal(proposeCompanionYearlyAction({ ...su, affinity: 65 }, player, 0.1, 3).kind, 'gift');
  assert.equal(proposeCompanionYearlyAction({ ...su, affinity: 25 }, player, 0.1, 3).kind, 'rumor');
  assert.equal(proposeCompanionYearlyAction({ ...su, affinity: 45 }, player, 0.1, 3).kind, 'distant');
  const breakthrough = proposeCompanionYearlyAction({ ...su, stats: { ...su.stats, spirit: 45 }, realmIndex: 1 }, player, 0.3);
  assert.equal(breakthrough.kind, 'breakthrough');
  assert.equal(proposeCompanionYearlyAction({ ...su, stats: { ...su.stats, spirit: 10 } }, player, 0.3).kind, 'cultivate');
  assert.equal(proposeCompanionYearlyAction(su, player, 0.7).kind, 'travel');
  assert.equal(proposeCompanionYearlyAction(su, player, 0.9).kind, 'meditate');
  // 提案函数不得修改传入人物状态
  assert.equal(su.realmIndex, 1);
  assert.equal(su.stats.spirit, 40);
});

test('[CONTRACT] shared inheritance unlocks a legal fixed-seed follow-up with Su Wanqing', async () => {
  const { state, route, scenario, studyBeforeAffinity } = await playSharedRoute(42, 'cross-check');
  const caveIndex = route.indexOf('cave-return:share');
  const studyIndex = route.indexOf('inheritance-study:cross-check');
  assert.ok(caveIndex >= 0 && studyIndex > caveIndex, route.join(' -> '));
  assert.ok(route.includes('ancient-cave:seal'));
  assert.equal(route.includes('ancient-cave:explore'), false);
  assert.equal(state.flags.includes('shared-inheritance'), true);
  assert.equal(state.flags.includes('inheritance'), false);
  assert.equal(state.flags.includes('inheritance-studied'), true);
  assert.equal(state.status, 'playing');

  const su = state.characters.npc_su;
  assert.equal(su.affinity, studyBeforeAffinity + 4);
  assert.equal(su.lastAction, '在灯下校读古修注疏。');
  assert.ok(su.memory.some((entry) => entry.includes('与你在青灯下互校古修残篇')));
  assert.ok(state.characters.player.memory.some((entry) => entry.includes('与苏晚晴互校古修残篇')));

  // 读档与快照冻结：新事件在快照内，读档后人物与历史保持一致
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', state).ok, true);
  const loaded = loadGameResult(storage, 'save').value;
  assert.ok(loaded);
  assert.deepEqual(loaded.characters.npc_su, su);
  assert.deepEqual(loaded.flags, state.flags);
  assert.equal(loaded.worldSnapshot?.content?.eventPool.some((event) => event.id === 'inheritance-study'), true);
  assert.equal(loaded.timeline.filter((entry) => entry.eventId === 'inheritance-study').length, 1);
  const restored: Scenario = restoreBuiltinScenario(scenario, loaded.worldSnapshot!);
  assert.equal(restored.eventPool.some((event) => event.id === 'inheritance-study'), true);
});

test('[CONTRACT] solo inheritance never offers the shared-inheritance follow-up', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const driver = new LocalDriver();
  let state = createGame(scenario, 'local', 101);
  const route: string[] = [];
  for (let step = 0; step < 80 && state.status === 'playing'; step++) {
    while (state.characters.player.realmIndex < 3
      && state.characters.player.stats.spirit >= 30
      && state.characters.player.stats.health > 25) {
      const result = attemptBreakthrough(state, scenario);
      state = result.state;
      if (!result.success) break;
    }
    const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
    const eventId = presentation.eventId ?? '';
    const choiceId = eventId === 'ancient-cave' ? 'seal'
      : eventId === 'cave-return' ? 'open'
        : SAFE_CHOICES[eventId] ?? presentation.choices[0].id;
    const choice = presentation.choices.find((item) => item.id === choiceId)!;
    route.push(`${eventId}:${choice.id}`);
    state = applyChoice(state, choice, nextRngState, scenario);
  }
  assert.ok(route.includes('cave-return:open'), route.join(' -> '));
  assert.equal(state.flags.includes('inheritance'), true);
  assert.equal(state.flags.includes('shared-inheritance'), false);
  assert.equal(route.some((entry) => entry.startsWith('inheritance-study')), false);
  const study = scenario.eventPool.find((event) => event.id === 'inheritance-study')!;
  assert.equal(isEventEligible(state, scenario, study), false);
});

test('[CONTRACT] split-work and keep-core produce distinct cooperation and friction outcomes', async () => {
  const split = await playSharedRoute(101, 'split-work');
  assert.equal(split.state.characters.npc_su.affinity, split.studyBeforeAffinity + 2);
  assert.equal(split.state.flags.includes('inheritance-studied'), true);

  const guarded = await playSharedRoute(42, 'keep-core');
  assert.equal(guarded.state.characters.npc_su.affinity, guarded.studyBeforeAffinity - 3);
  assert.equal(guarded.state.flags.includes('inheritance-studied'), false);
  assert.ok(guarded.state.characters.npc_su.memory.some((entry) => entry.includes('只给她看了浅层注文')));
  assert.equal(guarded.state.characters.npc_su.lastAction, '独自揣摩残篇注文。');
});

test('[CONTRACT] follow-up event is blocked when Su Wanqing is dead or retired in local and mocked API', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const study = scenario.eventPool.find((event) => event.id === 'inheritance-study')!;
  const base = createGame(scenario, 'local', 42);
  base.flags = ['shared-inheritance'];
  base.characters.player.realmIndex = 2;

  for (const reason of ['dead', 'retired'] as const) {
    const state: WorldState = structuredClone(base);
    if (reason === 'dead') state.characters.npc_su.stats.health = 0;
    else state.characters.npc_su.lastAction = '寿元已尽，安然坐化。';
    assert.equal(isEventEligible(state, scenario, study), false, reason);

    const local = new LocalDriver();
    for (let i = 0; i < 20; i++) {
      const { presentation } = await local.presentTurn(state, scenario);
      assert.notEqual(presentation.eventId, 'inheritance-study');
    }

    const fetchImpl: typeof fetch = async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        title: study.title,
        narration: study.narration,
        choices: study.choices.map((choice) => ({
          label: choice.label, outcomeText: choice.outcomeText, effect: choice.effect,
        })),
      }) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const api = new ApiDriver({
      baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model', fetchImpl,
    });
    const { presentation } = await api.presentTurn(state, scenario);
    assert.notEqual(presentation.eventId, 'inheritance-study');
    assert.match(presentation.narration, /AI 服务暂不可用/);
  }
});

test('[COMPAT] old builtin snapshots without inheritance-study still restore frozen content', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const legacy = structuredClone(createGame(scenario, 'local', 42));
  legacy.worldSnapshot!.content!.eventPool = legacy.worldSnapshot!.content!.eventPool
    .filter((event) => event.id !== 'inheritance-study');
  const restored = restoreBuiltinScenario(scenario, legacy.worldSnapshot!);
  assert.equal(restored.eventPool.some((event) => event.id === 'inheritance-study'), false);
  assert.equal(typeof restored.canPresentEvent, 'function');
});
