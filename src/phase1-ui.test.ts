import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { mountApp } from './ui/app.js';
import { createGame } from './core/engine.js';
import { LocalDriver } from './core/local-driver.js';
import { applyLifeTransaction, REST_CHOICE_ID } from './core/life-runtime.js';
import { loadGameResult, saveGame } from './core/save.js';
import { getBuiltinScenario } from './scenarios/registry.js';
import { urbanLifeRules, urbanLifePriority } from './scenarios/urban-life-v1.js';
import { advanceUrbanV2Events } from './scenarios/urban-events-v2.js';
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

const B_BLOCKED_REASON_LABELS: Record<string, string> = {
  'no-life': '尚未开启人生规则',
  resigned: '已离职',
  'not-available': '当前不可申请',
  'need-proven-skill': '需要专业证明或备好工具',
  'need-skill-50': '专业能力不足（需 50）',
  'cooldown-not-due': '暂缓期尚未结束',
  'already-advanced': '已预支项目经费',
  'no-debt': '没有项目债务',
  'insufficient-balance': '余额不足',
  'no-tool': '没有可用的专业工具',
  'mutex-stay': '已选择留任，不能独家签约',
  'already-signed': '已签独家协议',
  'mutex-exclusive': '已签独家协议，不能留任',
  'already-kept': '已选择留任',
  'unknown-offer': '未识别的主动行动',
};

function codedBlockedOffers(): LifeOffer[] {
  return [
    ...Object.keys(B_BLOCKED_REASON_LABELS).map((code) => ({
      id: `blocked-${code}`,
      label: '原因测试',
      needs: code === 'need-proven-skill' ? ['proven-skill 或备好工具'] : [],
      costs: [],
      risks: [],
      goals: [],
      blocked: code,
    })),
    {
      id: 'custom-blocked', label: '自定义阻塞', needs: [], costs: [], risks: [], goals: [],
      blocked: '请先完成自定义事项',
    },
    {
      id: 'unknown-blocked', label: '未知阻塞', needs: [], costs: [], risks: [], goals: [],
      blocked: 'mystery-block',
    },
  ];
}

async function codedLifeState(): Promise<WorldState> {
  const state = newLifeGame(7);
  state.turn = 5;
  state.life!.goals = [
    { id: 'promotion', status: 'expired', since: 2, reason: 'lost-qualification' },
    { id: 'project', status: 'expired', since: 2, reason: 'resigned' },
    { id: 'side-quest', status: 'locked', since: 1, reason: 'mystery-reason' },
  ];
  state.life!.cash = 300;
  state.life!.debt = 100;
  state.life!.items = { workstation: 1, laptop: 1 };
  state.life!.commitments = ['project-sponsor', 'tool-ready', 'exclusive-signed', 'stay-kept', 'repay-loan'];
  const driver = new LocalDriver();
  driver.setLifeRules(quietRules());
  const turn = await driver.presentTurn(state, urban);
  return { ...state, pending: turn.presentation, rngState: turn.nextRngState };
}

test('[M2 UI] B 内部码中文化：blocked/物品/承诺/goal.reason/proven-skill 与未知英文回退', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 1280, configurable: true });
    const state = await codedLifeState();
    assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
    mountApp(root, {
      lifeRules: { ...fixtureRules(), offers: () => codedBlockedOffers() },
    });

    const panel = root.querySelector<HTMLElement>('[data-life-panel]');
    assert.ok(panel);
    assert.match(panel.textContent ?? '', /专业工具 ×1/);
    assert.match(panel.textContent ?? '', /laptop ×1（未识别物品）/);
    assert.match(panel.textContent ?? '', /已预支项目经费/);
    assert.match(panel.textContent ?? '', /专业工具已备好/);
    assert.match(panel.textContent ?? '', /已签独家协议/);
    assert.match(panel.textContent ?? '', /已选择留任/);
    assert.match(panel.textContent ?? '', /repay-loan（未识别承诺）/);
    assert.match(panel.textContent ?? '', /晋升/);
    assert.match(panel.textContent ?? '', /原因：失去评审资格/);
    assert.match(panel.textContent ?? '', /项目/);
    assert.match(panel.textContent ?? '', /原因：已离职/);
    assert.match(panel.textContent ?? '', /side-quest（未识别目标）/);
    assert.match(panel.textContent ?? '', /原因：mystery-reason（未识别原因）/);

    const unavailable = root.querySelector<HTMLDetailsElement>('details.life-unavailable');
    assert.ok(unavailable, 'all blocked offers are grouped under the unavailable details toggle');
    for (const [code, expected] of Object.entries(B_BLOCKED_REASON_LABELS)) {
      const reason = root.querySelector<HTMLElement>(`.life-offer[data-offer-id="blocked-${code}"] .life-offer-blocked`);
      assert.ok(reason?.textContent?.includes(expected), `${code} should be localized; got ${reason?.textContent ?? 'missing'}`);
    }
    const custom = root.querySelector<HTMLElement>('.life-offer[data-offer-id="custom-blocked"] .life-offer-blocked');
    assert.match(custom?.textContent ?? '', /不可用：请先完成自定义事项/);
    const unknown = root.querySelector<HTMLElement>('.life-offer[data-offer-id="unknown-blocked"] .life-offer-blocked');
    assert.match(unknown?.textContent ?? '', /mystery-block（未识别原因）/);
    const proven = root.querySelector<HTMLElement>('.life-offer[data-offer-id="blocked-need-proven-skill"] .life-offer-details');
    assert.match(proven?.textContent ?? '', /专业能力证明 或备好工具/);
    assert.doesNotMatch(proven?.textContent ?? '', /proven-skill/);
  } finally {
    dom.window.close();
  }
});

test('[M2 UI] 手机不可用行动按需折叠，保留禁用、原因与 aria-describedby', async () => {
  for (const width of [390, 1280]) {
    const { dom, win, root, storage } = setupDom();
    try {
      Object.defineProperty(win, 'innerWidth', { value: width, configurable: true });
      const state = await pendingLifeState(0);
      assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
      const offers: LifeOffer[] = [
        {
          id: 'apply-review', label: '申请晋升评审', needs: ['proven-skill 或备好工具'],
          costs: ['投入一回合准备'], risks: ['评审未过会转入暂缓'], goals: ['promotion'],
        },
        { id: 'reapply-review', label: '重申晋升评审', needs: [], costs: [], risks: [], goals: ['promotion'], blocked: 'not-available' },
        { id: 'project-return', label: '项目回款', needs: [], costs: [], risks: [], goals: ['project'], blocked: 'no-debt' },
        { id: 'project-advance', label: '预支项目经费', needs: [], costs: [], risks: [], goals: ['project'], blocked: 'already-advanced' },
        { id: 'use-tool', label: '使用专业工具', needs: [], costs: [], risks: [], goals: [], blocked: 'no-tool' },
        { id: 'buy-tool', label: '购买专业工具', needs: [], costs: ['现金 200'], risks: [], goals: [], blocked: 'insufficient-balance' },
        { id: 'sign-exclusive', label: '独家签约', needs: [], costs: [], risks: [], goals: [], blocked: 'mutex-stay' },
        { id: 'keep-job', label: '选择留任', needs: [], costs: [], risks: [], goals: [], blocked: 'mutex-exclusive' },
        { id: 'resign', label: '主动离职', needs: [], costs: [], risks: [], goals: [], blocked: 'resigned' },
      ];
      mountApp(root, { lifeRules: { ...fixtureRules(), offers: () => offers } });

      const unavailable = root.querySelector<HTMLDetailsElement>('details.life-unavailable');
      assert.ok(unavailable, `${width}px should group unavailable offers in details`);
      assert.equal(unavailable.open, false, `${width}px unavailable offers should start collapsed`);
      assert.match(unavailable.querySelector('summary')?.textContent ?? '', /当前不可用（8 项）/);
      assert.equal(unavailable.querySelectorAll('.life-offer').length, 8);
      assert.equal(root.querySelector('.life-unavailable [data-offer-id="apply-review"]'), null);
      assert.equal(root.querySelector('.life-offers-hint')?.textContent, '1 项可执行');
      const applyButton = root.querySelector<HTMLButtonElement>('.life-offer[data-offer-id="apply-review"] button')!;
      assert.equal(applyButton.disabled, false);
      assert.equal(applyButton.dataset.choice, 'life:apply-review');

      const blockedButton = root.querySelector<HTMLButtonElement>('.life-offer[data-offer-id="buy-tool"] button')!;
      assert.equal(blockedButton.disabled, true);
      const describedBy = blockedButton.getAttribute('aria-describedby');
      assert.ok(describedBy, 'disabled offer should reference its reason for accessibility');
      assert.match(root.querySelector(`#${describedBy}`)?.textContent ?? '', /不可用：余额不足/);

      const summary = unavailable.querySelector('summary')!;
      summary.click();
      await waitFor(() => unavailable.open === true);
      assert.equal(root.querySelector<HTMLButtonElement>('.life-offer[data-offer-id="buy-tool"] button')?.disabled, true);
      assert.match(root.querySelector('#life-offer-reason-buy-tool')?.textContent ?? '', /余额不足/);
    } finally {
      dom.window.close();
    }
  }
});

test('[tei8x7复验] UI 事件承诺与回访映射:中文成本/互斥/窗口/回访可见,内部 evp 标记不外泄', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 1280, configurable: true });
    let state = createGame(urban, 'local', 7, { phase1Rules: true, storyEvents: false });
    state.life!.cash = 2000;
    for (let i = 0; i < 4; i += 1) {
      const next = structuredClone(state);
      next.turn += 1;
      next.timeline = [...next.timeline, {
        year: next.year, month: next.month, age: next.characters[next.playerId].age,
        title: 't', narration: 'n', deltas: [], eventId: 'life-socialize',
      }];
      advanceUrbanV2Events(next);
      state = next;
    }
    const runLife = (st: WorldState, offerId: string) => {
      const r = urbanLifeRules.resolve(st, { runId: st.runId ?? '', turn: st.turn, eventId: 'probe', choiceId: 'life:' + offerId });
      assert.equal(r.ok, true, offerId + (r.ok ? '' : r.reason));
      return r.ok ? r.state : st;
    };
    state = runLife(state, 'steady-work');
    state = runLife(state, 'ev-g09-a');
    assert.ok(state.life!.commitments.some((id) => id.startsWith('evp-')), '回访标记已写入 commitments');
    state.life!.goals = state.life!.goals.map((goal) => goal.id === 'project'
      ? { id: 'project', status: 'expired' as const, since: 1, reason: 'independent' } : goal);
    const driver = new LocalDriver();
    driver.setLifeRules(urbanLifeRules, urbanLifePriority);
    const { presentation } = await driver.presentTurn(state, urban);
    state.pending = presentation;
    assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);

    mountApp(root, {
      lifeRules: {
        ...urbanLifeRules,
        offers: (st) => [...urbanLifeRules.offers(st), {
          id: 'ev-cap-probe', label: '回访槽探针', needs: [], costs: [], risks: [], goals: [],
          blocked: 'follow-up-capacity-full',
        }],
      },
    });
    const panel = root.querySelector<HTMLElement>('[data-life-panel]')!;
    assert.ok(panel);
    assert.doesNotMatch(panel.textContent ?? '', /evp-/, '面板不得暴露 evp 内部调度标记');
    assert.doesNotMatch(panel.textContent ?? '', /未识别承诺/, '已知城市承诺必须有中文标签');
    assert.match(panel.textContent ?? '', /履职证明/, '履职承诺显示中文');
    assert.match(panel.textContent ?? '', /原因：转向独立发展/);
    assert.doesNotMatch(panel.textContent ?? '', /independent（未识别原因）/);

    const offersPanel = root.querySelector<HTMLElement>('[data-life-offers]')!;
    const offersText = offersPanel.textContent ?? '';
    assert.match(offersText, /互斥/, '事件互斥承诺在按钮详情中可见');
    assert.match(offersText, /窗口剩余/, '窗口期限在按钮详情中可见');
    assert.match(offersText, /后续/, '后续回访承诺在按钮详情中可见');
    assert.match(offersText, /待回访事项已满/, '回访槽满阻塞原因显示中文');
    assert.doesNotMatch(offersText, /follow-up-capacity-full/, '不得暴露英文阻塞代码');

    const after = structuredClone(state);
    for (let i = 0; i < 5; i += 1) {
      after.turn += 1;
      after.timeline = [...after.timeline, {
        year: after.year, month: after.month, age: after.characters[after.playerId].age,
        title: 't', narration: 'n', deltas: [], eventId: 'life-socialize',
      }];
      advanceUrbanV2Events(after);
    }
    assert.ok(after.life!.causes!.some((c) => c.result?.startsWith('ev-g09-followup')), '回访已结算');
    assert.equal(saveGame(storage, SAVE_KEY, after).ok, true);
    const root2 = win.document.createElement('div');
    win.document.body.appendChild(root2);
    mountApp(root2, { lifeRules: urbanLifeRules });
    const liveFeedback = root2.querySelector<HTMLElement>('[data-life-feedback]')?.textContent ?? '';
    assert.ok(liveFeedback.length > 0, '游玩面板中直接可见回访反馈区');
    assert.match(liveFeedback, /现金 \+\d+/, '回访反馈区显示实际现金变化');
    assert.doesNotMatch(liveFeedback, /evp-|cause-ev|其他承诺/, '回访反馈区不含内部码');
    const summaryText = urbanLifeRules.summary(after).join('\n');
    assert.match(summaryText, /回访反馈:.*现金/, 'summary 显示回访实际现金变化');
    assert.doesNotMatch(summaryText, /evp-|cause-ev/, 'summary 回访不含内部码');
    assert.doesNotMatch(summaryText, /承诺:[^\n]*其他承诺/, 'summary 已知承诺不再笼统显示其他承诺');
  } finally {
    dom.window.close();
  }
});

test('[M2 UI] 结局事实总结的内部码转为中文，自定义中文事实保持原样', async () => {
  const { dom, win, root, storage } = setupDom();
  try {
    Object.defineProperty(win, 'innerWidth', { value: 1280, configurable: true });
    const state = newLifeGame(11);
    state.turn = 5;
    state.life!.goals = [
      { id: 'promotion', status: 'expired', since: 1, reason: 'resigned' },
      { id: 'project', status: 'expired', since: 1, reason: 'resigned' },
    ];
    state.life!.cash = 120;
    state.life!.debt = 30;
    state.life!.items = { workstation: 1, laptop: 2 };
    state.life!.commitments = ['exclusive-signed', 'repay-loan'];
    state.status = 'ended';
    state.ending = '【合伙人之路】测试结局。';
    state.endingRank = { rank: 'A', score: 88, title: '合伙人之路', reason: '测试评定' };
    assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
    const lines = [
      '职级:职场新人',
      'goal:promotion:expired(resigned)',
      'goal:project:expired(resigned)',
      'cash:120',
      'debt:30',
      'work:normal',
      'items:workstationx1,laptopx2',
      'commitments:exclusive-signed,repay-loan',
      'milestones:2:apply-review>project-advance',
      '自定义中文事实：保持原样',
    ];
    mountApp(root, { lifeRules: { ...fixtureRules(), summary: () => lines } });
    const summary = root.querySelector<HTMLElement>('.ending-card [data-life-summary]');
    assert.ok(summary);
    assert.deepEqual([...summary.querySelectorAll('li')].map((item) => item.textContent), [
      '职级：职场新人',
      '目标：晋升 已过期（原因：已离职）',
      '目标：项目 已过期（原因：已离职）',
      '资金：120',
      '债务：30',
      '工作状态：正常',
      '物品：专业工具 ×1、laptop ×2（未识别物品）',
      '承诺：已签独家协议、repay-loan（未识别承诺）',
      '重要经历：2 条（申请晋升评审、预支项目经费）',
      '自定义中文事实：保持原样',
    ]);
  } finally {
    dom.window.close();
  }
});

test('[M2 UI] 过劳时突出休整，不可用行动默认收起', async () => {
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
    const state: WorldState = { ...base, pending: turn.presentation, rngState: turn.nextRngState };
    assert.equal(saveGame(storage, SAVE_KEY, state).ok, true);
    mountApp(root, { lifeRules: rules });

    const callout = root.querySelector<HTMLElement>('[data-life-rest-callout]');
    assert.ok(callout);
    assert.match(callout.textContent ?? '', /先完成休整/);
    const rest = root.querySelector<HTMLButtonElement>('details.current-event .choice.rest-choice[data-rest-choice="true"]');
    assert.ok(rest, 'forced rest choice should be highlighted');
    assert.equal(rest.disabled, false);
    const unavailable = root.querySelector<HTMLDetailsElement>('details.life-unavailable');
    assert.ok(unavailable && unavailable.open === false);
    assert.equal(root.querySelector('.life-offers-hint')?.textContent, '0 项可执行');
    assert.equal(root.querySelector('.life-unavailable .life-offer[data-offer-id="apply-review"] button')?.hasAttribute('disabled'), true);
  } finally {
    dom.window.close();
  }
});
