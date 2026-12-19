import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { saveGame } from './core/save.js';
import { mountApp } from './ui/app.js';

test('成长 UI：突破预览只读展开，自由行动「突破」只展示预览，专修按钮走连续专修', async () => {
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
  const waitFor = async (predicate: () => boolean, timeout = 3000) => {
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
    root.querySelector<HTMLButtonElement>('[data-action="start-local"]')!.click();
    await waitFor(() => root.querySelectorAll('[data-choice]').length > 0);
    assert.ok(root.querySelector('[data-growth-bar]'));
    assert.ok(root.querySelector('[data-action="growth-train"]'));
    assert.ok(root.querySelector('[data-action="growth-consolidate"]'));
    assert.ok(root.querySelector('[data-action="growth-preview"]'));
    assert.equal(root.querySelector('[data-action="breakthrough"]'), null);

    root.querySelector<HTMLButtonElement>('[data-action="growth-preview"]')!.click();
    await waitFor(() => root.querySelector('[data-growth-preview]') !== null);
    const previewText = root.querySelector('[data-growth-preview]')?.textContent ?? '';
    assert.match(previewText, /基础把握/);
    assert.match(previewText, /悟性修正/);
    assert.match(previewText, /闭关耗时/);
    assert.match(previewText, /失败追加/);
    assert.match(previewText, /夹取区间/);
    assert.equal(
      root.querySelector<HTMLButtonElement>('[data-action="growth-confirm-breakthrough"]')?.disabled,
      true,
    );
    root.querySelector<HTMLButtonElement>('[data-action="growth-preview-close"]')!.click();
    await waitFor(() => root.querySelector('[data-growth-preview]') === null);

    const beforeRaw = win.localStorage.getItem('simulation-game:save:v1')!;
    const before = JSON.parse(beforeRaw).payload;
    const textarea = root.querySelector<HTMLTextAreaElement>('[data-free-action]')!;
    textarea.value = '突破';
    textarea.dispatchEvent(new win.Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')!.click();
    await waitFor(() => root.querySelector('[data-growth-preview]') !== null);
    assert.equal(win.localStorage.getItem('simulation-game:save:v1'), beforeRaw);
    const previewAfterFreeAction = JSON.parse(win.localStorage.getItem('simulation-game:save:v1')!).payload;
    assert.equal(previewAfterFreeAction.turn, before.turn);
    assert.equal(previewAfterFreeAction.rngState, before.rngState);
    assert.equal(previewAfterFreeAction.timeline.length, before.timeline.length);
    root.querySelector<HTMLButtonElement>('[data-action="growth-preview-close"]')!.click();
    await waitFor(() => root.querySelector('[data-growth-preview]') === null);

    root.querySelector<HTMLButtonElement>('[data-action="growth-train"]')!.click();
    await waitFor(() => {
      const raw = win.localStorage.getItem('simulation-game:save:v1');
      if (!raw) return false;
      const payload = JSON.parse(raw).payload;
      return payload.growth?.prepared === true
        && root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')?.disabled === false;
    });
    const trained = JSON.parse(win.localStorage.getItem('simulation-game:save:v1')!).payload;
    assert.equal(trained.turn, before.turn + 1);
    assert.equal(trained.growth.prepared, true);
    const consolidate = root.querySelector<HTMLButtonElement>('[data-action="growth-consolidate"]')!;
    assert.equal(consolidate.disabled, false);
    assert.equal(consolidate.textContent, '巩固（4 周）');
    assert.match(consolidate.title, /按当前属性，突破把握 .*% → .*%/);
    const saved = win.localStorage.getItem('simulation-game:save:v1');
    root.querySelector<HTMLButtonElement>('[data-action="growth-preview"]')!.click();
    await waitFor(() => root.querySelector('[data-growth-preview]') !== null);
    assert.ok(root.querySelector('[data-growth-preview]')!.textContent!.includes(consolidate.title));
    assert.equal(win.localStorage.getItem('simulation-game:save:v1'), saved);
    assert.ok(trained.timeline.some((entry: { title: string }) => entry.title === '专修'));
    assert.equal(trained.pending !== undefined, true, '手动专修后应重新抽取下一事件');

    // 用同一份已准备待选验证封顶分支，读档后两个入口都应展示实际增益。
    const stats = trained.characters[trained.playerId].stats;
    stats.comprehension = stats.mindset = 100;
    assert.ok(saveGame(win.localStorage, 'simulation-game:save:v1', trained).ok);
    const restored = win.document.createElement('div');
    root.replaceWith(restored);
    mountApp(restored);
    const estimate = '93.0% → 95.0%（+2.0 个百分点）';
    assert.ok(restored.querySelector('.growth-hint')?.textContent?.includes(estimate));
    restored.querySelector<HTMLButtonElement>('[data-action="growth-preview"]')!.click();
    await waitFor(() => restored.querySelector('[data-growth-preview]') !== null);
    assert.ok(restored.querySelector('[data-growth-preview]')!.textContent!.includes(estimate));
    restored.querySelector<HTMLButtonElement>('[data-action="growth-preview-close"]')!.click();
    restored.querySelector<HTMLButtonElement>('[data-action="growth-consolidate"]')!.click();
    const readSaved = () => JSON.parse(win.localStorage.getItem('simulation-game:save:v1')!).payload;
    await waitFor(() => readSaved().growth.consolidated && readSaved().pending !== undefined);
    const completed = readSaved();
    assert.equal(completed.turn, trained.turn + 1);
    assert.equal(completed.timeline.at(-1).title, '巩固');
    assert.match(completed.timeline.at(-1).outcome, /提升 2(?:\.0)? 个百分点/);
    assert.equal(restored.querySelector<HTMLButtonElement>('[data-action="growth-consolidate"]')!.disabled, true);
  } finally {
    dom.window.close();
  }
});
