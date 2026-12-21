import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiDriver, ApiRequestError, resetApiHealth } from './core/api-driver.js';
import { LocalDriver } from './core/local-driver.js';
import { adjudicateAction, localActionNarration } from './core/free-action.js';
import { GameSession } from './core/session.js';
import { createGame } from './core/engine.js';
import type { KeyValueStorage } from './core/storage.js';
import { cultivationScenario } from './scenarios/cultivation.js';

type RequestKind = 'intent' | 'narration' | 'turn' | 'auto' | 'other';

const TURN = {
  title: '山道暂歇',
  narration: '山道旁有块青石，你在此暂歇。',
  choices: [
    { label: '继续前行', outcomeText: '你继续前行。', effect: {} },
    { label: '闭目调息', outcomeText: '你闭目调息。', effect: {} },
  ],
};

const AUTO = {
  title: '溪边独行',
  narration: '你沿着溪边走了半日。',
  outcome: '你把沿途见闻记在心里。',
  effect: {},
};

const NARRATION = {
  title: '夜坐',
  narration: '你盘膝坐于松下，听着夜风穿过枝叶，气息渐匀。',
};

let keySequence = 0;

function config() {
  return {
    baseUrl: 'https://api.test.invalid/v1',
    apiKey: `api-fallback-test-${++keySequence}`,
    model: 'test-model',
  };
}

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => { map.set(key, value); },
    removeItem: (key) => { map.delete(key); },
  };
}

function sessionFor(apiConfig: ReturnType<typeof config>, fetchImpl: typeof fetch): GameSession {
  return new GameSession({
    storage: memoryStorage(),
    saveKey: 'save',
    initialWorldId: 'cultivation',
    resolveScenario: () => cultivationScenario,
    createDriver: (mode) => mode === 'api'
      ? new ApiDriver({ ...apiConfig, fetchImpl, fallbackToLocal: true })
      : new LocalDriver(),
  });
}

function contentResponse(content: unknown): Response {
  const text = typeof content === 'string' ? content : JSON.stringify(content);
  return new Response(JSON.stringify({
    choices: [{ message: { content: text } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

function httpFailure(status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ error: { message: `模拟 HTTP ${status}` } }), {
    status,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

function requestKind(init?: RequestInit): RequestKind {
  let system = '';
  try {
    const body = JSON.parse(String(init?.body ?? '{}')) as { messages?: Array<{ content?: string }> };
    system = body.messages?.[0]?.content ?? '';
  } catch {
    return 'other';
  }
  if (system.includes('自由行动解析器')) return 'intent';
  if (system.includes('根据已经裁定好的规则结果')) return 'narration';
  if (system.includes('直接叙述一段经历和结果')) return 'auto';
  if (system.includes('给出三个有不同后果的行动')) return 'turn';
  return 'other';
}

test('[api-fallback] structured HTTP errors retain kind, status and Retry-After', async () => {
  resetApiHealth();
  const base = config();
  const state = createGame(cultivationScenario, 'api', 7);
  try {
    const unauthorized = new ApiDriver({
      ...base, fallbackToLocal: false,
      fetchImpl: async () => httpFailure(401),
    });
    await assert.rejects(
      unauthorized.presentTurn(state, cultivationScenario),
      (error: unknown) => {
        assert.ok(error instanceof ApiRequestError);
        assert.equal(error.kind, 'http');
        assert.equal(error.status, 401);
        assert.match(error.message, /HTTP 401/);
        return true;
      },
    );

    const rateLimited = new ApiDriver({
      ...config(), fallbackToLocal: false,
      fetchImpl: async () => httpFailure(429, { 'Retry-After': '2' }),
    });
    await assert.rejects(
      rateLimited.presentTurn(state, cultivationScenario),
      (error: unknown) => {
        assert.ok(error instanceof ApiRequestError);
        assert.equal(error.kind, 'http');
        assert.equal(error.status, 429);
        assert.equal(error.retryAfterMs, 2000);
        return true;
      },
    );
  } finally {
    resetApiHealth();
  }
});

test('[api-fallback] network and timeout failures are structured and retryable', async () => {
  resetApiHealth();
  const state = createGame(cultivationScenario, 'api', 7);
  try {
    const network = new ApiDriver({
      ...config(), fallbackToLocal: false,
      fetchImpl: async () => { throw new Error('socket closed'); },
    });
    await assert.rejects(
      network.presentTurn(state, cultivationScenario),
      (error: unknown) => {
        assert.ok(error instanceof ApiRequestError);
        assert.equal(error.kind, 'network');
        assert.equal(error.message, 'socket closed');
        return true;
      },
    );

    const timeoutError = Object.assign(new Error('request timed out'), { name: 'TimeoutError' });
    const timeout = new ApiDriver({
      ...config(), fallbackToLocal: false,
      fetchImpl: async () => { throw timeoutError; },
    });
    await assert.rejects(
      timeout.presentTurn(state, cultivationScenario),
      (error: unknown) => {
        assert.ok(error instanceof ApiRequestError);
        assert.equal(error.kind, 'timeout');
        return true;
      },
    );
  } finally {
    resetApiHealth();
  }
});

test('[T8] intent failure falls back to local parsing and records the local source', async () => {
  resetApiHealth();
  const fetchImpl: typeof fetch = async (_input, init) => {
    const kind = requestKind(init);
    if (kind === 'intent') return contentResponse('这不是 JSON');
    if (kind === 'narration') return contentResponse(NARRATION);
    return contentResponse(TURN);
  };
  const session = sessionFor(config(), fetchImpl);
  try {
    assert.equal((await session.start('api')).ok, true);
    const before = session.getState()!;
    const result = await session.submitAction('我盘膝打坐修炼');
    assert.equal(result.ok, true);
    const after = session.getState()!;
    assert.equal(after.turn, before.turn + 1);
    const actionEntry = after.timeline.filter((entry) => entry.action).at(-1);
    assert.ok(actionEntry?.action);
    assert.equal(actionEntry.action.intent.actionType, 'cultivate');
    assert.equal(actionEntry.action.source, 'local');
    assert.doesNotMatch(actionEntry.narration, /AI 服务暂不可用/);
    assert.match(session.getSnapshot().warning, /AI 服务暂不可用/);
    assert.match(session.getSnapshot().warning, /返回格式无效/);
  } finally {
    session.dispose();
    resetApiHealth();
  }
});

test('[T8] a 401-paused session records a locally parsed action source', async () => {
  resetApiHealth();
  let fetchCalls = 0;
  const fetchImpl: typeof fetch = async () => {
    fetchCalls++;
    return httpFailure(401);
  };
  const session = sessionFor(config(), fetchImpl);
  try {
    assert.equal((await session.start('api')).ok, true);
    assert.equal((await session.submitAction('盘膝吐纳')).ok, true);
    const actionEntry = session.getState()!.timeline.filter((entry) => entry.action).at(-1);
    assert.ok(actionEntry?.action);
    assert.equal(actionEntry.action.intent.actionType, 'cultivate');
    assert.equal(actionEntry.action.source, 'local');
    assert.equal(fetchCalls, 1, 'the circuit must not fetch again before an explicit recovery');
    assert.doesNotMatch(actionEntry.narration, /AI 服务暂不可用/);
    assert.match(session.getSnapshot().warning, /401/);
  } finally {
    session.dispose();
    resetApiHealth();
  }
});

test('[T8] interpretAction 401 falls back locally and opens the circuit for narration', async () => {
  resetApiHealth();
  let fetchCalls = 0;
  const fetchImpl: typeof fetch = async (_input, init) => {
    fetchCalls++;
    const kind = requestKind(init);
    if (kind === 'intent') return httpFailure(401);
    return contentResponse(NARRATION);
  };
  const driver = new ApiDriver({ ...config(), fetchImpl });
  const state = createGame(cultivationScenario, 'api', 29);
  try {
    const intent = await driver.interpretAction(state, cultivationScenario, '探索后山');
    assert.equal(fetchCalls, 1);
    assert.equal(intent.actionType, 'explore');
    assert.match(driver.getLastNotice(), /401/);

    const { resolution } = adjudicateAction(state, cultivationScenario, intent);
    const narration = await driver.narrateAction(state, cultivationScenario, intent, resolution);
    assert.deepEqual(narration, localActionNarration(intent, resolution));
    assert.equal(fetchCalls, 1);
  } finally {
    resetApiHealth();
  }
});

test('[T9] narration failure falls back to localActionNarration without changing the resolution', async () => {
  resetApiHealth();
  const fetchImpl: typeof fetch = async (_input, init) => {
    const kind = requestKind(init);
    if (kind === 'intent') return contentResponse({ actionType: 'cultivate', approach: '盘膝吐纳' });
    if (kind === 'narration') throw new Error('测试叙述网络失败');
    return contentResponse(TURN);
  };
  const driver = new ApiDriver({ ...config(), fetchImpl });
  const state = createGame(cultivationScenario, 'api', 11);
  try {
    const intent = await driver.interpretAction(state, cultivationScenario, '盘膝吐纳');
    const { resolution } = adjudicateAction(state, cultivationScenario, intent);
    const before = structuredClone(resolution);
    const narration = await driver.narrateAction(state, cultivationScenario, intent, resolution);
    assert.deepEqual(narration, localActionNarration(intent, resolution));
    assert.deepEqual(resolution, before);
    assert.match(driver.getLastNotice(), /网络/);

    const session = sessionFor(config(), fetchImpl);
    try {
      assert.equal((await session.start('api')).ok, true);
      const result = await session.submitAction('盘膝吐纳');
      assert.equal(result.ok, true);
      const entry = session.getState()!.timeline.filter((item) => item.action).at(-1);
      assert.ok(entry?.action);
      assert.equal(entry.action.intent.actionType, 'cultivate');
      assert.equal(entry.action.source, 'api');
      assert.doesNotMatch(entry.narration, /AI 服务暂不可用/);
      assert.match(session.getSnapshot().warning, /AI 服务暂不可用/);
    } finally {
      session.dispose();
    }
  } finally {
    resetApiHealth();
  }
});

test('[T10] a 401 on the opening request appears in the warning and not in the pending narration', async () => {
  resetApiHealth();
  let fetchCalls = 0;
  const fetchImpl: typeof fetch = async () => {
    fetchCalls++;
    return httpFailure(401);
  };
  const session = sessionFor(config(), fetchImpl);
  try {
    const result = await session.start('api');
    assert.equal(result.ok, true);
    assert.equal(fetchCalls, 1);
    const pending = session.getState()?.pending;
    assert.ok(pending);
    assert.equal(pending.source, 'local');
    assert.doesNotMatch(pending.narration, /AI 服务暂不可用|HTTP 401/);
    assert.match(session.getSnapshot().warning, /401/);
    assert.match(session.getSnapshot().warning, /暂停 API 请求/);
  } finally {
    session.dispose();
    resetApiHealth();
  }
});

test('[T10] 401 and 403 pause subsequent auto requests and stay out of the timeline', async () => {
  for (const status of [401, 403]) {
    resetApiHealth();
    let fetchCalls = 0;
    const fetchImpl: typeof fetch = async () => {
      fetchCalls++;
      return httpFailure(status);
    };
    const session = sessionFor(config(), fetchImpl);
    try {
      assert.equal((await session.start('api', true)).ok, true);
      for (let step = 0; step < 5; step++) {
        assert.equal((await session.stepAuto()).ok, true);
      }
      assert.equal(fetchCalls, 1);
      const state = session.getState()!;
      assert.equal(state.timeline.length, 5);
      assert.equal(state.timeline.some((entry) =>
        /AI 服务暂不可用|HTTP 401|HTTP 403/.test(`${entry.title} ${entry.narration} ${entry.outcome ?? ''}`)), false);
      assert.match(session.getSnapshot().warning, /401|403/);
      assert.match(session.getSnapshot().warning, /暂停 API 请求/);
    } finally {
      session.dispose();
      resetApiHealth();
    }
  }
});

test('[T11] 429 Retry-After backs off, skips requests, then half-open recovers', async (t) => {
  resetApiHealth();
  t.mock.timers.enable({ apis: ['Date'] });
  let fetchCalls = 0;
  const fetchImpl: typeof fetch = async () => {
    fetchCalls++;
    if (fetchCalls === 1) return httpFailure(429, { 'Retry-After': '2' });
    return contentResponse(AUTO);
  };
  const session = sessionFor(config(), fetchImpl);
  try {
    assert.equal((await session.start('api', true)).ok, true);
    assert.equal((await session.stepAuto()).ok, true);
    assert.equal(fetchCalls, 1);
    assert.match(session.getSnapshot().warning, /429/);
    assert.match(session.getSnapshot().warning, /退避/);

    assert.equal((await session.stepAuto()).ok, true);
    assert.equal(fetchCalls, 1);

    t.mock.timers.tick(2000);
    assert.equal((await session.stepAuto()).ok, true);
    assert.equal(fetchCalls, 2);
    assert.equal(session.getSnapshot().warning, '');

    assert.equal((await session.stepAuto()).ok, true);
    assert.equal(fetchCalls, 3);
  } finally {
    session.dispose();
    t.mock.timers.reset();
    resetApiHealth();
  }
});

test('[T11] 429 without Retry-After uses 5s, 15s and 60s backoff steps', async (t) => {
  resetApiHealth();
  t.mock.timers.enable({ apis: ['Date'] });
  let fetchCalls = 0;
  const fetchImpl: typeof fetch = async () => {
    fetchCalls++;
    return httpFailure(429);
  };
  const driver = new ApiDriver({ ...config(), fetchImpl });
  const state = createGame(cultivationScenario, 'api', 13);
  try {
    await driver.presentTurn(state, cultivationScenario);
    assert.equal(fetchCalls, 1);
    assert.match(driver.getLastNotice(), /5 秒/);

    await driver.presentTurn(state, cultivationScenario);
    assert.equal(fetchCalls, 1);

    t.mock.timers.tick(5000);
    await driver.presentTurn(state, cultivationScenario);
    assert.equal(fetchCalls, 2);
    assert.match(driver.getLastNotice(), /15 秒/);

    t.mock.timers.tick(15000);
    await driver.presentTurn(state, cultivationScenario);
    assert.equal(fetchCalls, 3);
    assert.match(driver.getLastNotice(), /60 秒/);
  } finally {
    t.mock.timers.reset();
    resetApiHealth();
  }
});

test('[api-fallback] testConnection only clears the current scope and configuration', async () => {
  resetApiHealth();
  const base = config();
  const state = createGame(cultivationScenario, 'api', 17);
  let fetchCalls = 0;
  const fetchImpl: typeof fetch = async () => {
    fetchCalls++;
    return httpFailure(429, { 'Retry-After': '300' });
  };
  try {
    const a = new ApiDriver({ ...base, fetchImpl });
    a.setHealthScope('scope-a');
    const b = new ApiDriver({ ...base, fetchImpl });
    b.setHealthScope('scope-b');
    await a.presentTurn(state, cultivationScenario);
    await b.presentTurn(state, cultivationScenario);
    assert.equal(fetchCalls, 2);

    const tester = new ApiDriver({
      ...base, fallbackToLocal: false,
      fetchImpl: async () => contentResponse('OK'),
    });
    tester.setHealthScope('scope-a');
    assert.equal(await tester.testConnection(), 'OK');
    assert.equal(a.getLastNotice(), '');
    assert.match(b.getLastNotice(), /429/);

    await a.presentTurn(state, cultivationScenario);
    await b.presentTurn(state, cultivationScenario);
    assert.equal(fetchCalls, 3, 'B must remain in its 300-second backoff');
  } finally {
    resetApiHealth();
  }
});

test('[api-fallback] session recovery clears only the current session and its warning', async () => {
  resetApiHealth();
  const base = config();
  let fetchCalls = 0;
  const fetchImpl: typeof fetch = async () => {
    fetchCalls++;
    return httpFailure(401);
  };
  const a = sessionFor(base, fetchImpl);
  const b = sessionFor(base, fetchImpl);
  try {
    assert.equal((await a.start('api', true)).ok, true);
    assert.equal((await b.start('api', true)).ok, true);
    assert.equal((await a.stepAuto()).ok, true);
    assert.equal((await b.stepAuto()).ok, true);
    assert.equal(fetchCalls, 2);
    assert.match(a.getSnapshot().warning, /401/);
    assert.match(b.getSnapshot().warning, /401/);

    a.recoverApiHealth();
    assert.equal(a.getSnapshot().warning, '');

    assert.equal((await a.stepAuto()).ok, true);
    assert.equal(fetchCalls, 3, 'A may retry after explicit recovery');
    assert.equal((await b.stepAuto()).ok, true);
    assert.equal(fetchCalls, 3, 'B must keep its open circuit');
  } finally {
    a.dispose();
    b.dispose();
    resetApiHealth();
  }
});

test('[api-fallback] a session-bound enhancement driver shares the session circuit', async () => {
  resetApiHealth();
  const base = config();
  let fetchCalls = 0;
  const fetchImpl: typeof fetch = async (_input, init) => {
    fetchCalls++;
    if (fetchCalls === 1) return httpFailure(401);
    return contentResponse(AUTO);
  };
  const session = sessionFor(base, fetchImpl);
  try {
    assert.equal((await session.start('api', true)).ok, true);
    const enhancer = session.bindApiDriver(new ApiDriver({
      ...base,
      fetchImpl,
      fallbackToLocal: false,
    }));
    await assert.rejects(enhancer.enhanceNarration({ title: '山道暂歇', narration: '测试' }), /401/);
    assert.equal(fetchCalls, 1);

    assert.equal((await session.stepAuto()).ok, true);
    assert.equal(fetchCalls, 1, 'the H1 401 must pause the session-scoped driver too');
    assert.match(session.getSnapshot().warning, /401/);

    session.recoverApiHealth();
    assert.equal(session.getSnapshot().warning, '');
    assert.equal((await session.stepAuto()).ok, true);
    assert.equal(fetchCalls, 2);
  } finally {
    session.dispose();
    resetApiHealth();
  }
});

test('[api-fallback] a changed API configuration gets a fresh circuit', async () => {
  resetApiHealth();
  const state = createGame(cultivationScenario, 'api', 19);
  let fetchCalls = 0;
  const fetchImpl: typeof fetch = async () => {
    fetchCalls++;
    return httpFailure(401);
  };
  const base = config();
  try {
    const first = new ApiDriver({ ...base, fetchImpl });
    await first.presentTurn(state, cultivationScenario);
    assert.equal(fetchCalls, 1);

    const changed = new ApiDriver({ ...base, apiKey: `${base.apiKey}-changed`, fetchImpl });
    await changed.presentTurn(state, cultivationScenario);
    assert.equal(fetchCalls, 2);
  } finally {
    resetApiHealth();
  }
});

test('[T12] invalid 200 responses fall back locally without writing provider errors into narration', async () => {
  resetApiHealth();
  const state = createGame(cultivationScenario, 'api', 23);
  const invalidContents: unknown[] = ['', '{broken', JSON.stringify({ ...TURN, choices: [TURN.choices[0]] })];
  try {
    for (const content of invalidContents) {
      const driver = new ApiDriver({
        ...config(),
        fetchImpl: async () => contentResponse(content),
      });
      const { presentation } = await driver.presentTurn(state, cultivationScenario);
      assert.equal(presentation.source, 'local');
      assert.doesNotMatch(presentation.narration, /AI 服务暂不可用|HTTP \d{3}/);
      assert.match(driver.getLastNotice(), /AI 服务暂不可用/);
    }
  } finally {
    resetApiHealth();
  }
});

test('意图只带场景和行动，回合上下文有界去重，长记录保留结尾且不拆字符', async () => {
  const state = createGame(cultivationScenario, 'api', 1);
  const lines = ['很早', '甲', '乙', '甲', '长'.repeat(500) + '😀'.repeat(130) + '终'];
  state.log = lines.map(text => ({ ...state.log[0], text }));
  const old = structuredClone(state);
  const seen: string[] = [];
  const driver = new ApiDriver({ ...config(), fallbackToLocal: false, fetchImpl: async (_, init) => {
    const { messages } = JSON.parse(String(init?.body));
    seen.push(messages[1].content);
    return contentResponse(seen.length === 1 ? { actionType: 'rest' } : TURN);
  } });
  await driver.interpretAction(state, cultivationScenario, '坐下歇息');
  await driver.presentTurn(state, cultivationScenario);
  assert.deepEqual(JSON.parse(seen[0]), { world: cultivationScenario.title,
    stage: cultivationScenario.realms[state.characters[state.playerId].realmIndex], action: '坐下歇息' });
  const { recent } = JSON.parse(seen[1]);
  assert.deepEqual(recent.slice(0, -1), ['乙', '甲']);
  assert.ok(recent[2].endsWith('终') && recent[2].length <= 240);
  assert.doesNotMatch(recent[2], /[\uD800-\uDFFF]/u);
  assert.deepEqual(state, old);
});
