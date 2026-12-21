import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver } from './core/api-driver.js';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { getBuiltinScenario } from './scenarios/registry.js';

const city = getBuiltinScenario('urban-life')!;
const scene = {
  title: '回执', narration: '对方退回了缺签的收据。',
  choices: [
    { label: '找经手人补签', outcomeText: '他在存根上补了名字。', effect: {} },
    { label: '申请延期', outcomeText: '结算顺延一周。', effect: {} },
  ],
};
function mock(reply: unknown, fallbackToLocal = false) {
  const calls: { system: string; data: string }[] = [];
  const api = new ApiDriver({
    apiKey: 'mock', model: 'mock', baseUrl: 'https://example.invalid/v1', fallbackToLocal,
    fetchImpl: async (_, init) => {
      const [system, user] = JSON.parse(String(init?.body)).messages;
      calls.push({ system: system.content, data: user.content });
      return Response.json({ choices: [{ message: { content: JSON.stringify(reply) } }] });
    },
  });
  return { api, calls };
}
const entry = { year: 1, age: 22, title: '退件', narration: '单子送回来了。', outcome: '催办——会计要原件。', deltas: [] };

test('事件以近期结算为前因，重复时换切口，人物与属性文本只进数据层', async () => {
  const state = createGame(city, 'api', 1);
  state.timeUnit = 'quarter';
  state.timeline = [entry, entry];
  const npc = state.characters['npc-mentor'];
  npc.stats.health = 0;
  npc.goal = '已故主管的私密目标';
  const before = structuredClone(state);
  const { api, calls } = mock(scene);
  const scenario = { ...city, attributes: city.attributes!.map(a => ({ ...a, label: '指令测试' })) };
  const turn = await api.presentTurn(state, scenario);
  assert.equal(turn.presentation.source, 'api');
  const { system, data } = calls[0];
  assert.doesNotMatch(system, /指令测试/);
  assert.match(data, /指令测试/);
  assert.doesNotMatch(data, /已故主管的私密目标/);
  assert.match(data, /会计要原件/);
  assert.match(data, /quarter/);
  assert.match(system, /换.*切口/);
  assert.match(system, /决定前/);
  assert.deepEqual(state, before);
});

test('换标题和标点复述最近正文，手动与看海各一次请求后回退同种子本地结果', async () => {
  const state = createGame(city, 'api', 1);
  state.timeline = [entry];
  const { api, calls } = mock({ ...scene, narration: '单子 送回来了！', outcome: '退件', effect: {} }, true);
  const local = new LocalDriver();
  assert.deepEqual(await api.presentTurn(state, city), await local.presentTurn(state, city));
  assert.deepEqual(await api.presentAutoTurn(state, city), await local.presentAutoTurn(state, city));
  assert.equal(calls.length, 2);
  assert.match(api.getLastNotice(), /正文.*重复/);
  assert.doesNotMatch(api.getLastNotice(), /服务暂不可用/);
  assert.match(calls[1].system, /直接叙述一段经历和结果/);
  assert.doesNotMatch(calls[1].system, /决定前/);
});

test('同义标点的重复按钮与同结果同效果的换皮行动拒绝，合法同标题续篇保留', async () => {
  const state = createGame(city, 'api', 1);
  state.timeline = [{ ...entry, title: scene.title }];
  assert.equal((await mock(scene).api.presentTurn(state, city)).presentation.source, 'api');
  for (const patch of [{ label: '找经手人补签。' }, { outcomeText: scene.choices[0].outcomeText }]) {
    const { api } = mock({ ...scene, choices: [scene.choices[0], { ...scene.choices[1], ...patch }] });
    await assert.rejects(api.presentTurn(state, city), /重复/);
  }
});

test('不复发背景，局势变化与周次保留，正常切口和未决润色各守边界', async () => {
  const state = createGame(city, 'api', 1);
  state.timeUnit = 'week';
  state.week = 3;
  state.society = { stability: 40, prosperity: 61 };
  const { api, calls } = mock(scene);
  await api.presentTurn(state, city);
  const info = JSON.parse(calls[0].data);
  assert.equal(info.week, 3);
  assert.deepEqual(info.society, state.society);
  assert.ok(!info.recent?.some((line: string) => info.lore.includes(line)));
  assert.doesNotMatch(calls[0].system, /换个切口/);
  const facts = { title: '签收', narration: '你收到一份回执。', choices: ['补签', '延期'] };
  await api.enhanceNarration(facts);
  await api.enhanceNarration({ ...facts, outcome: '延期获准。' });
  assert.match(calls[1].system, /不代选/);
  assert.match(calls[2].system, /不续写/);
  assert.equal(calls.length, 3);
});

test('长结算同时保留选择和余波，不能把相同后果但不同费用当成同一选项', async () => {
  const state = createGame(city, 'api', 1);
  state.timeline = [{ ...entry, outcome: '补签——' + '📎'.repeat(400) + '回执送达' }];
  const { api, calls } = mock({ ...scene, choices: scene.choices.map((choice, i) => ({
    ...choice, outcomeText: '回执送达。', effect: { stats: { health: -1 - i } },
  })) });
  assert.equal((await api.presentTurn(state, city)).presentation.source, 'api');
  const [fact] = JSON.parse(calls[0].data).recent;
  assert.match(fact, /补签——.*….*回执送达$/);
  assert.doesNotMatch(fact, /[\uD800-\uDFFF]/u);
  assert.ok(fact.length <= entry.title.length + 123);
});

test('事件只发一份属性与记忆，重复结算仍可识别，危急状态保留', async () => {
  const state = createGame(city, 'api', 1);
  const player = state.characters[state.playerId];
  player.memory.push('欠了小林一顿饭。', '欠了小林一顿饭。', entry.outcome);
  player.stats.health = 12;
  state.timeline = [entry, entry, entry];
  const before = structuredClone(state);
  const { api, calls } = mock(scene);
  await api.presentTurn(state, city);
  const info = JSON.parse(calls[0].data);
  assert.deepEqual(info.attributes.health, ['精力', 12]);
  assert.equal(info.player.stats, undefined);
  assert.deepEqual(info.player.memory, ['欠了小林一顿饭。']);
  assert.match(info.condition, /告急/);
  assert.deepEqual(info.recent, ['退件 · ' + entry.outcome + ' ×3']);
  assert.match(calls[0].system, /换.*切口/);
  assert.deepEqual(state, before);
});

test('长记忆保留首尾，手动事件和润色都要求口语与具体动作', async () => {
  const state = createGame(city, 'api', 1);
  state.characters[state.playerId].memory = ['欠条' + '📎'.repeat(300) + '今天还清'];
  const { api, calls } = mock(scene);
  await api.presentTurn(state, city);
  await api.enhanceNarration({ title: scene.title, narration: scene.narration });
  const [memory] = JSON.parse(calls[0].data).player.memory;
  assert.match(memory, /^欠条.*….*今天还清$/);
  assert.ok(memory.length <= 80);
  assert.doesNotMatch(memory, /[\uD800-\uDFFF]/u);
  for (const { system } of calls) {
    assert.match(system, /动作/);
    assert.match(system, /口语/);
    assert.match(system, /升华/);
  }
});
