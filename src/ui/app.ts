import { ApiDriver, type ApiDriverConfig } from '../core/api-driver.js';
import type { ModeDriver } from '../core/driver.js';
import { LocalDriver } from '../core/local-driver.js';
import { GameSession, type SessionSnapshot } from '../core/session.js';
import type { GameMode, TimeUnit, WorldState } from '../core/types.js';
import { rankStyleName, resolveRankStyle } from '../core/ranking.js';
import { getSociety, getSocialStanding } from '../core/society.js';
import {
  formatDate, TIME_UNIT_COSTS, TIME_UNIT_LABELS, TIME_UNITS,
} from '../core/time.js';
import {
  applyLoadoutToState,
  claimReward,
  emptyMeta,
  generatePendingReward,
  loadMeta,
  loadMetaResult,
  saveMeta,
  type MetaProgress,
} from '../core/meta.js';
import { TALENT_CATEGORIES, getTalentDef, type TalentScope } from '../core/talents.js';
import { RARITY_NAMES, SLOT_NAMES, getEquipmentDef } from '../core/equipment.js';
import { mountMetaPanel } from './meta-panel.js';
import { mountWorldManager, resolveScenario } from './world-editor.js';

const SAVE_KEY = 'simulation-game:save:v1';
const API_KEY = 'simulation-game:api:v1';
const TIME_UNIT_KEY = 'simulation-game:time-unit';

interface ApiSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
}

const defaultApiSettings: ApiSettings = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-chat',
};

/** 所有进入 innerHTML 的动态文本统一转义，自定义世界观内容不可信。 */
function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function mountApp(root: HTMLElement): void {
  const initialWorldId = localStorage.getItem('simulation-game:active-world') ?? 'cultivation';
  let session!: GameSession;
  let snapshot!: SessionSnapshot;
  let state: WorldState | null = null;
  let scenario = resolveScenario(initialWorldId);
  let activeWorldId = initialWorldId;
  let showWorlds = false;
  let showMeta = false;
  let rewardSelection: string[] = [];
  let actionDraft = '';
  const savedUnit = localStorage.getItem(TIME_UNIT_KEY);
  let selectedTimeUnit: TimeUnit = TIME_UNITS.includes(savedUnit as TimeUnit)
    ? (savedUnit as TimeUnit) : 'month';

  const restoredMeta = loadMetaResult(localStorage);
  let meta: MetaProgress = restoredMeta.value ?? emptyMeta();
  let metaWarning = restoredMeta.error ?? '';

  let speed = 1;
  let timerId: number | undefined;
  let busy = false;
  let autoBusy = false;

  function readApiSettings(): ApiSettings {
    try {
      return { ...defaultApiSettings, ...JSON.parse(localStorage.getItem(API_KEY) ?? '{}') };
    } catch {
      return { ...defaultApiSettings };
    }
  }

  function getDriver(mode: GameMode): ModeDriver {
    if (mode === 'local') return new LocalDriver();
    const config: ApiDriverConfig = { ...readApiSettings(), fallbackToLocal: true };
    return new ApiDriver(config);
  }

  function scopeForScenario(): TalentScope {
    return resolveRankStyle(session.getScenario()) as TalentScope;
  }

  function commitMeta(next: MetaProgress): void {
    meta = next;
    const saved = saveMeta(localStorage, next);
    metaWarning = saved.ok ? '' : (saved.error ?? '局外成长写入失败');
  }

  /** 每局结束自动生成一次待领取奖励（读档刷新不重抽）。 */
  function ensurePendingReward(target: WorldState | null): void {
    if (!target || target.status !== 'ended' || !target.endingRank) return;
    const runKey = `${target.scenarioId}:${target.seed}:${target.turn}:${target.mode}`;
    if (meta.claimedRunKeys?.includes(runKey)) return;
    if (meta.pendingReward?.runKey === runKey) return;
    try {
      commitMeta({ ...meta, pendingReward: generatePendingReward(target.endingRank.rank, scopeForScenario(), runKey) });
      rewardSelection = [];
    } catch (error) {
      metaWarning = error instanceof Error ? error.message : '奖励生成失败，当前单局存档不受影响。';
    }
  }

  function clearTimer(): void {
    if (timerId !== undefined) {
      window.clearTimeout(timerId);
      timerId = undefined;
    }
  }

  function scheduleAuto(): void {
    clearTimer();
    if (showMeta || showWorlds) return;
    const current = session.getState();
    if (!current || !current.autoPlay || current.paused || current.status !== 'playing' || snapshot.activity !== 'idle') return;
    timerId = window.setTimeout(() => void session.stepAuto(), 2400 / speed);
  }

  function refreshUi(): void {
    render();
    scheduleAuto();
  }

  function applySnapshot(next: SessionSnapshot): void {
    snapshot = next;
    state = next.state;
    scenario = next.scenario;
    busy = next.activity === 'turn' || next.activity === 'action';
    autoBusy = next.activity === 'auto';
    if (next.state?.status === 'ended') ensurePendingReward(next.state);
    render();
    scheduleAuto();
  }

  session = new GameSession({
    storage: localStorage,
    saveKey: SAVE_KEY,
    resolveScenario,
    initialWorldId,
    createDriver: getDriver,
    onStateCommitted: (next) => {
      if (next?.status === 'ended') ensurePendingReward(next);
    },
  });
  snapshot = session.getSnapshot();
  state = snapshot.state;
  scenario = snapshot.scenario;
  activeWorldId = state?.scenarioId ?? initialWorldId;
  busy = snapshot.activity === 'turn' || snapshot.activity === 'action';
  autoBusy = snapshot.activity === 'auto';
  session.subscribe(applySnapshot);

  function start(mode: GameMode, autoPlay = false): void {
    meta = loadMeta(localStorage);
    actionDraft = '';
    void session.start(mode, autoPlay, (next) =>
      applyLoadoutToState({ ...next, timeUnit: selectedTimeUnit, week: 1 }, meta));
  }

  function render(): void {
    if (showMeta) {
      clearTimer();
      mountMetaPanel(root, scopeForScenario(), () => {
        meta = loadMeta(localStorage);
        showMeta = false;
        refreshUi();
      });
      return;
    }
    if (showWorlds) {
      clearTimer();
      mountWorldManager(root, activeWorldId, (selectedId) => {
        activeWorldId = selectedId;
        showWorlds = false;
        session.setWorld(selectedId);
        refreshUi();
      });
      return;
    }
    const warning = [snapshot.warning, metaWarning].filter(Boolean).join(' ');
    if (!state) {
      root.innerHTML = `
        <div class="wrap">
          ${warning ? `<div class="panel storage-warning" role="alert">${esc(warning)}</div>` : ''}
          <h1>${esc(scenario.title)}</h1>
          <div class="sub">规则为基石，双模式驱动的文字人生模拟器</div>
          <div class="panel">
            <div class="meta">当前世界：${esc(scenario.title)}</div>
            <p class="sub" style="margin:8px 0 0">${esc(scenario.description)}</p>
          </div>
          <div class="panel">
            <div class="sub" style="margin:0 0 6px">推进单位（每次行动消耗）</div>
            <div class="row unit-row">
              ${TIME_UNITS.map((unit) => `<button class="btn ${selectedTimeUnit === unit ? 'primary' : ''}" data-action="set-time-unit" data-unit="${unit}">${TIME_UNIT_LABELS[unit]}</button>`).join('')}
            </div>
            <div class="sub" style="margin:6px 0 0">当前：每次行动推进${TIME_UNIT_COSTS[selectedTimeUnit]}</div>
          </div>
          <div class="mode-grid">
            <button class="mode-card" data-action="start-local">
              <strong>本地随机模式（免 Key）</strong>
              <span>从手写事件池中加权抽取剧情，每回合亲自抉择，规则结算。</span>
            </button>
            <button class="mode-card" data-action="start-api">
              <strong>API 驱动模式</strong>
              <span>由大模型按当前属性与世界状态生成剧情，服务异常时自动回退本地事件。</span>
            </button>
            <div class="mode-card">
              <strong>看海模式 · 岁月自动流转</strong>
              <span>无需逐回合点选，剧情与属性变化按所选节奏自动浮现，静观一生起落。</span>
              <div class="row">
                <button class="btn primary" data-action="start-auto-local">本地看海</button>
                <button class="btn" data-action="start-auto-api">API 看海</button>
              </div>
            </div>
          </div>
          <div class="row">
            <button class="btn primary" data-action="worlds">世界观 / 剧情模块</button>
            <button class="btn" data-action="inventory">天赋与装备</button>
            <button class="btn" data-action="settings">API 设置</button>
          </div>
        </div>`;
    } else {
      const presentation = state.pending ?? null;
      const p = state.characters[state.playerId];
      const badge = presentation && !state.autoPlay
        ? `<span class="badge ${presentation.source === 'api' ? 'api' : ''}">${presentation.source === 'api' ? 'AI 生成' : '本地事件'}</span>`
        : '';
      const activity = snapshot.activity;
      const manualTitle = activity === 'action' ? '行动判定中…' : '推演天机中…';
      const manualText = activity === 'action' ? '正在裁定这次行动的后果……' : '正在读取你的命数……';
      const scene = state.status === 'ended'
        ? renderEndingCard(state)
        : state.autoPlay
          ? renderAutoScene()
          : `<div class="panel narration">
              <div class="meta"><h2 style="margin:0">${busy ? manualTitle : esc(presentation?.title ?? '')}</h2>${badge}</div>
              <p>${busy ? manualText : esc(presentation?.narration ?? '')}</p>
            </div>
            <div class="choices">
              ${(presentation?.choices ?? []).map((c) => `<button class="choice" data-choice="${esc(c.id)}" ${busy ? 'disabled' : ''}>${esc(c.label)}</button>`).join('')}
            </div>
            ${renderFreeActionPanel()}`;

      const paused = state.paused ?? false;
      const playIcon = autoBusy ? '…' : paused ? '▶' : '⏸';
      const standing = getSocialStanding(state, scenario);
      const society = getSociety(state);
      const headerHtml = state.autoPlay
        ? `<header class="hero-header">
            <div class="hero-top">
              <div class="hero-title">📜 ${esc(scenario.title)} <span class="divider">|</span> 人生手帐</div>
              <div class="hero-age-row">
                <span class="realm-tag">🧘 ${esc(scenario.realms[p.realmIndex])}</span>
                <span class="hero-age">${p.age}<small> 岁</small></span>
                <div class="auto-controls">
                  <button class="btn speed-btn" data-action="speed">${speed}x</button>
                  <div class="play-ring">
                    <button class="play-btn" data-action="toggle-auto" title="${paused ? '继续播放' : '暂停'}">${playIcon}</button>
                  </div>
                </div>
              </div>
            </div>
            <div class="compact-stats">
              <span>气血 <b>${p.stats.health}</b></span>
              <span>灵力 <b>${p.stats.spirit}</b></span>
              <span>悟性 <b>${p.stats.comprehension}</b></span>
              <span>心性 <b>${p.stats.mindset}</b></span>
            </div>
            <details class="status-details">
              <summary>详细状态</summary>
              <div class="tags">${p.traits.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
              <div class="hero-sub">⏳ 寿元 ${p.lifespan} · ${formatDate(state.year, state.month, state.week, state.timeUnit ?? 'month')} · ${state.mode === 'api' ? 'API 驱动' : '本地随机'}${paused ? ' · 已暂停' : ''} · 每${TIME_UNIT_COSTS[state.timeUnit ?? 'month']}推进 · 🏛 ${esc(standing.name)} · 秩序 ${society.stability} / 民生 ${society.prosperity} · 影响×${standing.multiplier.toFixed(2)}</div>
            </details>
          </header>`
        : `<div class="panel compact-status">
            <div class="compact-top">
              <span class="compact-title">《${esc(scenario.title)}》 · ${state.mode === 'api' ? 'API' : '本地'}</span>
              <span class="compact-meta">${formatDate(state.year, state.month, state.week, state.timeUnit ?? 'month')} · ${esc(scenario.realms[p.realmIndex])} · ${p.age} 岁 / 寿元 ${p.lifespan}</span>
            </div>
            <div class="compact-stats compact-inline">
              <span>气血 <b>${p.stats.health}</b></span>
              <span>灵力 <b>${p.stats.spirit}</b></span>
              <span>悟性 <b>${p.stats.comprehension}</b></span>
              <span>心性 <b>${p.stats.mindset}</b></span>
            </div>
            <details class="status-details">
              <summary>详细状态</summary>
              <div class="tags compact-tags">${p.traits.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
              <div class="society-line compact-society">${state.mode === 'api' ? 'API 驱动' : '本地随机'} · 寿元 ${p.lifespan} · 🏛 ${esc(standing.name)} · 秩序 ${society.stability} / 民生 ${society.prosperity} · 影响×${standing.multiplier.toFixed(2)}</div>
            </details>
          </div>`;

      const current = state;
      const npcs = Object.values(current.characters).filter((c) => c.id !== current.playerId);
      const lastTimelineYear = current.timeline[current.timeline.length - 1]?.year;
      const hasNpcNews = npcs.some((n) => n.lastActionYear !== undefined && n.lastActionYear === lastTimelineYear);
      const npcHtml = npcs.length
        ? `<details class="panel npc-panel">
            <summary class="npc-summary"><span>同行者 · ${npcs.length} 人</span>${hasNpcNews ? '<span class="npc-new">有新动态</span>' : ''}</summary>
            <div class="npc-body">
              ${npcs.map((n) => {
                const dead = n.stats.health <= 0 || (n.lastAction ?? '').includes('坐化');
                const relations = Object.entries(n.relationships ?? {})
                  .filter(([id]) => id !== current.playerId && current.characters[id])
                  .map(([id, value]) => `${current.characters[id].name} ${value}`)
                  .join(' · ');
                return `
                  <div class="npc-row ${dead ? 'dead' : ''}">
                    <div class="npc-head"><strong>${esc(n.name)}</strong>${dead ? '<span class="npc-dead">已故</span>' : ''}<span class="npc-realm">${esc(scenario.realms[Math.min(n.realmIndex, scenario.realms.length - 1)])}</span><span class="npc-aff">好感 ${n.affinity ?? 50}</span></div>
                    <div class="npc-goal">目标：${esc(n.goal ?? '')}</div>
                    ${relations ? `<div class="npc-rel">关系：${esc(relations)}</div>` : ''}
                    <div class="npc-action">${n.lastActionYear !== undefined ? `第 ${n.lastActionYear} 年 · ` : ''}${esc(n.lastAction ?? '')}</div>
                  </div>`;
              }).join('')}
            </div>
          </details>`
        : '';

      const canBreak = state.status === 'playing' && p.realmIndex < scenario.realms.length - 1 && p.stats.spirit >= 30;
      root.innerHTML = `
        <div class="wrap ${state.autoPlay ? 'auto-wrap' : ''}">
          ${warning ? `<div class="panel storage-warning" role="alert">${esc(warning)}</div>` : ''}
          ${headerHtml}
          ${scene}
          ${!state.autoPlay ? renderHistory(state) : ''}
          ${npcHtml}
          <div class="row action-row">
            ${state.status === 'playing' && p.realmIndex < scenario.realms.length - 1
              ? `<button class="btn primary" data-action="breakthrough" ${canBreak ? '' : 'disabled'}>闭关突破（耗 30 灵力${p.stats.spirit < 30 ? '，灵力不足' : ''}）</button>`
              : ''}
            <details class="more-menu">
              <summary class="btn">更多</summary>
              <div class="more-body">
                ${state.status === 'playing' ? `<button class="btn" data-action="toggle-mode">${state.autoPlay ? '回到手动抉择' : '切换看海模式'}</button>` : ''}
                <button class="btn" data-action="restart">重开一局</button>
                <button class="btn" data-action="inventory">天赋与装备</button>
                <button class="btn" data-action="settings">API 设置</button>
              </div>
            </details>
          </div>
        </div>`;
    }

    root.querySelector('[data-action="start-local"]')?.addEventListener('click', () => start('local'));
    root.querySelector('[data-action="start-api"]')?.addEventListener('click', () => start('api'));
    root.querySelector('[data-action="start-auto-local"]')?.addEventListener('click', () => start('local', true));
    root.querySelector('[data-action="start-auto-api"]')?.addEventListener('click', () => start('api', true));
    root.querySelectorAll<HTMLButtonElement>('[data-action="set-time-unit"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const unit = btn.dataset.unit as TimeUnit;
        if (!TIME_UNITS.includes(unit)) return;
        selectedTimeUnit = unit;
        localStorage.setItem(TIME_UNIT_KEY, unit);
        render();
      });
    });
    root.querySelector('[data-action="worlds"]')?.addEventListener('click', () => {
      clearTimer();
      showWorlds = true;
      render();
    });
    root.querySelectorAll('[data-action="inventory"]').forEach((el) => {
      el.addEventListener('click', () => {
        clearTimer();
        showMeta = true;
        render();
      });
    });
    root.querySelector('[data-action="restart"]')?.addEventListener('click', () => {
      clearTimer();
      actionDraft = '';
      rewardSelection = [];
      session.restart();
    });
    root.querySelector('[data-action="breakthrough"]')?.addEventListener('click', () => {
      session.breakthrough();
    });
    root.querySelector('[data-action="toggle-auto"]')?.addEventListener('click', () => {
      if (!state) return;
      session.setPaused(!(state.paused ?? false));
    });
    root.querySelector('[data-action="speed"]')?.addEventListener('click', () => {
      speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
      refreshUi();
    });
    root.querySelector('[data-action="toggle-mode"]')?.addEventListener('click', () => {
      if (!state) return;
      void session.setAutoPlay(!state.autoPlay);
    });
    root.querySelector('[data-action="tap-next"]')?.addEventListener('click', () => {
      void session.stepAuto();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (btn.dataset.choice) void session.choose(btn.dataset.choice);
      });
    });
    const freeActionInput = root.querySelector<HTMLTextAreaElement>('[data-free-action]');
    freeActionInput?.addEventListener('input', () => {
      actionDraft = freeActionInput.value;
    });
    freeActionInput?.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        void submitFreeAction();
      }
    });
    root.querySelector('[data-action="submit-action"]')?.addEventListener('click', () => {
      void submitFreeAction();
    });
    root.querySelectorAll('[data-action="settings"]').forEach((el) => {
      el.addEventListener('click', () => openSettingsDialog());
    });
    root.querySelectorAll<HTMLInputElement>('[data-reward-id]').forEach((el) => {
      el.addEventListener('change', () => {
        const pending = meta.pendingReward;
        if (!pending) return;
        const id = el.dataset.rewardId!;
        if (el.checked) {
          if (rewardSelection.length < pending.pickCount && !rewardSelection.includes(id)) {
            rewardSelection = [...rewardSelection, id];
          }
        } else {
          rewardSelection = rewardSelection.filter((r) => r !== id);
        }
        render();
      });
    });
    root.querySelector('[data-action="claim-reward"]')?.addEventListener('click', () => {
      if (!meta.pendingReward) return;
      try {
        const runKey = meta.pendingReward.runKey;
        const claimed = claimReward(meta, rewardSelection);
        commitMeta({
          ...claimed,
          claimedRunKeys: [...(meta.claimedRunKeys ?? []).filter((k) => k !== runKey), runKey].slice(-100),
        });
        rewardSelection = [];
        render();
      } catch (err) {
        window.alert(err instanceof Error ? err.message : '领取失败');
      }
    });

    const timelineEl = root.querySelector<HTMLDivElement>('.timeline');
    if (timelineEl) timelineEl.scrollTop = timelineEl.scrollHeight;
  }

  async function submitFreeAction(): Promise<void> {
    const input = root.querySelector<HTMLTextAreaElement>('[data-free-action]');
    const text = (input?.value ?? actionDraft).trim();
    if (!text) return;
    actionDraft = text;
    const result = await session.submitAction(text);
    if (result.ok) {
      actionDraft = '';
      refreshUi();
    }
  }

  function renderFreeActionPanel(): string {
    if (!state || state.status !== 'playing' || state.autoPlay) return '';
    const actionBusy = snapshot.activity === 'action';
    return `
      <div class="panel free-action-panel">
        <div class="meta"><strong>自由行动</strong><span class="sub" style="margin:0">规则裁决 · AI / 模板叙述</span></div>
        <textarea data-free-action rows="2" maxlength="300" placeholder="输入你想做的事，例如：夜探城主府偷兵符" ${busy ? 'disabled' : ''}>${esc(actionDraft)}</textarea>
        <div class="row">
          <button class="btn primary" data-action="submit-action" ${busy ? 'disabled' : ''}>${actionBusy ? '判定中…' : '执行行动'}</button>
        </div>
        <div class="sub" style="margin:6px 0 0">行动会消耗${TIME_UNIT_COSTS[state.timeUnit ?? 'month']}，由规则决定成败；模型只负责理解意图与叙述，不决定数值。</div>
      </div>`;
  }

  function renderLastEcho(currentState: WorldState): string {
    const last = currentState.timeline[currentState.timeline.length - 1];
    if (!last) return '';
    const body = last.action
      ? `<p class="echo-narration">${esc(last.narration)}</p><div class="echo-check">${esc(last.outcome ?? '')}</div>`
      : `<p class="echo-outcome">${esc(last.outcome ?? last.narration)}</p>`;
    return `
      <section class="echo-panel">
        <div class="echo-label">上回余波</div>
        <div class="echo-title">${esc(last.title)}</div>
        ${body}
        ${last.social ? `<div class="echo-social">🏛 ${esc(last.social.summary)}</div>` : ''}
        ${last.deltas.length > 0 ? `<div class="deltas">${last.deltas.map((d) => `<span class="delta ${d.delta > 0 ? 'plus' : 'minus'}">${esc(d.label)} ${d.delta > 0 ? '+' : ''}${d.delta}</span>`).join('')}</div>` : ''}
        ${last.news?.length ? `<div class="echo-news">${last.news.map((n) => `<div>🍃 ${esc(n)}</div>`).join('')}</div>` : ''}
      </section>`;
  }

  function renderFateLog(currentState: WorldState): string {
    // 最新一条已在「上回余波」完整展示，长卷只呈现更早的简要记录。
    const recent = currentState.log.slice(0, -1).slice(-5).reverse();
    const olderCount = Math.max(0, currentState.log.length - 1 - recent.length);
    if (recent.length === 0 && olderCount === 0) return '';
    return `
      <div class="fate-section">
        <div class="fate-head"><span>命运长卷</span>${olderCount > 0 ? `<span class="fate-more">更早 ${olderCount} 条</span>` : ''}</div>
        <div class="log compact-log">${recent.map((l) => `<div><b>${formatDate(l.year, l.month, l.week, currentState.timeUnit ?? 'month')}</b> ${esc(l.text)}</div>`).join('')}</div>
      </div>`;
  }

  function renderHistory(currentState: WorldState): string {
    const last = currentState.timeline[currentState.timeline.length - 1];
    if (!last && currentState.log.length <= 1) return '';
    const deltaText = last?.deltas.length
      ? last.deltas.map((d) => `${d.label} ${d.delta > 0 ? '+' : ''}${d.delta}`).join(' · ')
      : '';
    const summary = last
      ? `命运长卷 · ${formatDate(last.year, last.month, last.week, currentState.timeUnit ?? 'month')} · ${last.title}`
      : '命运长卷';
    return `
      <details class="panel history-panel">
        <summary class="history-summary">
          <span class="history-title">${esc(summary)}</span>
          ${deltaText ? `<span class="history-deltas">${esc(deltaText)}</span>` : ''}
        </summary>
        <div class="history-body">
          ${last ? renderLastEcho(currentState) : ''}
          ${renderFateLog(currentState)}
        </div>
      </details>`;
  }

  function renderEndingCard(currentState: WorldState): string {
    const rank = currentState.endingRank;
    const society = getSociety(currentState);
    const rankClass = rank ? `rank-${rank.rank.toLowerCase()}` : '';
    return `
      <div class="panel ending-card ${rankClass}">
        <div class="ending-main">
          <div class="ending-rank">${esc(rank?.rank ?? '？')}</div>
          <div class="ending-info">
            <div class="ending-title">${esc(rank?.title ?? '未评级')}</div>
            ${rank?.secretTitle ? `<div class="secret-title">隐藏称号 · ${esc(rank.secretTitle)}</div>` : ''}
            <div class="ending-score">评分 ${rank?.score ?? 0}${rank?.bonus ? `（含隐藏 +${rank.bonus}）` : ''} · ${esc(currentState.endingRank ? rankStyleName(scenario) : '未评级')}</div>
          </div>
        </div>
        <p class="ending">${esc(currentState.ending ?? '本局已结束')}</p>
        <div class="ending-society">天下局势：秩序 ${society.stability} · 民生 ${society.prosperity}</div>
        ${rank ? `<div class="ending-reason">评定：${esc(rank.reason)}</div>` : ''}
      </div>
      ${renderRewardPanel()}`;
  }

  function renderRewardPanel(): string {
    const pending = meta.pendingReward;
    if (!pending) return '';
    const candidates = pending.candidateIds
      .map((id) => getTalentDef(id))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
    const equipDef = pending.equipmentDefId ? getEquipmentDef(pending.equipmentDefId) : undefined;
    const canClaim = rewardSelection.length === pending.pickCount;
    return `
      <div class="panel reward-panel">
        <div class="meta">
          <strong>本局机缘 · ${esc(pending.rank)} 级</strong>
          <span class="badge">${candidates.length} 选 ${pending.pickCount}</span>
        </div>
        <div class="sub" style="margin:8px 0">从下列天赋中选出 ${pending.pickCount} 个带入局外仓库（已选 ${rewardSelection.length}/${pending.pickCount}）</div>
        <div class="reward-list">
          ${candidates.map((def) => {
            const checked = rewardSelection.includes(def.id);
            return `
              <label class="reward-item">
                <input type="checkbox" data-reward-id="${esc(def.id)}" ${checked ? 'checked' : ''} ${!checked && rewardSelection.length >= pending.pickCount ? 'disabled' : ''} />
                <span class="reward-info">
                  <strong>${esc(def.name)}</strong>
                  <em class="tag">${esc(TALENT_CATEGORIES[def.category])}</em>
                  <span class="reward-desc">${esc(def.description)}</span>
                </span>
              </label>`;
          }).join('')}
        </div>
        ${equipDef ? `<div class="reward-equip">🎁 装备掉落：<strong>${esc(equipDef.name)}</strong>（${esc(RARITY_NAMES[equipDef.rarity])} · ${esc(SLOT_NAMES[equipDef.slot])}）<div class="sub" style="margin:2px 0 0">${esc(equipDef.description)}</div></div>` : ''}
        <div class="row">
          <button class="btn primary" data-action="claim-reward" ${canClaim ? '' : 'disabled'}>领取所选天赋</button>
          <button class="btn" data-action="inventory">查看仓库</button>
        </div>
      </div>`;
  }

  function renderAutoScene(): string {
    if (!state) return '';
    if (state.timeline.length === 0) {
      return `<div class="panel timeline"><p class="sub">${autoBusy ? '推演天机中……' : '轻触下方「让岁月流转」，开启这一生。'}</p></div>`;
    }
    const entries = state.timeline;
    const timeUnit = state.timeUnit ?? 'month';
    return `
      <div class="panel timeline">
        ${entries.map((entry, index) => {
          const isCurrent = index === entries.length - 1;
          return `
            <article class="tl-item ${isCurrent ? 'current' : ''}">
              <div class="tl-year">${formatDate(entry.year, entry.month, entry.week, timeUnit)} · ${entry.age} 岁 ${isCurrent ? '<span class="current-mark">◀ 当前</span>' : ''}</div>
              <div class="tl-title">${esc(entry.title)}</div>
              <p>${esc(entry.narration)}</p>
              ${entry.outcome ? `<p class="tl-outcome">${esc(entry.outcome)}</p>` : ''}
              ${entry.social ? `<div class="tl-social">🏛 ${esc(entry.social.summary)}</div>` : ''}
              ${entry.secret ? `<div class="tl-secret">✨ 隐藏分支「${esc(entry.secret)}」</div>` : ''}
              ${entry.news?.length ? `<div class="tl-news">${entry.news.map((n) => `<div>🍃 ${esc(n)}</div>`).join('')}</div>` : ''}
              ${entry.deltas.length > 0 ? `<div class="deltas">${entry.deltas.map((d) => `<span class="delta ${d.delta > 0 ? 'plus' : 'minus'}">${esc(d.label)} ${d.delta > 0 ? '+' : ''}${d.delta}</span>`).join('')}</div>` : ''}
            </article>`;
        }).join('')}
      </div>
      ${state.status === 'playing' ? `
        <button class="tap-flow" data-action="tap-next" ${autoBusy ? 'disabled' : ''}>
          ${autoBusy ? '岁月流转中…' : '轻触，让岁月流转'}
        </button>` : ''}`;
  }

  function openSettingsDialog(): void {
    const current = readApiSettings();
    const dialog = document.createElement('dialog');
    dialog.innerHTML = `
      <form method="dialog">
        <h3 style="margin-top:0">API 驱动设置（OpenAI 兼容）</h3>
        <label>Base URL</label>
        <input name="baseUrl" value="${esc(current.baseUrl)}" />
        <label>API Key（仅保存在本机浏览器）</label>
        <input name="apiKey" type="password" value="${esc(current.apiKey)}" />
        <label>模型名称</label>
        <input name="model" value="${esc(current.model)}" />
        <div class="row" style="justify-content:flex-end">
          <button class="btn" value="cancel">取消</button>
          <button class="btn primary" value="save">保存</button>
        </div>
      </form>`;
    dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'save') {
        const data = new FormData(dialog.querySelector('form')!);
        localStorage.setItem(API_KEY, JSON.stringify({
          baseUrl: String(data.get('baseUrl') ?? ''),
          apiKey: String(data.get('apiKey') ?? ''),
          model: String(data.get('model') ?? ''),
        }));
      }
      dialog.remove();
    });
    document.body.appendChild(dialog);
    dialog.showModal();
  }

  applySnapshot(session.getSnapshot());
  if (state && state.status === 'playing' && !state.autoPlay && !state.pending) {
    void session.resume();
  }
}
