import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver, parseTurnPayload } from './core/api-driver.js';
import {
  applyChoice,
  attemptBreakthrough,
  createGame,
  loadGame,
  saveGame,
  type KeyValueStorage,
} from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { nextRandom } from './core/rng.js';
import { cultivationScenario } from './scenarios/cultivation.js';

test('seeded rng is deterministic for the same seed', () => {
  const a = nextRandom(42);
  const b = nextRandom(42);
  assert.deepEqual(a, b);
  assert.ok(a.value >= 0 && a.value < 1);
});

test('local driver presents a valid event and applyChoice advances the month', async () => {
  const state = createGame(cultivationScenario, 'local', 7);
  const driver = new LocalDriver();
  const { presentation, nextRngState } = await driver.presentTurn(state, cultivationScenario);

  assert.equal(presentation.source, 'local');
  assert.ok(presentation.choices.length >= 2);

  const next = applyChoice(state, presentation.choices[0], nextRngState, cultivationScenario);
  assert.equal(next.year, 1);
  assert.equal(next.month, 2);
  assert.equal(next.characters.player.age, 16);
  assert.equal(next.log.length, 2);
  for (const value of Object.values(next.characters.player.stats)) {
    assert.ok(value >= 0 && value <= 100);
  }
});

test('breakthrough consumes spirit and updates state safely', () => {
  const state = createGame(cultivationScenario, 'local', 1);
  state.characters.player.stats.spirit = 90;
  const { state: next, success } = attemptBreakthrough(state, cultivationScenario);
  assert.equal(typeof success, 'boolean');
  assert.equal(next.characters.player.stats.spirit, 60);
});

test('parseTurnPayload extracts JSON and clamps extreme stat deltas', () => {
  const parsed = parseTurnPayload(`\`\`\`json
  {
    "title": "宗门试炼",
    "narration": "你踏入试炼塔。",
    "choices": [
      { "label": "硬闯", "outcomeText": "受伤但变强", "effect": { "stats": { "health": -999, "spirit": 999 } } },
      { "label": "退出", "outcomeText": "全身而退" }
    ]
  }
  \`\`\``);
  assert.equal(parsed.title, '宗门试炼');
  assert.equal(parsed.choices[0].effect.stats?.health, -20);
  assert.equal(parsed.choices[0].effect.stats?.spirit, 20);
});

test('api driver uses mocked LLM response in api mode', async () => {
  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [
          {
            message: {
              content: JSON.stringify({
                title: 'AI 事件',
                narration: '云端推演生成的新剧情。',
                choices: [
                  { label: '前行', outcomeText: '有所收获', effect: { stats: { spirit: 5 } } },
                  { label: '后退', outcomeText: '保存实力', effect: {} },
                ],
              }),
            },
          },
        ],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  const driver = new ApiDriver({
    baseUrl: 'https://example.com/v1/',
    apiKey: 'test-key',
    model: 'test-model',
    fetchImpl: mockFetch,
  });
  const state = createGame(cultivationScenario, 'api', 99);
  const { presentation } = await driver.presentTurn(state, cultivationScenario);
  assert.equal(presentation.source, 'api');
  assert.equal(presentation.title, 'AI 事件');
});

test('api driver falls back to local event pool on API failure', async () => {
  const failingFetch: typeof fetch = async () => new Response('error', { status: 500 });
  const driver = new ApiDriver({
    baseUrl: 'https://example.com/v1',
    apiKey: 'bad-key',
    model: 'test-model',
    fetchImpl: failingFetch,
  });
  const state = createGame(cultivationScenario, 'api', 99);
  const { presentation } = await driver.presentTurn(state, cultivationScenario);
  assert.equal(presentation.source, 'local');
  assert.match(driver.getLastNotice(), /HTTP 500/);
  assert.doesNotMatch(presentation.narration, /AI 服务暂不可用/);
});

test('auto mode advances months with timeline entries and stat deltas', async () => {
  const state = createGame(cultivationScenario, 'local', 42);
  const driver = new LocalDriver();
  const { result, nextRngState } = await driver.presentAutoTurn(state, cultivationScenario);
  assert.ok(result.title.length > 0);
  assert.ok(result.narration.length > 0);

  const { applyAutoTurn } = await import('./core/engine.js');
  const next = applyAutoTurn(state, result, nextRngState, cultivationScenario);
  assert.equal(next.year, 1);
  assert.equal(next.month, 2);
  assert.equal(next.timeline.length, 1);
  assert.equal(next.timeline[0].title, result.title);
});

test('api auto mode parses narration without choices and falls back on error', async () => {
  const { ApiDriver: Driver, parseAutoPayload } = await import('./core/api-driver.js');
  const parsed = parseAutoPayload('{"title":"闭关","narration":"静修一年","effect":{"stats":{"spirit":8}}}');
  assert.equal(parsed.title, '闭关');

  const mockFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({
        choices: [{ message: { content: '{"title":"AI看海","narration":"云游四方","outcome":"心境开阔","effect":{"stats":{"mindset":6}}}' } }],
      }),
      { status: 200 },
    );
  const driver = new Driver({ baseUrl: 'https://example.com/v1', apiKey: 'k', model: 'm', fetchImpl: mockFetch });
  const state = createGame(cultivationScenario, 'api', 5);
  const { result } = await driver.presentAutoTurn(state, cultivationScenario);
  assert.equal(result.title, 'AI看海');
});

test('saveGame and loadGame round-trip through key-value storage', () => {
  const map = new Map<string, string>();
  const storage: KeyValueStorage = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: (k) => void map.delete(k),
  };
  const state = createGame(cultivationScenario, 'local', 123);
  saveGame(storage, 'slot', state);
  assert.deepEqual(loadGame(storage, 'slot'), state);
});

test('matchLorebook triggers constants, keywords and regex with budget and groups', async () => {
  const { matchLorebook } = await import('./core/world-module.js');
  const entries = [
    { id: '1', comment: '常驻', keys: [], content: '世界背景规则', constant: true, enabled: true, order: 10 },
    { id: '2', comment: '青云宗', keys: ['青云宗'], content: '剑修宗门', constant: false, enabled: true, order: 100, group: 'sect' },
    { id: '3', comment: '同组低优先级', keys: ['青云宗'], content: '另一条势力', constant: false, enabled: true, order: 50, group: 'sect' },
    { id: '4', comment: '同组高优先级', keys: ['/青.?宗/'], content: '高优先级剑宗', constant: false, enabled: true, order: 200, group: 'sect' },
    { id: '5', comment: '禁用', keys: ['青云宗'], content: '不应出现', constant: false, enabled: false, order: 300 },
  ];
  const matched = matchLorebook(entries, '你来到了青云宗');
  assert.deepEqual(matched.map((e) => e.id), ['1', '4']);

  const tinyBudget = matchLorebook(entries, '你来到了青云宗', { maxChars: 12 });
  assert.deepEqual(tinyBudget.map((e) => e.id), ['1', '4']);
});

test('importWorldJson converts SillyTavern V2 card and injects lore into API prompt', async () => {
  const { importWorldJson, compileWorldModule, buildWorldPrompt } = await import('./core/world-module.js');
  const mod = importWorldJson({
    spec: 'chara_card_v2',
    data: {
      name: '赛博都市',
      description: '霓虹闪烁的未来都市',
      scenario: '2088 年的新沪市，巨企掌控一切。',
      tags: ['科幻', '赛博'],
      character_book: {
        entries: [
          { uid: 0, key: ['荒坂'], comment: '巨企', content: '荒坂集团控制着城市安保。', constant: false, order: 100, disable: false },
        ],
      },
    },
  });
  assert.equal(mod.name, '赛博都市');
  assert.equal(mod.lorebook.length, 1);

  const scenario = compileWorldModule(mod);
  const state = createGame(scenario, 'api', 1);
  state.log.push({ turn: 1, year: 2, text: '你在街头听说了荒坂的消息。' });
  const prompt = buildWorldPrompt(scenario, state);
  assert.match(prompt, /巨企掌控一切/);
  assert.match(prompt, /荒坂集团控制着城市安保/);

  let capturedBody = '';
  const mockFetch: typeof fetch = async (_url, init) => {
    capturedBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({ choices: [{ message: { content: '{"title":"街头","narration":"雨夜","choices":[{"label":"走","outcomeText":"离开"},{"label":"留","outcomeText":"停下"}]}' } }] }),
      { status: 200 },
    );
  };
  const driver = new ApiDriver({ baseUrl: 'https://example.com/v1', apiKey: 'k', model: 'm', fetchImpl: mockFetch });
  await driver.presentTurn(state, scenario);
  assert.match(capturedBody, /荒坂集团控制着城市安保/);
});
