import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyAutoTurn, applyChoice, applyFreeActionResult, createGame } from './core/engine.js';
import { adjudicateAction, localActionNarration, parseLocalAction } from './core/free-action.js';
import { LocalDriver } from './core/local-driver.js';
import { loadGameResult, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import { compileWorldModule, importWorldJson } from './core/world-module.js';
import { WORLD_SCHEMA_VERSION, type Scenario, type WorldModule, type WorldState } from './core/types.js';

const SAVE_KEY = 'save';

function memoryStorage(): KeyValueStorage & { map: Map<string, string> } {
  const map = new Map<string, string>();
  return {
    map,
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function baseCard(): WorldModule {
  return {
    format: 'simulation-game/world',
    schemaVersion: WORLD_SCHEMA_VERSION,
    contentVersion: 1,
    id: 'b0-save-roundtrip-card',
    name: 'B0 长文测试世界',
    description: '用于验证存档文本边界',
    author: 'tests',
    background: '这是一座能验证长文存读档的世界。',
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
    lorebook: [{
      id: 'lore-1', comment: '设定', keys: ['测试'], content: '一条世界书设定。',
      constant: false, enabled: true, order: 10,
    }],
    eventPool: [{
      id: 'event-1',
      title: '长文测试事件',
      narration: '短正文',
      weight: 1,
      choices: [{
        id: 'choice-1', label: '继续', outcomeText: '完成。',
        effect: { stats: { comprehension: 1 } },
      }],
    }],
    allowBreakthrough: false,
    lifespanLabel: '人生',
    startingFlags: [],
  };
}

function scenarioOf(card: WorldModule): Scenario {
  return compileWorldModule(importWorldJson(card));
}

async function makePending(card: WorldModule, seed = 3) {
  const scenario = scenarioOf(card);
  const initial = createGame(scenario, 'local', seed);
  const turn = await new LocalDriver().presentTurn(initial, scenario);
  const pendingState: WorldState = { ...initial, pending: turn.presentation, rngState: turn.nextRngState };
  const choice = pendingState.pending!.choices[0]!;
  const settled = applyChoice(pendingState, choice, turn.nextRngState, scenario);
  return { scenario, initial, turn, pendingState, settled, choice };
}

function storageWithTwoValidSaves(scenario: Scenario) {
  const storage = memoryStorage();
  assert.equal(saveGame(storage, SAVE_KEY, createGame(scenario, 'local', 10)).ok, true);
  assert.equal(saveGame(storage, SAVE_KEY, createGame(scenario, 'local', 11)).ok, true);
  const primary = storage.map.get(SAVE_KEY);
  const backup = storage.map.get(`${SAVE_KEY}:backup`);
  assert.ok(primary);
  assert.ok(backup);
  return { storage, primary, backup };
}

function assertRejectedWithoutOverwrite(
  storage: KeyValueStorage & { map: Map<string, string> },
  primary: string,
  backup: string,
  state: WorldState,
  label: string,
) {
  const result = saveGame(storage, SAVE_KEY, state);
  assert.equal(result.ok, false, label);
  assert.match(result.error ?? '', /校验失败|阻止覆盖|无损/, label);
  assert.equal(storage.map.get(SAVE_KEY), primary, `${label} 主档不得被覆盖`);
  assert.equal(storage.map.get(`${SAVE_KEY}:backup`), backup, `${label} 备份不得被覆盖`);
}

for (const narrationLength of [4000, 4001, 8000]) {
  test(`[B0] ${narrationLength}-char narration survives pending, manual history and auto history`, async () => {
    const card = baseCard();
    const narration = '文'.repeat(narrationLength);
    card.eventPool[0]!.narration = narration;
    const { scenario, turn, pendingState, settled } = await makePending(card);
    const storage = memoryStorage();

    assert.equal(saveGame(storage, SAVE_KEY, pendingState).ok, true);
    const pendingLoaded = loadGameResult(storage, SAVE_KEY);
    assert.equal(pendingLoaded.status, 'ok');
    assert.deepEqual(pendingLoaded.value?.pending, turn.presentation);
    assert.equal(pendingLoaded.value?.pending?.narration, narration);
    assert.equal(pendingLoaded.value?.rngState, turn.nextRngState);

    assert.equal(saveGame(storage, SAVE_KEY, settled).ok, true);
    const historyLoaded = loadGameResult(storage, SAVE_KEY);
    assert.equal(historyLoaded.status, 'ok');
    assert.equal(historyLoaded.value?.timeline.at(-1)?.narration, narration);
    assert.equal(historyLoaded.value?.timeline.at(-1)?.eventId, 'event-1');

    const initial = createGame(scenario, 'local', 5);
    const auto = await new LocalDriver().presentAutoTurn(initial, scenario);
    const autoSettled = applyAutoTurn(initial, auto.result, auto.nextRngState, scenario);
    assert.equal(saveGame(storage, SAVE_KEY, autoSettled).ok, true);
    const autoLoaded = loadGameResult(storage, SAVE_KEY);
    assert.equal(autoLoaded.status, 'ok');
    assert.equal(autoLoaded.value?.timeline.at(-1)?.narration, narration);
  });
}

test('[B0] 8001-char narration is still rejected at world card import', () => {
  const card = baseCard();
  card.eventPool[0]!.narration = '文'.repeat(8001);
  assert.throws(() => importWorldJson(card), /narration.*8000/);
});

test('[B0] manual 300+2000 outcome (2302) and auto 2000 outcome round-trip', async () => {
  const card = baseCard();
  const choice = card.eventPool[0]!.choices[0]!;
  choice.label = '甲'.repeat(300);
  choice.outcomeText = '乙'.repeat(2000);
  const { scenario, pendingState, settled } = await makePending(card);
  const storage = memoryStorage();

  assert.equal(saveGame(storage, SAVE_KEY, pendingState).ok, true);
  const pendingLoaded = loadGameResult(storage, SAVE_KEY);
  assert.equal(pendingLoaded.status, 'ok');
  assert.equal(pendingLoaded.value?.pending?.choices[0]?.label.length, 300);
  assert.equal(pendingLoaded.value?.pending?.choices[0]?.outcomeText.length, 2000);

  const expectedManual = `${choice.label}——${choice.outcomeText}`;
  assert.equal(expectedManual.length, 2302);
  assert.equal(settled.timeline.at(-1)?.outcome, expectedManual);
  assert.equal(saveGame(storage, SAVE_KEY, settled).ok, true);
  const historyLoaded = loadGameResult(storage, SAVE_KEY);
  assert.equal(historyLoaded.status, 'ok');
  assert.equal(historyLoaded.value?.timeline.at(-1)?.outcome, expectedManual);

  const initial = createGame(scenario, 'local', 5);
  const auto = await new LocalDriver().presentAutoTurn(initial, scenario);
  assert.equal(auto.result.outcome, choice.outcomeText);
  const autoSettled = applyAutoTurn(initial, auto.result, auto.nextRngState, scenario);
  assert.equal(saveGame(storage, SAVE_KEY, autoSettled).ok, true);
  const autoLoaded = loadGameResult(storage, SAVE_KEY);
  assert.equal(autoLoaded.status, 'ok');
  assert.equal(autoLoaded.value?.timeline.at(-1)?.outcome, choice.outcomeText);
  assert.equal(autoLoaded.value?.timeline.at(-1)?.outcome?.length, 2000);
});

test('[B0] manual rule-appended max outcome (2610) round-trips', async () => {
  const card = baseCard();
  const choice = card.eventPool[0]!.choices[0]!;
  choice.label = `禁忌${'甲'.repeat(298)}`;
  choice.outcomeText = `${'乙'.repeat(1998)}禁忌`;
  const ruleMessage = '罚'.repeat(300);
  card.worldRules = {
    constraints: [{
      id: 'b0-rule', description: '测试铁律', message: ruleMessage,
      forbiddenKeywords: ['禁忌'], unless: { requiredFlags: ['never-satisfied'] },
    }],
  };
  const { pendingState, settled } = await makePending(card);
  const storage = memoryStorage();
  const expected = `${choice.label}——${choice.outcomeText}\n\n【触犯铁律】${ruleMessage}`;
  assert.equal(expected.length, 2610);
  assert.equal(settled.timeline.at(-1)?.outcome, expected);

  assert.equal(saveGame(storage, SAVE_KEY, pendingState).ok, true);
  const pendingLoaded = loadGameResult(storage, SAVE_KEY);
  assert.equal(pendingLoaded.value?.pending?.choices[0]?.outcomeText, choice.outcomeText);

  assert.equal(saveGame(storage, SAVE_KEY, settled).ok, true);
  const historyLoaded = loadGameResult(storage, SAVE_KEY);
  assert.equal(historyLoaded.status, 'ok');
  assert.equal(historyLoaded.value?.timeline.at(-1)?.outcome, expected);
  assert.equal(historyLoaded.value?.timeline.at(-1)?.outcome?.length, 2610);
});

test('[B0] legal rule-derived free-action reason at 501 chars round-trips', () => {
  const card = baseCard();
  const description = '禁'.repeat(200);
  const ruleMessage = '罚'.repeat(300);
  card.worldRules = {
    constraints: [{
      id: 'b0-action-rule', description, message: ruleMessage,
      forbiddenKeywords: ['违禁'], unless: { requiredFlags: ['never-satisfied'] },
    }],
  };
  const scenario = scenarioOf(card);
  const initial = createGame(scenario, 'local', 5);
  const intent = parseLocalAction('违禁');
  const { resolution, nextRngState } = adjudicateAction(initial, scenario, intent);
  assert.equal(resolution.check.reasons[0]?.length, 501);
  const narration = localActionNarration(intent, resolution);
  const settled = applyFreeActionResult(initial, {
    title: narration.title,
    narration: narration.narration,
    outcome: resolution.summary,
    effect: resolution.effect,
    action: { text: intent.text, intent, check: resolution.check, source: 'local' },
  }, nextRngState, scenario);
  const storage = memoryStorage();

  assert.equal(saveGame(storage, SAVE_KEY, settled).ok, true);
  const loaded = loadGameResult(storage, SAVE_KEY);
  assert.equal(loaded.status, 'ok');
  assert.equal(loaded.value?.timeline.at(-1)?.action?.check.reasons[0], resolution.check.reasons[0]);
});

test('[B0] saveGame rejects empty/over-limit pending and history instead of dropping entries', async () => {
  const card = baseCard();
  const { scenario, pendingState, settled } = await makePending(card);
  const { storage, primary, backup } = storageWithTwoValidSaves(scenario);

  const emptyPending = structuredClone(pendingState);
  emptyPending.pending!.title = '';
  assertRejectedWithoutOverwrite(storage, primary, backup, emptyPending, '空标题待选');

  const longPending = structuredClone(pendingState);
  longPending.pending!.narration = '文'.repeat(8001);
  assertRejectedWithoutOverwrite(storage, primary, backup, longPending, '正文 8001 待选');

  const longLabel = structuredClone(pendingState);
  longLabel.pending!.choices[0]!.label = '甲'.repeat(301);
  assertRejectedWithoutOverwrite(storage, primary, backup, longLabel, '标签 301 选项');

  const longChoiceOutcome = structuredClone(pendingState);
  longChoiceOutcome.pending!.choices[0]!.outcomeText = '乙'.repeat(2001);
  assertRejectedWithoutOverwrite(storage, primary, backup, longChoiceOutcome, '结果 2001 选项');

  const normalizedChoice = structuredClone(pendingState);
  normalizedChoice.pending!.choices[0]!.effect = { stats: { comprehension: 21 } };
  assertRejectedWithoutOverwrite(storage, primary, backup, normalizedChoice, '效果上限 21');

  const longHistoryNarration = structuredClone(settled);
  longHistoryNarration.timeline[0]!.narration = '文'.repeat(8001);
  assertRejectedWithoutOverwrite(storage, primary, backup, longHistoryNarration, '正文 8001 历史');

  const longHistoryOutcome = structuredClone(settled);
  longHistoryOutcome.timeline[0]!.outcome = '文'.repeat(2611);
  assertRejectedWithoutOverwrite(storage, primary, backup, longHistoryOutcome, '结果 2611 历史');

  assert.equal(loadGameResult(storage, SAVE_KEY).status, 'ok');
});

test('[B0] saveGame rejects removing one of multiple pending choices', async () => {
  const card = baseCard();
  const first = card.eventPool[0]!.choices[0]!;
  card.eventPool[0]!.choices = [
    first,
    { ...first, id: 'choice-2', label: '另一条路', outcomeText: '另一条结果' },
  ];
  const { scenario, pendingState } = await makePending(card);
  assert.equal(pendingState.pending!.choices.length, 2);
  const { storage, primary, backup } = storageWithTwoValidSaves(scenario);

  const broken = structuredClone(pendingState);
  broken.pending!.choices[1]!.label = '';
  assertRejectedWithoutOverwrite(storage, primary, backup, broken, '一个非法选项');
});
