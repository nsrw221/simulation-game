import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';
import { applyFreeActionResult, createGame } from './core/engine.js';
import { adjudicateAction, localActionNarration, parseLocalAction } from './core/free-action.js';
import { LocalDriver } from './core/local-driver.js';
import { decodeWorldState, saveGame } from './core/save.js';
import type { KeyValueStorage } from './core/storage.js';
import type { TimelineEntry, WorldState } from './core/types.js';
import { renderActionDetails, renderTimelineEntry } from './ui/timeline-view.js';
import { mountApp } from './ui/app.js';
import { cultivationScenario } from './scenarios/cultivation.js';

function playAction(text: string, seed = 42, mutate?: (state: WorldState) => void): TimelineEntry {
  const state = createGame(cultivationScenario, 'local', seed);
  mutate?.(state);
  const intent = parseLocalAction(text);
  const { resolution, nextRngState } = adjudicateAction(state, cultivationScenario, intent);
  const narration = localActionNarration(intent, resolution);
  const next = applyFreeActionResult(state, {
    title: narration.title,
    narration: narration.narration,
    outcome: resolution.summary,
    effect: resolution.effect,
    action: { text: intent.text, intent, check: resolution.check, source: 'local' },
  }, nextRngState, cultivationScenario);
  return next.timeline.at(-1)!;
}

function findOutcomeEntry(outcome: 'success' | 'partial' | 'failure'): TimelineEntry {
  for (let seed = 1; seed <= 40; seed++) {
    const entry = playAction('打坐修炼', seed);
    if (entry.action?.check.outcome === outcome) return entry;
  }
  throw new Error(`no seed produced ${outcome}`);
}

function mountDetails(html: string): { dom: JSDOM; details: HTMLDetailsElement } {
  const dom = new JSDOM(`<!doctype html><html><body>${html}</body></html>`);
  const details = dom.window.document.querySelector<HTMLDetailsElement>('details.tl-action-details')!;
  return { dom, details };
}

test('[CONTRACT] free action timeline shows collapsed judgment details matching the engine roll', () => {
  const entry = playAction('寻找山中的线索', 42);
  assert.equal(entry.action?.check.outcome, 'partial');
  const html = renderTimelineEntry(entry, { timeUnit: 'month', isCurrent: false });
  const { dom, details } = mountDetails(html);
  try {
    assert.ok(details, 'free action entry should render judgment details');
    assert.equal(details.open, false, 'judgment details start collapsed');
    assert.equal(details.querySelector('summary')?.textContent?.trim(), '判定详情');
    const text = details.textContent ?? '';
    assert.match(text, /原始输入\s*寻找山中的线索/);
    assert.match(text, /探索 · 目标：山中的线索 · 本地规则/);
    assert.equal(details.querySelector('.tl-action-badge')?.textContent, '勉强成功');
    assert.match(text, /判定属性：悟性/);
    assert.match(text, /成功率：55%/);
    assert.match(text, /掷骰：0\.60/);
    assert.match(text, /判定原因\s*悟性 50/);
    assert.match(entry.outcome ?? '', /成功率 55%，掷出 0\.60，勉强成功/);
  } finally {
    dom.window.close();
  }
});

test('[CONTRACT] success and failure outcomes use distinct non-misleading Chinese labels', () => {
  const success = findOutcomeEntry('success');
  const failure = findOutcomeEntry('failure');
  const successView = mountDetails(renderTimelineEntry(success, { timeUnit: 'month', isCurrent: false }));
  const failureView = mountDetails(renderTimelineEntry(failure, { timeUnit: 'month', isCurrent: false }));
  try {
    assert.equal(successView.details.querySelector('.tl-action-badge')?.textContent, '成功');
    assert.ok(successView.details.querySelector('.tl-action-badge.is-success'));
    assert.equal(failureView.details.querySelector('.tl-action-badge')?.textContent, '失败');
    assert.ok(failureView.details.querySelector('.tl-action-badge.is-failure'));
    for (const view of [successView, failureView]) {
      const check = view.details.textContent ?? '';
      const chance = Math.round((view === successView ? success : failure).action!.check.chance * 100);
      assert.ok(check.includes(`成功率：${chance}%`));
      assert.doesNotMatch(check, /未掷骰/);
    }
  } finally {
    successView.dom.window.close();
    failureView.dom.window.close();
  }
});

test('[CONTRACT] world-constraint block and dead target show no-roll instead of a fake 1.00 roll', () => {
  const blocked = playAction('御剑飞行前往京城', 42);
  assert.equal(blocked.action?.check.chance, 0);
  assert.equal(blocked.action?.check.roll, 1);
  const blockedView = mountDetails(renderTimelineEntry(blocked, { timeUnit: 'month', isCurrent: false }));
  try {
    const text = blockedView.details.textContent ?? '';
    assert.equal(blockedView.details.querySelector('.tl-action-badge')?.textContent, '受阻（未掷骰）');
    assert.match(text, /成功率：未掷骰/);
    assert.match(text, /掷骰：未掷骰/);
    assert.match(text, /凡人不可御空：灵气未足便强御虚空/);
    assert.doesNotMatch(text, /1\.00|成功率：0%|>失败</);
    assert.ok(blocked.deltas.some((delta) => delta.key === 'health' && delta.delta < 0));
  } finally {
    blockedView.dom.window.close();
  }

  const deadTarget = playAction('拜访苏晚晴', 42, (state) => {
    state.characters.npc_su!.stats.health = 0;
  });
  const deadView = mountDetails(renderTimelineEntry(deadTarget, { timeUnit: 'month', isCurrent: false }));
  try {
    const text = deadView.details.textContent ?? '';
    assert.equal(deadView.details.querySelector('.tl-action-badge')?.textContent, '受阻（未掷骰）');
    assert.match(text, /判定原因\s*苏晚晴已经不在人世。/);
    assert.match(text, /交际 · 目标：苏晚晴 · 本地规则/);
    assert.doesNotMatch(text, /1\.00|>失败</);
    assert.equal(deadTarget.deltas.length, 0);
  } finally {
    deadView.dom.window.close();
  }
});

test('[CONTRACT] entries without action or with incomplete legacy action stay safe', () => {
  const plain = playAction('寻找山中的线索', 42);
  delete plain.action;
  const plainHtml = renderTimelineEntry(plain, { timeUnit: 'month', isCurrent: false });
  assert.doesNotMatch(plainHtml, /tl-action-details|判定详情/);

  for (const invalid of [undefined, null, 'legacy-string', 42, []]) {
    assert.equal(renderActionDetails(invalid), '');
  }

  const emptyView = mountDetails(renderActionDetails({}));
  try {
    assert.equal(emptyView.details.open, false);
    assert.match(emptyView.details.textContent ?? '', /未记录原始输入/);
    assert.match(emptyView.details.textContent ?? '', /判定记录不完整/);
  } finally {
    emptyView.dom.window.close();
  }

  const partialLegacy = mountDetails(renderActionDetails({
    text: '旧存档里的尝试',
    intent: { actionType: 'unknown-kind' },
    check: { stat: 'spirit', chance: Number.NaN, roll: 5, outcome: 'mystery', reasons: 'broken' },
    source: 'unknown',
  }));
  try {
    const text = partialLegacy.details.textContent ?? '';
    assert.match(text, /原始输入\s*旧存档里的尝试/);
    assert.match(text, /成功率：未记录/);
    assert.match(text, /掷骰：未记录/);
    assert.match(text, /未记录判定原因/);
    assert.doesNotMatch(text, /NaN|500%|undefined|\[object Object\]|mystery/);
  } finally {
    partialLegacy.dom.window.close();
  }

  const raw = JSON.parse(JSON.stringify(createGame(cultivationScenario, 'local', 7))) as Record<string, unknown>;
  raw.timeline = [{
    year: 1, age: 16, title: '自由行动 · 尝试', narration: '你试了试。', deltas: [],
    action: { text: '旧档行动', intent: { actionType: 'invalid' }, check: { stat: 'bad', chance: 0.5, roll: 0.2, outcome: 'bad' } },
  }];
  const decoded = decodeWorldState(raw);
  assert.ok(decoded);
  const decodedHtml = renderTimelineEntry(decoded.timeline[0]!, { timeUnit: 'month', isCurrent: false });
  assert.match(decodedHtml, /旧档行动/);
  assert.match(decodedHtml, /未记录判定原因/);
  assert.doesNotMatch(decodedHtml, /NaN|undefined/);
});

test('[CONTRACT] custom attribute labels, HTML escaping and long-text wrapping are preserved', () => {
  const longToken = 'x'.repeat(300);
  const html = renderActionDetails({
    text: `<img src=x onerror=alert(1)>${longToken}`,
    intent: { actionType: 'explore', target: '<script>alert(2)</script>' },
    check: { stat: 'comprehension', chance: 0.62, roll: 0.4, outcome: 'success', reasons: ['神识 62', '<b>注入</b>', longToken] },
    source: 'api',
  });
  assert.doesNotMatch(html, /<img|<script>|<b>注入<\/b>/);
  assert.match(html, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(html, /&lt;script&gt;alert\(2\)&lt;\/script&gt;/);
  assert.match(html, /&lt;b&gt;注入&lt;\/b&gt;/);
  assert.match(html, /判定属性：神识/);
  assert.match(html, /神识 62/);
  const view = mountDetails(html);
  try {
    assert.ok(view.details.textContent?.includes(longToken), '300-char unbroken token renders in full for CSS wrapping');
    assert.equal(view.details.querySelector('.tl-action-input')?.textContent?.length, 300, 'raw input is capped at the 300-char save limit');
  } finally {
    view.dom.window.close();
  }

  const css = readFileSync(new URL('../src/ui/style.css', import.meta.url), 'utf8');
  const rule = css.match(/\.tl-action-details\s*\{([^}]+)\}/)?.[1] ?? '';
  assert.match(rule, /overflow-wrap:\s*anywhere/);
  assert.match(rule, /word-break:\s*break-word/);
});

test('[CONTRACT] mounted app renders collapsed judgment details for saved free actions and expands on tap', async () => {
  const dom = new JSDOM('<!doctype html><html><body><div id="app"></div></body></html>', { url: 'http://localhost/' });
  const win = dom.window;
  const globals: Record<string, unknown> = {
    window: win,
    document: win.document,
    localStorage: win.localStorage as KeyValueStorage,
    FormData: win.FormData,
    Event: win.Event,
    HTMLElement: win.HTMLElement,
    HTMLButtonElement: win.HTMLButtonElement,
    HTMLTextAreaElement: win.HTMLTextAreaElement,
    HTMLInputElement: win.HTMLInputElement,
  };
  const previous = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries(globals)) {
    previous.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
  }
  win.alert = () => undefined;
  try {
    const state = createGame(cultivationScenario, 'local', 42);
    const first = playAction('寻找山中的线索', 42);
    const second = playAction('御剑飞行前往京城', 42);
    state.timeline = [first, second];
    const { presentation, nextRngState } = await new LocalDriver().presentTurn(state, cultivationScenario);
    state.pending = presentation;
    state.rngState = nextRngState;
    assert.equal(saveGame(win.localStorage as unknown as KeyValueStorage, 'simulation-game:save:v1', state).ok, true);
    mountApp(win.document.getElementById('app')!);

    const panels = [...win.document.querySelectorAll<HTMLDetailsElement>('details.tl-action-details')];
    assert.equal(panels.length, 2);
    assert.ok(panels.every((panel) => !panel.open));
    panels[1]!.querySelector('summary')!.click();
    assert.equal(panels[1]!.open, true);
    assert.match(panels[1]!.textContent ?? '', /受阻（未掷骰）/);
    assert.match(panels[1]!.textContent ?? '', /凡人不可御空/);
  } finally {
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else delete (globalThis as Record<string, unknown>)[key];
    }
    dom.window.close();
  }
});

test('incomplete checks do not invent a blocked action or expose inherited labels', () => {
  const html = renderActionDetails({
    intent: { actionType: 'constructor' },
    check: { outcome: 'toString', roll: 1 },
  });
  assert.doesNotMatch(html, /native code|is-toString|未掷骰|受阻/);
  assert.match(html, /掷骰：未记录/);
  assert.doesNotMatch(renderActionDetails({ check: { chance: 0 } }), /受阻/);
});
