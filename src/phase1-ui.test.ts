import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountApp } from './ui/app.js';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { applyLifeTransaction, REST_CHOICE_ID } from './core/life-runtime.js';
import { loadGameResult, saveGame } from './core/save.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import type { KeyValueStorage } from './core/storage.js';
import type {
  LifeCheck, LifeCommand, LifeOffer, LifeResult, LifeRules, TimelineEntry, WorldState,
} from './core/types.js';

const SAVE_KEY = 'simulation-game:save:v1';
const urban = getBuiltinScenario('urban-life')!;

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

function timelineEntries(count: number): TimelineEntry[] {
  return Array.from({ length: count }, (_, index) => ({
    year: 1 + Math.floor(index / 12),
    month: (index % 12) + 1,
    week: 1,
    age: 24 + Math.floor(index / 12),
    title: `历史事件 ${index + 1}`,
    narration: `第 ${index + 1} 段经历。`,
    deltas: [],
  }));
}

const GOAL_LABELS: Record<string, string> = { promotion: '晋升', project: '项目', wealth: '财富', custom: '自定义' };
const GOAL_STATUS_LABELS: Record<string, string> = {
  available: '可争取', pursuing: '进行中', cooldown: '冷却中', expired: '已过期', locked: '已锁定', achieved: '已达成',
};
const WORK_LABELS: Record<string, string> = { normal: '正常', overwork: '过劳', resting: '休整中', suspended: '停职中' };
const goalLabel = (id: string) => GOAL_LABELS[id] ?? id;
const goalStatus = (status: string) => GOAL_STATUS_LABELS[status] ?? status;
const workLabel = (work: string) => WORK_LABELS[work] ?? work;

function fixtureRules(): LifeRules {
  const offers = (state: Readonly<WorldState>): LifeOffer[] => {
    if (!state.life) return [];
    const promotion = state.life.goals.find((goal) => goal.id === 'promotion');
    const canApply = promotion?.status === 'available';
    const canBuy = state.life.cash >= 100;
    return [
      {
        id: 'apply-review',
        label: '申请晋升评审',
        needs: ['已积累专业准备'],
        costs: ['精力 -2'],
        risks: ['评审未通过将暂缓'],
        goals: ['promotion'],
        ...(canApply ? {} : { blocked: '晋升目标当前不可申请' }),
      },
      {
        id: 'buy-tool',
        label: '购买工作工具',
        needs: ['有足够现金'],
        costs: ['现金 100'],
        risks: ['占用流动资金'],
        goals: ['project'],
        ...(canBuy ? {} : { blocked: '余额不足' }),
      },
    ];
  };
  const check = (state: Readonly<WorldState>, cmd: LifeCommand): LifeCheck => {
    if (cmd.choiceId === 'life:apply-review') {
      const goal = state.life?.goals.find((item) => item.id === 'promotion');
      return goal?.status === 'available' ? { ok: true } : { ok: false, reason: '晋升目标当前不可申请' };
    }
    if (cmd.choiceId === 'life:buy-tool') {
      return (state.life?.cash ?? 0) >= 100 ? { ok: true } : { ok: false, reason: '余额不足' };
    }
    return { ok: false, reason: '未知行动' };
  };
  const resolve = (state: Readonly<WorldState>, cmd: LifeCommand): LifeResult => {
    const next: WorldState = structuredClone(state);
    if (!next.life) return { ok: false, reason: '缺少人生状态' };
    if (cmd.choiceId === 'life:apply-review') {
      const life = applyLifeTransaction(next.life, next.turn, {
        goals: [{ id: 'promotion', status: 'pursuing', since: next.turn, due: next.turn + 2 }],
        history: [{ eventId: 'life-entry', choiceId: 'apply-review' }],
      });
      if (!life) return { ok: false, reason: '结算被拒绝' };
      next.life = life;
      return { ok: true, state: next };
    }
    if (cmd.choiceId === 'life:buy-tool') {
      const life = applyLifeTransaction(next.life, next.turn, {
        cash: -100,
        items: { 'work-tool': 1 },
        history: [{ eventId: 'life-entry', choiceId: 'buy-tool' }],
      });
      if (!life) return { ok: false, reason: '结算被拒绝' };
      next.life = life;
      return { ok: true, state: next };
    }
    return { ok: false, reason: '未知行动' };
  };
  return {
    decodeLife: () => null,
    offers,
    check,
    resolve,
    summary: (state) => {
      const life = state.life;
      if (!life) return [];
      return [
        `目标：${life.goals.map((goal) => `${goalLabel(goal.id)} ${goalStatus(goal.status)}`).join('、')}`,
        `经历：${life.history.length} 条`,
        `资源：资金 ${life.cash}，债务 ${life.debt}，物品 ${Object.entries(life.items).map(([id, count]) => `${id}×${count}`).join('、') || '无'}`,
        `承诺：${life.commitments.length > 0 ? life.commitments.join('、') : '无'}`,
        `工作状态：${workLabel(life.work)}`,
      ];
    },
  };
}

function quietRules(): LifeRules {
  const rules = fixtureRules();
  return { ...rules, offers: () => [], check: () => ({ ok: false, reason: '当前不可主动行动' }) };
}

function newLifeGame(seed = 7): WorldState {
  return createGame(urban, 'local', seed, { phase1Rules: true, storyEvents: true });
}

async function pendingLifeState(history = 0): Promise<WorldState> {
  const state = newLifeGame(7);
  state.life!.goals = [
    { id: 'promotion', status: 'available', since: 0 },
    { id: 'project', status: 'locked', since: 0, reason: 'exclusive-contract' },
  ];
  state.life!.cash = 20;
  state.life!.debt = 40;
  state.life!.items = { laptop: 1 };
  state.life!.commitments = ['repay-loan'];
  const driver = new LocalDriver();
  driver.setLifeRules(fixtureRules());
  const turn = await driver.presentTurn(state, urban);
  const pendingState: WorldState = { ...state, pending: turn.presentation, rngState: turn.nextRngState };
  if (history > 0) pendingState.timeline = timelineEntries(history);
  return pendingState;
}

function endedLifeState(): WorldState {
  const state = newLifeGame(11);
  state.turn = 5;
  state.life!.goals = [
    { id: 'promotion', status: 'achieved', since: 5 },
    { id: 'project', status: 'locked', since: 0, reason: 'exclusive-contract' },
  ];
  state.life!.cash = 120;
  state.life!.debt = 30;
  state.life!.items = { laptop: 1 };
  state.life!.commitments = ['mentor-review'];
  state.life!.history = [{ turn: 2, eventId: 'life-entry', choiceId: 'apply-review' }];
  state.status = 'ended';
  state.ending = '【合伙人之路】你在城市里有了自己的团队。';
  state.endingRank = { rank: 'A', score: 88, title: '合伙人之路', reason: '达成晋升目标并守住承诺' };
  return state;
}

test('[M2 UI] 人生面板展示目标、资源、费用、风险、禁用原因与主动入口（390/1280）', async () => {
  for (const width of [390, 1280]) {
    const { dom, win, root, storage } = setupDom();
    try {
      Object.defineProperty(win, 'innerWidth', { value: width, configurable: true });
      const state = await pendingLifeState(2);
      assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
      mountApp(root, { lifeRules: fixtureRules() });

      const panel = root.querySelector<HTMLElement>('[data-life-panel]');
      assert.ok(panel, `${width}px should render the life panel`);
      assert.match(panel.textContent ?? '', /资金 20/);
      assert.match(panel.textContent ?? '', /债务 40/);
      assert.match(panel.textContent ?? '', /laptop ×1/);
      assert.match(panel.textContent ?? '', /repay-loan/);
      assert.match(panel.textContent ?? '', /晋升/);
      assert.match(panel.textContent ?? '', /可争取/);
      assert.match(panel.textContent ?? '', /项目/);
      assert.match(panel.textContent ?? '', /已锁定/);
      assert.match(panel.textContent ?? '', /exclusive-contract/);
      assert.match(panel.textContent ?? '', /正常/);

      const applyWrap = root.querySelector<HTMLElement>('.life-offer[data-offer-id="apply-review"]');
      const buyWrap = root.querySelector<HTMLElement>('.life-offer[data-offer-id="buy-tool"]');
      assert.ok(applyWrap && buyWrap, `${width}px should render all offers`);
      const applyButton = applyWrap.querySelector<HTMLButtonElement>('button')!;
      assert.equal(applyButton.disabled, false);
      assert.equal(applyButton.dataset.choice, 'life:apply-review');
      assert.match(applyWrap.textContent ?? '', /条件：已积累专业准备/);
      assert.match(applyWrap.textContent ?? '', /费用：精力 -2/);
      assert.match(applyWrap.textContent ?? '', /风险：评审未通过将暂缓/);
      assert.match(applyWrap.textContent ?? '', /目标：晋升/);
      assert.equal(root.querySelector('.current-event [data-choice="life:apply-review"]'), null,
        'active offers are rendered once in the offers panel, not duplicated in the event card');

      const buyButton = buyWrap.querySelector<HTMLButtonElement>('button')!;
      assert.equal(buyButton.disabled, true);
      assert.equal(buyButton.dataset.choice, undefined);
      assert.match(buyWrap.textContent ?? '', /不可用：余额不足/);
      assert.match(buyWrap.textContent ?? '', /费用：现金 100/);
      assert.match(buyWrap.textContent ?? '', /目标：项目/);

      const current = root.querySelector<HTMLDetailsElement>('details.current-event');
      assert.ok(current && current.open, `${width}px current event should be open`);
    } finally {
      dom.window.close();
    }
  }
});

test('[M2 UI] 手机新事件默认展开，回看历史展开不抢滚动，选择后自动跟随且新待选展开', async () => {
  const { dom, win, root, storage } = setupDom();
  const scrollHeight = Object.getOwnPropertyDescriptor(win.Element.prototype, 'scrollHeight')!;
  const clientHeight = Object.getOwnPropertyDescriptor(win.Element.prototype, 'clientHeight')!;
  try {
    Object.defineProperty(win, 'innerWidth', { value: 390, configurable: true });
    Object.defineProperty(win.Element.prototype, 'scrollHeight', { configurable: true, get: () => 1000 });
    Object.defineProperty(win.Element.prototype, 'clientHeight', { configurable: true, get: () => 400 });
    const state = await pendingLifeState(25);
    assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
    mountApp(root, { lifeRules: fixtureRules() });

    let current = root.querySelector<HTMLDetailsElement>('details.current-event');
    assert.ok(current && current.open, 'life game on mobile opens new pending event with history present');

    const feed = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    feed.scrollTop = 100;
    feed.dispatchEvent(new win.Event('scroll'));
    const details = root.querySelector<HTMLDetailsElement>('details.current-event')!;
    details.querySelector<HTMLElement>('summary')!.click();
    await waitFor(() => details.open === false);
    details.querySelector<HTMLElement>('summary')!.click();
    await waitFor(() => details.open === true);
    assert.equal(feed.scrollTop, 100, 'opening a current event while reviewing history must not jump scroll');

    const normalChoice = details.querySelector<HTMLButtonElement>('.choice[data-choice]:not([data-choice^="life:"])');
    assert.ok(normalChoice, 'pending event keeps ordinary choices alongside the life offers panel');
    normalChoice.click();
    await waitFor(() => {
      const saved = loadGameResult(storage, SAVE_KEY).value;
      return saved?.timeline.length === 26
        && Boolean(saved.pending)
        && root.querySelector<HTMLDetailsElement>('details.current-event')?.open === true
        && root.querySelector<HTMLElement>('[data-timeline-scroll]')?.scrollTop === 1000;
    });
    const saved = loadGameResult(storage, SAVE_KEY).value!;
    assert.equal(saved.turn, 1);
    assert.ok(saved.pending);
    assert.ok(saved.pending.choices.some((choice) => choice.id === 'life:apply-review'));
    const feedAfter = root.querySelector<HTMLElement>('[data-timeline-scroll]')!;
    current = root.querySelector<HTMLDetailsElement>('details.current-event');
    assert.ok(current && current.open, 'next pending event is expanded on mobile');
    assert.equal(feedAfter.scrollTop, 1000, 'a user choice settlement still follows the latest entry');
  } finally {
    Object.defineProperty(win.Element.prototype, 'scrollHeight', scrollHeight);
    Object.defineProperty(win.Element.prototype, 'clientHeight', clientHeight);
    dom.window.close();
  }
});

test('[M2 UI] 刷新保持待选、RNG、费用与禁用状态；主动选择经会话提交并保留新待选', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 1280, configurable: true });
    const state = await pendingLifeState(3);
    assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
    const rawBefore = win.localStorage.getItem(SAVE_KEY);
    const rngBefore = loadGameResult(storage, SAVE_KEY).value?.rngState;
    mountApp(root, { lifeRules: fixtureRules() });
    assert.equal(win.localStorage.getItem(SAVE_KEY), rawBefore, 'mounting must not rewrite or reroll pending');
    const titleBefore = root.querySelector('.decision-title')?.textContent;
    const choicesBefore = [...root.querySelectorAll<HTMLElement>('[data-choice]')]
      .map((element) => element.dataset.choice);

    const secondRoot = win.document.createElement('div');
    win.document.body.appendChild(secondRoot);
    mountApp(secondRoot, { lifeRules: fixtureRules() });
    assert.equal(win.localStorage.getItem(SAVE_KEY), rawBefore, 'refresh must not rewrite or reroll pending');
    assert.equal(loadGameResult(storage, SAVE_KEY).value?.rngState, rngBefore);
    assert.equal(secondRoot.querySelector('.decision-title')?.textContent, titleBefore);
    assert.deepEqual(
      [...secondRoot.querySelectorAll<HTMLElement>('[data-choice]')].map((element) => element.dataset.choice),
      choicesBefore,
    );
    assert.equal(secondRoot.querySelector<HTMLButtonElement>('.life-offer[data-offer-id="buy-tool"] button')?.disabled, true);

    const applyButton = secondRoot.querySelector<HTMLButtonElement>('.life-offer[data-offer-id="apply-review"] button')!;
    assert.equal(applyButton.disabled, false);
    applyButton.click();
    await waitFor(() => {
      const saved = loadGameResult(storage, SAVE_KEY).value;
      return saved?.turn === 1
        && saved.life?.goals.find((goal) => goal.id === 'promotion')?.status === 'pursuing'
        && Boolean(saved.pending);
    });
    const settled = loadGameResult(storage, SAVE_KEY).value!;
    assert.equal(settled.life?.history.length, 1);
    assert.ok(settled.pending);

    const rawAfter = win.localStorage.getItem(SAVE_KEY);
    const thirdRoot = win.document.createElement('div');
    win.document.body.appendChild(thirdRoot);
    mountApp(thirdRoot, { lifeRules: fixtureRules() });
    assert.equal(win.localStorage.getItem(SAVE_KEY), rawAfter, 'refresh after a committed choice keeps the new pending unchanged');
    assert.equal(thirdRoot.querySelector('.decision-title')?.textContent, secondRoot.querySelector('.decision-title')?.textContent);
  } finally {
    dom.window.close();
  }
});

test('[M2 UI] 结局卡展示人生事实总结并与奖励面板分离（390/1280）', async () => {
  for (const width of [390, 1280]) {
    const { dom, win, root, storage } = setupDom();
    try {
      Object.defineProperty(win, 'innerWidth', { value: width, configurable: true });
      const state = endedLifeState();
      assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
      mountApp(root, { lifeRules: fixtureRules() });
      const ending = root.querySelector<HTMLElement>('.ending-card');
      assert.ok(ending, `${width}px should keep the ending card`);
      assert.match(ending.textContent ?? '', /合伙人之路/);
      assert.match(ending.textContent ?? '', /评分 88/);
      const summary = ending.querySelector<HTMLElement>('[data-life-summary]');
      assert.ok(summary, `${width}px should render the life summary inside the ending card`);
      assert.match(summary.textContent ?? '', /人生总结/);
      const lines = [...summary.querySelectorAll<HTMLLIElement>('li')].map((item) => item.textContent);
      assert.deepEqual(lines, [
        '目标：晋升 已达成、项目 已锁定',
        '经历：1 条',
        '资源：资金 120，债务 30，物品 laptop×1',
        '承诺：mentor-review',
        '工作状态：正常',
      ]);
      assert.equal(root.querySelector('.reward-panel [data-life-summary]'), null, 'life summary stays separate from reward panel');
      assert.equal(root.querySelector('[data-life-panel]')?.textContent?.includes('已达成'), true);
    } finally {
      dom.window.close();
    }
  }
});

test('[M2 UI] 过劳展示、强制休整使自由行动禁用，休整后恢复并展开新待选', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 390, configurable: true });
    const rules = fixtureRules();
    const base = newLifeGame(9);
    base.life!.work = 'overwork';
    base.life!.until = base.turn + 1;
    const driver = new LocalDriver();
    driver.setLifeRules(rules);
    const turn = await driver.presentTurn(base, urban);
    assert.equal(turn.presentation.title, '强制休整');
    const state: WorldState = { ...base, pending: turn.presentation, rngState: turn.nextRngState };
    assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
    mountApp(root, { lifeRules: rules });

    const panel = root.querySelector<HTMLElement>('[data-life-panel]');
    assert.ok(panel);
    assert.match(panel.textContent ?? '', /过劳/);
    assert.match(panel.textContent ?? '', /恢复/);
    const current = root.querySelector<HTMLDetailsElement>('details.current-event');
    assert.ok(current && current.open);
    const rest = current.querySelector<HTMLButtonElement>(`.choice[data-choice="${REST_CHOICE_ID}"]`);
    assert.ok(rest, 'forced rest choice remains in the current-event card');
    const freeInput = root.querySelector<HTMLTextAreaElement>('[data-free-action]')!;
    const submit = root.querySelector<HTMLButtonElement>('[data-action="submit-action"]')!;
    assert.equal(freeInput.disabled, true, 'free action is disabled while forced rest is pending');
    assert.equal(submit.disabled, true);

    rest.click();
    await waitFor(() => {
      const saved = loadGameResult(storage, SAVE_KEY).value;
      return saved?.life?.work === 'normal' && Boolean(saved.pending);
    });
    const after = loadGameResult(storage, SAVE_KEY).value!;
    assert.equal(after.life?.work, 'normal');
    assert.ok(after.pending);
    assert.ok(root.querySelector<HTMLDetailsElement>('details.current-event')?.open);
    assert.equal(root.querySelector('[data-life-work-warning]'), null);
    const nextFreeInput = root.querySelector<HTMLTextAreaElement>('[data-free-action]')!;
    assert.equal(nextFreeInput.disabled, false, 'free action reopens after recovery');
  } finally {
    dom.window.close();
  }
});
