import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inspectModularEvent, resolveModularEvent } from './core/event-composition.js';
import { createGame } from './core/engine.js';
import { validateWorldCardV2 } from './core/world-schema.js';
import { compileWorldModule } from './core/world-module.js';
import { urbanWorld } from './scenarios/urban.js';
import type {
  Choice, ChoiceEffect, EventPredicate, EventSlot, EventVariant, ScenarioEvent, WorldCardParseOptions, WorldState,
} from './core/types.js';

const INTERNAL: WorldCardParseOptions = { allowInternalEventSchema: true };
const TRUE: EventPredicate = { op: 'turnGte', value: 0 };
const FALSE: EventPredicate = { op: 'turnGte', value: 1 };

function option(id: string, effect: ChoiceEffect = {}): Choice {
  return { id, label: `行动-${id}`, outcomeText: `结果-${id}。`, effect };
}

function makeEvent(overrides: Partial<ScenarioEvent> = {}): ScenarioEvent {
  return {
    id: 'slot-test',
    title: '槽测试',
    narration: '底稿。',
    weight: 1,
    choices: [option('a'), option('b'), option('exit')],
    ...overrides,
  };
}

function normal(id: string, priority: number, overrides: Partial<EventVariant> = {}): EventVariant {
  return { id, priority, condition: TRUE, ...overrides };
}

function fallback(id: string, overrides: Partial<EventVariant> = {}): EventVariant {
  return { id, priority: 0, fallback: true, ...overrides };
}

function makeSlot(id: string, priority: number, exclusive: boolean, variants: EventVariant[]): EventSlot {
  return { id, priority, exclusive, variants };
}

function testState(): WorldState {
  return createGame(compileWorldModule(structuredClone(urbanWorld)), 'local', 1);
}

function ids(event: ScenarioEvent): string[] {
  return event.choices.map((choice) => choice.id);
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

test('[C1] condition gates resolution and resolved events drop module fields', () => {
  const world = testState();
  assert.equal(resolveModularEvent(makeEvent({ condition: FALSE }), world), null);

  const event = makeEvent({
    condition: TRUE,
    exitChoiceId: 'exit',
    slots: [makeSlot('s', 0, true, [normal('off', 0, { condition: FALSE })])],
  });
  const result = resolveModularEvent(event, world);
  assert.ok(result);
  assert.deepEqual(ids(result), ['a', 'b', 'exit']);
  assert.equal(result.narration, '底稿。');
  assert.equal(result.id, 'slot-test');
  assert.equal(result.title, '槽测试');
  assert.equal(result.exitChoiceId, 'exit');
  assert.equal('condition' in result, false);
  assert.equal('slots' in result, false);
  assert.ok(event.condition);
  assert.ok(event.slots);

  const cooldownOnly = makeEvent({ cooldownTurns: 3 });
  assert.deepEqual(resolveModularEvent(cooldownOnly, world), cooldownOnly);
});

test('[C1] exclusive slot picks the first matching variant by priority then array index', () => {
  const event = makeEvent({
    slots: [makeSlot('s', 0, true, [
      normal('low', 0, { bodyAppend: '低', extraChoices: [option('low-added')] }),
      normal('blocked', 20, { condition: FALSE, bodyAppend: '阻塞', extraChoices: [option('blocked-added')] }),
      normal('tie-first', 10, { bodyAppend: '并列一', extraChoices: [option('first-added')] }),
      normal('tie-second', 10, { bodyAppend: '并列二', extraChoices: [option('second-added')] }),
      fallback('fallback', { priority: 99, bodyAppend: '兜底', extraChoices: [option('fallback-added')] }),
    ])],
  });
  const result = resolveModularEvent(event, testState());
  assert.ok(result);
  assert.deepEqual(ids(result), ['a', 'b', 'exit', 'first-added']);
  assert.equal(result.narration, '底稿。\n并列一');
});

test('[C1] nonexclusive slots keep every matching variant in priority order', () => {
  const event = makeEvent({
    slots: [makeSlot('s', 0, false, [
      normal('low', 0, { condition: undefined, bodyAppend: '低', extraChoices: [option('low-added')] }),
      normal('blocked', 10, { condition: FALSE, bodyAppend: '阻塞', extraChoices: [option('blocked-added')] }),
      normal('high', 5, { bodyAppend: '高', extraChoices: [option('high-added')] }),
      normal('tie', 5, { bodyAppend: '并列', extraChoices: [option('tie-added')] }),
      fallback('fallback', { bodyAppend: '兜底', extraChoices: [option('fallback-added')] }),
    ])],
  });
  const result = resolveModularEvent(event, testState());
  assert.ok(result);
  assert.deepEqual(ids(result), ['a', 'b', 'exit', 'high-added', 'tie-added', 'low-added']);
  assert.equal(result.narration, '底稿。\n高\n并列\n低');
});

test('[C1] fallback variants are used only when no ordinary variant matches', () => {
  const event = makeEvent({
    slots: [
      makeSlot('exclusive', 10, true, [
        normal('normal-a', 10, { condition: FALSE, bodyAppend: '不出现', extraChoices: [option('normal-a-choice')] }),
        fallback('fallback-a', { bodyAppend: '独占兜底', extraChoices: [option('fallback-a-choice')] }),
      ]),
      makeSlot('shared', 0, false, [
        normal('normal-b', 10, { condition: FALSE, bodyAppend: '不出现', extraChoices: [option('normal-b-choice')] }),
        fallback('fallback-b', { bodyAppend: '共享兜底', extraChoices: [option('fallback-b-choice')] }),
      ]),
    ],
  });
  const result = resolveModularEvent(event, testState());
  assert.ok(result);
  assert.deepEqual(ids(result), [
    'a', 'b', 'exit', 'fallback-a-choice', 'fallback-b-choice',
  ]);
  assert.equal(result.narration, '底稿。\n独占兜底\n共享兜底');
});

test('[C1] slot priority, array order, first bodyOverride and append order compose the final body', () => {
  const event = makeEvent({
    slots: [
      makeSlot('mid', 5, false, [
        normal('mid-v', 0, { bodyOverride: '中覆盖', bodyAppend: '中', extraChoices: [option('mid-added')] }),
      ]),
      makeSlot('high', 10, false, [
        normal('high-v', 0, { bodyAppend: '高', extraChoices: [option('high-added')] }),
      ]),
      makeSlot('low', 5, false, [
        normal('low-v', 0, { bodyOverride: '低覆盖', bodyAppend: '低', extraChoices: [option('low-added')] }),
      ]),
      makeSlot('high-tie', 10, false, [
        normal('high-tie-v', 0, { bodyAppend: '高二', extraChoices: [option('high-tie-added')] }),
      ]),
    ],
  });
  const result = resolveModularEvent(event, testState());
  assert.ok(result);
  assert.deepEqual(ids(result), [
    'a', 'b', 'exit', 'high-added', 'high-tie-added', 'mid-added', 'low-added',
  ]);
  assert.equal(result.narration, '中覆盖\n高\n高二\n中\n低');
});

test('[C1] hides apply from selected variants only, skip empty sources and keep the exit', () => {
  const event = makeEvent({
    choices: [option('a'), option('b'), option('c'), option('exit')],
    exitChoiceId: 'exit',
    slots: [
      makeSlot('high', 10, false, [
        normal('hide-a-y', 1, {
          hideChoiceIds: ['a', 'y'], bodyAppend: '一', extraChoices: [option('x')],
        }),
        normal('unselected', 0, {
          condition: FALSE, hideChoiceIds: ['b'], bodyAppend: '未命中', extraChoices: [option('unused')],
        }),
      ]),
      makeSlot('low', 0, false, [
        normal('hide-c', 1, { hideChoiceIds: ['c'], bodyAppend: '二', extraChoices: [option('y')] }),
      ]),
    ],
  });
  const result = resolveModularEvent(event, testState());
  assert.ok(result);
  assert.deepEqual(ids(result), ['b', 'exit', 'x']);
  assert.equal(result.narration, '底稿。\n一\n二');
  assert.equal(result.exitChoiceId, 'exit');
});

test('[C1] empty option sets are excluded and over-limit sets fall back to the base exit', () => {
  const world = testState();

  const empty = makeEvent({
    choices: [option('only')],
    slots: [makeSlot('s', 0, true, [normal('hide-only', 0, { hideChoiceIds: ['only'] })])],
  });
  assert.equal(resolveModularEvent(empty, world), null);

  const onlyExit = makeEvent({
    choices: [option('a'), option('exit')],
    exitChoiceId: 'exit',
    slots: [makeSlot('s', 0, true, [normal('hide-a', 0, { hideChoiceIds: ['a'] })])],
  });
  const exitOnly = resolveModularEvent(onlyExit, world);
  assert.ok(exitOnly);
  assert.deepEqual(ids(exitOnly), ['exit']);

  const extrasOnly = makeEvent({
    choices: [option('base-only')],
    slots: [makeSlot('s', 0, true, [
      normal('replace-base', 0, { hideChoiceIds: ['base-only'], extraChoices: [option('x')] }),
    ])],
  });
  const extrasOnlyResult = resolveModularEvent(extrasOnly, world);
  assert.ok(extrasOnlyResult);
  assert.deepEqual(ids(extrasOnlyResult), ['x']);

  const twelve = Array.from({ length: 12 }, (_, index) => option(`c${index + 1}`));
  const atLimit = makeEvent({ choices: twelve });
  const atLimitResult = resolveModularEvent(atLimit, world);
  assert.ok(atLimitResult);
  assert.equal(atLimitResult.choices.length, 12);

  const overNoExit = makeEvent({
    choices: twelve,
    slots: [makeSlot('s', 0, true, [normal('add', 0, { extraChoices: [option('extra')] })])],
  });
  assert.equal(resolveModularEvent(overNoExit, world), null);

  const overWithExit = makeEvent({
    choices: twelve,
    exitChoiceId: 'c12',
    slots: [makeSlot('s', 0, true, [
      normal('add', 0, { extraChoices: [option('extra')], bodyAppend: '超限正文' }),
    ])],
  });
  const fallbackResult = resolveModularEvent(overWithExit, world);
  assert.ok(fallbackResult);
  assert.deepEqual(ids(fallbackResult), ['c12']);
  assert.equal(fallbackResult.narration, '底稿。\n超限正文');
  assert.equal('slots' in fallbackResult, false);
});

test('[C1] duplicate IDs and unknown hide IDs fail; narration over 8000 is excluded', () => {
  const world = testState();

  const duplicate = makeEvent({
    slots: [makeSlot('s', 0, true, [
      normal('dup', 0, { hideChoiceIds: ['a'], extraChoices: [option('a')] }),
    ])],
  });
  assert.throws(() => resolveModularEvent(duplicate, world), /选项 ID 重复/);

  const unknownHide = makeEvent({
    slots: [makeSlot('s', 0, true, [normal('ghost', 0, { hideChoiceIds: ['ghost'] })])],
  });
  assert.throws(() => resolveModularEvent(unknownHide, world), /隐藏选项 ID 不存在/);

  assert.equal(resolveModularEvent(makeEvent({ exitChoiceId: 'missing' }), world), null);

  const longBody = makeEvent({
    narration: '字'.repeat(7999),
    slots: [makeSlot('s', 0, true, [normal('add', 0, { bodyAppend: '尾' })])],
  });
  assert.equal(resolveModularEvent(longBody, world), null);

  const exactBody = makeEvent({
    narration: '字'.repeat(7998),
    slots: [makeSlot('s', 0, true, [normal('add', 0, { bodyAppend: '尾' })])],
  });
  assert.ok(resolveModularEvent(exactBody, world));
});

test('[C1] resolution is pure, deterministic and does not leak mutable references', () => {
  const extraChoice = option('added', { stats: { health: 1 } });
  const event = makeEvent({
    choices: [option('a', { stats: { health: 1 } }), option('b'), option('exit')],
    condition: TRUE,
    exitChoiceId: 'exit',
    slots: [makeSlot('s', 0, true, [
      normal('v', 0, {
        bodyOverride: '覆盖正文', bodyAppend: '追加', extraChoices: [extraChoice],
      }),
    ])],
  });
  const world = testState();
  const before = structuredClone(world);
  deepFreeze(event);
  deepFreeze(world);

  const first = resolveModularEvent(event, world);
  const second = resolveModularEvent(event, world);
  assert.ok(first);
  assert.ok(second);
  assert.deepEqual(ids(first), ['a', 'b', 'exit', 'added']);
  assert.equal(first.narration, '覆盖正文\n追加');
  assert.deepEqual(first, second);
  assert.notEqual(first, second);
  assert.equal('condition' in first, false);
  assert.equal('slots' in first, false);
  assert.notEqual(first.choices[0], event.choices[0]);
  assert.notEqual(first.choices[0].effect, event.choices[0].effect);
  assert.notEqual(first.choices[3], extraChoice);
  assert.notEqual(first.choices[3].effect, extraChoice.effect);
  assert.deepEqual(world, before);

  first.choices[0].label = '被修改';
  first.choices[0].effect.stats!.health = 99;
  first.choices[3].label = '被修改追加';
  first.choices[3].effect.stats!.health = 77;
  assert.equal(event.choices[0].label, '行动-a');
  assert.equal(event.choices[0].effect.stats?.health, 1);
  assert.equal(extraChoice.label, '行动-added');
  assert.equal(extraChoice.effect.stats?.health, 1);
  assert.equal(second.choices[0].label, '行动-a');
  assert.equal(second.choices[3].label, '行动-added');
  assert.deepEqual(world, before);
});

test('[C1] resolves the approved internal urban slot fixture into final options', () => {
  const card = structuredClone(urbanWorld);
  const event = card.eventPool.find((candidate) => candidate.id === 'urban-overtime');
  assert.ok(event);
  event.condition = TRUE;
  event.exitChoiceId = 'leave';
  event.slots = [makeSlot('review', 0, true, [
    normal('mentor', 1, {
      condition: { op: 'npcPresent', npcId: 'npc-mentor' },
      bodyAppend: '主管递来一个标满红圈的样稿。',
      hideChoiceIds: ['stay'],
      extraChoices: [option('revise')],
    }),
  ])];
  assert.deepEqual(validateWorldCardV2(card, INTERNAL), []);

  const result = resolveModularEvent(event, testState());
  assert.ok(result);
  assert.deepEqual(ids(result), ['leave', 'ask', 'revise']);
  assert.equal(result.narration, `${event.narration}\n主管递来一个标满红圈的样稿。`);
  assert.equal('condition' in result, false);
  assert.equal('slots' in result, false);
  assert.ok(event.slots);
});


test('模板姓名仅取已匹配的参与者，按字面插入，缺失或歧义时排除事件', () => {
  const state = testState();
  const mentor = state.characters['npc-mentor'];
  mentor.name = '周$&';
  const event = makeEvent({ narration: '【姓名】与【姓名】的笔记' });
  assert.equal(resolveModularEvent(event, state), null);
  event.condition = { op: 'npcPresent', npcId: mentor.id };
  assert.equal(resolveModularEvent(event, state)?.narration, '周$&与周$&的笔记');
  state.characters.second = { ...mentor, id: 'second', name: '林' };
  event.condition = { op: 'any', nodes: [event.condition, { op: 'npcPresent', npcId: 'second' }] };
  assert.equal(resolveModularEvent(event, state), null);
  state.characters.second.stats = { ...mentor.stats, health: 0 };
  assert.equal(resolveModularEvent(event, state)?.narration, '周$&与周$&的笔记');
  mentor.stats.health = 0;
  assert.equal(resolveModularEvent(event, state), null);
});

test('作者可定位被忽略的正文覆盖，非法变体不得触发兜底', () => {
  const event = makeEvent({ slots: [makeSlot('notes', 0, false, [
    normal('a', 1, { bodyOverride: '甲' }), normal('b', 0, { bodyOverride: '乙' }),
  ])] });
  const result = inspectModularEvent(event, testState());
  assert.equal(result.event?.narration, '甲');
  assert.ok(result.diagnostics[0].includes('slots[0].variants[1].bodyOverride'));
  event.slots![0].variants = [normal('bad', 1, { condition: { op: 'any', nodes: [] } }), fallback('other')];
  assert.equal(resolveModularEvent(event, testState()), null);
});
