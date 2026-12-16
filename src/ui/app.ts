import { ApiDriver, type ApiDriverConfig } from '../core/api-driver.js';
import type { ModeDriver } from '../core/driver.js';
import {
  applyAutoTurn,
  applyChoice,
  attemptBreakthrough,
  createGame,
  deleteGame,
  loadGame,
  loadGameResult,
  saveGame,
} from '../core/engine.js';
import { LocalDriver } from '../core/local-driver.js';
import type { Choice, GameMode, TurnPresentation, WorldState } from '../core/types.js';
import { rankStyleName, resolveRankStyle } from '../core/ranking.js';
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
  const restoredGame = loadGameResult(localStorage, SAVE_KEY);
  let state: WorldState | null = restoredGame.value;
  let storageWarning = restoredGame.error ?? '';
  let activeWorldId = state?.scenarioId ?? localStorage.getItem('simulation-game:active-world') ?? 'cultivation';
  let scenario = resolveScenario(activeWorldId);
  let showWorlds = false;
  let showMeta = false;
  const restoredMeta = loadMetaResult(localStorage);
  let meta: MetaProgress = restoredMeta.value ?? emptyMeta();
  if (restoredMeta.error) storageWarning = [storageWarning, restoredMeta.error].filter(Boolean).join(' ');
  let rewardSelection: string[] = [];
  let presentation: TurnPresentation | null = state?.pending ?? null;
  let busy = false;
  let autoBusy = false;
  let speed = 1;
  let timerId: number | undefined;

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
    return resolveRankStyle(scenario) as TalentScope;
  }

  function commitState(next: WorldState): void {
    state = next;
    const saved = saveGame(localStorage, SAVE_KEY, next);
    storageWarning = saved.ok ? '' : (saved.error ?? '存档写入失败');
    if (next.status === 'ended') ensurePendingReward();
  }

  function commitMeta(next: MetaProgress): void {
    meta = next;
    const saved = saveMeta(localStorage, next);
    if (!saved.ok) storageWarning = saved.error ?? '局外成长写入失败';
  }

  /** 每局结束自动生成一次待领取奖励（读档刷新不重抽）。 */
  function ensurePendingReward(): void {
    if (!state || state.status !== 'ended' || !state.endingRank) return;
    const runKey = `${state.scenarioId}:${state.seed}:${state.turn}:${state.mode}`;
    if (meta.claimedRunKeys?.includes(runKey)) return;
    if (meta.pendingReward?.runKey === runKey) return;
    try {
      commitMeta({ ...meta, pendingReward: generatePendingReward(state.endingRank.rank, scopeForScenario(), runKey) });
      rewardSelection = [];
    } catch (error) {
      storageWarning = error instanceof Error ? error.message : '奖励生成失败，当前单局存档不受影响。';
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
    if (!state || !state.autoPlay || state.paused || state.status === 'ended' || autoBusy) return;
    timerId = window.setTimeout(() => void stepAuto(), 2400 / speed);
  }

  async function stepAuto(): Promise<void> {
    if (!state || state.status === 'ended' || autoBusy) return;
    autoBusy = true;
    clearTimer();
    render();
    try {
      const driver = getDriver(state.mode);
      const { result, nextRngState } = await driver.presentAutoTurn(state, scenario);
      commitState(applyAutoTurn(state, result, nextRngState, scenario));
      presentation = null;
    } finally {
      autoBusy = false;
      render();
      scheduleAuto();
    }
  }

  async function refreshPresentation(): Promise<void> {
    if (!state || state.status === 'ended') return;
    // 已有待抉择事件（如刷新页面后恢复）时直接复用，不重抽。
    if (state.pending) {
      presentation = state.pending;
      render();
      return;
    }
    busy = true;
    render();
    try {
      const driver = getDriver(state.mode);
      const result = await driver.presentTurn(state, scenario);
      presentation = result.presentation;
      commitState({ ...state, rngState: result.nextRngState, pending: result.presentation });
    } catch (error) {
      storageWarning = error instanceof Error ? `回合生成失败：${error.message}` : '回合生成失败，请重试。';
    } finally {
      busy = false;
      render();
    }
  }

  function start(mode: GameMode, autoPlay = false): void {
    clearTimer();
    state = createGame(scenario, mode);
    state.autoPlay = autoPlay;
    meta = loadMeta(localStorage);
    state = applyLoadoutToState(state, meta);
    presentation = null;
    commitState(state);
    if (autoPlay) {
      render();
      scheduleAuto();
    } else {
      void refreshPresentation();
    }
  }

  function choose(choice: Choice): void {
    if (!state || !presentation || busy) return;
    commitState(applyChoice(state, choice, state.rngState, scenario));
    presentation = null;
    if (state.status === 'ended') {
      render();
    } else {
      void refreshPresentation();
    }
  }

  function breakthrough(): void {
    if (!state || busy || state.status !== 'playing') return;
    const player = state.characters[state.playerId];
    if (player.stats.spirit < 30) return;
    try {
      const result = attemptBreakthrough(state, scenario);
      commitState(result.state);
    } catch {
      return; // 已至最高境界
    }
    if (state.autoPlay) render();
    else void refreshPresentation();
  }

  function render(): void {
    if (showMeta) {
      clearTimer();
      mountMetaPanel(root, scopeForScenario(), () => {
        meta = loadMeta(localStorage);
        showMeta = false;
        render();
      });
      return;
    }
    if (showWorlds) {
      clearTimer();
      mountWorldManager(root, activeWorldId, (selectedId) => {
        activeWorldId = selectedId;
        scenario = resolveScenario(selectedId);
        showWorlds = false;
        render();
      });
      return;
    }
    if (!state) {
      root.innerHTML = `
        <div class="wrap">
          ${storageWarning ? `<div class="panel storage-warning" role="alert">${esc(storageWarning)}</div>` : ''}
          <h1>${esc(scenario.title)}</h1>
          <div class="sub">规则为基石，双模式驱动的文字人生模拟器</div>
          <div class="panel">
            <div class="meta">当前世界：${esc(scenario.title)}</div>
            <p class="sub" style="margin:8px 0 0">${esc(scenario.description)}</p>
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
              <span>无需逐回合点选，剧情与属性变化逐年浮现，静观一生起落。</span>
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
      const p = state.characters[state.playerId];
      const badge = presentation && !state.autoPlay
        ? `<span class="badge ${presentation.source === 'api' ? 'api' : ''}">${presentation.source === 'api' ? 'AI 生成' : '本地事件'}</span>`
        : '';
      const scene = state.status === 'ended'
        ? renderEndingCard(state)
        : state.autoPlay
          ? renderAutoScene()
          : `<div class="panel narration">
              <div class="meta"><h2 style="margin:0">${busy ? '推演天机中…' : esc(presentation?.title ?? '')}</h2>${badge}</div>
              <p>${busy ? '正在读取你的命数……' : esc(presentation?.narration ?? '')}</p>
            </div>
            <div class="choices">
              ${(presentation?.choices ?? []).map((c) => `<button class="choice" data-choice="${esc(c.id)}" ${busy ? 'disabled' : ''}>${esc(c.label)}</button>`).join('')}
            </div>`;

      const paused = state.paused ?? false;
      const playIcon = autoBusy ? '…' : paused ? '▶' : '⏸';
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
            <div class="tags">${p.traits.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
            <div class="compact-stats">
              <span>气血 <b>${p.stats.health}</b></span>
              <span>灵力 <b>${p.stats.spirit}</b></span>
              <span>悟性 <b>${p.stats.comprehension}</b></span>
              <span>心性 <b>${p.stats.mindset}</b></span>
            </div>
            <div class="hero-sub">⏳ 寿元 ${p.lifespan} · 第 ${state.year} 年 · ${state.mode === 'api' ? 'API 驱动' : '本地随机'}${paused ? ' · 已暂停' : ''}</div>
          </header>`
        : `<div class="meta">
            <span>《${esc(scenario.title)}》 · ${state.mode === 'api' ? 'API' : '本地'}</span>
            <span>${p.age} 岁 / 寿元 ${p.lifespan}</span>
          </div>
          <div class="panel">
            <div class="tags">${p.traits.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
            <div class="meta" style="margin-top:10px"><strong>第 ${state.year} 年 · ${esc(scenario.realms[p.realmIndex])}</strong></div>
            <div class="stats">
              <div class="stat"><b>${p.stats.health}</b><small>气血</small></div>
              <div class="stat"><b>${p.stats.spirit}</b><small>灵力</small></div>
              <div class="stat"><b>${p.stats.comprehension}</b><small>悟性</small></div>
              <div class="stat"><b>${p.stats.mindset}</b><small>心性</small></div>
            </div>
          </div>`;

      const current = state;
      const npcs = Object.values(current.characters).filter((c) => c.id !== current.playerId && !(c.lastAction ?? '').includes('坐化'));
      const npcHtml = npcs.length
        ? `<div class="panel npc-panel">
            <div class="sub" style="margin:0 0 8px">同行者</div>
            ${npcs.map((n) => `
              <div class="npc-row">
                <div class="npc-head"><strong>${esc(n.name)}</strong><span class="npc-realm">${esc(scenario.realms[Math.min(n.realmIndex, scenario.realms.length - 1)])}</span><span class="npc-aff">好感 ${n.affinity ?? 50}</span></div>
                <div class="npc-goal">目标：${esc(n.goal ?? '')}</div>
                <div class="npc-action">${esc(n.lastAction ?? '')}</div>
              </div>`).join('')}
          </div>`
        : '';

      const canBreak = state.status === 'playing' && p.realmIndex < scenario.realms.length - 1 && p.stats.spirit >= 30;
      root.innerHTML = `
        <div class="wrap ${state.autoPlay ? 'auto-wrap' : ''}">
          ${storageWarning ? `<div class="panel storage-warning" role="alert">${esc(storageWarning)}</div>` : ''}
          ${headerHtml}
          ${scene}
          ${npcHtml}
          <div class="row">
            ${state.status === 'playing' && p.realmIndex < scenario.realms.length - 1
              ? `<button class="btn primary" data-action="breakthrough" ${canBreak ? '' : 'disabled'}>闭关突破（耗 30 灵力${p.stats.spirit < 30 ? '，灵力不足' : ''}）</button>`
              : ''}
            ${state.status === 'playing' ? `<button class="btn" data-action="toggle-mode">${state.autoPlay ? '回到手动抉择' : '切换看海模式'}</button>` : ''}
            <button class="btn" data-action="restart">重开一局</button>
            <button class="btn" data-action="inventory">天赋与装备</button>
            <button class="btn" data-action="settings">API 设置</button>
          </div>
          ${!state.autoPlay ? `
            <div class="panel" style="margin-top:16px">
              <div class="sub" style="margin:0 0 6px">命运长卷</div>
              <div class="log">${[...state.log].reverse().map((l) => `<div>[第${l.year}年] ${esc(l.text)}</div>`).join('')}</div>
            </div>` : ''}
        </div>`;
    }

    root.querySelector('[data-action="start-local"]')?.addEventListener('click', () => start('local'));
    root.querySelector('[data-action="start-api"]')?.addEventListener('click', () => start('api'));
    root.querySelector('[data-action="start-auto-local"]')?.addEventListener('click', () => start('local', true));
    root.querySelector('[data-action="start-auto-api"]')?.addEventListener('click', () => start('api', true));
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
      state = null;
      presentation = null;
      const deleted = deleteGame(localStorage, SAVE_KEY);
      storageWarning = deleted.ok ? '' : (deleted.error ?? '存档删除失败');
      render();
    });
    root.querySelector('[data-action="breakthrough"]')?.addEventListener('click', breakthrough);
    root.querySelector('[data-action="toggle-auto"]')?.addEventListener('click', () => {
      if (autoBusy || !state) return;
      commitState({ ...state, paused: !(state.paused ?? false) });
      render();
      scheduleAuto();
    });
    root.querySelector('[data-action="speed"]')?.addEventListener('click', () => {
      speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
      render();
      scheduleAuto();
    });
    root.querySelector('[data-action="toggle-mode"]')?.addEventListener('click', () => {
      if (!state || busy) return;
      const nextAuto = !state.autoPlay;
      commitState({ ...state, autoPlay: nextAuto, paused: false });
      if (nextAuto) {
        render();
        scheduleAuto();
      } else {
        void refreshPresentation();
      }
    });
    root.querySelector('[data-action="tap-next"]')?.addEventListener('click', () => {
      if (!state || autoBusy) return;
      void stepAuto();
    });
    root.querySelectorAll<HTMLButtonElement>('[data-choice]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const choice = presentation?.choices.find((c) => c.id === btn.dataset.choice);
        if (choice) choose(choice);
      });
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
    if (!autoBusy) scheduleAuto();
  }

  function renderEndingCard(state: WorldState): string {
    const rank = state.endingRank;
    const rankClass = rank ? `rank-${rank.rank.toLowerCase()}` : '';
    return `
      <div class="panel ending-card ${rankClass}">
        <div class="ending-main">
          <div class="ending-rank">${esc(rank?.rank ?? '？')}</div>
          <div class="ending-info">
            <div class="ending-title">${esc(rank?.title ?? '未评级')}</div>
            ${rank?.secretTitle ? `<div class="secret-title">隐藏称号 · ${esc(rank.secretTitle)}</div>` : ''}
            <div class="ending-score">评分 ${rank?.score ?? 0}${rank?.bonus ? `（含隐藏 +${rank.bonus}）` : ''} · ${esc(state.endingRank ? rankStyleName(scenario) : '未评级')}</div>
          </div>
        </div>
        <p class="ending">${esc(state.ending ?? '本局已结束')}</p>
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
    return `
      <div class="panel timeline">
        ${entries.map((entry, index) => {
          const isCurrent = index === entries.length - 1;
          return `
            <article class="tl-item ${isCurrent ? 'current' : ''}">
              <div class="tl-year">${entry.age} 岁 ${isCurrent ? '<span class="current-mark">◀ 当前</span>' : ''}</div>
              <div class="tl-title">${esc(entry.title)}</div>
              <p>${esc(entry.narration)}</p>
              ${entry.outcome ? `<p class="tl-outcome">${esc(entry.outcome)}</p>` : ''}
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

  if (state?.status === 'ended') ensurePendingReward();
  if (state && state.status === 'playing' && !state.autoPlay) {
    void refreshPresentation();
  } else {
    render();
  }
}
