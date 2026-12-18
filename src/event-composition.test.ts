import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  composeChoices, type ChoiceSource, type EventSituation,
} from './core/event-composition.js';
import type { Choice } from './core/types.js';

const baseChoices: Choice[] = [
  { id: 'base-1', label: '基础一', outcomeText: '结果一', effect: { stats: { health: 1 } } },
  { id: 'base-2', label: '基础二', outcomeText: '结果二', effect: {} },
];

function situation(overrides: Partial<EventSituation> = {}): EventSituation {
  return {
    archetypeId: 'test-archetype',
    participants: [{
      id: 'npc_test', name: '测试同道', goal: '测试目标',
      traits: ['细心'], memory: [], alive: true,
    }],
    motive: 'test-motive',
    facts: { seen: true, flags: ['test-flag'] },
    ...overrides,
  };
}

test('[CONTRACT] composition merges applicable sources in declaration order', () => {
  const sources: ChoiceSource[] = [
    { id: 'base', applies: () => true, choices: () => baseChoices },
    {
      id: 'motive',
      applies: (current) => current.motive === 'test-motive',
      choices: () => [{ id: 'motive-1', label: '动机行动', outcomeText: '动机结果', effect: {} }],
    },
    {
      id: 'experience',
      applies: (current) => Array.isArray(current.facts.flags) && current.facts.flags.includes('test-flag'),
      choices: () => [{ id: 'experience-1', label: '经历行动', outcomeText: '经历结果', effect: {} }],
    },
  ];
  const composed = composeChoices(situation(), sources);
  assert.deepEqual(composed.map((choice) => choice.id), [
    'base-1', 'base-2', 'motive-1', 'experience-1',
  ]);
  const baseOnly = composeChoices(situation(), [
    sources[0],
    {
      id: 'motive',
      applies: () => false,
      choices: () => [{ id: 'motive-1', label: '动机行动', outcomeText: '动机结果', effect: {} }],
    },
    {
      id: 'experience',
      applies: () => false,
      choices: () => [{ id: 'never', label: '不会出现', outcomeText: '不会出现', effect: {} }],
    },
  ]);
  assert.deepEqual(baseOnly, baseChoices);
  assert.notEqual(baseOnly, baseChoices);
});

test('[CONTRACT] composition rejects duplicate or empty IDs, empty options and placeholder text', () => {
  const base: ChoiceSource = { id: 'base', applies: () => true, choices: () => baseChoices };
  assert.throws(() => composeChoices(situation(), [
    base,
    {
      id: 'duplicate', applies: () => true,
      choices: () => [{ id: 'base-1', label: '重复', outcomeText: '重复', effect: {} }],
    },
  ]), /选项 ID 重复/);
  assert.throws(() => composeChoices(situation(), [
    base,
    {
      id: 'empty-id', applies: () => true,
      choices: () => [{ id: '  ', label: '空', outcomeText: '空', effect: {} }],
    },
  ]), /缺少 ID/);
  assert.throws(() => composeChoices(situation(), [
    base,
    {
      id: 'blank-label', applies: () => true,
      choices: () => [{ id: 'blank', label: '  ', outcomeText: '结果', effect: {} }],
    },
  ]), /缺少行动文本/);
  assert.throws(() => composeChoices(situation(), [
    base,
    {
      id: 'blank-outcome', applies: () => true,
      choices: () => [{ id: 'blank', label: '行动', outcomeText: '  ', effect: {} }],
    },
  ]), /缺少结果文本/);
  assert.throws(() => composeChoices(situation(), [
    base,
    { id: 'empty-source', applies: () => true, choices: () => [] },
  ]), /没有可用行动/);
  assert.throws(() => composeChoices(situation(), [
    { id: 'base', applies: () => false, choices: () => baseChoices },
  ]), /没有可用选项/);
  assert.throws(() => composeChoices(situation(), [
    base,
    { id: '  ', applies: () => true, choices: () => baseChoices },
  ]), /选项来源缺少 ID/);
  assert.throws(() => composeChoices(situation(), [
    base,
    { id: 'base', applies: () => true, choices: () => baseChoices },
  ]), /选项来源 ID 重复/);
});

test('[CONTRACT] composition clones choices and effects to avoid shared mutable state', () => {
  const source: ChoiceSource = { id: 'base', applies: () => true, choices: () => baseChoices };
  const first = composeChoices(situation(), [source]);
  const second = composeChoices(situation(), [source]);
  assert.notEqual(first[0], baseChoices[0]);
  assert.notEqual(first[0].effect, baseChoices[0].effect);
  assert.notEqual(first[0].effect.stats, baseChoices[0].effect.stats);
  assert.notEqual(first[0], second[0]);
  first[0].effect.stats!.health = 99;
  first[0].label = '被修改';
  assert.equal(baseChoices[0].effect.stats!.health, 1);
  assert.equal(baseChoices[0].label, '基础一');
  assert.equal(second[0].effect.stats!.health, 1);
  assert.equal(second[0].label, '基础一');
});

test('[CONTRACT] composition skips non-applicable sources without calling their builders', () => {
  let calls = 0;
  const composed = composeChoices(situation(), [
    { id: 'base', applies: () => true, choices: () => baseChoices },
    {
      id: 'skipped',
      applies: () => false,
      choices: () => {
        calls++;
        return [{ id: 'never', label: '不会出现', outcomeText: '不会出现', effect: {} }];
      },
    },
  ]);
  assert.equal(calls, 0);
  assert.equal(composed.length, baseChoices.length);
  const frozen = Object.freeze(situation());
  assert.deepEqual(
    composeChoices(frozen, [{ id: 'base', applies: () => true, choices: () => baseChoices }]).map((choice) => choice.id),
    ['base-1', 'base-2'],
  );
});
