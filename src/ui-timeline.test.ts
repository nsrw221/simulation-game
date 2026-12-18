import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { loadGameResult, saveGame } from './core/save.js';
import { TIMELINE_BATCH_SIZE, renderTimelineEntry, splitTimelineNews } from './ui/timeline-view.js';
import { mountApp } from './ui/app.js';
import type { KeyValueStorage } from './core/storage.js';
import type { TimelineEntry, WorldState } from './core/types.js';
import { cultivationScenario } from './scenarios/cultivation.js';

function timelineEntries(count: number): TimelineEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    year: 1 + Math.floor(index / 12),
    month: (index % 12) + 1,
    week: 1,
    age: 16 + Math.floor(index / 12),
    title: `历史事件 ${index + 1}`,
    narration: `第 ${index + 1} 段经历。`,
    deltas: [],
  }));
}

function setupDom() {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', {
    url: 'http://localhost/',
  });
  const win = dom.window;
  const storage = win.localStorage as unknown as KeyValueStorage;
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

const wait = (ms = 10) => new Promise((resolve) => setTimeout(resolve, ms));
async function waitFor(predicate: () => boolean, timeout = 2000): Promise<void> {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await wait();
  }
  throw new Error('UI condition timed out');
}

function autoStateWithHistory(count: number): WorldState {
  const base = createGame(cultivationScenario, 'local', 42);
  return {
    ...base,
    autoPlay: true,
    paused: true,
    timeline: timelineEntries(count),
  };
}

test('[CONTRACT] timeline renderer separates existing fields by player/people/world/hidden/attribute data', () => {
  const entry: TimelineEntry = {
    eventId: 'event-test',
    year: 2,
    month: 3,
    week: 2,
    age: 18,
    title: '山门试炼',
    narration: '你在山门前站稳脚跟。',
    outcome: '你通过了试炼。',
    deltas: [{ key: 'spirit', label: '灵力', delta: 3 }],
    news: ['苏晚晴送来一包药草。', '隐藏机缘「剑心」已解锁：获得旧剑诀。'],
    secret: '剑心',
    social: {
      rankIndex: 1, rankName: '小有名气', multiplier: 1.2,
      changes: { stability: 2 }, summary: '你的举动让山门秩序略有提升。',
    },
  };
  assert.deepEqual(splitTimelineNews(entry), {
    people: ['苏晚晴送来一包药草。'],
    hidden: ['隐藏机缘「剑心」已解锁：获得旧剑诀。'],
  });
  const html = renderTimelineEntry(entry, { timeUnit: 'month', isCurrent: true });
  assert.match(html, /tl-item current/);
  assert.match(html, /山门试炼/);
  assert.match(html, /人物动态/);
  assert.match(html, /天下局势/);
  assert.match(html, /隐藏事件/);
  assert.match(html, /属性变化/);
  assert.match(html, /苏晚晴送来一包药草/);
  assert.match(html, /山门秩序/);
  assert.match(html, /灵力 \+3/);
  assert.equal((html.match(/隐藏机缘「剑心」已解锁/g) ?? []).length, 1, 'hidden news should not repeat under people news');
  assert.match(html, /当前/);

  const plain = renderTimelineEntry({
    ...entry, news: undefined, secret: undefined, social: undefined, deltas: [],
  }, { timeUnit: 'month', isCurrent: false });
  assert.doesNotMatch(plain, /人物动态|天下局势|隐藏事件|属性变化/);
  assert.doesNotMatch(plain, /tl-item current/);
});

test('[CONTRACT] manual history timeline renders past real entries beyond the old five-record limit', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    const base = createGame(cultivationScenario, 'local', 42);
    const { presentation, nextRngState } = await new LocalDriver().presentTurn(
      { ...base, timeline: timelineEntries(25) },
      cultivationScenario,
    );
    const state: WorldState = {
      ...base,
      timeline: timelineEntries(25),
      pending: presentation,
      rngState: nextRngState,
    };
    assert.equal(saveGame(storage, 'simulation-game:save:v1', state).ok, true);
    mountApp(root);
    const items = root.querySelectorAll('.timeline-scroll .tl-item');
    assert.equal(items.length, TIMELINE_BATCH_SIZE);
    assert.ok(root.querySelector('.timeline-earlier'));
    assert.match(root.querySelector('.timeline-earlier')?.textContent ?? '', /还有 5 条/);
    assert.equal(root.querySelector('details.history-panel'), null);
    assert.ok(root.querySelector('.status-bar'));
    assert.ok(root.querySelector('.decision-pane details.current-event[open]'));
    assert.ok(root.querySelector('.input-dock [data-free-action]'));
    // 最新记录保持可读，当前事件在时间线末端的决策区而不在开头。
    assert.equal(items[items.length - 1].querySelector('.tl-title')?.textContent, '历史事件 25');
    assert.equal(root.querySelectorAll('.decision-pane [data-choice]').length > 0, true);
  } finally {
    dom.window.close();
  }
});

test('[CONTRACT] auto mode uses the same timeline, batches history and loads older records', () => {
  const { dom, win, root, storage } = setupDom();
  try {
    const state = autoStateWithHistory(45);
    assert.equal(saveGame(storage, 'simulation-game:save:v1', state).ok, true);
    mountApp(root);
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, TIMELINE_BATCH_SIZE);
    const earlier = root.querySelector<HTMLButtonElement>('[data-action="load-earlier"]');
    assert.ok(earlier);
    assert.match(earlier?.textContent ?? '', /还有 25 条/);
    assert.equal(root.querySelector('.timeline-scroll .tl-item.current .tl-title')?.textContent, '历史事件 45');
    assert.ok(root.querySelector('.timeline-scroll .tl-item.current .narrative-enhance-row'));
    assert.ok(root.querySelector('.input-dock.auto-dock'));
    assert.ok(root.querySelector('[data-action="tap-next"]'));
    assert.ok(root.querySelector('[data-action="toggle-auto"]'));

    earlier!.click();
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, 2 * TIMELINE_BATCH_SIZE);
    assert.match(root.querySelector('[data-action="load-earlier"]')?.textContent ?? '', /还有 5 条/);
    root.querySelector<HTMLButtonElement>('[data-action="load-earlier"]')!.click();
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, 45);
    assert.equal(root.querySelector('[data-action="load-earlier"]'), null);
    assert.equal(root.querySelector('.timeline-scroll .tl-item:first-child .tl-title')?.textContent, '历史事件 1');
  } finally {
    dom.window.close();
  }
});

test('[CONTRACT] mobile width keeps history visible by default and current decision expands on demand', async () => {
  const { dom, win, root } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 390, configurable: true });
    mountApp(root);
    root.querySelector<HTMLButtonElement>('[data-action="start-local"]')!.click();
    await waitFor(() => root.querySelectorAll('[data-choice]').length > 0);
    let current = root.querySelector<HTMLDetailsElement>('details.current-event');
    assert.ok(current && current.open, 'empty-history game opens the current event immediately');

    root.querySelector<HTMLButtonElement>('[data-choice]')!.click();
    await waitFor(() => root.querySelectorAll('.timeline-scroll .tl-item').length >= 1
      && Boolean(root.querySelector('[data-action="submit-action"]'))
      && !root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')!.disabled);
    assert.ok(root.querySelectorAll('.timeline-scroll .tl-item').length >= 1, 'history should be expanded and visible');
    current = root.querySelector<HTMLDetailsElement>('details.current-event');
    assert.ok(current && !current.open, 'with history on mobile, current decision starts compact');
    assert.match(current?.querySelector('.decision-summary')?.textContent ?? '', /当前事件/);
    assert.ok(current?.querySelectorAll('[data-choice]').length, 'decision choices remain available inside the compact panel');

    current!.querySelector<HTMLElement>('summary')!.click();
    assert.equal(current!.open, true, 'tapping the compact decision summary expands it');
  } finally {
    dom.window.close();
  }
});

test('[CONTRACT] reviewing history freezes the rendered window and offers return-to-latest', async () => {
  const { dom, win, root, storage } = setupDom();
  const scrollHeight = Object.getOwnPropertyDescriptor(win.Element.prototype, 'scrollHeight')!;
  const clientHeight = Object.getOwnPropertyDescriptor(win.Element.prototype, 'clientHeight')!;
  try {
    Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
    const state = autoStateWithHistory(30);
    assert.equal(saveGame(storage, 'simulation-game:save:v1', state).ok, true);
    mountApp(root);

    const scrollEl = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    scrollEl.scrollTop = 100;
    scrollEl.dispatchEvent(new win.Event('scroll'));
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')?.hidden, false);

    root.querySelector<HTMLButtonElement>('[data-action="tap-next"]')!.click();
    await waitFor(() => {
      const button = root.querySelector<HTMLButtonElement>('[data-action="return-latest"]');
      return Boolean(button && !button.hidden && /\+\d+/.test(button.textContent ?? ''));
    });
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, TIMELINE_BATCH_SIZE, 'review window stays frozen while a new entry arrives');
    assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 100, 'reading position must not jump to latest');
    assert.match(root.querySelector('[data-action="return-latest"]')?.textContent ?? '', /返回最新（\+1）/);
    const savedAfterStep = loadGameResult(storage, 'simulation-game:save:v1').value;
    assert.equal(savedAfterStep?.timeline.length, 31);
    const newestTitle = savedAfterStep!.timeline.at(-1)!.title;

    root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')!.click();
    await waitFor(() => root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')?.hidden === true);
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, TIMELINE_BATCH_SIZE);
    assert.equal(root.querySelector('.timeline-scroll .tl-item.current .tl-title')?.textContent, newestTitle);
    assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 1000);
  } finally {
    Object.defineProperty(win.Element.prototype, 'scrollHeight', scrollHeight);
    Object.defineProperty(win.Element.prototype, 'clientHeight', clientHeight);
    dom.window.close();
  }
});

test('[CONTRACT] reaching the bottom without unread entries resumes following on the next advance', async () => {
  const { dom, win, root, storage } = setupDom();
  const scrollHeight = Object.getOwnPropertyDescriptor(win.Element.prototype, 'scrollHeight')!;
  const clientHeight = Object.getOwnPropertyDescriptor(win.Element.prototype, 'clientHeight')!;
  try {
    Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
    const state = autoStateWithHistory(45);
    assert.equal(saveGame(storage, 'simulation-game:save:v1', state).ok, true);
    mountApp(root);
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, TIMELINE_BATCH_SIZE);

    root.querySelector<HTMLButtonElement>('[data-action="load-earlier"]')!.click();
    root.querySelector<HTMLButtonElement>('[data-action="load-earlier"]')!.click();
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, 45);
    assert.equal(root.querySelector('[data-action="load-earlier"]'), null);

    const scrollEl = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    scrollEl.scrollTop = 600;
    scrollEl.dispatchEvent(new win.Event('scroll'));
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')?.hidden, true);

    root.querySelector<HTMLButtonElement>('[data-action="tap-next"]')!.click();
    await waitFor(() => loadGameResult(storage, 'simulation-game:save:v1').value?.timeline.length === 46);
    const newestTitle = loadGameResult(storage, 'simulation-game:save:v1').value!.timeline.at(-1)!.title;
    await waitFor(() => root.querySelector('.timeline-scroll .tl-item.current .tl-title')?.textContent === newestTitle);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')?.hidden, true);
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, TIMELINE_BATCH_SIZE);
    assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 1000);
  } finally {
    Object.defineProperty(win.Element.prototype, 'scrollHeight', scrollHeight);
    Object.defineProperty(win.Element.prototype, 'clientHeight', clientHeight);
    dom.window.close();
  }
});

test('[REGRESSION] changing speed at the bottom retains all loaded history until a new entry arrives', () => {
  const { dom, win, root, storage } = setupDom();
  try {
    const key = 'simulation-game:save:v1';
    Object.defineProperty(win.Element.prototype, 'scrollHeight', {
      configurable: true, get() { return this.querySelectorAll('.tl-item').length * 100; },
    });
    Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
    assert.ok(saveGame(storage, key, autoStateWithHistory(45)).ok);
    mountApp(root);
    const click = (action: string) => root.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!.click();
    click('load-earlier');
    click('load-earlier');
    const feed = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    assert.equal(feed.querySelectorAll('.tl-item').length, 45);
    feed.scrollTop = feed.scrollHeight - feed.clientHeight;
    feed.dispatchEvent(new win.Event('scroll'));
    click('speed');
    assert.equal(root.querySelector('[data-action="speed"]')?.textContent, '2x');
    assert.equal(loadGameResult(storage, key).value?.timeline.length, 45);
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, 45);
    assert.equal(root.querySelector('[data-action="load-earlier"]'), null);
    assert.equal(root.querySelector<HTMLElement>('[data-action="return-latest"]')?.hidden, true);
  } finally {
    dom.window.close();
  }
});

for (const loadEarlier of [false, true]) {
  test(`[CONTRACT] unread entries keep the review window frozen at the bottom (load earlier: ${loadEarlier})`, async () => {
    const { dom, win, root, storage } = setupDom();
    const scrollHeight = Object.getOwnPropertyDescriptor(win.Element.prototype, 'scrollHeight')!;
    const clientHeight = Object.getOwnPropertyDescriptor(win.Element.prototype, 'clientHeight')!;
    try {
      Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
      Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
      const state = autoStateWithHistory(30);
      assert.equal(saveGame(storage, 'simulation-game:save:v1', state).ok, true);
      mountApp(root);

      const scrollEl = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
      scrollEl.scrollTop = 100;
      scrollEl.dispatchEvent(new win.Event('scroll'));
      root.querySelector<HTMLButtonElement>('[data-action="tap-next"]')!.click();
      await waitFor(() => {
        const button = root.querySelector<HTMLButtonElement>('[data-action="return-latest"]');
        return Boolean(button && !button.hidden && /\+1/.test(button.textContent ?? ''));
      });
      assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, TIMELINE_BATCH_SIZE);

      if (loadEarlier) {
        root.querySelector<HTMLButtonElement>('[data-action="load-earlier"]')!.click();
        assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, 30);
      }
      const frozenScrollEl = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
      frozenScrollEl.scrollTop = 600;
      frozenScrollEl.dispatchEvent(new win.Event('scroll'));
      assert.match(
        root.querySelector('[data-action="return-latest"]')?.textContent ?? '',
        /返回最新（\+1）/,
      );

      root.querySelector<HTMLButtonElement>('[data-action="tap-next"]')!.click();
      await waitFor(() => loadGameResult(storage, 'simulation-game:save:v1').value?.timeline.length === 32);
      await waitFor(() => /返回最新（\+2）/.test(
        root.querySelector('[data-action="return-latest"]')?.textContent ?? '',
      ));
      assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, loadEarlier ? 30 : TIMELINE_BATCH_SIZE);
      assert.equal(root.querySelector('.timeline-scroll .tl-item.current'), null);

      root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')!.click();
      const newestTitle = loadGameResult(storage, 'simulation-game:save:v1').value!.timeline.at(-1)!.title;
      await waitFor(() => root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')?.hidden === true);
      await waitFor(() => root.querySelector('.timeline-scroll .tl-item.current .tl-title')?.textContent === newestTitle);
      assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, TIMELINE_BATCH_SIZE);
      assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 1000);
      assert.ok(root.querySelector('.timeline-scroll .tl-item.current .narrative-enhance-row'));
    } finally {
      Object.defineProperty(win.Element.prototype, 'scrollHeight', scrollHeight);
      Object.defineProperty(win.Element.prototype, 'clientHeight', clientHeight);
      dom.window.close();
    }
  });
}

test('[REGRESSION] mobile choice follows settlement after scrolling up inside an expanded event', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
    const base = { ...createGame(cultivationScenario, 'local', 42), timeline: timelineEntries(25) };
    const { presentation, nextRngState } = await new LocalDriver().presentTurn(base, cultivationScenario);
    const key = 'simulation-game:save:v1';
    assert.ok(saveGame(storage, key, { ...base, pending: presentation, rngState: nextRngState }).ok);
    mountApp(root);
    const current = root.querySelector<HTMLDetailsElement>('details.current-event')!;
    assert.equal(current.open, false);
    const feed = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    const toggled = new Promise<void>(resolve => current.addEventListener('toggle', () => resolve(), { once: true }));
    current.querySelector('summary')!.click();
    await toggled;
    feed.scrollTop = feed.scrollHeight - feed.clientHeight - 96;
    feed.dispatchEvent(new win.Event('scroll'));
    assert.equal(root.querySelector<HTMLElement>('[data-action="return-latest"]')!.hidden, false);
    current.querySelector<HTMLButtonElement>('[data-choice]')!.click();
    await waitFor(() => loadGameResult(storage, key).value?.timeline.length === 26
      && root.querySelector<HTMLButtonElement>('[data-choice]')?.disabled === false);
    const saved = loadGameResult(storage, key).value!;
    assert.ok(saved.pending);
    const titles = root.querySelectorAll('.timeline-scroll .tl-title');
    assert.equal(titles.length, TIMELINE_BATCH_SIZE);
    assert.equal(titles[titles.length - 1].textContent, saved.timeline.at(-1)?.title);
    assert.equal(root.querySelector<HTMLElement>('[data-action="return-latest"]')!.hidden, true);
    assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 1000);
    assert.ok(root.querySelector('.decision-summary')?.textContent?.includes(saved.pending.title));
  } finally {
    dom.window.close();
  }
});

test('[REGRESSION] mobile free action follows settlement after scrolling up', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
    const key = 'simulation-game:save:v1';
    const base = { ...createGame(cultivationScenario, 'local', 42), timeline: timelineEntries(25) };
    const { presentation, nextRngState } = await new LocalDriver().presentTurn(base, cultivationScenario);
    assert.ok(saveGame(storage, key, { ...base, pending: presentation, rngState: nextRngState }).ok);
    mountApp(root);

    const feed = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    feed.scrollTop = 100;
    feed.dispatchEvent(new win.Event('scroll'));
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')!.hidden, false);

    const textarea = root.querySelector<HTMLTextAreaElement>('[data-free-action]')!;
    textarea.value = '寻找山中的线索';
    textarea.dispatchEvent(new win.Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')!.click();
    await waitFor(() => {
      const saved = loadGameResult(storage, key).value;
      return saved?.timeline.length === 26 && Boolean(saved.pending)
        && root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')?.disabled === false
        && root.querySelector('.decision-summary')?.textContent?.includes(saved.pending!.title) === true;
    });

    const saved = loadGameResult(storage, key).value!;
    assert.equal(saved.timeline.length, 26);
    assert.ok(saved.pending);
    const titles = [...root.querySelectorAll('.timeline-scroll .tl-title')].map((el) => el.textContent);
    assert.equal(titles.length, TIMELINE_BATCH_SIZE);
    assert.equal(titles.at(-1), saved.timeline.at(-1)!.title, 'new settlement must be in the visible batch');
    assert.equal(root.querySelector<HTMLElement>('[data-action="return-latest"]')!.hidden, true);
    assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 1000);
    assert.ok(root.querySelector('.decision-summary')?.textContent?.includes(saved.pending!.title));
  } finally {
    dom.window.close();
  }
});

test('[CONTRACT] mobile failed free action keeps the review window and scroll position', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
    const key = 'simulation-game:save:v1';
    const base = { ...createGame(cultivationScenario, 'local', 42), timeline: timelineEntries(25) };
    const { presentation, nextRngState } = await new LocalDriver().presentTurn(base, cultivationScenario);
    assert.ok(saveGame(storage, key, { ...base, pending: presentation, rngState: nextRngState }).ok);
    mountApp(root);
    const feed = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    feed.scrollTop = 100;
    feed.dispatchEvent(new win.Event('scroll'));
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')!.hidden, false);
    const titlesBefore = [...root.querySelectorAll('.timeline-scroll .tl-title')].map((el) => el.textContent);

    const textarea = root.querySelector<HTMLTextAreaElement>('[data-free-action]')!;
    textarea.value = '山'.repeat(301);
    textarea.dispatchEvent(new win.Event('input', { bubbles: true }));
    root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')!.click();
    await wait(30);

    assert.equal(loadGameResult(storage, key).value?.timeline.length, 25, 'failed action must not advance the turn');
    assert.deepEqual(
      [...root.querySelectorAll('.timeline-scroll .tl-title')].map((el) => el.textContent),
      titlesBefore,
    );
    assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 100);
    assert.equal(root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')!.hidden, false);
  } finally {
    dom.window.close();
  }
});

test('[REGRESSION] mobile auto-to-manual switch shows the pending summary after unread entries', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
    const key = 'simulation-game:save:v1';
    assert.ok(saveGame(storage, key, autoStateWithHistory(30)).ok);
    mountApp(root);
    const feed = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    feed.scrollTop = 100;
    feed.dispatchEvent(new win.Event('scroll'));
    root.querySelector<HTMLButtonElement>('[data-action="tap-next"]')!.click();
    await waitFor(() => loadGameResult(storage, key).value?.timeline.length === 31
      && /\+1/.test(root.querySelector('[data-action="return-latest"]')?.textContent ?? ''));
    assert.equal(root.querySelectorAll('.timeline-scroll .tl-item').length, TIMELINE_BATCH_SIZE);
    assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 100);
    assert.equal(root.querySelector<HTMLElement>('[data-action="return-latest"]')!.hidden, false);

    root.querySelector<HTMLButtonElement>('[data-action="toggle-mode"]')!.click();
    await waitFor(() => {
      const saved = loadGameResult(storage, key).value;
      return saved?.autoPlay === false && Boolean(saved.pending)
        && root.querySelector('.decision-summary')?.textContent?.includes(saved.pending!.title) === true
        && root.querySelector<HTMLButtonElement>('[data-action="return-latest"]')?.hidden === true;
    });

    const saved = loadGameResult(storage, key).value!;
    assert.equal(saved.autoPlay, false);
    assert.ok(saved.pending);
    const titles = [...root.querySelectorAll('.timeline-scroll .tl-title')].map((el) => el.textContent);
    assert.equal(titles.length, TIMELINE_BATCH_SIZE);
    assert.equal(titles.at(-1), saved.timeline.at(-1)!.title);
    assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 1000);
    assert.equal(root.querySelector<HTMLElement>('[data-action="return-latest"]')!.hidden, true);
    assert.ok(root.querySelector('.input-dock.manual-dock'));
    assert.ok(root.querySelector('.decision-summary')?.textContent?.includes(saved.pending!.title));
  } finally {
    dom.window.close();
  }
});

test('[CONTRACT] desktop keeps the reading window for free action and auto-to-manual switch', async () => {
  {
    const { dom, win, root, storage } = setupDom();
    try {
      Object.defineProperty(win, 'innerWidth', { value: 1024, configurable: true });
      Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
      Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
      const key = 'simulation-game:save:v1';
      const base = { ...createGame(cultivationScenario, 'local', 42), timeline: timelineEntries(25) };
      const { presentation, nextRngState } = await new LocalDriver().presentTurn(base, cultivationScenario);
      assert.ok(saveGame(storage, key, { ...base, pending: presentation, rngState: nextRngState }).ok);
      mountApp(root);
      const feed = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
      feed.scrollTop = 100;
      feed.dispatchEvent(new win.Event('scroll'));

      const textarea = root.querySelector<HTMLTextAreaElement>('[data-free-action]')!;
      textarea.value = '寻找山中的线索';
      textarea.dispatchEvent(new win.Event('input', { bubbles: true }));
      root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')!.click();
      await waitFor(() => {
        const saved = loadGameResult(storage, key).value;
        return saved?.timeline.length === 26 && Boolean(saved.pending)
          && root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')?.disabled === false
          && root.querySelector('.decision-summary')?.textContent?.includes(saved.pending!.title) === true;
      });

      const saved = loadGameResult(storage, key).value!;
      const titles = [...root.querySelectorAll('.timeline-scroll .tl-title')].map((el) => el.textContent);
      assert.equal(titles.length, TIMELINE_BATCH_SIZE);
      assert.equal(titles.at(-1), saved.timeline[24]!.title, 'desktop history window must stay on the old batch');
      assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 100);
      assert.equal(root.querySelector<HTMLElement>('[data-action="return-latest"]')!.hidden, false);
      assert.match(root.querySelector('[data-action="return-latest"]')?.textContent ?? '', /\+1/);
    } finally {
      dom.window.close();
    }
  }
  {
    const { dom, win, root, storage } = setupDom();
    try {
      Object.defineProperty(win, 'innerWidth', { value: 1024, configurable: true });
      Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
      Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
      const key = 'simulation-game:save:v1';
      assert.ok(saveGame(storage, key, autoStateWithHistory(30)).ok);
      mountApp(root);
      const feed = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
      feed.scrollTop = 100;
      feed.dispatchEvent(new win.Event('scroll'));
      root.querySelector<HTMLButtonElement>('[data-action="tap-next"]')!.click();
      await waitFor(() => loadGameResult(storage, key).value?.timeline.length === 31
        && /\+1/.test(root.querySelector('[data-action="return-latest"]')?.textContent ?? ''));

      root.querySelector<HTMLButtonElement>('[data-action="toggle-mode"]')!.click();
      await waitFor(() => {
        const saved = loadGameResult(storage, key).value;
        return saved?.autoPlay === false && Boolean(saved.pending)
          && root.querySelector('.decision-summary')?.textContent?.includes(saved.pending!.title) === true;
      });
      const saved = loadGameResult(storage, key).value!;
      const titles = [...root.querySelectorAll('.timeline-scroll .tl-title')].map((el) => el.textContent);
      assert.equal(titles.length, TIMELINE_BATCH_SIZE);
      assert.equal(titles.at(-1), saved.timeline[29]!.title, 'desktop history window must stay frozen');
      assert.equal(root.querySelector<HTMLElement>('[data-timeline-scroll]')!.scrollTop, 100);
      assert.equal(root.querySelector<HTMLElement>('[data-action="return-latest"]')!.hidden, false);
      assert.match(root.querySelector('[data-action="return-latest"]')?.textContent ?? '', /\+1/);
    } finally {
      dom.window.close();
    }
  }
});
