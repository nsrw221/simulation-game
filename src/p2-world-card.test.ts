import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame } from './core/engine.js';
import { loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import {
  compileWorldModule,
  importWorldJson,
  MAX_WORLD_CARD_CHARS,
  WORLD_SCHEMA_VERSION,
  type WorldModule,
} from './core/world-module.js';

function baseCard(): WorldModule {
  return {
    format: 'simulation-game/world',
    schemaVersion: WORLD_SCHEMA_VERSION,
    contentVersion: 1,
    id: 'p2-test-card',
    name: '测试世界',
    description: '用于测试世界卡协议',
    author: 'tests',
    background: '这是一座可以验证协议的世界。',
    realms: ['新人', '熟手', '专家', '宗师'],
    socialRanks: ['新人', '熟手', '专家', '宗师'],
    attributes: [
      { key: 'health', label: '体力' },
      { key: 'spirit', label: '人脉' },
      { key: 'comprehension', label: '专业能力' },
      { key: 'mindset', label: '心态' },
    ],
    playerName: '测试者',
    initialAge: 20,
    initialLifespan: 70,
    initialStats: { health: 70, spirit: 40, comprehension: 50, mindset: 50 },
    traits: ['细心'],
    lorebook: [
      { id: 'lore-1', comment: '设定', keys: ['测试'], content: '一条世界书设定。', constant: false, enabled: true, order: 10 },
    ],
    eventPool: [
      {
        id: 'event-1', title: '初次尝试', narration: '你决定试一试。', weight: 1,
        choices: [
          {
            id: 'choice-1', label: '认真完成', outcomeText: '你完成了任务。',
            effect: { stats: { comprehension: 5 }, setFlags: ['passed'], npcEffects: [{ npcId: 'npc-friend', affinity: 2, memory: '一起工作' }] },
          },
          { id: 'choice-2', label: '休息一下', outcomeText: '你恢复了精神。', effect: { stats: { health: 2 } } },
        ],
      },
      {
        id: 'event-2', title: '成长机会', narration: '机会来了。', weight: 1, once: true,
        requirement: { requiredFlags: ['passed'] },
        choices: [
          { id: 'choice-1', label: '争取', outcomeText: '你迈上了新台阶。', effect: { setStage: 1, setFlag: 'promoted' } },
          { id: 'choice-2', label: '观望', outcomeText: '你暂时观望。', effect: {} },
        ],
      },
    ],
    hiddenBranches: [
      {
        id: 'end-promoted', title: '新台阶', narration: '你抵达了一个新的阶段。',
        requirement: { minRealm: 1, requiredFlags: ['promoted'] },
        reward: { addMemory: '到达新台阶。' }, ending: 'immediate',
      },
    ],
    startingFlags: ['newcomer'],
    allowBreakthrough: false,
    lifespanLabel: '人生',
    npcs: [{ id: 'npc-friend', name: '朋友', age: 24, goal: '互相支持', affinity: 60 }],
  };
}

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

test('a strict schema v2 world card imports, compiles and freezes into a new run', () => {
  const mod = importWorldJson(baseCard());
  assert.equal(mod.schemaVersion, WORLD_SCHEMA_VERSION);
  assert.equal(mod.contentVersion, 1);
  assert.equal(mod.attributes.length, 4);
  const scenario = compileWorldModule(mod);
  assert.equal(scenario.allowBreakthrough, false);
  assert.equal(scenario.lifespanLabel, '人生');
  assert.equal(scenario.eventPool.length, 2);
  assert.equal(scenario.worldCard?.contentVersion, 1);

  const state = createGame(scenario, 'local', 1);
  assert.equal(state.flags.includes('newcomer'), true);
  assert.equal(state.characters['npc-friend'].name, '朋友');
  assert.equal(state.characters['npc-friend'].affinity, 60);
  assert.equal(state.worldSnapshot?.source, 'card');
  assert.equal(state.worldSnapshot?.schemaVersion, WORLD_SCHEMA_VERSION);
  assert.equal(state.worldSnapshot?.contentVersion, 1);
  assert.equal(state.worldSnapshot?.module?.id, mod.id);
});

test('legacy v1 world cards migrate to the new schema and round-trip', () => {
  const legacy = importWorldJson({
    version: 1, id: 'legacy-world', name: '旧世界',
    lorebook: [{ id: 'l1', keys: ['旧'], content: '旧设定', constant: false, enabled: true, order: 1 }],
  });
  assert.equal(legacy.schemaVersion, WORLD_SCHEMA_VERSION);
  assert.equal(legacy.contentVersion, 1);
  assert.equal(legacy.attributes.length, 4);
  assert.equal(legacy.id, 'legacy-world');

  const again = importWorldJson(JSON.parse(JSON.stringify(legacy)));
  assert.equal(again.schemaVersion, WORLD_SCHEMA_VERSION);
  assert.equal(again.id, legacy.id);
  assert.equal(compileWorldModule(legacy).id, 'legacy-world');
});

test('unknown schema versions, unknown fields and unsupported versions are rejected clearly', () => {
  assert.throws(() => importWorldJson({ ...baseCard(), schemaVersion: 3 }), /schemaVersion/);
  assert.throws(() => importWorldJson({ ...baseCard(), unexpected: true }), /不支持|字段/);
  assert.throws(() => importWorldJson({ version: 2, id: 'old', name: '旧' }), /版本/);
  assert.throws(() => importWorldJson({ ...baseCard(), dependencies: ['p2-test-card'] }), /依赖|自身/);
});

test('strict validation rejects missing fields, bad enums, ranges and duplicate IDs', () => {
  const badRank = { ...baseCard(), rankStyle: 'science-fiction' };
  assert.throws(() => importWorldJson(badRank), /rankStyle|枚举/);

  const noName = baseCard() as unknown as Record<string, unknown>;
  delete noName.name;
  assert.throws(() => importWorldJson(noName), /name|必填/);

  const duplicateEvents = baseCard();
  duplicateEvents.eventPool = [...duplicateEvents.eventPool, { ...duplicateEvents.eventPool[0] }];
  assert.throws(() => importWorldJson(duplicateEvents), /重复|event/);

  const duplicateLore = baseCard();
  duplicateLore.lorebook = [duplicateLore.lorebook[0], { ...duplicateLore.lorebook[0] }];
  assert.throws(() => importWorldJson(duplicateLore), /重复|lore/);

  const badStage = baseCard();
  badStage.eventPool[1].choices[0].effect = { setStage: 99 };
  assert.throws(() => importWorldJson(badStage), /setStage|阶段/);

  const badStat = baseCard();
  badStat.eventPool[0].choices[0].effect = { stats: { spirit: 999 } };
  assert.throws(() => importWorldJson(badStat), /spirit|范围/);
});

test('strict validation rejects unresolved attribute, trait, stage and npc references', () => {
  const threeAttributes = baseCard();
  threeAttributes.attributes = threeAttributes.attributes.filter((attribute) => attribute.key !== 'spirit');
  assert.throws(() => importWorldJson({ ...threeAttributes, eventPool: baseCard().eventPool }), /spirit|属性/);

  const badTrait = baseCard();
  badTrait.hiddenBranches![0].requirement.requiredTraits = ['不存在的标签'];
  assert.throws(() => importWorldJson(badTrait), /标签|traits/);

  const badEventStage = baseCard();
  badEventStage.eventPool[0].minRealm = 9;
  assert.throws(() => importWorldJson(badEventStage), /阶段|minRealm/);

  const badNpc = baseCard();
  badNpc.eventPool[0].choices[0].effect = { npcEffects: [{ npcId: 'missing-npc', affinity: 1 }] };
  assert.throws(() => importWorldJson(badNpc), /NPC|npc/);
});

test('oversized JSON cards are rejected and stage effects are applied at runtime', () => {
  assert.throws(
    () => importWorldJson({ ...baseCard(), background: 'x'.repeat(MAX_WORLD_CARD_CHARS) }),
    /上限|过大/,
  );

  const scenario = compileWorldModule(baseCard());
  let state = createGame(scenario, 'local', 2);
  const first = scenario.eventPool[0].choices[0];
  state = applyChoice(state, { ...first, eventId: 'event-1' }, 7, scenario);
  assert.equal(state.flags.includes('passed'), true);
  assert.equal(state.characters.player.stats.comprehension, 55);
  assert.equal(state.characters['npc-friend'].affinity, 62);
  const second = scenario.eventPool[1].choices[0];
  state = applyChoice(state, { ...second, eventId: 'event-2' }, 8, scenario);
  assert.equal(state.status, 'ended');
  assert.match(state.ending ?? '', /新台阶/);
  assert.equal(state.endingRank?.rank !== undefined, true);
  assert.equal(state.worldSnapshot?.module?.id, scenario.id);

  const storage = memoryStorage();
  assert.equal(saveGame(storage, 'save', state).ok, true);
  const loaded = loadGameResult(storage, 'save');
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.value?.worldSnapshot?.module?.id, scenario.id);
  assert.equal(loaded.value?.worldSnapshot?.contentVersion, 1);
});

test('sillytavern/legacy imports remain compatible with the normalized card shape', () => {
  const card = importWorldJson({
    spec: 'chara_card_v2',
    data: {
      name: '旧角色卡', description: '旧设定', scenario: '旧场景', tags: ['旧'],
      character_book: { entries: [{ uid: 0, key: ['旧'], content: '旧世界书', constant: true }] },
    },
  });
  assert.equal(card.schemaVersion, WORLD_SCHEMA_VERSION);
  assert.equal(card.contentVersion, 1);
  assert.equal(card.id.startsWith('world-'), true);
  assert.equal(compileWorldModule(card).id, card.id);
});
