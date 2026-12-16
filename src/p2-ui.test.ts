import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountApp } from './ui/app.js';
import { mountWorldManager } from './ui/world-editor.js';
import { loadCustomWorldList } from './core/world-store.js';
import { urbanWorld } from './scenarios/urban.js';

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
  win.confirm = () => true;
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

test('world library lists builtins, previews import, validates bad cards and supports copy edit', async () => {
  const { dom, win, root } = setupDom();
  try {
    mountWorldManager(root, 'cultivation', () => undefined);
    assert.match(root.textContent ?? '', /缥缈仙途/);
    assert.match(root.textContent ?? '', /都市浮沉/);
    assert.match(root.textContent ?? '', /边陲佣兵/);
    assert.ok(root.querySelector('[data-select="urban-life"]'));
    assert.ok(root.querySelector('[data-select="fantasy-adventure"]'));
    assert.ok(root.querySelector('[data-copy-builtin="urban-life"]'));

    const validImport = {
      ...structuredClone(urbanWorld),
      id: 'ui-import-world',
      name: 'UI 导入世界',
      contentVersion: 1,
    };
    win.prompt = () => JSON.stringify(validImport);
    root.querySelector<HTMLButtonElement>('[data-action="import"]')!.click();
    assert.match(root.textContent ?? '', /导入预览/);
    assert.match(root.textContent ?? '', /UI 导入世界/);
    assert.match(root.textContent ?? '', /协议 v2/);
    assert.equal(loadCustomWorldList(win.localStorage).worlds.length, 0);
    root.querySelector<HTMLButtonElement>('[data-action="import-confirm"]')!.click();
    assert.equal(loadCustomWorldList(win.localStorage).worlds.length, 1);
    assert.match(root.textContent ?? '', /已导入/);
    assert.ok(root.querySelector('[data-copy="ui-import-world"]'));
    assert.ok(root.querySelector('[data-export="ui-import-world"]'));

    root.querySelector<HTMLButtonElement>('[data-copy="ui-import-world"]')!.click();
    assert.match(root.textContent ?? '', /编辑世界观/);
    assert.match(root.textContent ?? '', /（副本）/);
    const worldsAfterCopy = loadCustomWorldList(win.localStorage).worlds;
    assert.equal(worldsAfterCopy.length, 2);
    const copied = worldsAfterCopy.find((world) => world.name.includes('（副本）'));
    assert.ok(copied);
    const nameInput = root.querySelector<HTMLInputElement>('[data-field="name"]')!;
    nameInput.value = 'UI 副本已编辑';
    root.querySelector<HTMLButtonElement>('[data-action="save"]')!.click();
    const worldsAfterEdit = loadCustomWorldList(win.localStorage).worlds;
    assert.equal(worldsAfterEdit.length, 2);
    const editedCopy = worldsAfterEdit.find((world) => world.id === copied.id);
    assert.equal(editedCopy?.name, 'UI 副本已编辑');
    assert.equal(editedCopy?.contentVersion, 2);

    // Invalid JSON and invalid fields must not pollute the registry.
    win.prompt = () => '{broken';
    root.querySelector<HTMLButtonElement>('[data-action="import"]')!.click();
    assert.match(root.textContent ?? '', /导入失败/);
    assert.equal(loadCustomWorldList(win.localStorage).worlds.length, 2);

    win.prompt = () => JSON.stringify({ ...structuredClone(validImport), id: 'bad-ui-world', attributes: [] });
    root.querySelector<HTMLButtonElement>('[data-action="import"]')!.click();
    assert.match(root.textContent ?? '', /导入失败|attributes/);
    assert.equal(loadCustomWorldList(win.localStorage).worlds.length, 2);
  } finally {
    dom.window.close();
  }
});

test('corrupted custom-world storage shows an isolated notice and reset without hiding builtins', () => {
  const { dom, win, root } = setupDom();
  try {
    win.localStorage.setItem('simulation-game:worlds:v1', '{broken');
    mountWorldManager(root, 'cultivation', () => undefined);
    assert.match(root.textContent ?? '', /损坏/);
    assert.ok(root.querySelector('[data-action="reset-storage"]'));
    assert.match(root.textContent ?? '', /都市浮沉/);
    root.querySelector<HTMLButtonElement>('[data-action="reset-storage"]')!.click();
    assert.match(root.textContent ?? '', /已清空损坏/);
    assert.equal(root.querySelector('[data-action="reset-storage"]'), null);
    assert.match(root.textContent ?? '', /缥缈仙途/);
    assert.match(root.textContent ?? '', /边陲佣兵/);
  } finally {
    dom.window.close();
  }
});

for (const specification of [
  { id: 'urban-life', title: '都市浮沉', labels: ['精力', '人脉', '专业能力', '心态'] },
  { id: 'fantasy-adventure', title: '边陲佣兵', labels: ['生命', '战技', '洞察', '意志'] },
]) {
  test(`UI selects ${specification.title} and starts with its own attributes and no breakthrough`, async () => {
    const { dom, root } = setupDom();
    try {
      mountApp(root);
      root.querySelector<HTMLButtonElement>('[data-action="worlds"]')!.click();
      root.querySelector<HTMLButtonElement>(`[data-select="${specification.id}"]`)!.click();
      root.querySelector<HTMLButtonElement>('[data-action="back"]')!.click();
      assert.match(root.textContent ?? '', new RegExp(specification.title));
      root.querySelector<HTMLButtonElement>('[data-action="start-local"]')!.click();
      await waitFor(() => root.querySelectorAll('[data-choice]').length > 0);
      const stats = root.querySelector('.compact-stats')?.textContent ?? '';
      for (const label of specification.labels) assert.match(stats, new RegExp(label));
      assert.doesNotMatch(stats, /气血|灵力|悟性|心性/);
      assert.equal(root.querySelector('[data-action="breakthrough"]'), null);
    } finally {
      dom.window.close();
    }
  });
}
