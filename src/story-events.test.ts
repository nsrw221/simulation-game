import { test } from 'node:test';
import assert from 'node:assert/strict';
import { applyChoice, createGame, loadGameResult, saveGame } from './core/engine.js';
import { isEventEligible, LocalDriver } from './core/local-driver.js';
import { compileWorldModule } from './core/world-module.js';
import type { Choice, Scenario, WorldState } from './core/types.js';
import type { KeyValueStorage } from './core/storage.js';
import { getBuiltinScenario, withBuiltinScenarioExtensions } from './scenarios/registry.js';
import { fantasyWorld } from './scenarios/fantasy.js';
import { urbanWorld } from './scenarios/urban.js';
import {
  STORY_EVENTS_FLAG,
  STORY_RETURN_SUFFIX,
  storyAcceptedFlag,
  storyEventsFor,
  withStoryEvents,
} from './scenarios/story-events.js';
import { fantasyStories, fantasyWave2, fantasyWave3, fantasyWave4, fantasyWave5, fantasyWave6, urbanStories, urbanWave2, urbanWave3, urbanWave4, urbanWave5, urbanWave6 } from './scenarios/story-text.js';
import { resolveModularEvent } from './core/event-composition.js';

const driver = new LocalDriver();
const urban = getBuiltinScenario('urban-life');
const fantasy = getBuiltinScenario('fantasy-adventure');
assert.ok(urban && fantasy);

function memoryStorage(): KeyValueStorage {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value); },
    removeItem: (key) => { values.delete(key); },
  };
}

function storyPool(state: WorldState, scenario: Scenario) {
  return (scenario.buildDynamicEvents?.(state) ?? []).filter((event) => event.id.startsWith('story-'));
}

test('涌现事件构建：都市/西幻各 140 主 140 回访，ID 与效果符合机制约定', () => {
  const urbanEvents = storyEventsFor({ scenarioId: 'urban-life', idPrefix: 'story-urban', stories: urbanStories, wave2: urbanWave2, wave3: urbanWave3, wave4: urbanWave4, wave5: urbanWave5, wave6: urbanWave6, gainStat: () => 'comprehension', gainStat2: () => 'comprehension', gainStat3: () => 'comprehension', gainStat4: () => 'comprehension', gainStat5: () => 'comprehension', gainStat6: () => 'comprehension' });
  assert.equal(urbanEvents.length, 280);
  const main = urbanEvents.filter((event) => !event.id.endsWith(STORY_RETURN_SUFFIX));
  const returns = urbanEvents.filter((event) => event.id.endsWith(STORY_RETURN_SUFFIX));
  assert.equal(main.length, 140);
  assert.equal(returns.length, 140);
  assert.equal(main[0].id, 'story-urban-01');
  assert.equal(main[16].id, 'story-urban-17');
  assert.equal(main[31].id, 'story-urban-32');
  assert.equal(main[63].id, 'story-urban-64');
  assert.equal(main[64].id, 'story-urban-65');
  assert.equal(main[99].id, 'story-urban-100');
  assert.equal(main[123].id, 'story-urban-124');
  assert.equal(main[139].id, 'story-urban-140');
  assert.equal(returns[0].id, 'story-urban-01-return');
  assert.equal(returns[99].id, 'story-urban-100-return');
  assert.equal(returns[123].id, 'story-urban-124-return');
  assert.equal(returns[139].id, 'story-urban-140-return');
  for (const event of urbanEvents) {
    assert.equal(event.once, true);
    assert.ok(event.choices.length >= 2);
    for (const choice of event.choices) {
      assert.ok(!choice.label.includes('（'), `选项 ${event.id}/${choice.id} 仍带注释`);
    }
  }
  // 主事件：A 付 2 精力换 1 专业并立接手标记；B 无数值
  const take = main[0].choices[0];
  assert.deepEqual(take.effect.stats, { health: -2, comprehension: 1 });
  assert.deepEqual(take.effect.setFlags, [storyAcceptedFlag('story-urban-01')]);
  assert.deepEqual(main[0].choices[1].effect, {});
  // 回访：接手付 1 精力换 2 人脉；拒绝无数值；须持接手标记
  assert.deepEqual(returns[0].requirement, { requiredFlags: [storyAcceptedFlag('story-urban-01')] });
  assert.deepEqual(returns[0].choices[0].effect.stats, { health: -1, spirit: 2 });
  assert.deepEqual(returns[0].choices[1].effect, {});
  // 二波时间段分流：独立事件带职级门槛；因果链另挂一波接手标记
  const standalone = main.find((event) => event.id === 'story-urban-19');
  assert.deepEqual(standalone?.requirement, { minRealm: 1 });
  const chain = main.find((event) => event.id === 'story-urban-25');
  assert.deepEqual(chain?.requirement, { requiredFlags: [storyAcceptedFlag('story-urban-01')], minRealm: 1 });
  const chainLate = main.find((event) => event.id === 'story-urban-27');
  assert.deepEqual(chainLate?.requirement, { requiredFlags: [storyAcceptedFlag('story-urban-04')], minRealm: 2 });
  // 三波：续号与三段链（挂二波主事件）
  const wave3Chain = main.find((event) => event.id === 'story-urban-53');
  assert.deepEqual(wave3Chain?.requirement, { requiredFlags: [storyAcceptedFlag('story-urban-03')], minRealm: 1 });
  const wave3Late = main.find((event) => event.id === 'story-urban-63');
  assert.deepEqual(wave3Late?.requirement, { requiredFlags: [storyAcceptedFlag('story-urban-26')], minRealm: 3 });
  // 四波：续号 65..100，含 minRealm 0 独立事件与挂接三波主事件的链式
  const wave4Independent = main.find((event) => event.id === 'story-urban-65');
  assert.deepEqual(wave4Independent?.requirement, { minRealm: 0 });
  const wave4Chain = main.find((event) => event.id === 'story-urban-89');
  assert.deepEqual(wave4Chain?.requirement, { requiredFlags: [storyAcceptedFlag('story-urban-01')], minRealm: 1 });
  const wave4Late = main.find((event) => event.id === 'story-urban-100');
  assert.deepEqual(wave4Late?.requirement, { requiredFlags: [storyAcceptedFlag('story-urban-52')], minRealm: 3 });
  const wave4 = main.slice(64, 100);
  assert.equal(wave4.length, 36);
  assert.deepEqual(
    [...new Set(wave4.map((event) => event.requirement?.minRealm).filter((realm): realm is number => realm !== undefined))].sort((a, b) => a - b),
    [0, 1, 2, 3],
  );
  const chainFlags = wave4.flatMap((event) => event.requirement?.requiredFlags ?? []);
  assert.equal(chainFlags.length, 12);
  for (const flag of chainFlags) {
    assert.match(flag, /^story-urban-(0[1-9]|[1-5]\d|6[0-4])-accepted$/);
  }
});

test('涌现事件构建：西幻 A 行动按组映射战技或洞察', () => {
  const w1 = ['spirit', 'comprehension', 'spirit', 'comprehension', 'spirit', 'spirit', 'comprehension', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'comprehension', 'comprehension'] as const;
  const w2 = ['comprehension', 'spirit', 'comprehension', 'comprehension', 'comprehension', 'spirit', 'spirit', 'comprehension', 'comprehension', 'comprehension', 'spirit', 'spirit', 'spirit', 'comprehension', 'comprehension', 'spirit'] as const;
  const w3 = ['comprehension', 'spirit', 'comprehension', 'spirit', 'comprehension', 'comprehension', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'spirit', 'spirit', 'spirit', 'comprehension', 'comprehension', 'comprehension', 'comprehension', 'spirit', 'spirit', 'comprehension', 'spirit', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'spirit'] as const;
  const w4 = ['comprehension', 'comprehension', 'comprehension', 'spirit', 'spirit', 'spirit', 'spirit', 'comprehension', 'comprehension', 'spirit', 'spirit', 'comprehension', 'spirit', 'comprehension', 'spirit', 'spirit', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'spirit', 'comprehension', 'spirit', 'comprehension', 'spirit', 'comprehension', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'spirit', 'spirit', 'spirit', 'comprehension', 'comprehension', 'comprehension'] as const;
  const w5 = ['spirit', 'comprehension', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'comprehension', 'comprehension', 'comprehension', 'comprehension', 'spirit', 'spirit', 'comprehension', 'spirit', 'comprehension', 'comprehension', 'spirit', 'comprehension', 'spirit', 'comprehension', 'spirit', 'comprehension', 'spirit', 'comprehension'] as const;
  const w6 = ['comprehension', 'spirit', 'spirit', 'spirit', 'spirit', 'comprehension', 'comprehension', 'comprehension', 'comprehension', 'comprehension', 'spirit', 'spirit', 'spirit', 'spirit', 'comprehension', 'spirit'] as const;
  const fantasyEvents = storyEventsFor({ scenarioId: 'fantasy-adventure', idPrefix: 'story-fantasy', stories: fantasyStories, wave2: fantasyWave2, wave3: fantasyWave3, wave4: fantasyWave4, wave5: fantasyWave5, wave6: fantasyWave6, gainStat: (i) => w1[i], gainStat2: (i) => w2[i], gainStat3: (i) => w3[i], gainStat4: (i) => w4[i], gainStat5: (i) => w5[i], gainStat6: (i) => w6[i] });
  const main = fantasyEvents.filter((event) => !event.id.endsWith(STORY_RETURN_SUFFIX));
  assert.equal(main.length, 140);
  assert.deepEqual(main[0].choices[0].effect.stats, { health: -2, spirit: 1 });
  assert.deepEqual(main[1].choices[0].effect.stats, { health: -2, comprehension: 1 });
  assert.deepEqual(main[5].choices[0].effect.stats, { health: -2, spirit: 1 });
  const spiritW1 = main.slice(0, 16).filter((event) => event.choices[0].effect.stats?.spirit === 1).length;
  assert.equal(spiritW1, 6);
  const spiritW2 = main.slice(16, 32).filter((event) => event.choices[0].effect.stats?.spirit === 1).length;
  assert.equal(spiritW2, 7);
  const s2 = main.find((event) => event.id === 'story-fantasy-18');
  assert.deepEqual(s2?.choices[0].effect.stats, { health: -2, spirit: 1 });
  const c5 = main.find((event) => event.id === 'story-fantasy-29');
  assert.deepEqual(c5?.requirement, { requiredFlags: [storyAcceptedFlag('story-fantasy-10')], minRealm: 2 });
  assert.deepEqual(c5?.choices[0].effect.stats, { health: -2, spirit: 1 });
  const spiritW3 = main.slice(32, 64).filter((event) => event.choices[0].effect.stats?.spirit === 1).length;
  assert.equal(spiritW3, 13);
  const w3Chain = main.find((event) => event.id === 'story-fantasy-54');
  assert.deepEqual(w3Chain?.requirement, { requiredFlags: [storyAcceptedFlag('story-fantasy-03')], minRealm: 1 });
  assert.deepEqual(w3Chain?.choices[0].effect.stats, { health: -2, comprehension: 1 });
  const spiritW4 = main.slice(64, 100).filter((event) => event.choices[0].effect.stats?.spirit === 1).length;
  assert.equal(spiritW4, 17);
  const w4Chain = main.find((event) => event.id === 'story-fantasy-89');
  assert.deepEqual(w4Chain?.requirement, { requiredFlags: [storyAcceptedFlag('story-fantasy-01')], minRealm: 1 });
  const w4Late = main.find((event) => event.id === 'story-fantasy-100');
  assert.deepEqual(w4Late?.requirement, { requiredFlags: [storyAcceptedFlag('story-fantasy-53')], minRealm: 3 });
  const wave4 = main.slice(64, 100);
  assert.equal(wave4.length, 36);
  assert.deepEqual(
    [...new Set(wave4.map((event) => event.requirement?.minRealm).filter((realm): realm is number => realm !== undefined))].sort((a, b) => a - b),
    [0, 1, 2, 3],
  );
  const chainFlags = wave4.flatMap((event) => event.requirement?.requiredFlags ?? []);
  assert.equal(chainFlags.length, 12);
  for (const flag of chainFlags) {
    assert.match(flag, /^story-fantasy-(0[1-9]|[1-5]\d|6[0-4])-accepted$/);
  }
});

test('未显式开启时新局与旧局都没有涌现事件', async () => {
  for (const scenario of [urban, fantasy]) {
    const state = createGame(scenario, 'local', 7, { growthRules: 'v2' });
    assert.ok(!state.flags.includes(STORY_EVENTS_FLAG));
    assert.equal(storyPool(state, scenario).length, 0);
    let current = state;
    for (let turn = 0; turn < 30 && current.status === 'playing'; turn++) {
      const { presentation, nextRngState } = await driver.presentTurn(current, scenario);
      assert.ok(!presentation.eventId?.startsWith('story-'));
      const choice = presentation.choices[0];
      current = applyChoice({ ...current, pending: presentation, rngState: nextRngState }, choice, nextRngState, scenario);
    }
  }
});

test('开启后涌现事件可抽取，A 行动结算数值并立标记', async () => {
  const state = createGame(urban, 'local', 11, { growthRules: 'v2', storyEvents: true });
  assert.ok(state.flags.includes(STORY_EVENTS_FLAG));
  assert.equal(storyPool(state, urban).length, 280);
  const before = state.characters[state.playerId].stats;
  const main = storyPool(state, urban).find((event) => event.id === 'story-urban-01');
  assert.ok(main);
  const take = main.choices[0];
  const next = applyChoice(state, { ...take, eventId: main.id }, state.rngState, urban);
  const after = next.characters[next.playerId].stats;
  assert.equal(after.health, before.health - 2);
  assert.equal(after.comprehension, before.comprehension + 1);
  assert.ok(next.flags.includes(storyAcceptedFlag('story-urban-01')));
});

test('回访仅在 A 行动接手后准入，且主事件与回访均一次性', async () => {
  const state = createGame(fantasy, 'local', 3, { growthRules: 'v2', storyEvents: true });
  const main = storyPool(state, fantasy).find((event) => event.id === 'story-fantasy-01');
  const follow = storyPool(state, fantasy).find((event) => event.id === 'story-fantasy-01-return');
  assert.ok(main && follow);
  assert.equal(isEventEligible(state, fantasy, follow), false);
  assert.equal(isEventEligible(state, fantasy, main), true);
  const accepted = applyChoice(state, { ...main.choices[0], eventId: main.id }, state.rngState, fantasy);
  assert.equal(isEventEligible(accepted, fantasy, follow), true);
  assert.equal(isEventEligible(accepted, fantasy, main), false, '主事件结算后不得再次准入');
  const declined = applyChoice(state, { ...main.choices[1], eventId: main.id }, state.rngState, fantasy);
  assert.equal(isEventEligible(declined, fantasy, follow), false, 'B 行动不产生回访');
  const done = applyChoice(accepted, { ...follow.choices[0], eventId: follow.id }, accepted.rngState, fantasy);
  assert.equal(isEventEligible(done, fantasy, follow), false, '回访结算后不得再次准入');
});

test('涌现事件在多种子下真实出现且不同局重复为 0', async () => {
  for (const [scenario, seeds] of [[urban, [1, 2, 3]], [fantasy, [4, 5, 6]]] as const) {
    for (const seed of seeds) {
      let state = createGame(scenario, 'local', seed, { growthRules: 'v2', storyEvents: true });
      const seen = new Set<string>();
      for (let turn = 0; turn < 40 && state.status === 'playing'; turn++) {
        const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
        const eventId = presentation.eventId ?? '';
        if (eventId.startsWith('story-')) {
          assert.ok(!seen.has(eventId), `种子 ${seed} 涌现事件 ${eventId} 重复出现`);
          seen.add(eventId);
        }
        const choice: Choice = presentation.choices[0];
        state = applyChoice({ ...state, pending: presentation, rngState: nextRngState }, choice, nextRngState, scenario);
      }
      assert.ok(seen.size > 0, `种子 ${seed} 40 回合内未出现涌现事件`);
    }
  }
});

test('涌现待选经普通存储存读一致，读档场景恢复涌现钩子', async () => {
  const state = createGame(urban, 'local', 5, { growthRules: 'v2', storyEvents: true });
  const main = storyPool(state, urban).find((event) => event.id === 'story-urban-02');
  assert.ok(main);
  const pendingState = {
    ...state,
    pending: {
      eventId: main.id, title: main.title, narration: main.narration,
      choices: main.choices.map((choice) => ({ ...choice, eventId: main.id })),
      source: 'local' as const,
    },
  };
  const storage = memoryStorage();
  const saved = saveGame(storage, 'story-slot', pendingState);
  assert.equal(saved.ok, true);
  const loaded = loadGameResult(storage, 'story-slot');
  assert.equal(loaded.status, 'ok');
  assert.deepEqual(loaded.value, pendingState);
  const restored = withBuiltinScenarioExtensions(compileWorldModule(urbanWorld));
  const pool = storyPool(loaded.value!, restored);
  assert.equal(pool.length, 280);
});

test('API 原创效果不得伪造涌现标记', () => {
  const state = createGame(urban, 'local', 9, { growthRules: 'v2', storyEvents: true });
  assert.equal(urban.canAcceptApiEffect?.(state, { setFlag: storyAcceptedFlag('story-urban-01') }), false);
  assert.equal(urban.canAcceptApiEffect?.(state, { setFlags: ['story-events-live'] }), false);
  assert.equal(urban.canAcceptApiEffect?.(state, { setFlag: 'proven-skill' }), true);
  assert.equal(fantasy.canAcceptApiEffect?.(state, { setFlags: ['story-fantasy-03-accepted'] }), false);
});

test('二波时间段与因果链准入：职级门槛与前置标记双重生效', () => {
  const state = createGame(fantasy, 'local', 3, { growthRules: 'v2', storyEvents: true });
  const pool = storyPool(state, fantasy);
  const standalone = pool.find((event) => event.id === 'story-fantasy-20');
  const chain = pool.find((event) => event.id === 'story-fantasy-25');
  const early = pool.find((event) => event.id === 'story-fantasy-17');
  assert.ok(standalone && chain && early);
  // 开局职级 0：无门槛二波可入，带 minRealm 的不可入，链式也不可入
  assert.equal(isEventEligible(state, fantasy, early), true);
  assert.equal(isEventEligible(state, fantasy, standalone), false);
  assert.equal(isEventEligible(state, fantasy, chain), false);
  // 职级提升到 1：独立事件准入，链式仍须一波 A 行动标记
  const realmOne: WorldState = {
    ...state,
    characters: { ...state.characters, [state.playerId]: { ...state.characters[state.playerId], realmIndex: 1 } },
  };
  assert.equal(isEventEligible(realmOne, fantasy, standalone), true);
  assert.equal(isEventEligible(realmOne, fantasy, chain), false);
  const accepted: WorldState = { ...realmOne, flags: [...realmOne.flags, storyAcceptedFlag('story-fantasy-02')] };
  assert.equal(isEventEligible(accepted, fantasy, chain), true);
});

test('包装幂等且非目标世界原样返回', () => {
  const base = compileWorldModule(fantasyWorld);
  const once = withStoryEvents(base);
  const twice = withStoryEvents(once);
  assert.equal(twice, once);
  const cultivation = getBuiltinScenario('cultivation');
  assert.ok(cultivation);
  assert.equal(withStoryEvents(cultivation), cultivation);
});

test('五波随机组合链：任一前置解锁且情境补文随前置变化', () => {
  const state = createGame(urban, 'local', 3, { growthRules: 'v2', storyEvents: true });
  const pool = storyPool(state, urban);
  const chain = pool.find((event) => event.id === 'story-urban-113');
  assert.ok(chain);
  assert.deepEqual(chain.requirement, { minRealm: 1 });
  assert.equal(chain.condition?.op, 'any');
  // 无前置且职级不足：不准入
  assert.equal(isEventEligible(state, urban, chain), false);
  const realmOne: WorldState = {
    ...state,
    characters: { ...state.characters, [state.playerId]: { ...state.characters[state.playerId], realmIndex: 1 } },
  };
  assert.equal(isEventEligible(realmOne, urban, chain), false, '职级达标但无前置仍不准入');
  // 前置 21 接手：准入且补文为 21 的情境
  const accepted21: WorldState = { ...realmOne, flags: [...realmOne.flags, storyAcceptedFlag('story-urban-21')] };
  assert.equal(isEventEligible(accepted21, urban, chain), true);
  const resolved21 = resolveModularEvent(chain, accepted21, urban);
  assert.ok(resolved21);
  assert.ok(resolved21.narration.includes('实习生'), `补文应含 21 的情境，实际：${resolved21.narration}`);
  assert.ok(!resolved21.narration.includes('新同事'), '不应混入其他前置的补文');
  // 前置 9 接手：补文为 9 的情境；两个前置同时存在时按优先级取 9
  const accepted9: WorldState = { ...realmOne, flags: [...realmOne.flags, storyAcceptedFlag('story-urban-09')] };
  const resolved9 = resolveModularEvent(chain, accepted9, urban);
  assert.ok(resolved9?.narration.includes('新同事'));
  const both: WorldState = { ...accepted9, flags: [...accepted9.flags, storyAcceptedFlag('story-urban-21')] };
  const resolvedBoth = resolveModularEvent(chain, both, urban);
  assert.ok(resolvedBoth?.narration.includes('新同事'), '多前置时按声明优先级取第一个');
  // 西幻随机链同样生效
  const fState = createGame(fantasy, 'local', 3, { growthRules: 'v2', storyEvents: true });
  const fChain = storyPool(fState, fantasy).find((event) => event.id === 'story-fantasy-113');
  assert.ok(fChain);
  const fAccepted: WorldState = {
    ...fState,
    characters: { ...fState.characters, [fState.playerId]: { ...fState.characters[fState.playerId], realmIndex: 1 } },
    flags: [...fState.flags, storyAcceptedFlag('story-fantasy-03')],
  };
  assert.equal(isEventEligible(fAccepted, fantasy, fChain), true);
  const fResolved = resolveModularEvent(fChain, fAccepted, fantasy);
  assert.ok(fResolved?.narration.includes('止血粉'));
});

test('六波时间解锁：turnGte 事件按回合准入且不依赖职级', () => {
  const state = createGame(urban, 'local', 3, { growthRules: 'v2', storyEvents: true });
  const timed = storyPool(state, urban).find((event) => event.id === 'story-urban-137');
  assert.ok(timed);
  assert.deepEqual(timed.condition, { op: 'turnGte', value: 40 });
  assert.equal(isEventEligible(state, urban, timed), false, '回合 0 不准入');
  const later: WorldState = { ...state, turn: 40 };
  assert.equal(isEventEligible(later, urban, timed), true, '回合 40 即使职级 0 也准入');
  const early = storyPool(state, urban).find((event) => event.id === 'story-urban-125');
  assert.ok(early);
  assert.equal(isEventEligible(state, urban, early), true, '六波早期事件开局即可入');
  const fState = createGame(fantasy, 'local', 3, { growthRules: 'v2', storyEvents: true });
  const fTimed = storyPool(fState, fantasy).find((event) => event.id === 'story-fantasy-140');
  assert.ok(fTimed);
  assert.deepEqual(fTimed.condition, { op: 'turnGte', value: 70 });
});

test('组合链同时要求回合和前置时，两项须同时成立', () => {
  const gain = () => 'comprehension' as const;
  const events = storyEventsFor({
    scenarioId: 'urban-life', idPrefix: 'story-urban', stories: urbanStories,
    wave2: [], wave3: [], wave4: [], wave5: [],
    wave6: [{ block: urbanWave6[12].block, minTurn: 40, afterAny: [1, 2] }],
    gainStat: gain, gainStat2: gain, gainStat3: gain, gainStat4: gain, gainStat5: gain, gainStat6: gain,
  });
  const event = events[urbanStories.length * 2];
  const state = createGame(urban, 'local', 3, { storyEvents: true });
  const flags = [...state.flags, storyAcceptedFlag('story-urban-02')];
  assert.equal(isEventEligible({ ...state, turn: 39, flags }, urban, event), false);
  assert.equal(isEventEligible({ ...state, turn: 40 }, urban, event), false);
  assert.equal(isEventEligible({ ...state, turn: 40, flags }, urban, event), true);
});
