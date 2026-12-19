import { test } from 'node:test';
import assert from 'node:assert/strict';
import { InternalEventMemoryStorage, saveGame, loadGameResult } from './core/save.js';
import { createGame } from './core/engine.js';
import { evaluateCondition } from './core/event-condition.js';
import { validateBuiltinWorldContent, validateWorldCardV2 } from './core/world-schema.js';
import {
  compileWorldModule,
  decodeWorldSnapshot,
  importWorldJson,
  snapshotForScenario,
} from './core/world-module.js';
import { urbanWorld } from './scenarios/urban.js';
import {
  WORLD_SCHEMA_VERSION,
  type ChoiceEffect,
  type EventPredicate,
  type EventSlot,
  type ScenarioEvent,
  type WorldCardParseOptions,
  type WorldModule,
  type WorldState,
} from './core/types.js';

const INTERNAL: WorldCardParseOptions = { allowInternalEventSchema: true };

function baseCard(): WorldModule {
  return {
    format: 'simulation-game/world',
    schemaVersion: WORLD_SCHEMA_VERSION,
    contentVersion: 1,
    id: 'b1-internal-schema-card',
    name: 'B1 内部条件测试世界',
    description: '内部条件与插槽白名单测试',
    author: 'tests',
    background: '这是一座用于验证内部事件条件的测试世界。',
    realms: ['新人', '熟手', '专家'],
    socialRanks: ['新人', '熟手', '专家'],
    attributes: [
      { key: 'health', label: '体力' },
      { key: 'spirit', label: '灵力' },
      { key: 'comprehension', label: '悟性' },
      { key: 'mindset', label: '心性' },
    ],
    playerName: '测试者',
    initialAge: 20,
    initialLifespan: 70,
    initialStats: { health: 70, spirit: 40, comprehension: 50, mindset: 50 },
    traits: ['细心'],
    lorebook: [{
      id: 'lore-1', comment: '设定', keys: ['测试'], content: '内部条件测试设定。',
      constant: false, enabled: true, order: 10,
    }],
    eventPool: [
      {
        id: 'first-event',
        title: '前置事件',
        narration: '前置事件正文。',
        weight: 1,
        choices: [
          { id: 'earn', label: '取得线索', outcomeText: '线索到手。', effect: { setFlags: ['earned-flag'] } },
          { id: 'skip', label: '不取', outcomeText: '你离开了。', effect: {} },
        ],
      },
      {
        id: 'second-event',
        title: '主事件',
        narration: '主事件正文。',
        weight: 1,
        choices: [
          { id: 'take', label: '接手', outcomeText: '你接手了。', effect: { setFlags: ['second-flag'] } },
          { id: 'withdraw', label: '退出', outcomeText: '你退出了。', effect: {} },
        ],
      },
    ],
    startingFlags: ['initial-flag'],
    allowBreakthrough: false,
    lifespanLabel: '人生',
    npcs: [
      { id: 'npc-mentor', name: '周主管', age: 38, goal: '带好新人', affinity: 58 },
      { id: 'npc-peer', name: '同行', age: 26, goal: '完成工作', affinity: 40 },
    ],
  };
}

function eventById(card: WorldModule, id: string): ScenarioEvent {
  const event = card.eventPool.find((candidate) => candidate.id === id);
  assert.ok(event, `missing event ${id}`);
  return event;
}

function flagPredicate(flag: string, op: 'hasFlag' | 'notFlag' = 'hasFlag'): EventPredicate {
  return { op, flag };
}

function slotCard(): WorldModule {
  const card = structuredClone(baseCard());
  const event = eventById(card, 'second-event');
  event.slots = [{
    id: 'responsibility',
    priority: 10,
    exclusive: true,
    variants: [
      {
        id: 'mentor',
        priority: 10,
        condition: {
          op: 'all',
          nodes: [
            { op: 'npcPresent', npcId: 'npc-mentor' },
            { op: 'npcAffinityGte', npcId: 'npc-mentor', value: 58 },
            { op: 'hasFlag', flag: 'initial-flag' },
          ],
        },
        bodyAppend: '【姓名】来帮忙。',
        extraChoices: [{
          id: 'lead', label: '带队', outcomeText: '你带队完成。',
          effect: { setFlags: ['lead-flag'] },
        }],
      },
      { id: 'ordinary', priority: 0, fallback: true, bodyAppend: '照常推进。' },
    ],
  }];
  event.exitChoiceId = 'withdraw';
  return card;
}

function internalCard(): WorldModule {
  const card = slotCard();
  const event = eventById(card, 'second-event');
  event.condition = {
    op: 'all',
    nodes: [
      { op: 'hasFlag', flag: 'earned-flag' },
      { op: 'eventOccurred', eventId: 'first-event' },
    ],
  };
  event.cooldownTurns = 0;
  const mentorVariant = event.slots![0]!.variants[0]!;
  mentorVariant.bodyOverride = '【姓名】接手交接。';
  mentorVariant.hideChoiceIds = ['take'];
  mentorVariant.fallback = false;
  return card;
}

function conditionCard(predicate: EventPredicate, eventId = 'second-event'): WorldModule {
  const card = structuredClone(baseCard());
  eventById(card, eventId).condition = predicate;
  return card;
}

function leafPredicate(flag = 'initial-flag'): EventPredicate {
  return { op: 'hasFlag', flag };
}

function deepPredicate(depth: number): EventPredicate {
  let predicate = leafPredicate();
  for (let level = 1; level < depth; level++) {
    predicate = { op: 'all', nodes: [predicate] };
  }
  return predicate;
}

function widePredicate(children: number): EventPredicate {
  return { op: 'all', nodes: Array.from({ length: children }, () => leafPredicate()) };
}

function largePredicate(totalNodes: number): EventPredicate {
  const containerCount = 12;
  const leaves = totalNodes - 1 - containerCount;
  const sizes = Array.from(
    { length: containerCount },
    (_, index) => Math.floor(leaves / containerCount) + (index < leaves % containerCount ? 1 : 0),
  );
  return {
    op: 'all',
    nodes: sizes.map((count) => ({
      op: 'all',
      nodes: Array.from({ length: count }, () => leafPredicate()),
    })),
  };
}

function totalBudgetCard(addExtraVariant: boolean): WorldModule {
  const card = conditionCard(largePredicate(64));
  const event = eventById(card, 'second-event');
  event.slots = [{
    id: 'budget-slot',
    priority: 0,
    exclusive: false,
    variants: [0, 1, 2].map((index) => ({
      id: `budget-variant-${index}`,
      priority: 0,
      condition: largePredicate(64),
    })),
  }];
  if (addExtraVariant) {
    event.slots[0]!.variants.push({
      id: 'budget-variant-extra',
      priority: 0,
      condition: leafPredicate(),
    });
  }
  return card;
}

function slotCountCard(slotCount: number, variantCount: number): WorldModule {
  const card = structuredClone(baseCard());
  eventById(card, 'second-event').slots = Array.from({ length: slotCount }, (_, slotIndex) => ({
    id: `slot-${slotIndex}`,
    priority: 0,
    exclusive: false,
    variants: Array.from({ length: variantCount }, (_, variantIndex) => ({
      id: `slot-${slotIndex}-variant-${variantIndex}`,
      priority: 0,
    })),
  }));
  return card;
}

function baseState(): WorldState {
  return createGame(compileWorldModule(baseCard()), 'local', 11);
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

function expectedErrors(card: WorldModule, pattern: RegExp, options: WorldCardParseOptions = INTERNAL): string[] {
  const errors = validateWorldCardV2(card, options);
  assert.ok(errors.some((error) => pattern.test(error)), `expected ${pattern} in:\n${errors.join('\n')}`);
  return errors;
}

test('[B1] external schema 2 still rejects internal event fields; internal switch accepts them', () => {
  assert.deepEqual(validateWorldCardV2(baseCard()), []);
  const card = internalCard();
  const external = validateWorldCardV2(card);
  assert.ok(external.some((error) => error.includes('eventPool[1] 包含不支持的字段：condition')));
  assert.ok(external.some((error) => error.includes('eventPool[1] 包含不支持的字段：slots')));
  assert.ok(external.some((error) => error.includes('eventPool[1] 包含不支持的字段：cooldownTurns')));
  assert.ok(external.some((error) => error.includes('eventPool[1] 包含不支持的字段：exitChoiceId')));
  assert.throws(() => importWorldJson(card), /condition|slots|不支持|字段/);

  assert.deepEqual(validateWorldCardV2(card, INTERNAL), []);
  const imported = importWorldJson(card, INTERNAL);
  assert.deepEqual(imported, importWorldJson(JSON.parse(JSON.stringify(imported)), INTERNAL));
  assert.throws(() => compileWorldModule(imported), /condition|slots|不支持|字段/);
});

test('[B1] internal JSON and snapshot roundtrip; production snapshot decode stays strict', () => {
  const card = internalCard();
  const imported = importWorldJson(card, INTERNAL);
  const reparsed = importWorldJson(JSON.parse(JSON.stringify(imported)), INTERNAL);
  assert.deepEqual(reparsed, imported);
  const restoredEvent = eventById(reparsed, 'second-event');
  assert.deepEqual(restoredEvent.condition, eventById(card, 'second-event').condition);
  assert.equal(restoredEvent.slots?.[0]?.variants[0]?.bodyOverride, '【姓名】接手交接。');
  assert.equal(restoredEvent.slots?.[0]?.variants[0]?.fallback, false);
  assert.equal(restoredEvent.slots?.[0]?.variants[0]?.hideChoiceIds?.[0], 'take');
  assert.equal(restoredEvent.cooldownTurns, 0);

  const scenario = compileWorldModule(imported, INTERNAL);
  const snapshot = snapshotForScenario(scenario);
  const wire = JSON.parse(JSON.stringify(snapshot));
  assert.equal(decodeWorldSnapshot(wire), undefined);
  const restored = decodeWorldSnapshot(wire, INTERNAL);
  assert.deepEqual(restored, snapshot);
  const restoredModule = restored?.module;
  assert.ok(restoredModule);
  assert.deepEqual(compileWorldModule(restoredModule, INTERNAL).eventPool, scenario.eventPool);
});

test('[B1] full save and backup roundtrip is confined to internal memory storage', () => {
  const state = createGame(compileWorldModule(internalCard(), INTERNAL), 'local', 1);
  const storage = new InternalEventMemoryStorage();
  const key = 'trial';
  assert.equal(saveGame(storage, key, state).ok, true);
  const read = loadGameResult(storage, key);
  assert.equal(read.status, 'ok');
  assert.deepEqual(read.value?.worldSnapshot, state.worldSnapshot);
  assert.equal(read.value?.rngState, state.rngState);
  const wire = JSON.parse(storage.getItem(key)!);
  assert.equal('internalEventSchema' in wire.payload.worldSnapshot, false);
  assert.equal(saveGame(storage, key, state).ok, true);
  storage.setItem(key, '{');
  const recovered = loadGameResult(storage, key);
  assert.equal(recovered.source, 'backup');
  assert.deepEqual(recovered.value?.worldSnapshot, state.worldSnapshot);

  // 同样的 JSON 甚至伪造的内部标记都不能授权普通存储。
  const normal = {
    getItem: () => JSON.stringify(wire),
    setItem: () => assert.fail('must not overwrite'),
    removeItem: () => assert.fail('must not delete'),
  };
  assert.equal(saveGame(normal, key, state).ok, false);
  assert.equal(loadGameResult(normal, key).status, 'corrupted');
  wire.payload.worldSnapshot.internalEventSchema = true;
  assert.equal(loadGameResult(normal, key).status, 'corrupted');
  wire.payload.worldSnapshot.module.eventPool[1].condition = { op: 'unknown' };
  storage.setItem('invalid', JSON.stringify(wire));
  assert.equal(loadGameResult(storage, 'invalid').status, 'corrupted');
});

test('[B1] approved urban slot sample validates internally while the external card rejects slots', () => {
  const card = JSON.parse(JSON.stringify(urbanWorld)) as WorldModule;
  const event = eventById(card, 'urban-handover');
  const slots: EventSlot[] = [{
    id: 'responsibility',
    priority: 10,
    exclusive: true,
    variants: [
      {
        id: 'mentor',
        priority: 10,
        condition: {
          op: 'all',
          nodes: [
            { op: 'npcPresent', npcId: 'npc-mentor' },
            { op: 'npcAffinityGte', npcId: 'npc-mentor', value: 58 },
            { op: 'hasFlag', flag: 'proven-skill' },
            { op: 'stageGte', value: 1 },
          ],
        },
        bodyAppend: '周主管请你先带一轮客户回访。',
        extraChoices: [{
          id: 'lead-callback', label: '承担回访并转组',
          outcomeText: '你签下交接单，负责第一轮回访。',
          effect: { stats: { health: -4, spirit: 2 }, setFlags: ['transfer-closed', 'joined-product', 'callback-owner'] },
        }],
      },
      { id: 'ordinary', priority: 0, fallback: true, bodyAppend: '你可以照单接手，或撤回申请。' },
    ],
  }];
  event.slots = slots;
  event.exitChoiceId = 'withdraw';

  assert.ok(validateWorldCardV2(card).some((error) => error.includes('eventPool[7] 包含不支持的字段：slots')));
  assert.deepEqual(validateWorldCardV2(card, INTERNAL), []);
  const imported = importWorldJson(card, INTERNAL);
  assert.deepEqual(importWorldJson(JSON.parse(JSON.stringify(imported)), INTERNAL), imported);
});

test('[B1] all supported condition leaves validate with trusted references', () => {
  const card = structuredClone(baseCard());
  eventById(card, 'second-event').condition = {
    op: 'all',
    nodes: [
      { op: 'hasFlag', flag: 'initial-flag' },
      { op: 'notFlag', flag: 'earned-flag' },
      { op: 'npcPresent', npcId: 'npc-mentor' },
      { op: 'npcAbsent', npcId: 'npc-peer' },
      { op: 'npcAffinityGte', npcId: 'npc-mentor', value: 58 },
      { op: 'npcAffinityLte', npcId: 'npc-mentor', value: 60 },
      { op: 'statGte', stat: 'comprehension', value: 50 },
      { op: 'statLte', stat: 'health', value: 70 },
      { op: 'stageGte', value: 0 },
      { op: 'stageLte', value: 2 },
      { op: 'turnGte', value: 0 },
      { op: 'eventOccurred', eventId: 'first-event' },
    ],
  };
  assert.deepEqual(validateWorldCardV2(card, INTERNAL), []);
});

test('[B1] condition references reject unknown IDs, self prerequisites and requirement-only flags with paths', () => {
  const cases: Array<{ predicate: EventPredicate; pattern: RegExp; path: string }> = [
    {
      predicate: flagPredicate('ghost-flag'),
      pattern: /未被同卡可信写入/, path: 'eventPool[1].condition.flag',
    },
    {
      predicate: { op: 'npcPresent', npcId: 'npc-ghost' },
      pattern: /引用不存在 NPC/, path: 'eventPool[1].condition.npcId',
    },
    {
      predicate: { op: 'statGte', stat: 'luck', value: 1 } as unknown as EventPredicate,
      pattern: /引用未声明属性/, path: 'eventPool[1].condition.stat',
    },
    {
      predicate: { op: 'eventOccurred', eventId: 'ghost-event' },
      pattern: /引用不存在事件/, path: 'eventPool[1].condition.eventId',
    },
    {
      predicate: { op: 'eventOccurred', eventId: 'second-event' },
      pattern: /不得引用当前事件自身/, path: 'eventPool[1].condition.eventId',
    },
    {
      predicate: flagPredicate('second-flag'),
      pattern: /仅由当前事件自身写入/, path: 'eventPool[1].condition.flag',
    },
  ];
  for (const attempt of cases) {
    const errors = validateWorldCardV2(conditionCard(attempt.predicate), INTERNAL);
    assert.ok(
      errors.some((error) => error.includes(attempt.path) && attempt.pattern.test(error)),
      `expected ${attempt.pattern} at ${attempt.path} in:\n${errors.join('\n')}`,
    );
  }

  const requirementCard = conditionCard(flagPredicate('requirement-only-flag'));
  eventById(requirementCard, 'second-event').requirement = { requiredFlags: ['requirement-only-flag'] };
  const requirementErrors = validateWorldCardV2(requirementCard, INTERNAL);
  assert.ok(requirementErrors.some(
    (error) => error.includes('eventPool[1].condition.flag') && error.includes('未被同卡可信写入'),
  ));

  const nestedInvalid = slotCard();
  eventById(nestedInvalid, 'second-event').slots![0]!.variants[0]!.condition = {
    op: 'npcPresent', npcId: 'npc-ghost',
  };
  assert.ok(validateWorldCardV2(nestedInvalid, INTERNAL).some(
    (error) => error.includes('eventPool[1].slots[0].variants[0].condition.npcId'),
  ));
  assert.throws(
    () => importWorldJson(nestedInvalid, INTERNAL),
    /eventPool\[1\]\.slots\[0\]\.variants\[0\]\.condition\.npcId/,
  );
});

test('[B1] flag provenance includes hidden branches, rule penalties and slot choices; system markers stay forbidden', () => {
  const branchCard = conditionCard(flagPredicate('hidden-flag'));
  branchCard.hiddenBranches = [{
    id: 'hidden-branch',
    title: '隐藏分支',
    narration: '隐藏分支正文。',
    requirement: {},
    reward: { setFlags: ['hidden-flag'] },
  }];
  assert.deepEqual(validateWorldCardV2(branchCard, INTERNAL), []);

  const penaltyCard = conditionCard(flagPredicate('penalty-flag'));
  penaltyCard.worldRules = {
    constraints: [{
      id: 'rule-1', description: '测试铁律', message: '不可触犯。',
      forbiddenKeywords: ['禁'], penalty: { setFlags: ['penalty-flag'] },
    }],
  };
  assert.deepEqual(validateWorldCardV2(penaltyCard, INTERNAL), []);

  const slotChoiceCard = slotCard();
  eventById(slotChoiceCard, 'first-event').condition = flagPredicate('lead-flag');
  assert.deepEqual(validateWorldCardV2(slotChoiceCard, INTERNAL), []);

  const markerCard = conditionCard(flagPredicate('secret:forged'));
  eventById(markerCard, 'first-event').choices[0]!.effect = {
    setFlags: ['earned-flag', 'secret:forged'],
  };
  const markerErrors = validateWorldCardV2(markerCard, INTERNAL);
  assert.ok(markerErrors.some(
    (error) => error.includes('eventPool[0].choices[0].effect.setFlags[1]') && error.includes('系统标记'),
  ));
  assert.ok(markerErrors.some(
    (error) => error.includes('eventPool[1].condition.flag') && error.includes('系统标记不可作为条件旗标'),
  ));
});

test('[B1] condition budgets enforce depth, width, tree-node and per-event totals', () => {
  assert.deepEqual(validateWorldCardV2(conditionCard(deepPredicate(6)), INTERNAL), []);
  expectedErrors(conditionCard(deepPredicate(7)), /条件深度超过限制 6/);
  expectedErrors(conditionCard(deepPredicate(30)), /条件深度超过限制/);
  assert.deepEqual(validateWorldCardV2(conditionCard(widePredicate(12)), INTERNAL), []);
  expectedErrors(conditionCard(widePredicate(13)), /数量必须在 1–12/);
  expectedErrors(conditionCard({ op: 'any', nodes: [] }), /数量必须在 1–12/);
  assert.deepEqual(validateWorldCardV2(conditionCard(largePredicate(64)), INTERNAL), []);
  expectedErrors(conditionCard(largePredicate(65)), /条件树节点数超过 64/);

  assert.deepEqual(validateWorldCardV2(totalBudgetCard(false), INTERNAL), []);
  expectedErrors(totalBudgetCard(true), /条件节点总数超过 256/);
});

test('[B1] bad any subtrees, non-finite values, cycles and prototype ops fail closed', () => {
  const badAny = {
    op: 'any',
    nodes: [leafPredicate(), { op: 'unknown-op' }],
  } as unknown as EventPredicate;
  const badAnyErrors = validateWorldCardV2(conditionCard(badAny), INTERNAL);
  assert.ok(badAnyErrors.some((error) => error.includes('eventPool[1].condition.nodes[1].op')));
  assert.ok(badAnyErrors.some((error) => error.includes('不是受支持的条件操作')));

  for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
    const card = conditionCard({ op: 'turnGte', value });
    const errors = validateWorldCardV2(card, INTERNAL);
    assert.ok(errors.some((error) => error.includes('eventPool[1].condition.value')));
  }

  for (const op of ['toString', 'constructor', '__proto__']) {
    const predicate = { op } as unknown as EventPredicate;
    let errors: string[] = [];
    assert.doesNotThrow(() => {
      errors = validateWorldCardV2(conditionCard(predicate), INTERNAL);
    });
    assert.ok(errors.some((error) => error.includes('不是受支持的条件操作')));
  }

  const cyclic: { op: string; nodes: unknown[] } = { op: 'all', nodes: [] };
  cyclic.nodes.push(cyclic);
  const cyclicErrors = validateWorldCardV2(conditionCard(cyclic as unknown as EventPredicate), INTERNAL);
  assert.ok(cyclicErrors.some((error) => error.includes('循环引用')));
  assert.throws(
    () => importWorldJson(conditionCard(cyclic as unknown as EventPredicate), INTERNAL),
    /可序列化的纯 JSON/,
  );
});

test('[B1] deterministic prerequisite cycles are rejected while an explicit alternative entry stays legal', () => {
  const eventCycle = structuredClone(baseCard());
  eventById(eventCycle, 'first-event').condition = { op: 'eventOccurred', eventId: 'second-event' };
  eventById(eventCycle, 'second-event').condition = { op: 'eventOccurred', eventId: 'first-event' };
  expectedErrors(eventCycle, /强制依赖环/);

  const flagCycle = structuredClone(baseCard());
  eventById(flagCycle, 'first-event').condition = flagPredicate('second-flag');
  eventById(flagCycle, 'second-event').condition = flagPredicate('earned-flag');
  expectedErrors(flagCycle, /强制依赖环/);

  const entryCard = structuredClone(baseCard());
  eventById(entryCard, 'first-event').condition = {
    op: 'any',
    nodes: [
      { op: 'eventOccurred', eventId: 'second-event' },
      flagPredicate('initial-flag'),
    ],
  };
  eventById(entryCard, 'second-event').condition = { op: 'eventOccurred', eventId: 'first-event' };
  assert.deepEqual(validateWorldCardV2(entryCard, INTERNAL), []);
});

test('[B1] slot structure enforces counts, priorities, fallback rules and cooldown bounds', () => {
  assert.deepEqual(validateWorldCardV2(slotCard(), INTERNAL), []);
  assert.deepEqual(validateWorldCardV2(slotCountCard(6, 1), INTERNAL), []);
  expectedErrors(slotCountCard(7, 1), /最多 6 个插槽/);
  assert.deepEqual(validateWorldCardV2(slotCountCard(1, 8), INTERNAL), []);
  expectedErrors(slotCountCard(1, 9), /数量必须在 1–8/);

  let card = slotCard();
  eventById(card, 'second-event').slots![0]!.priority = 100;
  eventById(card, 'second-event').slots![0]!.variants[0]!.priority = -100;
  assert.deepEqual(validateWorldCardV2(card, INTERNAL), []);
  for (const priority of [101, -101, 1.5]) {
    card = slotCard();
    eventById(card, 'second-event').slots![0]!.variants[0]!.priority = priority;
    expectedErrors(card, /priority 必须是 -100–100/);
    card = slotCard();
    eventById(card, 'second-event').slots![0]!.priority = priority;
    expectedErrors(card, /priority 必须是 -100–100/);
  }

  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants.push({
    id: 'second-fallback', priority: 0, fallback: true,
  });
  expectedErrors(card, /最多只能有一个无条件 fallback/);
  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[1]!.condition = leafPredicate();
  expectedErrors(card, /无条件 fallback 不得声明条件/);

  card = slotCountCard(2, 1);
  eventById(card, 'second-event').slots![1]!.id = eventById(card, 'second-event').slots![0]!.id;
  expectedErrors(card, /重复插槽 ID/);
  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[1]!.id = 'mentor';
  expectedErrors(card, /重复变体 ID/);

  card = slotCard();
  (eventById(card, 'second-event').slots![0] as unknown as Record<string, unknown>).extra = true;
  expectedErrors(card, /包含不支持的字段：extra/);
  card = slotCard();
  (eventById(card, 'second-event').slots![0] as unknown as Record<string, unknown>).exclusive = 'yes';
  expectedErrors(card, /exclusive 必须是布尔值/);

  for (const cooldownTurns of [0, 100]) {
    card = slotCard();
    eventById(card, 'second-event').cooldownTurns = cooldownTurns;
    assert.deepEqual(validateWorldCardV2(card, INTERNAL), []);
  }
  for (const cooldownTurns of [-1, 101, 1.5]) {
    card = slotCard();
    eventById(card, 'second-event').cooldownTurns = cooldownTurns;
    expectedErrors(card, /cooldownTurns/);
  }
});

test('[B1] slot options enforce unique IDs, base-only exitChoiceId and a non-hidden exit', () => {
  assert.deepEqual(validateWorldCardV2(slotCard(), INTERNAL), []);

  let card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[0]!.extraChoices![0]!.id = 'take';
  expectedErrors(card, /选项 ID 重复/);

  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[1]!.extraChoices = [{
    id: 'lead', label: '再次带队', outcomeText: '你再次带队。', effect: {},
  }];
  expectedErrors(card, /选项 ID 重复/);

  card = slotCard();
  eventById(card, 'second-event').exitChoiceId = 'lead';
  expectedErrors(card, /必须引用基础事件选项/);
  card = slotCard();
  eventById(card, 'second-event').exitChoiceId = 'missing-choice';
  expectedErrors(card, /必须引用基础事件选项/);

  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[0]!.hideChoiceIds = ['withdraw'];
  expectedErrors(card, /不可隐藏基础退出选项 exitChoiceId/);
  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[0]!.hideChoiceIds = ['ghost-choice'];
  expectedErrors(card, /引用了不存在的选项 ID/);
  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[0]!.hideChoiceIds = ['take'];
  assert.deepEqual(validateWorldCardV2(card, INTERNAL), []);
  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[0]!.hideChoiceIds = ['lead'];
  assert.deepEqual(validateWorldCardV2(card, INTERNAL), []);

  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[0]!.extraChoices![0]!.effect = {
    unexpected: true,
  } as unknown as ChoiceEffect;
  expectedErrors(card, /extraChoices\[0\]\.effect/);
});

test('[B1] slot templates allow only controlled placeholders and enforce conservative length', () => {
  assert.deepEqual(validateWorldCardV2(slotCard(), INTERNAL), []);

  let card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[0]!.bodyAppend = '【玩家】来帮忙。';
  expectedErrors(card, /未受控占位符/);
  card = slotCard();
  eventById(card, 'second-event').narration = '【玩家】主导事件。';
  expectedErrors(card, /未受控占位符/);

  card = slotCard();
  eventById(card, 'second-event').narration = '甲'.repeat(6999);
  eventById(card, 'second-event').slots![0]!.variants[0]!.bodyAppend = '乙'.repeat(1000);
  assert.deepEqual(validateWorldCardV2(card, INTERNAL), []);

  card = slotCard();
  eventById(card, 'second-event').narration = '甲'.repeat(7000);
  eventById(card, 'second-event').slots![0]!.variants[0]!.bodyAppend = '乙'.repeat(1000);
  expectedErrors(card, /模块正文保守估算最大长度超过 8000/);

  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[0]!.bodyAppend = '乙'.repeat(8001);
  expectedErrors(card, /超过长度限制 8000/);

  card = slotCard();
  eventById(card, 'second-event').slots![0]!.variants[0]!.bodyAppend = '【姓名】'.repeat(90);
  expectedErrors(card, /模块正文保守估算最大长度超过 8000/);
});

test('[B1] evaluator matches flags, stats, stage, turn, NPC facts and any/all with inclusive bounds', () => {
  const state = baseState();
  state.flags = ['initial-flag', 'earned-flag'];
  state.turn = 4;
  const player = state.characters['player'];
  const mentor = state.characters['npc-mentor'];
  const peer = state.characters['npc-peer'];
  assert.ok(player);
  assert.ok(mentor);
  assert.ok(peer);
  player.realmIndex = 1;
  player.stats = { health: 60, spirit: 40, comprehension: 55, mindset: 50 };
  mentor.affinity = 58;

  assert.deepEqual(evaluateCondition(flagPredicate('initial-flag'), state), { status: 'matched' });
  assert.deepEqual(evaluateCondition(flagPredicate('earned-flag'), state), { status: 'matched' });
  assert.deepEqual(evaluateCondition(flagPredicate('earned-flag', 'notFlag'), state), { status: 'unmatched' });
  assert.deepEqual(evaluateCondition(flagPredicate('absent-flag', 'notFlag'), state), { status: 'matched' });

  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'comprehension', value: 55 }, state),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'comprehension', value: 56 }, state),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'statLte', stat: 'health', value: 60 }, state),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'statLte', stat: 'health', value: 59 }, state),
    { status: 'unmatched' },
  );
  assert.deepEqual(evaluateCondition({ op: 'stageGte', value: 1 }, state), { status: 'matched' });
  assert.deepEqual(evaluateCondition({ op: 'stageLte', value: 1 }, state), { status: 'matched' });
  assert.deepEqual(evaluateCondition({ op: 'stageGte', value: 2 }, state), { status: 'unmatched' });
  assert.deepEqual(evaluateCondition({ op: 'stageLte', value: 0 }, state), { status: 'unmatched' });
  assert.deepEqual(evaluateCondition({ op: 'turnGte', value: 4 }, state), { status: 'matched' });
  assert.deepEqual(evaluateCondition({ op: 'turnGte', value: 5 }, state), { status: 'unmatched' });

  assert.deepEqual(
    evaluateCondition({ op: 'npcPresent', npcId: 'npc-mentor' }, state),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAbsent', npcId: 'npc-mentor' }, state),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAffinityGte', npcId: 'npc-mentor', value: 58 }, state),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAffinityGte', npcId: 'npc-mentor', value: 58.5 }, state),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAffinityLte', npcId: 'npc-mentor', value: 58 }, state),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAffinityLte', npcId: 'npc-mentor', value: 57 }, state),
    { status: 'unmatched' },
  );

  assert.deepEqual(
    evaluateCondition({
      op: 'all',
      nodes: [
        flagPredicate('initial-flag'),
        { op: 'statGte', stat: 'comprehension', value: 55 },
      ],
    }, state),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({
      op: 'all',
      nodes: [
        flagPredicate('initial-flag'),
        { op: 'turnGte', value: 5 },
      ],
    }, state),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({
      op: 'any',
      nodes: [
        flagPredicate('ghost-flag'),
        { op: 'turnGte', value: 5 },
      ],
    }, state),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({
      op: 'any',
      nodes: [
        flagPredicate('ghost-flag'),
        { op: 'turnGte', value: 4 },
      ],
    }, state),
    { status: 'matched' },
  );
});

test('[B1] NPC presence is roster/alive, and missing or dead affinity facts are never treated as zero', () => {
  const alive = baseState();
  const aliveMentor = alive.characters['npc-mentor'];
  assert.ok(aliveMentor);
  aliveMentor.affinity = 58;
  assert.deepEqual(
    evaluateCondition({ op: 'npcPresent', npcId: 'npc-mentor' }, alive),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAbsent', npcId: 'npc-mentor' }, alive),
    { status: 'unmatched' },
  );

  const missingAffinity = baseState();
  const missingMentor = missingAffinity.characters['npc-mentor'];
  assert.ok(missingMentor);
  delete (missingMentor as unknown as { affinity?: number }).affinity;
  assert.deepEqual(
    evaluateCondition({ op: 'npcPresent', npcId: 'npc-mentor' }, missingAffinity),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAffinityGte', npcId: 'npc-mentor', value: 0 }, missingAffinity),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAffinityLte', npcId: 'npc-mentor', value: 100 }, missingAffinity),
    { status: 'unmatched' },
  );

  const dead = baseState();
  const deadMentor = dead.characters['npc-mentor'];
  assert.ok(deadMentor);
  deadMentor.affinity = 58;
  deadMentor.stats.health = 0;
  assert.deepEqual(
    evaluateCondition({ op: 'npcPresent', npcId: 'npc-mentor' }, dead),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAbsent', npcId: 'npc-mentor' }, dead),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAffinityGte', npcId: 'npc-mentor', value: 0 }, dead),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAffinityLte', npcId: 'npc-mentor', value: 100 }, dead),
    { status: 'unmatched' },
  );

  const removed = baseState();
  delete removed.characters['npc-peer'];
  assert.deepEqual(
    evaluateCondition({ op: 'npcPresent', npcId: 'npc-peer' }, removed),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAbsent', npcId: 'npc-peer' }, removed),
    { status: 'matched' },
  );

  const noRoster = baseState();
  delete (noRoster as unknown as { characters?: unknown }).characters;
  assert.deepEqual(
    evaluateCondition({ op: 'npcPresent', npcId: 'npc-mentor' }, noRoster),
    { status: 'unmatched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'npcAbsent', npcId: 'npc-mentor' }, noRoster),
    { status: 'unmatched' },
  );
});

test('[B1] missing facts fail closed and eventOccurred depends on timeline history', () => {
  const noFlags = baseState();
  delete (noFlags as unknown as { flags?: string[] }).flags;
  assert.deepEqual(evaluateCondition(flagPredicate('initial-flag'), noFlags), { status: 'unmatched' });
  assert.deepEqual(evaluateCondition(flagPredicate('initial-flag', 'notFlag'), noFlags), { status: 'unmatched' });

  const noStats = baseState();
  const noStatsPlayer = noStats.characters['player'];
  assert.ok(noStatsPlayer);
  delete (noStatsPlayer as unknown as { stats?: unknown }).stats;
  assert.deepEqual(
    evaluateCondition({ op: 'statGte', stat: 'comprehension', value: 0 }, noStats),
    { status: 'unmatched' },
  );

  const noTimeline = baseState();
  delete (noTimeline as unknown as { timeline?: unknown }).timeline;
  assert.deepEqual(
    evaluateCondition({ op: 'eventOccurred', eventId: 'first-event' }, noTimeline),
    { status: 'unmatched' },
  );

  const state = baseState();
  assert.deepEqual(
    evaluateCondition({ op: 'eventOccurred', eventId: 'first-event' }, state),
    { status: 'unmatched' },
  );
  state.timeline.push({
    eventId: 'first-event', year: 1, age: 20, title: '前置事件', narration: '已经发生。', deltas: [],
  });
  assert.deepEqual(
    evaluateCondition({ op: 'eventOccurred', eventId: 'first-event' }, state),
    { status: 'matched' },
  );
  assert.deepEqual(
    evaluateCondition({ op: 'eventOccurred', eventId: 'ghost-event' }, state),
    { status: 'unmatched' },
  );
});

test('[B1] evaluator rejects malformed predicates, including bad any subtrees, without throwing', () => {
  const state = baseState();
  const badAny = {
    op: 'any',
    nodes: [leafPredicate(), { op: 'unknown-op' }],
  } as unknown as EventPredicate;
  const badAnyResult = evaluateCondition(badAny, state);
  assert.equal(badAnyResult.status, 'invalid');
  if (badAnyResult.status === 'invalid') {
    assert.ok(badAnyResult.path.includes('condition.nodes[1].op'));
  }

  const invalidCases: Array<{ predicate: EventPredicate; pathPart?: string }> = [
    { predicate: { op: 'unknown-op' } as unknown as EventPredicate },
    { predicate: { op: 'toString' } as unknown as EventPredicate },
    { predicate: { op: '__proto__' } as unknown as EventPredicate },
    { predicate: { op: 'all', nodes: [] }, pathPart: 'condition.nodes' },
    { predicate: { op: 'any', nodes: [] }, pathPart: 'condition.nodes' },
    {
      predicate: { op: 'hasFlag', flag: 'initial-flag', extra: true } as unknown as EventPredicate,
      pathPart: 'condition.extra',
    },
    {
      predicate: { op: 'npcAffinityGte', npcId: 'npc-mentor', value: 101 },
      pathPart: 'condition.value',
    },
    {
      predicate: { op: 'any', nodes: [leafPredicate(), { op: 'turnGte', value: -1 }] },
      pathPart: 'condition.nodes[1].value',
    },
    { predicate: deepPredicate(7), pathPart: 'condition' },
    { predicate: largePredicate(65), pathPart: 'condition' },
  ];
  for (const attempt of invalidCases) {
    let result: ReturnType<typeof evaluateCondition> | undefined;
    assert.doesNotThrow(() => {
      result = evaluateCondition(attempt.predicate, state);
    });
    assert.ok(result);
    assert.equal(result.status, 'invalid');
    if (result.status === 'invalid' && attempt.pathPart) {
      assert.ok(result.path.includes(attempt.pathPart), `unexpected path: ${result.path}`);
    }
  }
});

test('[B1] evaluator is pure and leaves a frozen state and predicate unchanged', () => {
  const state = baseState();
  state.flags = ['initial-flag', 'earned-flag'];
  const player = state.characters['player'];
  const mentor = state.characters['npc-mentor'];
  assert.ok(player);
  assert.ok(mentor);
  player.stats = { health: 70, spirit: 40, comprehension: 50, mindset: 50 };
  mentor.affinity = 58;
  state.timeline.push({
    eventId: 'first-event', year: 1, age: 20, title: '前置事件', narration: '已经发生。', deltas: [],
  });
  const predicate: EventPredicate = {
    op: 'all',
    nodes: [
      flagPredicate('initial-flag'),
      { op: 'npcPresent', npcId: 'npc-mentor' },
      { op: 'npcAffinityGte', npcId: 'npc-mentor', value: 58 },
      { op: 'statGte', stat: 'comprehension', value: 50 },
      { op: 'stageGte', value: 0 },
      { op: 'eventOccurred', eventId: 'first-event' },
    ],
  };
  const before = structuredClone(state);
  deepFreeze(state);
  deepFreeze(predicate);

  assert.deepEqual(evaluateCondition(predicate, state), { status: 'matched' });
  assert.deepEqual(state, before);
});

test('[B1] builtin content validation still rejects internal event keys', () => {
  const content = {
    title: '内置内容测试',
    description: '',
    realms: ['新人', '熟手'],
    eventPool: [{
      id: 'builtin-event',
      title: '内置事件',
      narration: '内置事件正文。',
      choices: [{ id: 'continue', label: '继续', outcomeText: '你继续前行。' }],
      condition: { op: 'hasFlag', flag: 'initial-flag' },
    }],
  };
  const errors = validateBuiltinWorldContent(content);
  assert.ok(errors.some((error) => error.includes('包含不支持的字段：condition')));
});

test('[B1] empty extra-key names are invalid at root, inside any and in internal cards', () => {
  const state = { turn: 1 } as unknown as WorldState;
  const nested = {
    op: 'any',
    nodes: [
      { op: 'turnGte', value: 0 },
      { op: 'turnGte', value: 1, '': false },
    ],
  } as unknown as EventPredicate;
  const nestedResult = evaluateCondition(nested, state);
  assert.equal(nestedResult.status, 'invalid');
  if (nestedResult.status === 'invalid') {
    assert.ok(nestedResult.path.includes('condition.nodes[1]'));
    assert.ok(nestedResult.error.includes('不支持的字段'));
  }

  const root = { op: 'turnGte', value: 1, '': false } as unknown as EventPredicate;
  const rootResult = evaluateCondition(root, state);
  assert.equal(rootResult.status, 'invalid');
  if (rootResult.status === 'invalid') {
    assert.ok(rootResult.path.startsWith('condition'));
    assert.ok(rootResult.error.includes('不支持的字段'));
  }

  const rootCard = conditionCard({
    op: 'hasFlag', flag: 'initial-flag', '': false,
  } as unknown as EventPredicate);
  assert.ok(validateWorldCardV2(rootCard, INTERNAL).some(
    (error) => error.includes('eventPool[1].condition 包含不支持的字段'),
  ));
  assert.throws(
    () => importWorldJson(rootCard, INTERNAL),
    /eventPool\[1\]\.condition 包含不支持的字段/,
  );

  const nestedCard = conditionCard({
    op: 'any',
    nodes: [
      leafPredicate(),
      { op: 'turnGte', value: 1, '': false },
    ],
  } as unknown as EventPredicate);
  assert.ok(validateWorldCardV2(nestedCard, INTERNAL).some(
    (error) => error.includes('eventPool[1].condition.nodes[1] 包含不支持的字段'),
  ));
  assert.throws(
    () => importWorldJson(nestedCard, INTERNAL),
    /eventPool\[1\]\.condition\.nodes\[1\] 包含不支持的字段/,
  );
});
