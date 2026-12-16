import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountApp } from './ui/app.js';

test('UI starts a local game, selects a choice and submits a free action', async () => {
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
  const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
  const waitFor = async (predicate: () => boolean, timeout = 2000) => {
    const deadline = Date.now() + timeout;
    while (Date.now() < deadline) {
      if (predicate()) return;
      await wait();
    }
    throw new Error('UI condition timed out');
  };

  try {
    const root = win.document.getElementById('app')!;
    mountApp(root);
    const unitButtons = root.querySelectorAll('[data-action="set-time-unit"]');
    assert.equal(unitButtons.length, 4);
    root.querySelector<HTMLButtonElement>('[data-action="set-time-unit"][data-unit="week"]')!.click();
    assert.equal(win.localStorage.getItem('simulation-game:time-unit'), 'week');
    root.querySelector<HTMLButtonElement>('[data-action="set-time-unit"][data-unit="month"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-action="start-local"]')!.click();
    await waitFor(() => root.querySelectorAll('[data-choice]').length > 0);
    assert.ok(root.querySelectorAll('[data-choice]').length >= 2);

    root.querySelector<HTMLButtonElement>('[data-choice]')!.click();
    await waitFor(() => {
      const button = root.querySelector<HTMLButtonElement>('[data-action="submit-action"]');
      const input = root.querySelector<HTMLTextAreaElement>('[data-free-action]');
      return Boolean(button && !button.disabled && input && !input.disabled);
    });
    assert.ok(root.querySelector('.echo-panel'), 'previous choice outcome should remain visible');
    const status = root.querySelector('.compact-status');
    const history = root.querySelector<HTMLDetailsElement>('details.history-panel');
    const npc = root.querySelector<HTMLDetailsElement>('details.npc-panel');
    const more = root.querySelector<HTMLDetailsElement>('details.more-menu');
    assert.ok(status);
    assert.ok(history && !history.open, 'history should be collapsed by default');
    assert.ok(npc && !npc.open, 'npc panel should be collapsed by default');
    assert.ok(more && !more.open, 'more actions should be collapsed by default');
    assert.ok(more.querySelector('[data-action="restart"]'));
    assert.ok(more.querySelector('[data-action="inventory"]'));
    const order = [...root.querySelectorAll('.compact-status, .narration, .choices, .history-panel, .npc-panel, .action-row')]
      .map((el) => el.className);
    assert.match(order[0], /compact-status/);
    assert.ok(order.indexOf('choices') < order.findIndex((c) => c.includes('history-panel')));
    assert.ok(order.findIndex((c) => c.includes('history-panel')) < order.findIndex((c) => c.includes('npc-panel')));

    const textarea = root.querySelector<HTMLTextAreaElement>('[data-free-action]')!;
    textarea.value = '寻找山中的线索';
    textarea.dispatchEvent(new win.Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')!.click();

    await waitFor(() => {
      const raw = win.localStorage.getItem('simulation-game:save:v1');
      if (!raw) return false;
      try {
        const payload = JSON.parse(raw).payload;
        return Boolean(payload.timeline?.some((entry: { action?: unknown }) => entry.action));
      } catch {
        return false;
      }
    });
    const saved = JSON.parse(win.localStorage.getItem('simulation-game:save:v1')!).payload;
    const last = saved.timeline[saved.timeline.length - 1];
    assert.equal(last.action.text, '寻找山中的线索');
    assert.match(last.outcome, /判定/);
    assert.match(saved.log[saved.log.length - 1].text, /自由行动/);
    assert.equal(root.querySelector('.storage-warning'), null);
  } finally {
    dom.window.close();
  }
});
