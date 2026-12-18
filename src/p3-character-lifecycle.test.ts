import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import {
  generateCharacterFromArchetype, type CharacterArchetype,
} from './core/character-gen.js';
import { applyChoice, attemptBreakthrough, createGame } from './core/engine.js';
import { LocalDriver, isEventEligible } from './core/local-driver.js';
import { isCharacterDead } from './core/rules.js';
import { loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import { applyHiddenBranch } from './core/world-rules.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import {
  EMERGENT_NPC_TEMPLATES, WANDERER_ARCHETYPE, classifyCompanionGoal,
  evolveYear, generateCultivationCompanion, makeCompanion, proposeCompanionYearlyAction,
} from './scenarios/cultivation.js';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function mockApi(payload: unknown): ApiDriver {
  const fetchImpl: typeof fetch = async () => new Response(JSON.stringify({
    choices: [{ message: { content: JSON.stringify(payload) } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  return new ApiDriver({ baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model', fetchImpl });
}

test('[REGRESSION] retired NPC stays dead after lastAction overwrite and never acts in evolveYear', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 7);
  const mo = state.characters.npc_mo;
  mo.age = mo.lifespan - 1;
  const mindsetBefore = state.characters.player.stats.mindset;
  const news = evolveYear(state);
  assert.equal(mo.stats.health, 0);
  assert.equal(mo.lastAction, '寿元已尽，安然坐化。');
  assert.equal(state.characters.player.stats.mindset, mindsetBefore - 4);
  assert.ok(news.some((line) => line.includes('莫老樵坐化了')));

  // 即使旧档把 lastAction 覆盖成普通行为，age >= lifespan 仍判定死亡
  mo.lastAction = '在坊市换回些山野见闻。';
  assert.equal(isCharacterDead(mo), true);
  const ageBefore = mo.age;
  const newsAfter = evolveYear(state);
  assert.equal(mo.age, ageBefore, 'already-dead NPC must not age or receive yearly proposals');
  assert.equal(mo.lastAction, '寿元已尽，安然坐化。');
  assert.equal(mo.memory.length, 0);
  assert.ok(!newsAfter.some((line) => line.includes('莫老樵') && !line.includes('坐化')));
});

test('[REGRESSION] health-zero NPC cannot break through, heal or spread rumors in evolveYear', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 9);
  const su = state.characters.npc_su;
  su.stats.health = 0;
  su.stats.spirit = 80;
  state.year = 2;
  const news = evolveYear(state);
  assert.equal(su.realmIndex, 1);
  assert.equal(su.stats.health, 0);
  assert.equal(su.stats.spirit, 80);
  assert.ok(!news.some((line) => line.includes('苏晚晴')));
  assert.equal(su.memory.length, 0);
});

test('[REGRESSION] npcEffects and hidden-branch rewards skip dead NPCs without overwriting death state', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 42);
  const su = state.characters.npc_su;
  su.stats.health = 0;
  su.lastAction = '寿元已尽，安然坐化。';
  state.pending = {
    title: '青灯拆篇', narration: '测试', source: 'local', eventId: 'inheritance-study',
    choices: [{
      id: 'cross-check', label: '互校', outcomeText: '互校。',
      effect: { npcEffects: [{ npcId: 'npc_su', affinity: 10, memory: '死后记忆', lastAction: '死后校读' }] },
    }],
  };
  const next = applyChoice(state, state.pending.choices[0], state.rngState, scenario);
  assert.equal(next.characters.npc_su.lastAction, '寿元已尽，安然坐化。');
  assert.equal(next.characters.npc_su.memory.length, 0);
  assert.equal(next.characters.npc_su.affinity, 50);

  applyHiddenBranch(next, {
    id: 'test-dead-npc', title: '测试', narration: '测试',
    requirement: {}, reward: { npcEffects: [{ npcId: 'npc_su', affinity: 10, lastAction: '隐藏分支复活' }] },
  }, scenario);
  assert.equal(next.characters.npc_su.lastAction, '寿元已尽，安然坐化。');
  assert.equal(next.characters.npc_su.affinity, 50);

  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', next).ok, true);
  const loaded = loadGameResult(storage, 'save').value!;
  assert.equal(isCharacterDead(loaded.characters.npc_su), true);
});

test('[CONTRACT] participant NPC gates cover old-friend, rival-duel, cave-return and inheritance-study', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 42);
  state.characters.npc_su.stats.health = 0;
  state.characters.npc_mo.stats.health = 0;
  state.flags = ['sect-member', 'cave-secret', 'shared-inheritance'];
  state.characters.player.realmIndex = 2;

  const blocked = ['old-friend', 'rival-duel', 'cave-return', 'inheritance-study'];
  for (const eventId of blocked) {
    const event = scenario.eventPool.find((item) => item.id === eventId)!;
    assert.equal(isEventEligible(state, scenario, event), false, eventId);

    const api = mockApi({
      title: event.title, narration: event.narration,
      choices: event.choices.map((choice) => ({
        label: choice.label, outcomeText: choice.outcomeText, effect: choice.effect,
      })),
    });
    const { presentation } = await api.presentTurn(state, scenario);
    assert.notEqual(presentation.eventId, eventId);
    assert.match(api.getLastNotice(), /事件未满足本地触发条件/);
  }

  const first = scenario.eventPool.find((item) => item.id === 'rival-duel')!;
  const autoApi = mockApi({
    title: first.title, narration: first.narration,
    outcome: first.choices[0].outcomeText, effect: first.choices[0].effect,
  });
  const { result } = await autoApi.presentAutoTurn(state, scenario);
  assert.notEqual(result.eventId, 'rival-duel');
  assert.match(autoApi.getLastNotice(), /事件未满足本地触发条件/);

  const moOnlyDead = createGame(scenario, 'local', 42);
  moOnlyDead.flags = ['sect-member'];
  moOnlyDead.characters.npc_mo.stats.health = 0;
  moOnlyDead.characters.player.realmIndex = 1;
  assert.equal(isEventEligible(moOnlyDead, scenario, scenario.eventPool.find((e) => e.id === 'old-friend')!), false);
  assert.equal(isEventEligible(moOnlyDead, scenario, scenario.eventPool.find((e) => e.id === 'rival-duel')!), true);
});

test('[CONTRACT] failed manual breakthrough commits spirit cost, penalties and rng advance before next turn', async () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 2);
  const rngBefore = state.rngState;
  const failed = attemptBreakthrough(state, scenario);
  assert.equal(failed.success, false);
  assert.notEqual(failed.state.rngState, rngBefore);
  assert.equal(failed.state.characters.player.stats.spirit, 0);
  assert.equal(failed.state.characters.player.stats.health, 65);
  assert.equal(failed.state.characters.player.stats.mindset, 45);

  const { presentation } = await new LocalDriver().presentTurn(failed.state, scenario);
  assert.ok(presentation.eventId);
});

test('[CONTRACT] composable wanderer generation is deterministic, varied and isolated', () => {
  const first = generateCultivationCompanion('npc_gen_a', 12345);
  const second = generateCultivationCompanion('npc_gen_a', 12345);
  assert.deepEqual(first, second, 'same seed must reproduce identical profile and rng state');

  const seen = new Set<string>();
  for (let seed = 1; seed <= 200; seed++) {
    const { profile } = generateCharacterFromArchetype(WANDERER_ARCHETYPE, seed);
    seen.add(`${profile.originId}:${profile.personalityId}:${profile.goalId}`);
    assert.equal(profile.realmIndex, 1);
    assert.ok(profile.age >= 18 && profile.age <= 32);
    assert.ok(profile.stats.health >= 0 && profile.stats.health <= 100);
    if (profile.personalityId === 'free-spirited') {
      assert.notEqual(profile.goalId, 'sect-ambition', 'free-spirited must not enter sect ambition');
    }
  }
  assert.ok(seen.size >= 6, `expected varied combinations, got ${seen.size}`);

  const a = generateCultivationCompanion('npc_gen_a', 12345).companion;
  const b = generateCultivationCompanion('npc_gen_a', 12345).companion;
  const initialHealth = b.stats.health;
  a.memory.push('独立记忆');
  a.stats.health = 1;
  a.traits.push('额外特质');
  assert.deepEqual(b.memory, []);
  assert.equal(b.stats.health, initialHealth);
  assert.ok(!b.traits.includes('额外特质'));
});

test('[CONTRACT] incompatible module pools fail closed instead of producing illegal characters', () => {
  const broken: CharacterArchetype = {
    ...WANDERER_ARCHETYPE,
    personalities: [{
      module: { id: 'loner', trait: '孤僻', compatibleGoals: ['no-such-goal'] },
      weight: 1,
    }],
  };
  assert.throws(() => generateCharacterFromArchetype(broken, 1), /无兼容目标组合/);
});

test('[CONTRACT] long cultivation run can introduce one composable wanderer after authored emergent NPCs', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 7);
  for (const template of EMERGENT_NPC_TEMPLATES) {
    if (!state.characters[template.id]) state.characters[template.id] = makeCompanion(template);
  }
  let spawned = false;
  for (let year = 2; year <= 80 && !spawned; year++) {
    state.year = year;
    const news = evolveYear(state);
    if (state.characters.npc_gen_wanderer) {
      spawned = true;
      assert.ok(news.some((line) => line.includes(state.characters.npc_gen_wanderer.name)));
      assert.equal((state.characters.npc_gen_wanderer.goal?.length ?? 0) > 0, true);
    }
  }
  assert.equal(spawned, true, 'composable wanderer should appear within 80 years once authored NPCs are present');
  assert.equal(state.characters.npc_su.name, '苏晚晴');
  assert.equal(state.characters.npc_mo.name, '莫老樵');
});

test('[CONTRACT] goal and traits drive distinct yearly action tendencies and state changes', () => {
  const scenario = getBuiltinScenario('cultivation')!;
  const state = createGame(scenario, 'local', 7);
  const player = state.characters.player;
  const su = state.characters.npc_su;
  const liu = makeCompanion({
    id: 'npc_liu', name: '柳青禾', age: 19, goal: '在坊市开一间自己的药铺', traits: ['细心', '倔强'], realmIndex: 1,
  });

  assert.equal(classifyCompanionGoal(su.goal), 'cultivation');
  assert.equal(classifyCompanionGoal(liu.goal), 'livelihood');
  assert.equal(classifyCompanionGoal('写一部记载山川灵物的游记'), 'exploration');
  assert.equal(classifyCompanionGoal('寻找失散多年的兄长'), 'relationship');
  assert.equal(classifyCompanionGoal('守着山门看尽人来人往'), 'guard');

  const suActions: Record<string, number> = {};
  const liuActions: Record<string, number> = {};
  for (let i = 0; i < 400; i++) {
    const roll = (i + 0.5) / 400;
    const suProposal = proposeCompanionYearlyAction({ ...su, affinity: 50, stats: { ...su.stats, spirit: 10 } }, player, roll, 3);
    const liuProposal = proposeCompanionYearlyAction({ ...liu, affinity: 50, stats: { ...liu.stats, spirit: 10 } }, player, roll, 3);
    suActions[suProposal.kind] = (suActions[suProposal.kind] ?? 0) + 1;
    liuActions[liuProposal.kind] = (liuActions[liuProposal.kind] ?? 0) + 1;
    if (suProposal.kind === 'cultivate') assert.equal(suProposal.npcStats.spirit, 12);
    if (liuProposal.kind === 'trade') {
      assert.equal(liuProposal.npcStats.comprehension, 3);
      assert.equal(liuProposal.npcStats.mindset, 1);
      assert.ok(liuProposal.memory?.includes('经营药铺'));
    }
  }
  assert.equal(liuActions.trade > 0, true);
  assert.equal(suActions.trade ?? 0, 0, 'cultivation-goal Su Wanqing should not run a herb shop');
  assert.ok((suActions.cultivate ?? 0) > (liuActions.cultivate ?? 0));
  assert.ok((liuActions.trade ?? 0) > 120);

  const suGift = proposeCompanionYearlyAction({ ...su, affinity: 70 }, player, 0.01, 3);
  const liuGift = proposeCompanionYearlyAction({ ...liu, affinity: 70 }, player, 0.01, 3);
  assert.deepEqual(suGift.kind === 'gift' && suGift.playerStats, { health: 8 });
  assert.deepEqual(liuGift.kind === 'gift' && liuGift.playerStats, { health: 5, mindset: 2 });
});
