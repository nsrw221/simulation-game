import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver, parseNarrationEnhancement } from './core/api-driver.js';
import { applyAutoTurn, applyChoice, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { nextRandom } from './core/rng.js';
import type { Choice, Scenario, ScenarioEvent, WorldState } from './core/types.js';
import { cultivationScenario } from './scenarios/cultivation.js';
import { getBuiltinScenario } from './scenarios/registry.js';

const SEED = 101;
const localDriver = new LocalDriver();
const flightChoice: Choice = {
  id: 'fly', label: '御剑飞行赶去东方', outcomeText: '你祭起飞剑踏空而行。',
  effect: { stats: { spirit: 12, health: 2 }, addMemory: '初次御剑飞行' },
};
const flightEvent: ScenarioEvent = {
  id: 'sword-flight', title: '御剑飞行', narration: '山道在前，你想御剑赶去东方。',
  weight: 1, choices: [flightChoice],
};
const flightScenario: Scenario = { ...cultivationScenario, eventPool: [flightEvent] };

const labelOnlyChoice: Choice = {
  id: 'fly-label', label: '御剑飞行赶去东方',
  outcomeText: '你纵身跃过河面，稳稳落在对岸。',
  effect: { stats: { spirit: 12, health: 2 }, addMemory: '初次渡河' },
};
const labelOnlyEvent: ScenarioEvent = {
  id: 'label-flight', title: '渡河', narration: '河水湍急，你想尽快赶到对岸。',
  weight: 1, choices: [labelOnlyChoice],
};
const labelOnlyScenario: Scenario = { ...cultivationScenario, eventPool: [labelOnlyEvent] };

const flagChoice: Choice = {
  id: 'seal', label: '解开古印', outcomeText: '你伸手解开了古印。',
  effect: { stats: { spirit: 12, health: 2 }, setFlags: ['forbidden-seal'], addMemory: '解开古印' },
};
const flagEvent: ScenarioEvent = {
  id: 'seal-event', title: '古印', narration: '石台上压着一枚古印。',
  weight: 1, choices: [flagChoice],
};
const flagScenario: Scenario = {
  ...cultivationScenario,
  eventPool: [flagEvent],
  hiddenBranches: undefined,
  evolveYear: undefined,
  autoBreakthrough: false,
  worldRules: {
    constraints: [{
      id: 'forbidden-seal',
      description: '私动禁印',
      forbiddenFlags: ['forbidden-seal'],
      unless: { minRealm: 2 },
      penalty: { stats: { health: -7, mindset: -3 }, addMemory: '妄动禁印，遭到反噬' },
      message: '未得许可便私动禁印。',
    }],
  },
};

function mockApiDriver(payload: unknown, onCall: () => void = () => {}): ApiDriver {
  const fetchImpl: typeof fetch = async () => {
    onCall();
    const body = JSON.stringify({ choices: [{ message: { content: JSON.stringify(payload) } }] });
    return new Response(body, { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  return new ApiDriver({ baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model', fetchImpl });
}

function apiDriver(auto: boolean, onCall: () => void): ApiDriver {
  const scene = { title: flightEvent.title, narration: flightEvent.narration };
  const payload = auto
    ? { ...scene, outcome: flightChoice.outcomeText, effect: flightChoice.effect }
    : {
        ...scene,
        choices: [
          { label: flightChoice.label, outcomeText: flightChoice.outcomeText, effect: flightChoice.effect },
          { label: '改走山路', outcomeText: '你收起剑，沿着山路步行。', effect: {} },
        ],
      };
  return mockApiDriver(payload, onCall);
}

async function run(source: 'local' | 'api', realm: number, auto: boolean): Promise<WorldState> {
  const state = createGame(flightScenario, source, SEED);
  state.characters[state.playerId].realmIndex = realm;
  state.autoPlay = auto;
  let calls = 0;
  const driver = source === 'local' ? localDriver : apiDriver(auto, () => calls++);
  if (auto) {
    const { result, nextRngState } = await driver.presentAutoTurn(state, flightScenario);
    assert.equal(calls, source === 'api' ? 1 : 0);
    assert.equal(result.narration, flightEvent.narration, 'auto narration must not fall back');
    return applyAutoTurn(state, result, nextRngState, flightScenario);
  }
  const { presentation, nextRngState } = await driver.presentTurn(state, flightScenario);
  assert.equal(calls, source === 'api' ? 1 : 0);
  assert.equal(presentation.source, source, 'manual source must not fall back');
  assert.equal(presentation.narration, flightEvent.narration);
  state.pending = presentation;
  state.rngState = nextRngState;
  const choice = presentation.choices.find((item) => item.label === flightChoice.label);
  assert.ok(choice, 'expected flight choice');
  return applyChoice(state, choice, state.rngState, flightScenario);
}

const realms = [
  { realm: 0, blocked: true, stats: { health: 65, spirit: 30, comprehension: 50, mindset: 50 } },
  { realm: 2, blocked: false, stats: { health: 82, spirit: 42, comprehension: 50, mindset: 50 } },
] as const;

for (const realmCase of realms) {
  for (const source of ['local', 'api'] as const) {
    for (const mode of ['manual', 'auto'] as const) {
      test(`[P3.1-C] realm ${realmCase.realm} ${source} ${mode} enforces flight iron law`, async () => {
        const state = await run(source, realmCase.realm, mode === 'auto');
        const player = state.characters[state.playerId];
        const entry = state.timeline.at(-1);
        const outcome = entry?.outcome ?? '';
        assert.deepEqual(player.stats, realmCase.stats);
        assert.equal(state.month, 2);
        assert.equal(entry?.narration, flightEvent.narration);
        if (realmCase.blocked) {
          assert.match(outcome, /【触犯铁律】灵气未足便强御虚空，反被罡风摔落，气血大损。/);
          assert.match(player.memory.at(-1) ?? '', /强御虚空，摔落受伤/);
          assert.equal(player.memory.some((item) => item.includes('初次御剑飞行')), false);
        } else {
          assert.doesNotMatch(outcome, /【触犯铁律】/);
          assert.match(outcome, /你祭起飞剑踏空而行。/);
          assert.match(player.memory.at(-1) ?? '', /初次御剑飞行/);
        }
      });
    }
  }
}

test('[P3.1-C] manual pending switched to auto enforces iron law through local choice label only', async () => {
  const state = createGame(labelOnlyScenario, 'local', SEED);
  const { presentation, nextRngState } = await localDriver.presentTurn(state, labelOnlyScenario);
  assert.equal(presentation.eventId, labelOnlyEvent.id);
  state.pending = presentation;
  state.rngState = nextRngState;
  state.autoPlay = true;

  const { result, nextRngState: autoRngState } = await localDriver.presentAutoTurn(state, labelOnlyScenario);
  assert.equal(result.label, labelOnlyChoice.label);
  const next = applyAutoTurn(state, result, autoRngState, labelOnlyScenario);
  const player = next.characters[next.playerId];
  const entry = next.timeline.at(-1);
  assert.equal(entry?.eventId, labelOnlyEvent.id);
  assert.deepEqual(player.stats, { health: 65, spirit: 30, comprehension: 50, mindset: 50 });
  assert.equal(next.month, 2);
  assert.equal(next.pending, undefined);
  assert.match(entry?.outcome ?? '', /【触犯铁律】灵气未足便强御虚空，反被罡风摔落，气血大损。/);
  assert.match(player.memory.at(-1) ?? '', /强御虚空，摔落受伤/);
  assert.equal(player.memory.some((item) => item.includes('初次渡河')), false);
});

test('[P3.1-C] mocked API auto failure fallback keeps local choice label and enforces iron law', async () => {
  let calls = 0;
  const driver = new ApiDriver({
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'unit-test-key',
    model: 'test-model',
    fetchImpl: async () => {
      calls++;
      return new Response('error', { status: 500 });
    },
  });
  const state = createGame(labelOnlyScenario, 'api', SEED);
  state.autoPlay = true;
  const { result, nextRngState } = await driver.presentAutoTurn(state, labelOnlyScenario);
  assert.equal(calls, 1);
  assert.match(driver.getLastNotice(), /AI 服务暂不可用，HTTP 500。本月使用本地事件。/);
  assert.doesNotMatch(result.narration, /AI 服务暂不可用/);
  assert.equal(result.label, labelOnlyChoice.label);

  const next = applyAutoTurn(state, result, nextRngState, labelOnlyScenario);
  const player = next.characters[next.playerId];
  const entry = next.timeline.at(-1);
  assert.deepEqual(player.stats, { health: 65, spirit: 30, comprehension: 50, mindset: 50 });
  assert.match(entry?.outcome ?? '', /【触犯铁律】灵气未足便强御虚空/);
  assert.match(player.memory.at(-1) ?? '', /强御虚空，摔落受伤/);
  assert.equal(player.memory.some((item) => item.includes('初次渡河')), false);
});

test('[P3.1-C] API 400 errors expose provider detail in fallback and connection tests', async () => {
  const fetchImpl: typeof fetch = async () => new Response(
    JSON.stringify({ error: { message: 'Model Not Exist', code: 'invalid_request_error' } }),
    { status: 400, headers: { 'Content-Type': 'application/json' } },
  );
  const direct = new ApiDriver({
    baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'bad-model',
    fetchImpl, fallbackToLocal: false,
  });
  await assert.rejects(direct.testConnection(), /HTTP 400：Model Not Exist/);
  const healthy = new ApiDriver({
    baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model',
    fetchImpl: async () => new Response(
      JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    ),
  });
  assert.equal(await healthy.testConnection(), 'OK');

  const fallback = new ApiDriver({
    baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'bad-model',
    fetchImpl, fallbackToLocal: true,
  });
  const state = createGame(cultivationScenario, 'api', SEED);
  const { presentation } = await fallback.presentTurn(state, cultivationScenario);
  assert.equal(presentation.source, 'local');
  assert.match(fallback.getLastNotice(), /AI 服务暂不可用，HTTP 400：Model Not Exist。本回合使用本地事件。/);
  assert.doesNotMatch(presentation.narration, /AI 服务暂不可用/);
});

test('[P3.1-C] model list reads OpenAI-compatible model IDs and builds the models endpoint', async () => {
  let requestedUrl = '';
  let requestedMethod = '';
  let requestedAuth = '';
  const fetchImpl: typeof fetch = async (input, init) => {
    requestedUrl = String(input);
    requestedMethod = init?.method ?? '';
    requestedAuth = (init?.headers as Record<string, string> | undefined)?.Authorization ?? '';
    return new Response(JSON.stringify({
      data: [{ id: 'deepseek-flash' }, { id: 'deepseek-v4-pro' }, { id: 'deepseek-flash' }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const driver = new ApiDriver({
    baseUrl: 'https://api.deepseek.com/v1/chat/completions',
    apiKey: 'unit-test-key',
    model: 'deepseek-v4.1-flash',
    fetchImpl,
  });
  assert.deepEqual(await driver.listModels(), ['deepseek-flash', 'deepseek-v4-pro']);
  assert.equal(requestedUrl, 'https://api.deepseek.com/v1/models');
  assert.equal(requestedMethod, 'GET');
  assert.equal(requestedAuth, 'Bearer unit-test-key');
});

test('[H0-lite] narration enhancement sends local facts but accepts only a new narration string', async () => {
  let requestBody = '';
  const fetchImpl: typeof fetch = async (_input, init) => {
    requestBody = String(init?.body ?? '');
    return new Response(JSON.stringify({
      choices: [{
        message: {
          content: JSON.stringify({
            narration: 'AI 改写后的叙事正文',
            title: '试图改写的标题',
            effect: { stats: { health: 100 } },
          }),
        },
      }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const driver = new ApiDriver({
    baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model', fetchImpl,
  });
  const text = await driver.enhanceNarration({
    title: '本地事件', narration: '本地原文', choices: ['继续', '离开'], outcome: '本地结果',
    world: '公开世界背景', time: '第 1 年 1 月', player: { name: '测试者', age: 20, stage: '初入江湖' },
    relatedCharacters: [{ name: '同伴', goal: '同行', affinity: 60, relationships: ['测试者 60'] }],
    history: ['上一件事：已有后果'],
  });
  assert.equal(text, 'AI 改写后的叙事正文');
  const body = JSON.parse(requestBody) as { messages: Array<{ content: string }> };
  assert.match(body.messages[0].content, /避免修辞堆砌/);
  assert.match(body.messages[0].content, /不得更改事件事实/);
  const user = JSON.parse(body.messages[1].content) as {
    event: { title: string; narration: string; choices: string[]; outcome: string };
    world: string; time: string; player: { name: string }; relatedCharacters: Array<{ name: string }>; history: string[];
  };
  assert.deepEqual(user.event, {
    title: '本地事件', narration: '本地原文', choices: ['继续', '离开'], outcome: '本地结果',
  });
  assert.equal(user.world, '公开世界背景');
  assert.equal(user.time, '第 1 年 1 月');
  assert.equal(user.player.name, '测试者');
  assert.equal(user.relatedCharacters[0]?.name, '同伴');
  assert.deepEqual(user.history, ['上一件事：已有后果']);
  assert.equal(parseNarrationEnhancement('纯文本叙事正文'), '纯文本叙事正文');
  assert.throws(() => parseNarrationEnhancement('{"title":"只有标题"}'), /格式无效/);
});

test('[H1-lite] urban causal chain authoritatively matches local, enhancement success, and enhancement failure', async () => {
  const routeChoice: Record<string, string> = {
    'urban-overtime': 'stay',
    'urban-dinner': 'join',
    'urban-review': 'apply',
    'urban-lead': 'take',
    'urban-partner': 'accept',
    'urban-restructure': 'stay',
    'urban-restructure-referral': 'apply-transfer',
    'urban-handover': 'take',
    'quiet-interlude': 'rest',
  };
  const scenario = getBuiltinScenario('urban-life');
  assert.ok(scenario);
  const initialState = createGame(scenario, 'local', 1);
  const play = async (mode: 'local' | 'success' | 'failure') => {
    const local = new LocalDriver();
    const enhancer = mode === 'local' ? undefined : new ApiDriver({
      baseUrl: 'https://example.invalid/v1', apiKey: 'unit-test-key', model: 'test-model',
      fetchImpl: mode === 'success'
        ? async () => new Response(JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ narration: '模拟增强正文' }) } }],
          }), { status: 200, headers: { 'Content-Type': 'application/json' } })
        : async () => new Response(JSON.stringify({
            error: { message: '模拟增强失败' },
          }), { status: 500, headers: { 'Content-Type': 'application/json' } }),
    });
    let state = structuredClone(initialState);
    const route: string[] = [];
    let enhancementCalls = 0;
    while (state.status === 'playing' && route.length < 100) {
      const { presentation, nextRngState } = await local.presentTurn(state, scenario);
      const eventId = presentation.eventId ?? '';
      const choice = presentation.choices.find((item) => item.id === routeChoice[eventId]);
      assert.ok(choice, `missing route choice for ${eventId}`);
      if (enhancer) {
        enhancementCalls++;
        try {
          await enhancer.enhanceNarration({
            title: presentation.title,
            narration: presentation.narration,
            choices: presentation.choices.map((item) => item.label),
          });
        } catch {
          assert.equal(mode, 'failure');
        }
      }
      route.push(`${eventId}:${choice.id}`);
      state = applyChoice(state, choice, nextRngState, scenario);
    }
    return { state, route, enhancementCalls };
  };

  const local = await play('local');
  const success = await play('success');
  const failure = await play('failure');
  assert.ok(local.state.status === 'ended');
  assert.ok(success.enhancementCalls > 0);
  assert.ok(failure.enhancementCalls > 0);
  assert.deepEqual(success.route, local.route);
  assert.deepEqual(failure.route, local.route);
  assert.deepEqual(success.state, local.state);
  assert.deepEqual(failure.state, local.state);
});

test('[P3.1-C] pending API choices survive switching to auto without another request or extra roll', async () => {
  const state = createGame(flightScenario, 'api', SEED);
  state.pending = {
    source: 'api', title: '渡河', narration: '河水湍急。',
    choices: [labelOnlyChoice, { ...labelOnlyChoice, id: 'alternate', label: '凭空飞行过河' }],
  };
  state.autoPlay = true;
  let calls = 0;
  const driver = mockApiDriver({}, () => calls++);
  const { result, nextRngState } = await driver.presentAutoTurn(state, flightScenario);
  const next = applyAutoTurn(state, result, nextRngState, flightScenario);
  assert.equal(calls, 0);
  assert.equal(next.pending, undefined);
  assert.equal(next.rngState, nextRandom(state.rngState).nextState);
  assert.equal(next.turn, state.turn + 1);
  assert.equal(next.characters.player.stats.health, 65);
  assert.equal(next.characters.player.stats.spirit, 30);
  assert.equal(next.characters.player.memory.filter(line => line.includes('摔落受伤')).length, 1);
});

test('[P3.1-C] pure API auto enforces flag-based iron law from result effect', async () => {
  let calls = 0;
  const driver = mockApiDriver({
    title: flagEvent.title,
    narration: flagEvent.narration,
    outcome: flagChoice.outcomeText,
    effect: flagChoice.effect,
  }, () => calls++);
  const state = createGame(flagScenario, 'api', SEED);
  state.autoPlay = true;
  const { result, nextRngState } = await driver.presentAutoTurn(state, flagScenario);
  assert.equal(calls, 1);
  assert.equal(result.narration, flagEvent.narration);

  const next = applyAutoTurn(state, result, nextRngState, flagScenario);
  const player = next.characters[next.playerId];
  const entry = next.timeline.at(-1);
  assert.deepEqual(player.stats, { health: 73, spirit: 30, comprehension: 50, mindset: 47 });
  assert.equal(next.flags.includes('forbidden-seal'), false);
  assert.match(entry?.outcome ?? '', /【触犯铁律】未得许可便私动禁印。/);
  assert.match(player.memory.at(-1) ?? '', /妄动禁印，遭到反噬/);
  assert.equal(player.memory.some((item) => item.includes('解开古印')), false);
});

test('[P3.1-C] pure API auto ignores scene text and preserves optional fields when not violating', async () => {
  const title = '御剑飞行';
  const narration = '你看见一名剑修御剑飞行赶去东方。';
  const outcome = '你改走山路，平安抵达。';
  const effect = { stats: { spirit: 12, health: 2 }, addMemory: '走过山路' };
  const state = createGame(flightScenario, 'api', SEED);
  state.autoPlay = true;

  const withOutcome = await mockApiDriver({ title, narration, outcome, effect }).presentAutoTurn(state, flightScenario);
  const next = applyAutoTurn(state, withOutcome.result, withOutcome.nextRngState, flightScenario);
  const player = next.characters[next.playerId];
  const entry = next.timeline.at(-1);
  assert.deepEqual(player.stats, { health: 82, spirit: 42, comprehension: 50, mindset: 50 });
  assert.equal(entry?.title, title);
  assert.equal(entry?.narration, narration);
  assert.equal(entry?.outcome, outcome);
  assert.doesNotMatch(entry?.outcome ?? '', /【触犯铁律】/);
  assert.match(player.memory.at(-1) ?? '', /走过山路/);

  const withoutOutcome = await mockApiDriver({ title, narration, effect }).presentAutoTurn(state, flightScenario);
  const plain = applyAutoTurn(state, withoutOutcome.result, withoutOutcome.nextRngState, flightScenario);
  assert.equal(withoutOutcome.result.outcome, undefined);
  assert.equal(Object.hasOwn(plain.timeline.at(-1) ?? {}, 'outcome'), false);
  assert.equal(plain.log.at(-1)?.text, `${title}：${narration}`);
});
