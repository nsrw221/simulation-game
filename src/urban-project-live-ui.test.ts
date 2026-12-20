import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountApp } from './ui/app.js';
import { loadGameResult } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import { URBAN_PROJECT_LIVE_FLAG } from './scenarios/urban-project-live.js';

const SAVE_KEY = 'simulation-game:save:v1';

function setupDom(worldId: string) {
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
  win.localStorage.setItem('simulation-game:active-world', worldId);
  return { dom, win, root: win.document.getElementById('app')! };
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

function readSaved(win: { localStorage: Storage }) {
  return loadGameResult(win.localStorage as unknown as KeyValueStorage, SAVE_KEY);
}

test('都市项目开关默认关闭；仅勾选后新开局才写入代码侧新局标记', async () => {
  const offDom = setupDom('urban-life');
  try {
    mountApp(offDom.root);
    const offCheckbox = offDom.root.querySelector<HTMLInputElement>('[data-action="toggle-urban-project-live"]');
    assert.ok(offCheckbox);
    assert.equal(offCheckbox.checked, false);
    offDom.root.querySelector<HTMLButtonElement>('[data-action="start-local"]')!.click();
    await waitFor(() => readSaved(offDom.win).status === 'ok');
    const offState = readSaved(offDom.win).value;
    assert.ok(offState);
    assert.equal(offState.flags.includes(URBAN_PROJECT_LIVE_FLAG), false);
  } finally {
    offDom.dom.window.close();
  }

  const onDom = setupDom('urban-life');
  try {
    mountApp(onDom.root);
    const onCheckbox = onDom.root.querySelector<HTMLInputElement>('[data-action="toggle-urban-project-live"]');
    assert.ok(onCheckbox);
    onCheckbox.checked = true;
    onCheckbox.dispatchEvent(new onDom.win.Event('change', { bubbles: true }));
    onDom.root.querySelector<HTMLButtonElement>('[data-action="start-local"]')!.click();
    await waitFor(() => readSaved(onDom.win).value?.flags.includes(URBAN_PROJECT_LIVE_FLAG) === true);
    const onState = readSaved(onDom.win).value;
    assert.ok(onState);
    assert.equal(onState.flags.includes(URBAN_PROJECT_LIVE_FLAG), true);
  } finally {
    onDom.dom.window.close();
  }
});
