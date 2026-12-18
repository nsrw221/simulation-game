import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import { applyAutoTurn, applyChoice, attemptBreakthrough, createGame } from './core/engine.js';
import { LocalDriver, isEventEligible } from './core/local-driver.js';
import { nextRandom } from './core/rng.js';
import { loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { Scenario, ScenarioEvent, TurnPresentation, WorldState } from './core/types.js';
import { importWorldJson } from './core/world-module.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import {
  EMERGENT_NPC_TEMPLATES, INITIAL_COMPANIONS, classifyCompanionGoal, makeCompanion,
} from './scenarios/cultivation.js';
import { urbanWorld } from './scenarios/urban.js';

const COMPANION_REQUEST_ID = 'companion-request';
const SHARED_INHERITANCE_CHOICE_ID = 'use-shared-inheritance';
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

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function companionsOnly(
  scenario: Scenario,
  entries: Array<{ id: string; name: string; goal: string; traits?: string[] }>,
  seed = 42,
  flags: string[] = [],
): WorldState {
  const state = createGame(scenario, 'local', seed);
  state.characters = {
    player: state.characters.player,
    ...Object.fromEntries(entries.map(({ id, name, goal, traits }) => [id, makeCompanion({
      id, name, age: 20, goal, traits: traits ?? ['勤恳'], realmIndex: 1, affinity: 50,
    })])),
  };
  state.flags = [...flags];
  return state;
}

function companionPrototype(scenario: Scenario, state: WorldState): ScenarioEvent {
  const event = scenario.buildDynamicEvents?.(state).find((item) => item.id === COMPANION_REQUEST_ID);
  assert.ok(event, `${COMPANION_REQUEST_ID} prototype missing`);
  return event;
}

function resolveRequest(scenario: Scenario, state: WorldState) {
  const before = structuredClone(state);
  const event = companionPrototype(scenario, state);
  const resolved = scenario.resolveDynamicEvent?.(state, event, state.rngState);
  assert.ok(resolved, 'companion request did not resolve');
  assert.deepEqual(state, before, 'resolveDynamicEvent must not mutate state');
  return resolved!;
}

function mockApiDriver(content: unknown, fallbackToLocal = true): ApiDriver {
  const fetchImpl: typeof fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(content) } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return new ApiDriver({
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'unit-test-key',
    model: 'test-model',
    fetchImpl,
    fallbackToLocal,
  });
}

function exclusiveMarkers(choice: TurnPresentation['choices'][number]) {
  return {
    memory: choice.effect.addMemory,
    npcMemories: (choice.effect.npcEffects ?? [])
      .map((effect) => effect.memory)
      .filter((value): value is string => Boolean(value)),
    lastActions: (choice.effect.npcEffects ?? [])
      .map((effect) => effect.lastAction)
      .filter((value): value is string => Boolean(value)),
  };
}

function effectHasExclusiveMarkers(
  effect: TurnPresentation['choices'][number]['effect'],
  markers: ReturnType<typeof exclusiveMarkers>,
): boolean {
  if (markers.memory && effect.addMemory === markers.memory) return true;
  return (effect.npcEffects ?? []).some((npcEffect) =>
    (npcEffect.memory !== undefined && markers.npcMemories.includes(npcEffect.memory))
    || (npcEffect.lastAction !== undefined && markers.lastActions.includes(npcEffect.lastAction)));
}

function stateHasExclusiveMarkers(
  state: WorldState,
  markers: ReturnType<typeof exclusiveMarkers>,
): boolean {
  if (Object.values(state.characters).some((character) =>
    (markers.memory !== undefined && character.memory.some((line) => line.includes(markers.memory!)))
    || markers.npcMemories.some((memory) => character.memory.some((line) => line.includes(memory)))
    || markers.lastActions.some((action) => (character.lastAction ?? '').includes(action)))) return true;
  return false;
}

test('[CONTRACT] companion candidates are pure and missing experience keeps original choices and RNG', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: '成为青云宗内门弟子' },
  ]);
  const snapshot = structuredClone(state);
  const first = scenario.buildDynamicEvents!(state);
  const second = scenario.buildDynamicEvents!(state);
  assert.deepEqual(first, second);
  assert.deepEqual(state, snapshot, 'candidate generation must not mutate state');
  assert.equal(state.rngState, snapshot.rngState);

  const resolved = resolveRequest(scenario, state);
  assert.deepEqual(resolved.presentation.choices.map((choice) => choice.id), [
    'share-all', 'share-brief', 'decline',
  ]);
  assert.equal(resolved.presentation.choices.some((choice) => choice.id === 'listen'), false);
  assert.equal(resolved.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), false);
  assert.equal(resolved.nextRngState, nextRandom(state.rngState).nextState);
  assert.doesNotMatch(resolved.presentation.narration, /古修手书/);

  const shareAll = resolved.presentation.choices.find((choice) => choice.id === 'share-all')!;
  assert.equal(shareAll.eventId, COMPANION_REQUEST_ID);
  assert.deepEqual(shareAll.effect.stats, { spirit: -2, comprehension: 4 });
  assert.deepEqual(shareAll.effect.npcEffects, [{
    npcId: 'npc_su', affinity: 3,
    memory: '与无名散修对谈修炼心得，获益良多。',
    lastAction: '与你对谈修炼心得。',
  }]);
  assert.equal(resolved.presentation.choices.find((choice) => choice.id === 'decline')?.id, 'decline');

  const qualified = structuredClone(state);
  qualified.flags.push('shared-inheritance');
  const resolvedQualified = resolveRequest(scenario, qualified);
  assert.equal(resolvedQualified.nextRngState, resolved.nextRngState);
  assert.deepEqual(
    resolvedQualified.presentation.choices.slice(0, 3),
    resolved.presentation.choices,
    'base choices, order and effects must stay unchanged when extension is appended',
  );
});

test('[CONTRACT] shared inheritance appends one Su option with cost, memory and a single settlement', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: '成为青云宗内门弟子' },
  ], 42, ['shared-inheritance']);
  const resolved = resolveRequest(scenario, state);
  const { presentation } = resolved;
  assert.deepEqual(presentation.choices.map((choice) => choice.id), [
    'share-all', 'share-brief', 'decline', SHARED_INHERITANCE_CHOICE_ID,
  ]);
  assert.equal(new Set(presentation.choices.map((choice) => choice.id)).size, presentation.choices.length);
  assert.deepEqual(resolveRequest(scenario, state), resolved, 'same seed must replay the same composition');
  assert.match(presentation.narration, /古修手书/);
  const special = presentation.choices.find((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID)!;
  assert.equal(special.eventId, COMPANION_REQUEST_ID);
  assert.ok(special.label.length > 0 && /手书|传承/.test(special.label));
  assert.match(special.outcomeText, /手书/);
  assert.ok((special.effect.stats?.spirit ?? 0) < 0, 'new option must have an explicit cost');
  assert.ok((special.effect.stats?.comprehension ?? 0) > 0);
  assert.equal(special.effect.setFlag, undefined);
  assert.equal(special.effect.setFlags, undefined);
  assert.ok(special.effect.addMemory?.includes('古修手书'));
  const npcEffect = special.effect.npcEffects?.find((effect) => effect.npcId === 'npc_su');
  assert.ok(npcEffect);
  assert.ok((npcEffect.affinity ?? 0) > 0);
  assert.ok(npcEffect.memory && npcEffect.lastAction);

  assert.throws(() => applyChoice(
    { ...state, pending: presentation },
    { ...special, id: 'forged-choice' },
    resolved.nextRngState,
    scenario,
  ), /不属于当前回合/);

  const next = applyChoice({ ...state, pending: presentation }, special, resolved.nextRngState, scenario);
  assert.equal(next.pending, undefined);
  assert.equal(next.characters.player.stats.spirit, state.characters.player.stats.spirit + special.effect.stats!.spirit!);
  assert.equal(
    next.characters.player.stats.comprehension,
    state.characters.player.stats.comprehension + special.effect.stats!.comprehension!,
  );
  assert.equal(next.characters.player.stats.mindset, state.characters.player.stats.mindset + (special.effect.stats!.mindset ?? 0));
  assert.equal(next.characters.npc_su.affinity, (state.characters.npc_su.affinity ?? 50) + (npcEffect.affinity ?? 0));
  assert.equal(next.characters.npc_su.memory.filter((line) => line.includes('古修手书')).length, 1);
  assert.equal(next.characters.player.memory.filter((line) => line.includes('古修手书')).length, 1);
  assert.equal(next.timeline.length, 1);
  assert.equal(next.timeline[0].eventId, COMPANION_REQUEST_ID);
  assert.match(next.timeline[0].title, /苏晚晴/);
  assert.equal(next.flags.includes('inheritance-studied'), false);
  assert.equal(next.flags.includes('shared-inheritance'), true);
});

test('[CONTRACT] shared inheritance extension is scoped to living Su, her cultivation request and the flag', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const suGoal = '成为青云宗内门弟子';

  const otherCultivator = companionsOnly(scenario, [
    { id: 'npc_zhao', name: '赵铁山', goal: '拜入青云宗外门' },
  ], 42, ['shared-inheritance']);
  const other = resolveRequest(scenario, otherCultivator);
  assert.equal(other.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), false);

  const noFlag = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: suGoal },
  ]);
  const missing = resolveRequest(scenario, noFlag);
  assert.equal(missing.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), false);

  const wrongMotive = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: '在坊市开一间自己的药铺' },
  ], 42, ['shared-inheritance']);
  const mismatch = resolveRequest(scenario, wrongMotive);
  assert.equal(mismatch.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), false);
  assert.ok(mismatch.presentation.choices.some((choice) => choice.id === 'help-shop'));

  const otherWorldFlag = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: suGoal },
  ], 42, ['networked']);
  assert.equal(resolveRequest(scenario, otherWorldFlag).presentation.choices
    .some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), false);

  const dead = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: suGoal },
  ], 42, ['shared-inheritance']);
  dead.characters.npc_su.stats.health = 0;
  assert.equal(scenario.buildDynamicEvents!(dead).some((event) => event.id === COMPANION_REQUEST_ID), false);
  assert.equal(scenario.resolveDynamicEvent!(dead, {
    id: COMPANION_REQUEST_ID, title: '同道求助', narration: '', weight: 2.5, choices: [],
  }, dead.rngState), undefined);

  const retired = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: suGoal },
  ], 42, ['shared-inheritance']);
  retired.characters.npc_su.lastAction = '寿元已尽，安然坐化。';
  assert.equal(scenario.buildDynamicEvents!(retired).some((event) => event.id === COMPANION_REQUEST_ID), false);
});

test('[CONTRACT] initial goal categories are reachable for companion requests', () => {
  const byId = (id: string) => INITIAL_COMPANIONS.find((item) => item.id === id)!;
  assert.equal(classifyCompanionGoal(byId('npc_su').goal), 'cultivation');
  assert.equal(classifyCompanionGoal(byId('npc_mo').goal), 'guard');
  const categories = new Set([
    ...INITIAL_COMPANIONS.map((item) => classifyCompanionGoal(item.goal)),
    ...EMERGENT_NPC_TEMPLATES.map((item) => classifyCompanionGoal(item.goal)),
  ]);
  assert.deepEqual([...categories].sort(), [
    'cultivation', 'exploration', 'guard', 'livelihood', 'relationship',
  ]);
  const scenario = getBuiltinScenario('cultivation')!;
  const initial = createGame(scenario, 'local', 42);
  assert.ok(scenario.buildDynamicEvents!(initial).some((event) => event.id === COMPANION_REQUEST_ID));
});

test('[LEGACY] fixed-seed normal route reaches the shared-inheritance companion option', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const driver = new LocalDriver();
  let state = createGame(scenario, 'local', 5);
  const route: string[] = [];
  let specialPresentation: TurnPresentation | undefined;
  let specialChoice: TurnPresentation['choices'][number] | undefined;
  let specialNextRngState = 0;

  for (let step = 0; step < 80 && state.status === 'playing'; step++) {
    while (
      state.characters.player.realmIndex < 2
      && state.characters.player.stats.spirit >= 30
      && state.characters.player.stats.health > 25
    ) {
      const result = attemptBreakthrough(state, scenario);
      state = result.state;
      route.push(`breakthrough:${state.characters.player.realmIndex}:${result.success ? 'success' : 'failure'}`);
      if (!result.success) break;
    }
    const turn = await driver.presentTurn(state, scenario);
    const eventId = turn.presentation.eventId ?? '';
    if (eventId === COMPANION_REQUEST_ID
      && turn.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID)) {
      specialPresentation = turn.presentation;
      specialChoice = turn.presentation.choices.find((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID);
      specialNextRngState = turn.nextRngState;
      route.push(`${eventId}:${SHARED_INHERITANCE_CHOICE_ID}`);
      break;
    }
    const choiceId = eventId === 'ancient-cave' ? 'seal'
      : eventId === 'cave-return' ? 'share'
        : eventId === 'inheritance-study' ? 'cross-check'
          : eventId === COMPANION_REQUEST_ID ? 'decline'
            : ROUTE_CHOICES[eventId] ?? turn.presentation.choices[0].id;
    const choice = turn.presentation.choices.find((item) => item.id === choiceId);
    assert.ok(choice, `missing choice ${eventId}:${choiceId}`);
    route.push(`${eventId}:${choice.id}`);
    state = applyChoice({ ...state, pending: turn.presentation }, choice, turn.nextRngState, scenario);
  }

  assert.ok(specialPresentation && specialChoice, route.join(' -> '));
  assert.ok(route.includes('cave-return:share'), route.join(' -> '));
  assert.ok(route.includes('inheritance-study:cross-check'), route.join(' -> '));
  assert.equal(specialPresentation!.title, '同道求助 · 苏晚晴 · 稳脉之法');
  assert.equal(state.flags.includes('shared-inheritance'), true);
  assert.equal(state.flags.includes('inheritance-studied'), true);
  const before = structuredClone(state);
  const settled = applyChoice(
    { ...state, pending: specialPresentation! },
    specialChoice!,
    specialNextRngState,
    scenario,
  );
  assert.equal(settled.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);
  assert.equal(settled.characters.npc_su.affinity, (before.characters.npc_su.affinity ?? 50) + 3);
  assert.equal(settled.characters.player.stats.spirit, before.characters.player.stats.spirit - 3);
  assert.equal(
    settled.characters.player.stats.comprehension,
    Math.min(100, before.characters.player.stats.comprehension + 3),
  );
});

test('[CONTRACT] composed pending choices are frozen across save/load and shared by manual and auto flows', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: '成为青云宗内门弟子' },
  ], 42, ['shared-inheritance']);
  const resolved = resolveRequest(scenario, state);
  const special = resolved.presentation.choices.find((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID)!;
  const pendingState: WorldState = { ...state, pending: resolved.presentation, rngState: resolved.nextRngState };
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', pendingState).ok, true);
  const loaded = loadGameResult(storage, 'save').value!;
  assert.deepEqual(loaded.pending, resolved.presentation);
  const driver = new LocalDriver();
  const presented = await driver.presentTurn(loaded, scenario);
  assert.deepEqual(presented.presentation, resolved.presentation, 'pending must not be recomposed on load');
  const manual = applyChoice(loaded, special, loaded.rngState, scenario);
  assert.equal(manual.pending, undefined);
  assert.equal(manual.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);

  const oldPending: TurnPresentation = structuredClone(resolved.presentation);
  oldPending.choices = oldPending.choices.filter((choice) => choice.id !== SHARED_INHERITANCE_CHOICE_ID);
  const oldState: WorldState = { ...structuredClone(state), pending: oldPending, rngState: resolved.nextRngState };
  const oldStorage = memoryStorage();
  assert.equal(saveGame(oldStorage, 'save', oldState).ok, true);
  const oldLoaded = loadGameResult(oldStorage, 'save').value!;
  const oldPresented = await driver.presentTurn(oldLoaded, scenario);
  assert.deepEqual(oldPresented.presentation, oldPending);
  assert.equal(oldPresented.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), false);
  assert.throws(
    () => applyChoice(oldLoaded, { ...special, id: SHARED_INHERITANCE_CHOICE_ID }, oldLoaded.rngState, scenario),
    /不属于当前回合/,
  );
  const baseChoice = oldPending.choices.find((choice) => choice.id === 'share-brief')!;
  const oldSettled = applyChoice(oldLoaded, baseChoice, oldLoaded.rngState, scenario);
  assert.equal(oldSettled.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);

  const forced: Scenario = { ...scenario, eventPool: [] };
  const autoState: WorldState = { ...structuredClone(state), autoPlay: true };
  const listed = await driver.presentTurn(autoState, forced);
  assert.deepEqual(listed.presentation.choices.map((choice) => choice.id), [
    'share-all', 'share-brief', 'decline', SHARED_INHERITANCE_CHOICE_ID,
  ]);
  const selection = nextRandom(listed.nextRngState);
  const index = Math.floor(selection.value * listed.presentation.choices.length);
  const { result, nextRngState } = await driver.presentAutoTurn(autoState, forced);
  assert.equal(result.title, listed.presentation.title);
  assert.equal(result.label, listed.presentation.choices[index].label);
  assert.equal(result.outcome, listed.presentation.choices[index].outcomeText);
  assert.deepEqual(result.effect, listed.presentation.choices[index].effect);
  const autoSettled = applyAutoTurn(autoState, result, nextRngState, scenario);
  assert.equal(autoSettled.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);

  let autoCanPickSpecial = false;
  for (let offset = 0; offset < 500 && !autoCanPickSpecial; offset++) {
    const probe = { ...autoState, rngState: autoState.rngState + offset };
    const probePresentation = await driver.presentTurn(probe, forced);
    const roll = nextRandom(probePresentation.nextRngState);
    const choiceIndex = Math.floor(roll.value * probePresentation.presentation.choices.length);
    if (probePresentation.presentation.choices[choiceIndex].id === SHARED_INHERITANCE_CHOICE_ID) {
      autoCanPickSpecial = true;
    }
  }
  assert.equal(autoCanPickSpecial, true, 'auto mode must draw from the same composed list');
});

test('[CONTRACT] urban restructuring composition preserves both events and isolates shared effects', async () => {
  const normal = urbanWorld.eventPool.find((event) => event.id === 'urban-restructure')!;
  const referral = urbanWorld.eventPool.find((event) => event.id === 'urban-restructure-referral')!;
  assert.ok(normal && referral);
  assert.equal(normal.weight, 2);
  assert.equal(referral.weight, 2);
  assert.equal(normal.once, true);
  assert.equal(referral.once, true);
  assert.deepEqual(normal.choices.map((choice) => choice.id), ['accept-package', 'stay']);
  assert.deepEqual(referral.choices.map((choice) => choice.id), ['accept-package', 'stay', 'apply-transfer']);
  assert.deepEqual(normal.requirement, { minRealm: 1, excludedFlags: ['networked', 'restructure-done'] });
  assert.deepEqual(referral.requirement, {
    minRealm: 1, requiredFlags: ['networked'], excludedFlags: ['restructure-done'],
  });

  const expected = {
    'accept-package': {
      label: '接受补偿离开',
      outcomeText: '你签下协议，把工牌放进纸箱。',
      effect: { stats: { mindset: 2, health: 2 }, setFlags: ['laid-off', 'restructure-done'] },
    },
    stay: {
      label: '申请留下',
      outcomeText: '你写下申请，继续留在原来的团队。',
      effect: { stats: { spirit: 1, mindset: -2 }, setFlags: ['restructure-done'] },
    },
    'apply-transfer': {
      label: '请林岚内推，申请转组',
      outcomeText: '人事收下申请，说还得等产品组点头。你把充电宝塞进包里，想着哪天顺路还她。',
      effect: {
        setFlags: ['restructure-done', 'transfer-applied'],
        addMemory: '通过团建认识的林岚申请转去产品组，等候答复。',
      },
    },
  } as const;
  for (const event of [normal, referral]) {
    for (const choice of event.choices) {
      const wanted = expected[choice.id as keyof typeof expected];
      assert.equal(choice.label, wanted.label);
      assert.equal(choice.outcomeText, wanted.outcomeText);
      assert.deepEqual(choice.effect, wanted.effect);
    }
  }
  assert.notEqual(normal.choices[0], referral.choices[0], 'events must not share choice objects');
  assert.notEqual(normal.choices[0].effect, referral.choices[0].effect, 'events must not share mutable effects');
  assert.deepEqual(normal.choices[0], referral.choices[0]);
  assert.ok(normal.choices.every((choice) => choice.effect.setFlags?.includes('restructure-done')));
  assert.ok(referral.choices.every((choice) => choice.effect.setFlags?.includes('restructure-done')));
  assert.match(referral.narration, /林岚/);
  const imported = importWorldJson(urbanWorld);
  assert.equal(imported.schemaVersion, 2);
  assert.deepEqual(
    imported.eventPool.find((event) => event.id === 'urban-restructure-referral')?.choices.map((choice) => choice.id),
    ['accept-package', 'stay', 'apply-transfer'],
  );
});

test('[CONTRACT] urban mutual exclusion, transfer and handover paths stay consistent', () => {
  const scenario = getBuiltinScenario('urban-life')!;
  const normal = scenario.eventPool.find((event) => event.id === 'urban-restructure')!;
  const referral = scenario.eventPool.find((event) => event.id === 'urban-restructure-referral')!;
  const handover = scenario.eventPool.find((event) => event.id === 'urban-handover')!;
  const state = createGame(scenario, 'local', 1);
  state.flags = ['networked'];
  state.characters.player.realmIndex = 2;

  const afterRestructureThenSocial = structuredClone(state);
  afterRestructureThenSocial.flags = ['networked', 'restructure-done'];
  assert.equal(isEventEligible(afterRestructureThenSocial, scenario, normal), false);
  assert.equal(isEventEligible(afterRestructureThenSocial, scenario, referral), false);

  const cultivationFlagOnly = structuredClone(state);
  cultivationFlagOnly.flags = ['shared-inheritance'];
  assert.equal(isEventEligible(cultivationFlagOnly, scenario, referral), false);
  assert.equal(isEventEligible(cultivationFlagOnly, scenario, normal), true);

  assert.equal(Object.values(state.characters).some((character) => character.name === '林岚'), false);
  const referralPending = {
    eventId: referral.id,
    title: referral.title,
    narration: referral.narration,
    choices: structuredClone(referral.choices),
    source: 'local' as const,
  };
  const applied = applyChoice(
    { ...state, pending: referralPending },
    referralPending.choices.find((choice) => choice.id === 'apply-transfer')!,
    state.rngState,
    scenario,
  );
  assert.equal(applied.flags.includes('restructure-done'), true);
  assert.equal(applied.flags.includes('transfer-applied'), true);
  assert.equal(applied.flags.includes('transfer-closed'), false);
  assert.equal(applied.flags.includes('joined-product'), false);
  assert.ok(applied.characters.player.memory.some((line) => line.includes('林岚')));
  assert.equal(isEventEligible(applied, scenario, handover), true);
  assert.equal(isEventEligible(applied, scenario, referral), false);

  const handoverPending = {
    eventId: handover.id,
    title: handover.title,
    narration: handover.narration,
    choices: structuredClone(handover.choices),
    source: 'local' as const,
  };
  const joined = applyChoice(
    { ...applied, pending: handoverPending },
    handoverPending.choices.find((choice) => choice.id === 'take')!,
    applied.rngState,
    scenario,
  );
  assert.equal(joined.flags.includes('transfer-closed'), true);
  assert.equal(joined.flags.includes('joined-product'), true);

  const laidOff = structuredClone(state);
  laidOff.flags = [...laidOff.flags, 'transfer-applied', 'laid-off'];
  assert.equal(isEventEligible(laidOff, scenario, handover), false);
});

test('[CONTRACT] static urban events still match mocked API and dynamic choices are not linked through API', async () => {
  const scenario = getBuiltinScenario('urban-life')!;
  for (const item of [
    { eventId: 'urban-restructure', flags: [] as string[] },
    { eventId: 'urban-restructure-referral', flags: ['networked'] },
  ]) {
    const event = scenario.eventPool.find((entry) => entry.id === item.eventId)!;
    const state = createGame(scenario, 'local', 1);
    state.flags = [...item.flags];
    state.characters.player.realmIndex = 2;
    const fetchImpl: typeof fetch = async () => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({
        title: event.title,
        narration: event.narration,
        choices: event.choices.map((choice) => ({
          label: choice.label, outcomeText: choice.outcomeText, effect: choice.effect,
        })),
      }) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    const api = new ApiDriver({
      baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model', fetchImpl,
    });
    const { presentation, nextRngState } = await api.presentTurn(state, scenario);
    assert.equal(presentation.eventId, event.id);
    assert.deepEqual(presentation.choices.map((choice) => choice.id), event.choices.map((choice) => choice.id));
    assert.equal(nextRngState, state.rngState);
  }

  const fakeState = createGame(scenario, 'local', 1);
  fakeState.characters.player.realmIndex = 2;
  fakeState.flags = ['networked'];
  const fakeFetch: typeof fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({
      title: '伪造转组',
      narration: '模型直接给出了转组结果。',
      choices: [
        { label: '直接转组', outcomeText: '跳过申请和交接。', effect: { setFlags: ['transfer-applied', 'joined-product'], stats: { spirit: 10 } } },
        { label: '拒绝', outcomeText: '什么也没发生。', effect: {} },
      ],
    }) } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const fakeApi = new ApiDriver({
    baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model', fetchImpl: fakeFetch,
  });
  const fakeTurn = await fakeApi.presentTurn(fakeState, scenario);
  assert.equal(fakeTurn.presentation.source, 'local');
  assert.match(fakeApi.getLastNotice(), /改写本地剧情状态/);
  assert.doesNotMatch(fakeTurn.presentation.narration, /AI 服务暂不可用/);
  assert.equal(fakeState.flags.includes('transfer-applied'), false);

  const cultivation = getBuiltinScenario('cultivation')!;
  const compState = companionsOnly(cultivation, [
    { id: 'npc_su', name: '苏晚晴', goal: '成为青云宗内门弟子' },
  ], 42, ['shared-inheritance']);
  const compResolved = resolveRequest(cultivation, compState);
  const dynamicFetch: typeof fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify({
      title: compResolved.presentation.title,
      narration: compResolved.presentation.narration,
      choices: compResolved.presentation.choices.map((choice) => ({
        label: choice.label, outcomeText: choice.outcomeText, effect: choice.effect,
      })),
    }) } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const dynamicApi = new ApiDriver({
    baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model', fetchImpl: dynamicFetch,
  });
  const dynamicTurn = await dynamicApi.presentTurn(compState, cultivation);
  assert.notEqual(dynamicTurn.presentation.eventId, COMPANION_REQUEST_ID);
  assert.equal(dynamicTurn.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), false);
});

test('[CONTRACT] inheritance-study remains independent across new option, old pending, manual and auto', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const study = scenario.eventPool.find((event) => event.id === 'inheritance-study')!;
  assert.ok(study);
  const base = createGame(scenario, 'local', 42);
  base.flags = ['shared-inheritance'];
  base.characters.player.realmIndex = 2;
  assert.equal(isEventEligible(base, scenario, study), true);

  const requestState = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: '成为青云宗内门弟子' },
  ], 42, ['shared-inheritance']);
  requestState.characters.player.realmIndex = 2;
  const resolved = resolveRequest(scenario, requestState);
  const special = resolved.presentation.choices.find((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID)!;
  const afterSpecial = applyChoice({ ...requestState, pending: resolved.presentation }, special, resolved.nextRngState, scenario);
  assert.equal(afterSpecial.timeline.some((entry) => entry.eventId === 'inheritance-study'), false);
  assert.equal(isEventEligible(afterSpecial, scenario, study), true);

  const forced: Scenario = { ...scenario, eventPool: [study], buildDynamicEvents: () => [] };
  const driver = new LocalDriver();
  const manualPresentation = await driver.presentTurn(afterSpecial, forced);
  assert.equal(manualPresentation.presentation.eventId, 'inheritance-study');
  const crossCheck = manualPresentation.presentation.choices.find((choice) => choice.id === 'cross-check')!;
  const studyDone = applyChoice(
    { ...afterSpecial, pending: manualPresentation.presentation },
    crossCheck,
    manualPresentation.nextRngState,
    scenario,
  );
  assert.equal(studyDone.flags.includes('inheritance-studied'), true);
  assert.equal(studyDone.timeline.filter((entry) => entry.eventId === 'inheritance-study').length, 1);
  assert.equal(studyDone.timeline.some((entry) => entry.eventId === COMPANION_REQUEST_ID), true);
  assert.equal(isEventEligible(studyDone, scenario, study), false);

  const studyPending: TurnPresentation = {
    eventId: study.id,
    title: study.title,
    narration: study.narration,
    choices: structuredClone(study.choices).map((choice) => ({ ...choice, eventId: study.id })),
    source: 'local',
  };
  const oldState: WorldState = { ...base, pending: studyPending };
  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', oldState).ok, true);
  const loaded = loadGameResult(storage, 'save').value!;
  assert.deepEqual(loaded.pending, studyPending);
  const oldSettled = applyChoice(loaded, studyPending.choices[0], loaded.rngState, scenario);
  assert.equal(oldSettled.flags.includes('inheritance-studied'), true);
  const presented = await driver.presentTurn(base, forced);
  assert.equal(presented.presentation.eventId, 'inheritance-study');

  const auto = await driver.presentAutoTurn({ ...base, autoPlay: true }, forced);
  assert.equal(auto.result.eventId, 'inheritance-study');
  assert.ok(study.choices.some((choice) => choice.label === auto.result.label));

  const dead = structuredClone(base);
  dead.characters.npc_su.stats.health = 0;
  assert.equal(isEventEligible(dead, scenario, study), false);
});

test('[CONTRACT] shared inheritance option requires 3 spirit and narration stays in sync', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const makeState = (spirit: number) => {
    const state = companionsOnly(scenario, [
      { id: 'npc_su', name: '苏晚晴', goal: '成为青云宗内门弟子' },
    ], 42, ['shared-inheritance']);
    state.characters.player.stats.spirit = spirit;
    return state;
  };

  for (const spirit of [0, 2]) {
    const state = makeState(spirit);
    const resolved = resolveRequest(scenario, state);
    assert.equal(
      resolved.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID),
      false,
      `spirit=${spirit} must not offer the option`,
    );
    assert.deepEqual(resolved.presentation.choices.map((choice) => choice.id), [
      'share-all', 'share-brief', 'decline',
    ]);
    assert.doesNotMatch(resolved.presentation.narration, /古修手书/, `spirit=${spirit} narration`);
  }

  const exact = makeState(3);
  const resolved = resolveRequest(scenario, exact);
  const special = resolved.presentation.choices.find((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID);
  assert.ok(special, 'spirit=3 must offer the option');
  assert.match(resolved.presentation.narration, /古修手书/);
  const settled = applyChoice(
    { ...exact, pending: resolved.presentation },
    special,
    resolved.nextRngState,
    scenario,
  );
  assert.equal(settled.characters.player.stats.spirit, 0);
  assert.equal(
    settled.characters.player.stats.comprehension,
    Math.min(100, exact.characters.player.stats.comprehension + 3),
  );
  assert.equal(
    settled.characters.player.stats.mindset,
    Math.min(100, exact.characters.player.stats.mindset + 1),
  );
  assert.equal(settled.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);

  // 规则更新只影响新组合；旧 pending 原样冻结，仍可按原选项结算。
  const oldState = makeState(3);
  const oldResolved = resolveRequest(scenario, oldState);
  const oldSpecial = oldResolved.presentation.choices.find((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID)!;
  const stale: WorldState = {
    ...structuredClone(oldState),
    flags: [],
    rngState: oldResolved.nextRngState,
    pending: oldResolved.presentation,
  };
  stale.characters.player.stats.spirit = 2;
  const staleStorage = memoryStorage();
  assert.equal(saveGame(staleStorage, 'save', stale).ok, true);
  const staleLoaded = loadGameResult(staleStorage, 'save').value!;
  assert.deepEqual(staleLoaded.pending, oldResolved.presentation);
  const oldPresented = await new LocalDriver().presentTurn(staleLoaded, scenario);
  assert.deepEqual(oldPresented.presentation, oldResolved.presentation);
  const oldSettled = applyChoice(staleLoaded, oldSpecial, staleLoaded.rngState, scenario);
  assert.ok(oldSettled.characters.player.memory.some((line) => line.includes('古修手书')));
  assert.equal(oldSettled.timeline.at(-1)?.eventId, COMPANION_REQUEST_ID);
});

test('[CONTRACT] API cannot settle local-exclusive shared-inheritance action after flags are cleared', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const qualified = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: '成为青云宗内门弟子' },
  ], 42, ['shared-inheritance']);
  qualified.characters.player.stats.spirit = 30;
  const resolved = resolveRequest(scenario, qualified);
  const special = resolved.presentation.choices.find((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID)!;
  const markers = exclusiveMarkers(special);
  const cleared = structuredClone(qualified);
  cleared.flags = [];
  const forgedScene = {
    title: resolved.presentation.title,
    narration: resolved.presentation.narration,
    choices: resolved.presentation.choices.map((choice) => ({
      label: choice.label, outcomeText: choice.outcomeText, effect: choice.effect,
    })),
  };
  const api = mockApiDriver(forgedScene);
  const turn = await api.presentTurn(cleared, scenario);
  assert.equal(turn.presentation.source, 'local');
  assert.match(api.getLastNotice(), /本地专属行动/);
  assert.doesNotMatch(turn.presentation.narration, /AI 服务暂不可用/);
  assert.equal(turn.presentation.choices.some((choice) => effectHasExclusiveMarkers(choice.effect, markers)), false);
  assert.equal(turn.presentation.choices.some((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID), false);

  const local = await new LocalDriver().presentTurn(cleared, scenario);
  assert.equal(turn.nextRngState, local.nextRngState, 'guard rejection must not consume extra random');
  const fallbackChoice = turn.presentation.choices[0];
  const settled = applyChoice(
    { ...cleared, pending: turn.presentation },
    fallbackChoice,
    turn.nextRngState,
    scenario,
  );
  assert.equal(stateHasExclusiveMarkers(settled, markers), false);
  assert.equal(settled.timeline.length, 1);

  const ordinaryScene = {
    title: '山下歇脚',
    narration: '你在大树的荫里歇了一会儿，听见远处溪水声。',
    choices: [
      { label: '继续赶路', outcomeText: '你起身继续赶路。', effect: { stats: { health: -1 } } },
      { label: '再坐片刻', outcomeText: '你多坐了一会儿才走。', effect: { stats: { mindset: 1 }, addMemory: '在山下树荫里歇了片刻。' } },
    ],
  };
  const ordinary = await mockApiDriver(ordinaryScene).presentTurn(cleared, scenario);
  assert.equal(ordinary.presentation.source, 'api');
  assert.equal(ordinary.presentation.eventId, undefined);
  assert.deepEqual(ordinary.presentation.choices.map((choice) => choice.id), ['choice-1', 'choice-2']);
  assert.equal(ordinary.nextRngState, cleared.rngState);

  const herbValley = scenario.eventPool.find((event) => event.id === 'herb-valley')!;
  const staticScene = {
    title: herbValley.title,
    narration: herbValley.narration,
    choices: herbValley.choices.map((choice) => ({
      label: choice.label, outcomeText: choice.outcomeText, effect: choice.effect,
    })),
  };
  const staticTurn = await mockApiDriver(staticScene).presentTurn(cleared, scenario);
  assert.equal(staticTurn.presentation.eventId, 'herb-valley');
  assert.equal(staticTurn.presentation.source, 'api');
  assert.deepEqual(staticTurn.presentation.choices.map((choice) => choice.id), ['sneak', 'fight', 'leave']);
  assert.equal(staticTurn.nextRngState, cleared.rngState);
});

test('[CONTRACT] API auto cannot settle local-exclusive shared-inheritance action after flags are cleared', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const qualified = companionsOnly(scenario, [
    { id: 'npc_su', name: '苏晚晴', goal: '成为青云宗内门弟子' },
  ], 42, ['shared-inheritance']);
  qualified.characters.player.stats.spirit = 30;
  const resolved = resolveRequest(scenario, qualified);
  const special = resolved.presentation.choices.find((choice) => choice.id === SHARED_INHERITANCE_CHOICE_ID)!;
  const markers = exclusiveMarkers(special);
  const cleared = structuredClone(qualified);
  cleared.flags = [];
  const forgedAuto = {
    title: resolved.presentation.title,
    narration: resolved.presentation.narration,
    outcome: special.outcomeText,
    effect: special.effect,
  };
  const autoDriver = mockApiDriver(forgedAuto);
  const turn = await autoDriver.presentAutoTurn(cleared, scenario);
  assert.match(autoDriver.getLastNotice(), /本地专属行动/);
  assert.doesNotMatch(turn.result.narration, /AI 服务暂不可用/);
  const local = await new LocalDriver().presentAutoTurn(cleared, scenario);
  assert.equal(turn.nextRngState, local.nextRngState, 'guard rejection must not consume extra random');
  const settled = applyAutoTurn(cleared, turn.result, turn.nextRngState, scenario);
  assert.equal(stateHasExclusiveMarkers(settled, markers), false);
  assert.equal(settled.timeline.at(-1)?.outcome?.includes(special.outcomeText) ?? false, false);
  assert.equal(settled.timeline.length, 1);

  const staticChoice = scenario.eventPool.find((event) => event.id === 'herb-valley')!.choices[0];
  const staticAuto = {
    title: '灵药谷奇遇',
    narration: scenario.eventPool.find((event) => event.id === 'herb-valley')!.narration,
    outcome: staticChoice.outcomeText,
    effect: staticChoice.effect,
  };
  const matched = await mockApiDriver(staticAuto).presentAutoTurn(cleared, scenario);
  assert.equal(matched.result.eventId, 'herb-valley');
  assert.equal(matched.result.label, staticChoice.label);
  assert.equal(matched.nextRngState, cleared.rngState);
});
