import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountApp } from './ui/app.js';
import { mountMetaPanel } from './ui/meta-panel.js';
import { applyAutoTurn, createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { loadGameResult, saveGame } from './core/save.js';
import {
  emptyMeta,
  generatePendingReward,
  loadMeta,
  loadMetaResult,
  saveMeta,
} from './core/meta.js';
import { makeTalentInstance } from './core/talents.js';
import type { KeyValueStorage } from './core/storage.js';
import type { WorldState } from './core/types.js';
import { cultivationScenario } from './scenarios/cultivation.js';

function setupDom(storageOverride?: KeyValueStorage) {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url: 'http://localhost/',
  });
  const win = dom.window;
  const storage = storageOverride ?? (win.localStorage as unknown as KeyValueStorage);
  const globals: Record<string, unknown> = {
    window: win,
    document: win.document,
    localStorage: storage,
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
  return { dom, win, root: win.document.getElementById('app')!, storage };
}

function memoryStorage(): KeyValueStorage {
  const map = new Map<string, string>();
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function endedState(seed = 42): WorldState {
  const state = createGame(cultivationScenario, 'local', seed);
  return {
    ...state,
    status: 'ended',
    ending: '测试结局：你在山门前坐化。',
    endingRank: { rank: 'B', score: 50, title: '测试称号', reason: '测试评定' },
  };
}

async function localPendingState(seed = 42): Promise<WorldState> {
  const base = createGame(cultivationScenario, 'local', seed);
  const { presentation, nextRngState } = await new LocalDriver().presentTurn(base, cultivationScenario);
  return { ...base, pending: presentation, rngState: nextRngState };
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

function saveNarrativeMode(win: ReturnType<typeof setupDom>['win'], root: HTMLElement, mode: 'off' | 'manual' | 'auto'): void {
  installDialogSupport(win);
  const settings = root.querySelector<HTMLButtonElement>('[data-action="settings"]');
  assert.ok(settings);
  settings!.click();
  const dialog = win.document.querySelector<HTMLDialogElement>('dialog');
  assert.ok(dialog);
  const select = dialog!.querySelector<HTMLSelectElement>('select[name="narrativeMode"]');
  assert.ok(select);
  select!.value = mode;
  dialog!.close('save');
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

test('UI shows corrupted-save warning, blocks starting and supports reset', () => {
  const { dom, win, root } = setupDom();
  try {
    win.localStorage.setItem('simulation-game:save:v1', '{broken');
    mountApp(root);
    const warning = root.querySelector('.storage-warning');
    assert.ok(warning);
    assert.match(warning?.textContent ?? '', /损坏/);
    assert.ok(root.querySelector('[data-action="reset-corrupted-save"]'));
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="start-local"]')?.disabled, true);

    root.querySelector<HTMLButtonElement>('[data-action="reset-corrupted-save"]')!.click();
    assert.equal(root.querySelector('.storage-warning'), null);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="start-local"]')?.disabled, false);
    assert.equal(win.localStorage.getItem('simulation-game:save:v1'), null);
  } finally {
    dom.window.close();
  }
});

test('UI shows a no-backup warning for a corrupted world snapshot and keeps the primary save untouched', () => {
  const { dom, win, root } = setupDom();
  try {
    const state = createGame(cultivationScenario, 'local', 42);
    assert.equal(saveGame(win.localStorage, 'simulation-game:save:v1', state).ok, true);
    const raw = win.localStorage.getItem('simulation-game:save:v1');
    assert.ok(raw);
    const envelope = JSON.parse(raw) as { payload: { worldSnapshot: { schemaVersion: number } } };
    envelope.payload.worldSnapshot.schemaVersion = 999;
    const corruptedRaw = JSON.stringify(envelope);
    win.localStorage.setItem('simulation-game:save:v1', corruptedRaw);
    assert.equal(win.localStorage.getItem('simulation-game:save:v1:backup'), null);

    mountApp(root);
    const warning = root.querySelector('.storage-warning');
    assert.ok(warning);
    assert.match(warning?.textContent ?? '', /损坏/);
    assert.match(warning?.textContent ?? '', /没有可用备份/);
    assert.ok(root.querySelector('[data-action="reset-corrupted-save"]'));
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="start-local"]')?.disabled, true);
    assert.equal(win.localStorage.getItem('simulation-game:save:v1'), corruptedRaw);

    root.querySelector<HTMLButtonElement>('[data-action="reset-corrupted-save"]')!.click();
    assert.equal(root.querySelector('.storage-warning'), null);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="start-local"]')?.disabled, false);
    assert.equal(win.localStorage.getItem('simulation-game:save:v1'), null);
  } finally {
    dom.window.close();
  }
});

test('UI reports a valid backup recovery without offering corrupted-save reset', () => {
  const { dom, win, root } = setupDom();
  try {
    const stateA = endedState(42);
    const stateB = endedState(43);
    assert.equal(saveGame(win.localStorage, 'simulation-game:save:v1', stateA).ok, true);
    assert.equal(saveGame(win.localStorage, 'simulation-game:save:v1', stateB).ok, true);
    assert.ok(win.localStorage.getItem('simulation-game:save:v1:backup'));

    const raw = win.localStorage.getItem('simulation-game:save:v1');
    assert.ok(raw);
    const envelope = JSON.parse(raw) as { payload: { worldSnapshot: { schemaVersion: number } } };
    envelope.payload.worldSnapshot.schemaVersion = 999;
    const corruptedRaw = JSON.stringify(envelope);
    win.localStorage.setItem('simulation-game:save:v1', corruptedRaw);

    mountApp(root);
    const warning = root.querySelector('.storage-warning');
    assert.ok(warning);
    assert.match(warning?.textContent ?? '', /备份/);
    assert.equal(root.querySelector('[data-action="reset-corrupted-save"]'), null);
    assert.equal(win.localStorage.getItem('simulation-game:save:v1'), corruptedRaw);
  } finally {
    dom.window.close();
  }
});

test('UI reports a game save failure instead of silently continuing', async () => {
  const fake = memoryStorage();
  const failing: KeyValueStorage = {
    getItem: (key) => fake.getItem(key),
    setItem: () => { throw new Error('quota exceeded'); },
    removeItem: (key) => fake.removeItem(key),
  };
  const { dom, root } = setupDom(failing);
  try {
    mountApp(root);
    root.querySelector<HTMLButtonElement>('[data-action="start-local"]')!.click();
    await waitFor(() => Boolean(root.querySelector('.storage-warning')));
    assert.match(root.querySelector('.storage-warning')?.textContent ?? '', /写入失败|quota/);
  } finally {
    dom.window.close();
  }
});

test('UI shows corrupted-meta warning and supports resetting the meta archive', () => {
  const { dom, win, root } = setupDom();
  try {
    win.localStorage.setItem('simulation-game:meta:v1', '{broken');
    mountApp(root);
    assert.match(root.querySelector('.storage-warning')?.textContent ?? '', /损坏/);
    assert.ok(root.querySelector('[data-action="reset-corrupted-meta"]'));
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="start-local"]')?.disabled, true);

    root.querySelector<HTMLButtonElement>('[data-action="reset-corrupted-meta"]')!.click();
    assert.equal(root.querySelector('.storage-warning'), null);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="start-local"]')?.disabled, false);
    assert.equal(win.localStorage.getItem('simulation-game:meta:v1'), null);
  } finally {
    dom.window.close();
  }
});

test('starting a new run does not clear an unclaimed old reward', async () => {
  const { dom, win, root } = setupDom();
  try {
    const oldReward = generatePendingReward('C', 'cultivation', 'old-run', () => 0.1);
    assert.equal(saveMeta(win.localStorage, { ...emptyMeta(), pendingRewards: [oldReward] }).ok, true);
    mountApp(root);
    root.querySelector<HTMLButtonElement>('[data-action="start-local"]')!.click();
    await waitFor(() => root.querySelectorAll('[data-choice]').length > 0);
    const meta = loadMeta(win.localStorage);
    assert.deepEqual(meta.pendingRewards, [oldReward]);
  } finally {
    dom.window.close();
  }
});

test('meta panel reports save failure and does not apply the change', () => {
  const { dom, root } = setupDom();
  try {
    let calls = 0;
    let exited = false;
    const meta = { ...emptyMeta(), talents: [makeTalentInstance('sword-bone', 1, 't1')] };
    mountMetaPanel(root, 'cultivation', () => { exited = true; }, {
      initialMeta: meta,
      commitMeta: () => {
        calls++;
        return { ok: false, error: '局外成长写入失败' };
      },
    });
    root.querySelector<HTMLButtonElement>('[data-loadout-talent="t1"]')!.click();
    assert.equal(calls, 1);
    assert.equal(exited, false);
    assert.match(root.querySelector('.notice')?.textContent ?? '', /写入失败/);
    assert.match(root.querySelector('[data-loadout-talent="t1"]')?.textContent ?? '', /携带（下一局）/);
  } finally {
    dom.window.close();
  }
});

test('synthesis UI shows cost, failure outcome and requires confirmation', () => {
  const { dom, win, root } = setupDom();
  try {
    let commitCalls = 0;
    let confirmMessage = '';
    win.confirm = (message?: string) => {
      confirmMessage = String(message ?? '');
      return false;
    };
    const meta = {
      ...emptyMeta(),
      talents: [
        makeTalentInstance('sword-bone', 1, 't1'),
        makeTalentInstance('sword-azure', 1, 't2'),
      ],
    };
    mountMetaPanel(root, 'cultivation', () => undefined, {
      initialMeta: meta,
      commitMeta: () => {
        commitCalls++;
        return { ok: true };
      },
    });
    root.querySelector<HTMLButtonElement>('[data-synth-pick="t1"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-synth-pick="t2"]')!.click();
    assert.match(root.textContent ?? '', /75%/);
    assert.match(root.textContent ?? '', /获得 40 星尘/);
    root.querySelector<HTMLButtonElement>('[data-action="synthesize"]')!.click();
    assert.match(confirmMessage, /75%/);
    assert.match(confirmMessage, /两颗天赋全部消失/);
    assert.match(confirmMessage, /40 星尘/);
    assert.equal(commitCalls, 0);
    assert.equal(root.querySelectorAll('.talent-card').length, 2);
  } finally {
    dom.window.close();
  }
});

test('ended run reward is persisted once and survives a remount without rerolling', () => {
  const { dom, win, root } = setupDom();
  try {
    const ended = endedState(42);
    assert.equal(saveGame(win.localStorage, 'simulation-game:save:v1', ended).ok, true);
    mountApp(root);
    const first = loadMetaResult(win.localStorage);
    assert.equal(first.status, 'ok');
    const firstPending = first.value?.pendingRewards?.[0];
    assert.ok(firstPending);
    assert.equal(firstPending?.runId, ended.runId);
    assert.equal(firstPending?.status, 'ready');

    const secondRoot = win.document.createElement('div');
    win.document.body.appendChild(secondRoot);
    mountApp(secondRoot);
    const second = loadMetaResult(win.localStorage);
    assert.deepEqual(second.value?.pendingRewards, first.value?.pendingRewards);
    assert.equal(second.value?.pendingRewards?.length, 1);
    assert.equal(second.value?.pendingRewards?.[0]?.status, 'ready');
  } finally {
    dom.window.close();
  }
});

test('duplicate claim clicks do not grant the same run reward twice', () => {
  const { dom, win, root } = setupDom();
  try {
    const ended = endedState(43);
    const reward = generatePendingReward('C', 'cultivation', ended.runId!, () => 0.1);
    assert.equal(saveMeta(win.localStorage, { ...emptyMeta(), pendingRewards: [reward] }).ok, true);
    assert.equal(saveGame(win.localStorage, 'simulation-game:save:v1', ended).ok, true);
    mountApp(root);

    const checkbox = root.querySelector<HTMLInputElement>('[data-reward-id]');
    assert.ok(checkbox);
    checkbox!.click();
    const claimButton = root.querySelector<HTMLButtonElement>('[data-action="claim-reward"]')!;
    assert.equal(claimButton.disabled, false);
    claimButton.click();

    const claimed = loadMeta(win.localStorage);
    assert.equal(claimed.talents.length, reward.pickCount);
    assert.equal(claimed.claimedRunIds?.includes(ended.runId!), true);
    assert.equal(claimed.pendingRewards?.length, 0);

    claimButton.click();
    const after = loadMeta(win.localStorage);
    assert.equal(after.talents.length, reward.pickCount);
    assert.equal(after.claimedRunIds?.filter((id) => id === ended.runId).length, 1);
  } finally {
    dom.window.close();
  }
});

async function mountLocalNarrationTest(
  seed = 42,
  narrativeMode = 'manual',
  prepare?: (state: WorldState) => void,
) {
  const harness = setupDom();
  const originalFetch = globalThis.fetch;
  const state = await localPendingState(seed);
  prepare?.(state);
  harness.win.localStorage.setItem('simulation-game:api:v1', JSON.stringify({
    baseUrl: 'https://example.invalid/v1', apiKey: 'test-key', model: 'test-model', narrativeMode,
  }));
  assert.equal(saveGame(harness.win.localStorage, 'simulation-game:save:v1', state).ok, true);
  const requestBodies: string[] = [];
  const resolvers: Array<(value: Response) => void> = [];
  globalThis.fetch = (async (_input, init) => {
    requestBodies.push(String(init?.body ?? ''));
    return await new Promise<Response>((resolve) => { resolvers.push(resolve); });
  }) as typeof fetch;
  mountApp(harness.root);
  return {
    ...harness, state, originalFetch,
    getRequestBody: () => requestBodies[0] ?? '',
    getResolveFetch: () => resolvers[0],
    getRequestCount: () => requestBodies.length,
    getResolverAt: (index: number) => resolvers[index],
    response: (narration: string) => new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ narration }) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }),
  };
}

test('local event stays interactive and AI narration enhancement only changes presentation', async () => {
  const h = await mountLocalNarrationTest();
  try {
    const button = h.root.querySelector<HTMLButtonElement>('[data-action="enhance-narrative"]');
    assert.ok(button);
    assert.equal(h.root.querySelector('.narration p')?.textContent, h.state.pending?.narration);
    button!.click();
    await waitFor(() => h.getResolveFetch() !== undefined);
    const body = JSON.parse(h.getRequestBody()) as { messages: Array<{ content: string }> };
    assert.match(body.messages[0].content, /只能使用输入提供的世界/);
    const user = JSON.parse(body.messages[1].content) as {
      world: string; time: string; player: { name: string; stage: string };
    };
    assert.ok(user.world.includes(cultivationScenario.description));
    assert.equal(user.player.name, h.state.characters[h.state.playerId].name);
    assert.ok(user.time);
    assert.equal('eventPool' in user, false);
    assert.equal('hiddenBranches' in user, false);
    assert.equal(h.root.querySelector<HTMLButtonElement>('[data-choice]')?.disabled, false);

    h.getResolveFetch()!(h.response('AI 增强后的叙事'));
    await waitFor(() => h.root.querySelector('.narration p')?.textContent === 'AI 增强后的叙事');
    assert.match(h.root.querySelector('[data-narrative-notice]')?.textContent ?? '', /规则结果未变/);
    assert.equal(h.root.querySelectorAll('[data-choice]').length, h.state.pending!.choices.length);
    h.root.querySelector<HTMLButtonElement>('[data-action="toggle-narrative-view"]')!.click();
    assert.equal(h.root.querySelector('.narration p')?.textContent, h.state.pending!.narration);
    h.root.querySelector<HTMLButtonElement>('[data-action="toggle-narrative-view"]')!.click();
    assert.equal(h.root.querySelector('.narration p')?.textContent, 'AI 增强后的叙事');
    const saved = loadGameResult(h.win.localStorage, 'simulation-game:save:v1').value;
    assert.equal(saved?.pending?.narration, h.state.pending!.narration);
    assert.equal(saved?.turn, h.state.turn);
    assert.equal(saved?.rngState, h.state.rngState);
  } finally {
    globalThis.fetch = h.originalFetch;
    h.dom.window.close();
  }
});

test('an old AI narration response is discarded after the player advances', async () => {
  const h = await mountLocalNarrationTest();
  try {
    h.root.querySelector<HTMLButtonElement>('[data-action="enhance-narrative"]')!.click();
    await waitFor(() => h.getResolveFetch() !== undefined);
    const choiceId = h.state.pending!.choices[0].id;
    h.root.querySelector<HTMLButtonElement>(`[data-choice="${choiceId}"]`)!.click();
    await waitFor(() => (loadGameResult(h.win.localStorage, 'simulation-game:save:v1').value?.turn ?? h.state.turn) > h.state.turn);
    h.getResolveFetch()!(h.response('来自上一回合的迟到增强'));
    await wait(30);
    assert.doesNotMatch(h.root.textContent ?? '', /来自上一回合的迟到增强/);
  } finally {
    globalThis.fetch = h.originalFetch;
    h.dom.window.close();
  }
});

test('AI narration failure keeps local text and shows an inline notice', async () => {
  const h = await mountLocalNarrationTest();
  try {
    globalThis.fetch = (async () => { throw new Error('测试网络失败'); }) as typeof fetch;
    h.root.querySelector<HTMLButtonElement>('[data-action="enhance-narrative"]')!.click();
    await waitFor(() => h.root.querySelector('[data-narrative-notice]') !== null);
    assert.match(h.root.querySelector('[data-narrative-notice]')?.textContent ?? '', /保留本地原文.*测试网络失败/);
    assert.equal(h.root.querySelector('.narration p')?.textContent, h.state.pending?.narration);
    assert.equal(h.root.querySelector('[data-choice]')?.hasAttribute('disabled'), false);
    assert.equal(h.win.document.querySelector('dialog'), null);
  } finally {
    globalThis.fetch = h.originalFetch;
    h.dom.window.close();
  }
});

test('local spectator view exposes AI enhancement without blocking its controls', async () => {
  const { dom, win, root } = setupDom();
  const originalFetch = globalThis.fetch;
  try {
    const base = createGame(cultivationScenario, 'local', 42);
    base.autoPlay = true;
    const driver = new LocalDriver();
    const { result, nextRngState } = await driver.presentAutoTurn(base, cultivationScenario);
    const state = { ...applyAutoTurn(base, result, nextRngState, cultivationScenario), autoPlay: true, paused: true };
    win.localStorage.setItem('simulation-game:api:v1', JSON.stringify({
      baseUrl: 'https://example.invalid/v1', apiKey: 'test-key', model: 'test-model',
    }));
    assert.equal(saveGame(win.localStorage, 'simulation-game:save:v1', state).ok, true);
    let resolveFetch: ((value: Response) => void) | undefined;
    globalThis.fetch = (async () => await new Promise<Response>((resolve) => { resolveFetch = resolve; })) as typeof fetch;
    mountApp(root);
    const button = root.querySelector<HTMLButtonElement>('[data-action="enhance-narrative"]');
    assert.ok(button);
    assert.match(button?.textContent ?? '', /最近一回合/);
    button!.click();
    await waitFor(() => resolveFetch !== undefined);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="toggle-auto"]')?.disabled, false);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="tap-next"]')?.disabled, false);
    resolveFetch!(new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ narration: 'AI 观海增强正文' }) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await waitFor(() => root.querySelector('.tl-item.current p')?.textContent === 'AI 观海增强正文');
    const saved = loadGameResult(win.localStorage, 'simulation-game:save:v1').value;
    assert.equal(saved?.timeline.at(-1)?.narration, state.timeline.at(-1)?.narration);
    assert.equal(saved?.pending, undefined);
  } finally {
    globalThis.fetch = originalFetch;
    dom.window.close();
  }
});

test('narrative enhancement off mode never requests AI or shows enhancement controls', async () => {
  const h = await mountLocalNarrationTest(42, 'off');
  try {
    await wait(30);
    assert.equal(h.getRequestCount(), 0);
    assert.equal(h.root.querySelector('[data-action="enhance-narrative"]'), null);
    assert.equal(h.root.querySelector('.narration p')?.textContent, h.state.pending?.narration);
  } finally {
    globalThis.fetch = h.originalFetch;
    h.dom.window.close();
  }
});

test('auto mode requests enhancement once per event despite re-render and settings save', async () => {
  const h = await mountLocalNarrationTest(42, 'auto');
  try {
    await waitFor(() => h.getRequestCount() === 1);
    assert.match(h.root.querySelector('[data-action="enhance-narrative"]')?.textContent ?? '', /AI 增强中/);
    saveNarrativeMode(h.win, h.root, 'auto');
    await wait(20);
    assert.equal(h.getRequestCount(), 1);
    h.getResolverAt(0)!(h.response('自动增强正文'));
    await waitFor(() => h.root.querySelector('.narration p')?.textContent === '自动增强正文');
    await wait(30);
    assert.equal(h.getRequestCount(), 1);
    assert.match(h.root.querySelector('.narrative-enhance-row')?.textContent ?? '', /本地叙事增强：自动/);
  } finally {
    globalThis.fetch = h.originalFetch;
    h.dom.window.close();
  }
});

test('switching from default manual to auto starts enhancement for the current local event', async () => {
  const h = await mountLocalNarrationTest(42, 'manual');
  try {
    await wait(20);
    assert.equal(h.getRequestCount(), 0);
    saveNarrativeMode(h.win, h.root, 'auto');
    await waitFor(() => h.getRequestCount() === 1);
    assert.match(h.root.querySelector('[data-action="enhance-narrative"]')?.textContent ?? '', /AI 增强中/);
  } finally {
    globalThis.fetch = h.originalFetch;
    h.dom.window.close();
  }
});

test('auto mode drops the previous event enhancement after rapid advance', async () => {
  const h = await mountLocalNarrationTest(42, 'auto');
  try {
    await waitFor(() => h.getRequestCount() === 1);
    const choiceId = h.state.pending!.choices[0].id;
    h.root.querySelector<HTMLButtonElement>(`[data-choice="${choiceId}"]`)!.click();
    await waitFor(() => h.getRequestCount() >= 2);
    h.getResolverAt(0)!(h.response('上一事件迟到的自动增强'));
    await wait(20);
    assert.doesNotMatch(h.root.textContent ?? '', /上一事件迟到的自动增强/);
    h.getResolverAt(1)!(h.response('新事件的自动增强'));
    await waitFor(() => h.root.querySelector('.narration p')?.textContent === '新事件的自动增强');
  } finally {
    globalThis.fetch = h.originalFetch;
    h.dom.window.close();
  }
});

test('switching narrative mode off cancels a pending auto request and restores local text', async () => {
  const h = await mountLocalNarrationTest(42, 'auto');
  try {
    await waitFor(() => h.getRequestCount() === 1);
    saveNarrativeMode(h.win, h.root, 'off');
    assert.equal(h.root.querySelector('[data-action="enhance-narrative"]'), null);
    assert.equal(h.root.querySelector('.narration p')?.textContent, h.state.pending?.narration);
    h.getResolverAt(0)!(h.response('关闭模式后不应出现的文本'));
    await wait(20);
    assert.doesNotMatch(h.root.textContent ?? '', /关闭模式后不应出现的文本/);
    assert.equal(h.root.querySelector('[data-action="enhance-narrative"]'), null);
  } finally {
    globalThis.fetch = h.originalFetch;
    h.dom.window.close();
  }
});

test('auto mode does not enhance spectator turns automatically but allows a paused manual request', async () => {
  const { dom, win, root } = setupDom();
  const originalFetch = globalThis.fetch;
  try {
    const base = createGame(cultivationScenario, 'local', 42);
    base.autoPlay = true;
    const driver = new LocalDriver();
    const { result, nextRngState } = await driver.presentAutoTurn(base, cultivationScenario);
    const state = { ...applyAutoTurn(base, result, nextRngState, cultivationScenario), autoPlay: true, paused: true };
    win.localStorage.setItem('simulation-game:api:v1', JSON.stringify({
      baseUrl: 'https://example.invalid/v1', apiKey: 'test-key', model: 'test-model', narrativeMode: 'auto',
    }));
    assert.equal(saveGame(win.localStorage, 'simulation-game:save:v1', state).ok, true);
    let calls = 0;
    const resolvers: Array<(value: Response) => void> = [];
    globalThis.fetch = (async () => {
      calls++;
      return await new Promise<Response>((resolve) => { resolvers.push(resolve); });
    }) as typeof fetch;
    mountApp(root);
    await wait(30);
    assert.equal(calls, 0);
    const button = root.querySelector<HTMLButtonElement>('[data-action="enhance-narrative"]');
    assert.ok(button);
    assert.match(button?.textContent ?? '', /最近一回合/);
    button!.click();
    await waitFor(() => calls === 1);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="tap-next"]')?.disabled, false);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="toggle-auto"]')?.disabled, false);
    resolvers[0](new Response(JSON.stringify({
      choices: [{ message: { content: JSON.stringify({ narration: '暂停看海手动增强正文' }) } }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    await waitFor(() => root.querySelector('.tl-item.current p')?.textContent === '暂停看海手动增强正文');
  } finally {
    globalThis.fetch = originalFetch;
    dom.window.close();
  }
});

test('narration enhancement context includes public world, player, related character and past history only', async () => {
  let expectedNpcName = '';
  const h = await mountLocalNarrationTest(42, 'manual', (state) => {
    const npc = Object.values(state.characters).find((character) => character.id !== state.playerId);
    assert.ok(npc);
    expectedNpcName = npc.name;
    state.pending!.narration = `你与${npc.name}在城中相遇。`;
    state.timeline.push({
      year: state.year, month: state.month, age: state.characters[state.playerId].age,
      title: '旧事', narration: '旧事正文', outcome: '旧事后果', deltas: [],
    });
  });
  try {
    h.root.querySelector<HTMLButtonElement>('[data-action="enhance-narrative"]')!.click();
    await waitFor(() => h.getResolveFetch() !== undefined);
    const body = JSON.parse(h.getRequestBody()) as { messages: Array<{ content: string }> };
    const user = JSON.parse(body.messages[1].content) as {
      relatedCharacters?: Array<{ name: string }>; history?: string[];
    };
    assert.equal(user.relatedCharacters?.[0]?.name, expectedNpcName);
    assert.match(user.history?.[0] ?? '', /旧事：旧事后果/);
    assert.equal('hiddenBranches' in user, false);
    assert.equal('eventPool' in user, false);
  } finally {
    globalThis.fetch = h.originalFetch;
    h.dom.window.close();
  }
});
