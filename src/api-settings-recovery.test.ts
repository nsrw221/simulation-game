import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountApp } from './ui/app.js';
import { loadGameResult } from './core/save.js';

const API_KEY = 'simulation-game:api:v1';
const SAVE_KEY = 'simulation-game:save:v1';

const TURN = {
  title: '山道暂歇',
  narration: '山道旁有块青石，你在此暂歇。',
  choices: [
    { label: '继续前行', outcomeText: '你继续前行。', effect: {} },
    { label: '闭目调息', outcomeText: '你闭目调息。', effect: {} },
  ],
};

const NARRATION = {
  title: '夜坐',
  narration: '你盘膝坐于松下，听着夜风穿过枝叶，气息渐匀。',
};

function setupDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url: 'http://localhost/',
  });
  const win = dom.window;
  const globals: Record<string, unknown> = {
    window: win,
    document: win.document,
    localStorage: win.localStorage,
    FormData: win.FormData,
    Event: win.Event,
    HTMLElement: win.HTMLElement,
    HTMLButtonElement: win.HTMLButtonElement,
    HTMLTextAreaElement: win.HTMLTextAreaElement,
    HTMLInputElement: win.HTMLInputElement,
  };
  for (const [key, value] of Object.entries(globals)) {
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  win.alert = () => undefined;
  return { dom, win, root: win.document.getElementById('app')! };
}

function installDialogSupport(win: ReturnType<typeof setupDom>['win']): void {
  const proto = win.HTMLDialogElement.prototype;
  if (typeof proto.showModal !== 'function') {
    Object.defineProperty(proto, 'showModal', {
      configurable: true,
      value(this: HTMLDialogElement) { this.setAttribute('open', ''); },
    });
  }
  Object.defineProperty(proto, 'close', {
    configurable: true,
    value(this: HTMLDialogElement, value?: string) {
      this.removeAttribute('open');
      this.returnValue = value ?? '';
      this.dispatchEvent(new win.Event('close'));
    },
  });
}

const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate: () => boolean, timeout = 2000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await wait();
  }
  throw new Error('UI condition timed out');
}

function chatResponse(content: string): Response {
  return new Response(JSON.stringify({
    choices: [{ message: { content } }],
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

async function mountApiSettingsHarness() {
  const harness = setupDom();
  const originalFetch = globalThis.fetch;
  installDialogSupport(harness.win);
  harness.win.localStorage.setItem(API_KEY, JSON.stringify({
    baseUrl: 'https://example.invalid/v1',
    apiKey: 'test-key',
    model: 'test-model',
    narrativeMode: 'manual',
  }));

  let failing = true;
  let calls = 0;
  globalThis.fetch = (async (_input, init) => {
    calls++;
    if (failing) {
      return new Response(JSON.stringify({ error: { message: '模拟鉴权失败' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      });
    }
    let system = '';
    try {
      const body = JSON.parse(String(init?.body ?? '{}')) as { messages?: Array<{ content?: string }> };
      system = body.messages?.[0]?.content ?? '';
    } catch {
      // 非 JSON 请求继续走通用成功响应，供设置连通性/事件分支以外的情况兜底。
    }
    if (system.includes('API 连通性测试助手')) return chatResponse('OK');
    if (system.includes('自由行动解析器')) {
      return chatResponse(JSON.stringify({ actionType: 'cultivate', approach: '盘膝吐纳' }));
    }
    if (system.includes('根据已经裁定好的规则结果')) return chatResponse(JSON.stringify(NARRATION));
    return chatResponse(JSON.stringify(TURN));
  }) as typeof fetch;

  try {
    mountApp(harness.root);
    const start = harness.root.querySelector<HTMLButtonElement>('[data-action="start-api"]');
    assert.ok(start);
    start.click();
    await waitFor(() => calls === 1
      && (harness.root.querySelector('.storage-warning')?.textContent ?? '').includes('AI 服务暂不可用'));
    assert.ok(harness.win.localStorage.getItem(SAVE_KEY));
    return {
      ...harness,
      originalFetch,
      getCalls: () => calls,
      setFailing: (value: boolean) => { failing = value; },
    };
  } catch (error) {
    globalThis.fetch = originalFetch;
    harness.dom.window.close();
    throw error;
  }
}

function openSettings(root: HTMLElement, win: ReturnType<typeof setupDom>['win']): HTMLDialogElement {
  root.querySelector<HTMLButtonElement>('[data-action="settings"]')!.click();
  const dialog = win.document.querySelector<HTMLDialogElement>('dialog');
  assert.ok(dialog);
  return dialog!;
}

async function submitActionAndWait(
  harness: Awaited<ReturnType<typeof mountApiSettingsHarness>>,
  text: string,
): Promise<ReturnType<typeof loadGameResult>['value']> {
  const textarea = harness.root.querySelector<HTMLTextAreaElement>('[data-free-action]');
  assert.ok(textarea);
  textarea!.value = text;
  textarea!.dispatchEvent(new harness.win.Event('input', { bubbles: true }));
  const button = harness.root.querySelector<HTMLButtonElement>('[data-action="submit-action"]');
  assert.ok(button);
  assert.equal(button!.disabled, false);
  button!.click();
  await waitFor(() => {
    const saved = loadGameResult(harness.win.localStorage, SAVE_KEY).value;
    return Boolean(saved?.timeline.some((entry) => entry.action))
      && harness.root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')?.disabled === false;
  });
  return loadGameResult(harness.win.localStorage, SAVE_KEY).value;
}

test('API settings save with identical values resets the circuit without replaying the turn', async () => {
  const harness = await mountApiSettingsHarness();
  try {
    const before = harness.win.localStorage.getItem(SAVE_KEY);
    assert.ok(before);
    const dialog = openSettings(harness.root, harness.win);
    dialog.close('save');
    await waitFor(() => harness.root.querySelector('.storage-warning') === null);
    assert.equal(harness.win.localStorage.getItem(SAVE_KEY), before, 'saving settings must not replay the turn');

    harness.setFailing(false);
    await submitActionAndWait(harness, '修炼');
    assert.ok(harness.getCalls() >= 2, 'the next action must be able to call the API again');
    assert.equal(harness.root.querySelector('.storage-warning'), null);
  } finally {
    globalThis.fetch = harness.originalFetch;
    harness.dom.window.close();
  }
});

test('API settings cancel does not reset the circuit or the warning', async () => {
  const harness = await mountApiSettingsHarness();
  try {
    const dialog = openSettings(harness.root, harness.win);
    dialog.querySelector<HTMLButtonElement>('[data-action="cancel-api"]')!.click();
    assert.equal(harness.win.document.querySelector('dialog'), null);
    assert.match(harness.root.querySelector('.storage-warning')?.textContent ?? '', /AI 服务暂不可用/);

    harness.setFailing(false);
    const saved = await submitActionAndWait(harness, '盘膝吐纳');
    assert.equal(harness.getCalls(), 1, 'the open circuit must still prevent API requests');
    const action = saved?.timeline.filter((entry) => entry.action).at(-1)?.action;
    assert.ok(action);
    assert.equal(action.source, 'local');
  } finally {
    globalThis.fetch = harness.originalFetch;
    harness.dom.window.close();
  }
});

test('a successful connection test recovers the current configuration and warning', async () => {
  const harness = await mountApiSettingsHarness();
  try {
    const dialog = openSettings(harness.root, harness.win);
    harness.setFailing(false);
    dialog.querySelector<HTMLButtonElement>('[data-action="test-api"]')!.click();
    await waitFor(() => (dialog.querySelector('[data-api-test-status]')?.textContent ?? '').includes('连接成功'));
    await waitFor(() => harness.root.querySelector('.storage-warning') === null);
    assert.equal(harness.getCalls(), 2);

    dialog.querySelector<HTMLButtonElement>('[data-action="cancel-api"]')!.click();
    await submitActionAndWait(harness, '修炼');
    assert.ok(harness.getCalls() >= 3, 'the recovered configuration must allow the next request');
  } finally {
    globalThis.fetch = harness.originalFetch;
    harness.dom.window.close();
  }
});
