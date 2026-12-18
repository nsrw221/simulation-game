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
    win.document.documentElement.scrollTop = 180;
    root.querySelector<HTMLButtonElement>('[data-action="start-local"]')!.click();
    await waitFor(() => root.querySelectorAll('[data-choice]').length > 0);
    assert.ok(root.querySelectorAll('[data-choice]').length >= 2);
    assert.equal(win.document.documentElement.scrollTop, 0, 'starting a game resets inherited page scroll');

    root.querySelector<HTMLButtonElement>('[data-choice]')!.click();
    await waitFor(() => {
      const button = root.querySelector<HTMLButtonElement>('[data-action="submit-action"]');
      const input = root.querySelector<HTMLTextAreaElement>('[data-free-action]');
      return Boolean(button && !button.disabled && input && !input.disabled);
    });
    assert.ok(root.querySelector('.status-bar'), 'compact status bar should be visible');
    assert.ok(root.querySelector('.timeline-pane'), 'history timeline should be visible');
    assert.ok(root.querySelector('.decision-pane'), 'decision area should be visible');
    assert.ok(root.querySelector('.input-dock'), 'free action should sit in the bottom input dock');
    assert.equal(win.document.body.classList.contains('game-active'), true, 'game view should lock page scrolling');
    const historyItems = root.querySelectorAll('.timeline-scroll .tl-item');
    assert.ok(historyItems.length >= 1, 'previous choice should remain readable in the expanded timeline');
    assert.ok(root.querySelector('.timeline-scroll .tl-outcome, .timeline-scroll .tl-narration')?.textContent);
    assert.equal(root.querySelector('details.history-panel'), null, 'history must no longer be a collapsed details panel');
    const current = root.querySelector<HTMLDetailsElement>('.decision-pane details.current-event');
    assert.ok(current && current.open, 'current event should be the expanded decision at the end of the timeline');
    assert.ok(current?.querySelector('.choices [data-choice]'));
    const statusDetails = root.querySelector<HTMLDetailsElement>('.status-bar details.status-details');
    const npc = root.querySelector<HTMLDetailsElement>('details.npc-panel');
    const more = root.querySelector<HTMLDetailsElement>('details.more-menu');
    assert.ok(statusDetails && !statusDetails.open, 'detailed status should be collapsed by default');
    assert.ok(npc && !npc.open, 'npc panel should be collapsed by default');
    assert.ok(more && !more.open, 'more actions should be collapsed by default');
    assert.ok(more.querySelector('[data-action="restart"]'));
    assert.ok(more.querySelector('[data-action="inventory"]'));
    const order = [...root.querySelectorAll('.status-bar, .timeline-pane, .decision-pane, .input-dock')]
      .map((el) => el.className);
    assert.match(order[0], /status-bar/);
    assert.match(order[1], /timeline-pane/);
    assert.match(order[2], /decision-pane/);
    assert.match(order[3], /input-dock/);
    assert.ok(root.querySelector('.input-dock [data-free-action]'), 'free action textarea must be in bottom input area');
    assert.ok(root.querySelector('.input-dock [data-action="submit-action"]'), 'free action submit must be in bottom input area');

    const historyCountBeforeAction = historyItems.length;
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
    assert.ok(root.querySelectorAll('.timeline-scroll .tl-item').length > historyCountBeforeAction);
    assert.equal(root.querySelector('.storage-warning'), null);
  } finally {
    dom.window.close();
  }
});

test('UI shows Alpha playtest, local-storage and API key ownership notices', () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url: 'http://localhost/',
  });
  const win = dom.window;
  for (const key of ['window', 'document', 'localStorage', 'FormData', 'Event', 'HTMLElement', 'HTMLButtonElement', 'HTMLInputElement'] as const) {
    Object.defineProperty(globalThis, key, { value: win[key], configurable: true, writable: true });
  }
  Object.defineProperty(win.HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) { this.setAttribute('open', ''); },
  });
  try {
    const root = win.document.getElementById('app')!;
    mountApp(root);
    assert.match(root.querySelector('.alpha-notice')?.textContent ?? '', /Alpha 技术试玩版/);
    assert.match(root.querySelector('.alpha-notice')?.textContent ?? '', /本地模式无需 API Key/);
    assert.match(root.querySelector('.alpha-notice')?.textContent ?? '', /不同设备或不同域名之间不会自动同步/);

    root.querySelector<HTMLButtonElement>('[data-action="settings"]')!.click();
    const dialogText = win.document.querySelector('dialog')?.textContent ?? '';
    assert.match(dialogText, /由你自行提供/);
    assert.match(dialogText, /无后端/);
    assert.match(dialogText, /不同设备或不同域名之间不自动同步/);
  } finally {
    dom.window.close();
  }
});
