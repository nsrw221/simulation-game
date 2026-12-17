import { ApiDriver, type ApiDriverConfig, type NarrativeEnhancementFacts } from '../core/api-driver.js';
import type { ModeDriver } from '../core/driver.js';
import { LocalDriver } from '../core/local-driver.js';
import { isCharacterDead } from '../core/rules.js';
import { GameSession, type SessionSnapshot } from '../core/session.js';
import type { GameMode, TimeUnit, WorldState } from '../core/types.js';
import { rankStyleName, resolveRankStyle } from '../core/ranking.js';
import { getSociety, getSocialStanding } from '../core/society.js';
import { lifespanLabel, scenarioAttributes } from '../core/attributes.js';
import {
  formatDate, TIME_UNIT_COSTS, TIME_UNIT_LABELS, TIME_UNITS,
} from '../core/time.js';
import {
  applyLoadoutToState,
  claimReward,
  deleteMeta,
  emptyMeta,
  ensurePreparedReward,
  findPendingReward,
  getCurrentPendingReward,
  isRewardClaimed,
  loadMetaResult,
  markPendingRewardReady,
  saveMeta,
  type MetaProgress,
} from '../core/meta.js';
import type { StorageReadResult, StorageReadStatus, StorageWriteResult } from '../core/storage.js';
import { TALENT_CATEGORIES, getTalentDef, type TalentScope } from '../core/talents.js';
import { RARITY_NAMES, SLOT_NAMES, getEquipmentDef } from '../core/equipment.js';
import { mountMetaPanel } from './meta-panel.js';
import { mountWorldManager, resolveScenario } from './world-editor.js';

const SAVE_KEY = 'simulation-game:save:v1';
const API_KEY = 'simulation-game:api:v1';
const TIME_UNIT_KEY = 'simulation-game:time-unit';

type NarrativeMode = 'off' | 'manual' | 'auto';

interface ApiSettings {
  baseUrl: string;
  apiKey: string;
  model: string;
  narrativeMode: NarrativeMode;
}

function normalizeNarrativeMode(value: unknown): NarrativeMode {
  return value === 'off' || value === 'auto' ? value : 'manual';
}

interface NarrativeTarget {
  key: string;
  kind: 'pending' | 'timeline';
  title: string;
  narration: string;
  choices?: string[];
  outcome?: string;
}

/** 只对本地事件开放 AI 叙事增强；键同时绑定 runId、回合与当前事件/时间线条目。 */
function narrativeTargetFor(state: WorldState): NarrativeTarget | undefined {
  if (state.status !== 'playing' || state.mode !== 'local') return undefined;
  const runKey = state.runId ?? state.scenarioId;
  if (!state.autoPlay && state.pending?.source === 'local') {
    const pending = state.pending;
    return {
      key: `${runKey}:${state.turn}:pending:${pending.eventId ?? pending.title}`,
      kind: 'pending',
      title: pending.title,
      narration: pending.narration,
      choices: pending.choices.map((choice) => choice.label),
    };
  }
  if (state.autoPlay && state.timeline.length > 0) {
    const index = state.timeline.length - 1;
    const entry = state.timeline[index];
    return {
      key: `${runKey}:${state.turn}:timeline:${index}:${entry.eventId ?? entry.title}`,
      kind: 'timeline',
      title: entry.title,
      narration: entry.narration,
      ...(entry.outcome ? { outcome: entry.outcome } : {}),
    };
  }
  return undefined;
}

const defaultApiSettings: ApiSettings = {
  baseUrl: 'https://api.deepseek.com/v1',
  apiKey: '',
  model: 'deepseek-flash',
  narrativeMode: 'manual',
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
  let metaStorageStatus: StorageReadStatus = restoredMeta.status;

  let speed = 1;
  let timerId: number | undefined;
  let busy = false;
  let autoBusy = false;
  let narrativeStateKey: string | undefined;
  let narrativeEnhancement: { key: string; text: string } | undefined;
  let narrativeNotice = '';
  let narrativeBusyKey: string | undefined;
  let narrativeRequestSeq = 0;
  let narrativeController: AbortController | undefined;
  let narrativeMode: NarrativeMode = 'manual';
  let narrativeView: 'enhanced' | 'original' = 'enhanced';
  const autoAttemptedKeys = new Set<string>();

  function readApiSettings(): ApiSettings {
    try {
      const stored = JSON.parse(localStorage.getItem(API_KEY) ?? '{}') as Partial<ApiSettings>;
      return {
        ...defaultApiSettings,
        ...stored,
        narrativeMode: normalizeNarrativeMode(stored.narrativeMode),
      };
    } catch {
      return { ...defaultApiSettings };
    }
  }

  narrativeMode = readApiSettings().narrativeMode;

  function getDriver(mode: GameMode): ModeDriver {
    if (mode === 'local') return new LocalDriver();
    const { baseUrl, apiKey, model } = readApiSettings();
    const config: ApiDriverConfig = { baseUrl, apiKey, model, fallbackToLocal: true };
    return new ApiDriver(config);
  }

  function syncNarrativeState(current: WorldState | null): void {
    const key = current ? narrativeTargetFor(current)?.key : undefined;
    if (key === narrativeStateKey) return;
    narrativeStateKey = key;
    narrativeRequestSeq++;
    narrativeController?.abort();
    narrativeController = undefined;
    narrativeBusyKey = undefined;
    narrativeEnhancement = undefined;
    narrativeNotice = '';
    narrativeView = 'enhanced';
  }

  function renderNarrativeEnhancementControl(target: NarrativeTarget | undefined): string {
    if (!target || narrativeMode === 'off') return '';
    const busy = narrativeBusyKey === target.key;
    const enhanced = narrativeEnhancement?.key === target.key;
    const label = busy ? 'AI 增强中…' : enhanced ? '重新生成增强' : (target.kind === 'pending' ? 'AI 增强本回合' : 'AI 增强最近一回合');
    const viewLabel = narrativeView === 'enhanced' ? '查看本地原文' : '查看 AI 增强';
    return `
      <div class="row narrative-enhance-row" style="justify-content:flex-start;margin-top:10px">
        <button class="btn" type="button" data-action="enhance-narrative" ${busy ? 'disabled' : ''}>${label}</button>
        ${enhanced && !busy ? `<button class="btn" type="button" data-action="toggle-narrative-view">${viewLabel}</button>` : ''}
        ${enhanced ? `<span class="badge api">${narrativeView === 'enhanced' ? 'AI 增强' : '本地原文'}</span>` : ''}
        <span class="sub" style="margin:0">本地叙事增强：${narrativeMode === 'auto' ? '自动' : '手动'}</span>
      </div>
      ${narrativeNotice ? `<div class="sub" role="status" data-narrative-notice style="margin:4px 0 0">${esc(narrativeNotice)}</div>` : ''}`;
  }

  /** 只抽取玩家当前能看到的公开上下文；不放隐藏分支、未来事件或未揭示秘密。 */
  function narrativeFactsFor(current: WorldState, target: NarrativeTarget): NarrativeEnhancementFacts {
    const player = current.characters[current.playerId];
    const eventText = `${target.title}\n${target.narration}\n${target.outcome ?? ''}`;
    const relatedCharacters = Object.values(current.characters)
      .filter((character) => character.id !== current.playerId && eventText.includes(character.name))
      .slice(0, 3)
      .map((character) => {
        const knownMemories = character.memory
          .filter((line) => line.includes(player.name))
          .slice(-2);
        const relationships = Object.entries(character.relationships ?? {})
          .filter(([id]) => current.characters[id])
          .map(([id, value]) => `${current.characters[id].name} ${value}`)
          .slice(0, 4);
        return {
          name: character.name,
          ...(character.goal ? { goal: character.goal } : {}),
          ...(typeof character.affinity === 'number' ? { affinity: character.affinity } : {}),
          ...(character.lastAction ? { lastAction: character.lastAction } : {}),
          ...(relationships.length ? { relationships } : {}),
          ...(knownMemories.length ? { knownMemories } : {}),
        };
      });
    const pastEntries = target.kind === 'timeline' ? current.timeline.slice(0, -1) : current.timeline;
    const history = pastEntries.slice(-3).map((entry) => {
      const text = `${entry.title}：${entry.outcome ?? entry.narration}`;
      return text.length > 180 ? `${text.slice(0, 177)}…` : text;
    });
    const world = [scenario.title, scenario.description, scenario.world?.background]
      .filter(Boolean).join('\n\n').trim();
    return {
      title: target.title,
      narration: target.narration,
      ...(target.choices ? { choices: target.choices } : {}),
      ...(target.outcome ? { outcome: target.outcome } : {}),
      ...(world ? { world: world.slice(0, 4000) } : {}),
      time: formatDate(current.year, current.month, current.week, current.timeUnit ?? 'month'),
      player: {
        name: player.name,
        age: player.age,
        stage: scenario.realms[player.realmIndex] ?? scenario.realms[scenario.realms.length - 1] ?? '',
        ...(player.traits.length ? { traits: player.traits.slice(0, 6) } : {}),
        ...(player.memory.length ? { memory: player.memory.slice(-3) } : {}),
      },
      ...(relatedCharacters.length ? { relatedCharacters } : {}),
      ...(history.length ? { history } : {}),
    };
  }

  async function requestNarrativeEnhancement(): Promise<void> {
    if (narrativeMode === 'off') return;
    const current = session.getState();
    if (!current) return;
    const target = narrativeTargetFor(current);
    if (!target) return;
    narrativeController?.abort();
    const controller = new AbortController();
    const requestId = ++narrativeRequestSeq;
    narrativeController = controller;
    narrativeBusyKey = target.key;
    narrativeEnhancement = undefined;
    narrativeNotice = '';
    render();
    try {
      const { baseUrl, apiKey, model } = readApiSettings();
      const driver = new ApiDriver({ baseUrl, apiKey, model, fallbackToLocal: false });
      const text = await driver.enhanceNarration(narrativeFactsFor(current, target), controller.signal);
      if (requestId !== narrativeRequestSeq || controller.signal.aborted) return;
      const now = session.getState();
      const nowTarget = now ? narrativeTargetFor(now) : undefined;
      if (!nowTarget || nowTarget.key !== target.key) return;
      narrativeEnhancement = { key: target.key, text };
      narrativeView = 'enhanced';
      narrativeNotice = 'AI 叙事增强已应用；事件事实、选项与规则结果未变。';
    } catch (error) {
      if (requestId !== narrativeRequestSeq || controller.signal.aborted) return;
      const now = session.getState();
      const nowTarget = now ? narrativeTargetFor(now) : undefined;
      if (!nowTarget || nowTarget.key !== target.key) return;
      const reason = error instanceof Error ? error.message : '未知错误';
      narrativeNotice = `AI 增强失败，已保留本地原文：${reason}`;
    } finally {
      if (requestId === narrativeRequestSeq) {
        narrativeBusyKey = undefined;
        narrativeController = undefined;
        render();
      }
    }
  }

  function maybeAutoEnhanceNarrative(): void {
    if (narrativeMode !== 'auto') return;
    const current = session.getState();
    if (!current || current.autoPlay) return;
    const target = narrativeTargetFor(current);
    if (!target || target.kind !== 'pending') return;
    if (narrativeBusyKey === target.key || narrativeEnhancement?.key === target.key) return;
    if (autoAttemptedKeys.has(target.key)) return;
    autoAttemptedKeys.add(target.key);
    void requestNarrativeEnhancement();
  }

  function applyNarrativeSettings(): void {
    const nextMode = normalizeNarrativeMode(readApiSettings().narrativeMode);
    const changed = nextMode !== narrativeMode;
    narrativeMode = nextMode;
    if (nextMode === 'off' && changed) {
      narrativeRequestSeq++;
      narrativeController?.abort();
      narrativeController = undefined;
      narrativeBusyKey = undefined;
      narrativeEnhancement = undefined;
      narrativeNotice = '';
      narrativeView = 'enhanced';
    }
    render();
    maybeAutoEnhanceNarrative();
  }

  function scopeForScenario(): TalentScope {
    return resolveRankStyle(session.getScenario()) as TalentScope;
  }

  function commitMeta(next: MetaProgress): StorageWriteResult {
    const saved = saveMeta(localStorage, next);
    if (saved.ok) {
      meta = next;
      metaStorageStatus = 'ok';
      metaWarning = '';
    } else {
      metaWarning = saved.error ?? '局外成长写入失败';
    }
    return saved;
  }

  function reloadMetaFromStorage(): StorageReadResult<MetaProgress> {
    const loaded = loadMetaResult(localStorage);
    metaStorageStatus = loaded.status;
    meta = loaded.value ?? emptyMeta();
    metaWarning = loaded.error ?? '';
    return loaded;
  }

  /** 结局奖励先写 meta 队列；失败时由调用方阻止本局状态提交。 */
  function prepareEndingReward(target: WorldState | null): StorageWriteResult {
    if (!target || target.status !== 'ended' || !target.endingRank) return { ok: true };
    if (!target.runId) return { ok: false, error: '结局缺少稳定 runId，无法记录奖励。' };
    if (metaStorageStatus === 'corrupted') {
      return { ok: false, error: '局外档案损坏，请先重置局外档案。' };
    }
    const hadPending = getCurrentPendingReward(meta) !== undefined;
    try {
      const ensured = ensurePreparedReward(meta, target.endingRank.rank, scopeForScenario(), target.runId);
      if (!ensured.created) return { ok: true };
      const saved = commitMeta(ensured.meta);
      if (saved.ok && !hadPending) rewardSelection = [];
      return saved;
    } catch (error) {
      const message = error instanceof Error ? error.message : '奖励生成失败，当前单局存档不受影响。';
      metaWarning = message;
      return { ok: false, error: message };
    }
  }

  /** 结局单局存档已经落盘后，才把对应的准备奖励变为可领取。 */
  function finalizeEndingReward(target: WorldState | null): StorageWriteResult {
    if (!target || target.status !== 'ended' || !target.runId) return { ok: true };
    if (metaStorageStatus === 'corrupted') return { ok: false, error: '局外档案损坏，无法确认结局奖励。' };
    const existing = findPendingReward(meta, target.runId);
    if (!existing || existing.status !== 'prepared') return { ok: true };
    const saved = commitMeta(markPendingRewardReady(meta, target.runId));
    if (!saved.ok) {
      metaWarning = saved.error ?? '结局奖励确认写入失败';
      return { ok: false, error: metaWarning };
    }
    return saved;
  }

  /** 当前结局已从存档恢复或已成功提交时，确保奖励存在并完成确认。 */
  function syncEndingReward(target: WorldState | null): void {
    if (!target || target.status !== 'ended' || metaStorageStatus === 'corrupted') return;
    prepareEndingReward(target);
    finalizeEndingReward(target);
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
    syncNarrativeState(next.state);
    syncEndingReward(next.state);
    render();
    scheduleAuto();
    maybeAutoEnhanceNarrative();
  }

  session = new GameSession({
    storage: localStorage,
    saveKey: SAVE_KEY,
    resolveScenario,
    initialWorldId,
    createDriver: getDriver,
    onBeforeEndingCommit: (ended) => prepareEndingReward(ended),
    onStateCommitted: (committed) => {
      if (committed?.status === 'ended' && metaStorageStatus !== 'corrupted') finalizeEndingReward(committed);
    },
  });
  snapshot = session.getSnapshot();
  state = snapshot.state;
  scenario = snapshot.scenario;
  activeWorldId = state?.scenarioId ?? initialWorldId;
  busy = snapshot.activity === 'turn' || snapshot.activity === 'action';
  autoBusy = snapshot.activity === 'auto';
  session.subscribe(applySnapshot);
  syncEndingReward(state);

  function start(mode: GameMode, autoPlay = false): void {
    if (snapshot.loadStatus === 'corrupted' || metaStorageStatus === 'corrupted') {
      render();
      return;
    }
    const loaded = loadMetaResult(localStorage);
    metaStorageStatus = loaded.status;
    if (loaded.status === 'corrupted') {
      meta = emptyMeta();
      metaWarning = loaded.error ?? '局外档案损坏，请重置局外档案。';
      render();
      return;
    }
    meta = loaded.value ?? emptyMeta();
    metaWarning = loaded.error ?? '';
    actionDraft = '';
    void session.start(mode, autoPlay, (next) =>
      applyLoadoutToState({ ...next, timeUnit: selectedTimeUnit, week: 1 }, meta));
  }

  function storageWarningHtml(warningText: string): string {
    if (!warningText) return '';
    const buttons: string[] = [];
    if (snapshot.loadStatus === 'corrupted') {
      buttons.push('<button class="btn" data-action="reset-corrupted-save">重置损坏存档</button>');
    }
    if (metaStorageStatus === 'corrupted') {
      buttons.push('<button class="btn" data-action="reset-corrupted-meta">重置局外档案</button>');
    }
    return `<div class="panel storage-warning" role="alert">${esc(warningText)}${buttons.length ? `<div class="row">${buttons.join('')}</div>` : ''}</div>`;
  }

  function render(): void {
    if (showMeta) {
      clearTimer();
      mountMetaPanel(root, scopeForScenario(), () => {
        reloadMetaFromStorage();
        showMeta = false;
        refreshUi();
      }, { initialMeta: meta, commitMeta });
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
    const warning = [...new Set([snapshot.warning, metaWarning].filter((text): text is string => Boolean(text)))].join(' ');
    const storageBlocked = snapshot.loadStatus === 'corrupted' || metaStorageStatus === 'corrupted';
    const metaBlocked = metaStorageStatus === 'corrupted';
    if (!state) {
      root.innerHTML = `
        <div class="wrap">
          ${storageWarningHtml(warning)}
          <h1>${esc(scenario.title)}</h1>
          <div class="sub">Alpha 技术试玩版 · 本地优先 · AI 可选的文字人生模拟器</div>
          <div class="panel alpha-notice" role="note">
            <strong>Alpha 技术试玩版 · 试玩说明</strong>
            <span>本地模式无需 API Key 即可完整游玩；API 模式需自行提供 OpenAI 兼容接口与 Key。单局存档、天赋装备与 API 设置仅保存在当前浏览器的本地存储中，<b>不同设备或不同域名之间不会自动同步</b>，清除浏览器站点数据会丢失进度。</span>
          </div>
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
            <button class="mode-card" data-action="start-local" ${storageBlocked ? 'disabled' : ''}>
              <strong>本地随机模式（免 Key）</strong>
              <span>从手写事件池中加权抽取剧情，每回合亲自抉择，规则结算。</span>
            </button>
            <button class="mode-card" data-action="start-api" ${storageBlocked ? 'disabled' : ''}>
              <strong>API 驱动模式</strong>
              <span>由大模型按当前属性与世界状态生成剧情，服务异常时自动回退本地事件。</span>
            </button>
            <div class="mode-card">
              <strong>看海模式 · 岁月自动流转</strong>
              <span>无需逐回合点选，剧情与属性变化按所选节奏自动浮现，静观一生起落。</span>
              <div class="row">
                <button class="btn primary" data-action="start-auto-local" ${storageBlocked ? 'disabled' : ''}>本地看海</button>
                <button class="btn" data-action="start-auto-api" ${storageBlocked ? 'disabled' : ''}>API 看海</button>
              </div>
            </div>
          </div>
          <div class="row">
            <button class="btn primary" data-action="worlds">世界观 / 剧情模块</button>
            <button class="btn" data-action="inventory" ${metaBlocked ? 'disabled' : ''}>天赋与装备</button>
            <button class="btn" data-action="settings">API 设置</button>
          </div>
        </div>`;
    } else {
      const presentation = state.pending ?? null;
      const p = state.characters[state.playerId];
      const attrDefs = scenarioAttributes(scenario);
      const statsBar = attrDefs.map((attr) => `<span>${esc(attr.label)} <b>${p.stats[attr.key]}</b></span>`).join('');
      const lifeLabel = lifespanLabel(scenario);
      const narrativeTarget = narrativeTargetFor(state);
      const enhancedNarrative = narrativeTarget?.kind === 'pending' && narrativeMode !== 'off'
        && narrativeEnhancement?.key === narrativeTarget.key && narrativeView === 'enhanced'
        ? narrativeEnhancement.text : undefined;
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
              <p>${busy ? manualText : esc(enhancedNarrative ?? presentation?.narration ?? '')}</p>
              ${!busy ? renderNarrativeEnhancementControl(narrativeTarget) : ''}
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
              ${statsBar}
            </div>
            <details class="status-details">
              <summary>详细状态</summary>
              <div class="tags">${p.traits.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
              <div class="hero-sub">⏳ ${esc(lifeLabel)} ${p.lifespan} · ${formatDate(state.year, state.month, state.week, state.timeUnit ?? 'month')} · ${state.mode === 'api' ? 'API 驱动' : '本地随机'}${paused ? ' · 已暂停' : ''} · 每${TIME_UNIT_COSTS[state.timeUnit ?? 'month']}推进 · 🏛 ${esc(standing.name)} · 秩序 ${society.stability} / 民生 ${society.prosperity} · 影响×${standing.multiplier.toFixed(2)}</div>
            </details>
          </header>`
        : `<div class="panel compact-status">
            <div class="compact-top">
              <span class="compact-title">《${esc(scenario.title)}》 · ${state.mode === 'api' ? 'API' : '本地'}</span>
              <span class="compact-meta">${formatDate(state.year, state.month, state.week, state.timeUnit ?? 'month')} · ${esc(scenario.realms[p.realmIndex])} · ${p.age} 岁 / ${esc(lifeLabel)} ${p.lifespan}</span>
            </div>
            <div class="compact-stats compact-inline">
              ${statsBar}
            </div>
            <details class="status-details">
              <summary>详细状态</summary>
              <div class="tags compact-tags">${p.traits.map((t) => `<span class="tag">${esc(t)}</span>`).join('')}</div>
              <div class="society-line compact-society">${state.mode === 'api' ? 'API 驱动' : '本地随机'} · ${esc(lifeLabel)} ${p.lifespan} · 🏛 ${esc(standing.name)} · 秩序 ${society.stability} / 民生 ${society.prosperity} · 影响×${standing.multiplier.toFixed(2)}</div>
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
                const dead = isCharacterDead(n);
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

      const canBreak = state.status === 'playing' && scenario.allowBreakthrough !== false
        && p.realmIndex < scenario.realms.length - 1 && p.stats.spirit >= 30;
      root.innerHTML = `
        <div class="wrap ${state.autoPlay ? 'auto-wrap' : ''}">
          ${storageWarningHtml(warning)}
          ${headerHtml}
          ${scene}
          ${!state.autoPlay ? renderHistory(state) : ''}
          ${npcHtml}
          <div class="row action-row">
            ${state.status === 'playing' && scenario.allowBreakthrough !== false && p.realmIndex < scenario.realms.length - 1
              ? `<button class="btn primary" data-action="breakthrough" ${canBreak ? '' : 'disabled'}>闭关突破（耗 30 灵力${p.stats.spirit < 30 ? '，灵力不足' : ''}）</button>`
              : ''}
            <details class="more-menu">
              <summary class="btn">更多</summary>
              <div class="more-body">
                ${state.status === 'playing' ? `<button class="btn" data-action="toggle-mode">${state.autoPlay ? '回到手动抉择' : '切换看海模式'}</button>` : ''}
                <button class="btn" data-action="restart">重开一局</button>
                <button class="btn" data-action="inventory" ${metaBlocked ? 'disabled' : ''}>天赋与装备</button>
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
    root.querySelector('[data-action="reset-corrupted-save"]')?.addEventListener('click', () => {
      clearTimer();
      const removed = session.restart();
      if (!removed.ok) window.alert(removed.error ?? '重置损坏存档失败');
      render();
    });
    root.querySelector('[data-action="reset-corrupted-meta"]')?.addEventListener('click', () => {
      const removed = deleteMeta(localStorage);
      if (!removed.ok) {
        metaWarning = removed.error ?? '重置局外档案失败';
        render();
        return;
      }
      meta = emptyMeta();
      metaStorageStatus = 'empty';
      metaWarning = '';
      rewardSelection = [];
      if (state?.status === 'ended') syncEndingReward(state);
      render();
    });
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
    root.querySelectorAll<HTMLButtonElement>('[data-action="enhance-narrative"]').forEach((btn) => {
      btn.addEventListener('click', () => { void requestNarrativeEnhancement(); });
    });
    root.querySelectorAll<HTMLButtonElement>('[data-action="toggle-narrative-view"]').forEach((btn) => {
      btn.addEventListener('click', () => {
        if (narrativeEnhancement) {
          narrativeView = narrativeView === 'enhanced' ? 'original' : 'enhanced';
          render();
        }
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
        const pending = getCurrentPendingReward(meta);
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
      const pending = getCurrentPendingReward(meta);
      if (!pending) return;
      if (isRewardClaimed(meta, pending.runId)) {
        rewardSelection = [];
        render();
        return;
      }
      try {
        const claimed = claimReward(meta, rewardSelection, pending.runId);
        const saved = commitMeta(claimed);
        if (!saved.ok) {
          window.alert(saved.error ?? '奖励保存失败，请重试。');
          render();
          return;
        }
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
      ${renderRewardPanel(currentState)}`;
  }

  function renderRewardPanel(currentState: WorldState): string {
    const pending = getCurrentPendingReward(meta);
    if (!pending) return '';
    const queuedCount = meta.pendingRewards?.filter((reward) => reward.status !== 'prepared').length ?? 0;
    const extraRewards = Math.max(0, queuedCount - 1);
    const candidates = pending.candidateIds
      .map((id) => getTalentDef(id))
      .filter((d): d is NonNullable<typeof d> => Boolean(d));
    const equipDef = pending.equipmentDefId ? getEquipmentDef(pending.equipmentDefId) : undefined;
    const canClaim = rewardSelection.length === pending.pickCount;
    return `
      <div class="panel reward-panel">
        <div class="meta">
          <strong>${pending.runId === currentState.runId ? '本局机缘' : '往期未领机缘'} · ${esc(pending.rank)} 级</strong>
          <span class="badge">${candidates.length} 选 ${pending.pickCount}${extraRewards > 0 ? ` · 另有 ${extraRewards} 份` : ''}</span>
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
    const narrativeTarget = narrativeTargetFor(state);
    return `
      <div class="panel timeline">
        ${entries.map((entry, index) => {
          const isCurrent = index === entries.length - 1;
          const narration = isCurrent && narrativeTarget?.kind === 'timeline' && narrativeMode !== 'off'
            && narrativeEnhancement?.key === narrativeTarget.key && narrativeView === 'enhanced'
            ? narrativeEnhancement.text : entry.narration;
          return `
            <article class="tl-item ${isCurrent ? 'current' : ''}">
              <div class="tl-year">${formatDate(entry.year, entry.month, entry.week, timeUnit)} · ${entry.age} 岁 ${isCurrent ? '<span class="current-mark">◀ 当前</span>' : ''}</div>
              <div class="tl-title">${esc(entry.title)}</div>
              <p>${esc(narration)}</p>
              ${entry.outcome ? `<p class="tl-outcome">${esc(entry.outcome)}</p>` : ''}
              ${entry.social ? `<div class="tl-social">🏛 ${esc(entry.social.summary)}</div>` : ''}
              ${entry.secret ? `<div class="tl-secret">✨ 隐藏分支「${esc(entry.secret)}」</div>` : ''}
              ${entry.news?.length ? `<div class="tl-news">${entry.news.map((n) => `<div>🍃 ${esc(n)}</div>`).join('')}</div>` : ''}
              ${entry.deltas.length > 0 ? `<div class="deltas">${entry.deltas.map((d) => `<span class="delta ${d.delta > 0 ? 'plus' : 'minus'}">${esc(d.label)} ${d.delta > 0 ? '+' : ''}${d.delta}</span>`).join('')}</div>` : ''}
            </article>`;
        }).join('')}
      </div>
      ${renderNarrativeEnhancementControl(narrativeTarget)}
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
        <div class="sub">OpenAI 兼容地址，通常需要包含 /v1，例如 https://api.deepseek.com/v1。</div>
        <label>API Key（由你自行提供，仅保存在本机浏览器）</label>
        <input name="apiKey" type="password" value="${esc(current.apiKey)}" />
        <div class="sub">本项目无后端，Key 不会上传至游戏服务器，仅在你发起 API 请求时直接发送给所填写的服务商；请确认你信任该服务商。</div>
        <label>模型名称（可手填或从拉取列表选择）</label>
        <input name="model" value="${esc(current.model)}" />
        <div class="row" style="justify-content:flex-start;margin:6px 0 0">
          <button class="btn" type="button" data-action="fetch-models">拉取模型列表</button>
        </div>
        <div data-api-model-picker hidden>
          <label>可用模型（来自当前 API）</label>
          <select data-api-model-select aria-label="可用模型"></select>
        </div>
        <label>本地事件 AI 叙事</label>
        <select name="narrativeMode">
          <option value="off" ${current.narrativeMode === 'off' ? 'selected' : ''}>关闭：只用本地叙事</option>
          <option value="manual" ${current.narrativeMode === 'manual' ? 'selected' : ''}>手动：点击按钮增强（默认）</option>
          <option value="auto" ${current.narrativeMode === 'auto' ? 'selected' : ''}>自动：本地事件后台增强</option>
        </select>
        <div class="sub">存档与设置只写入当前浏览器的本地存储，不同设备或不同域名之间不自动同步。自动模式只增强本地手动回合；看海不自动请求，暂停时可手动增强。</div>
        <p class="sub" data-api-test-status aria-live="polite"></p>
        <div class="row" style="justify-content:flex-end">
          <button class="btn" type="button" data-action="test-api">测试连接</button>
          <button class="btn" type="button" data-action="cancel-api">取消</button>
          <button class="btn primary" type="submit" value="save">保存</button>
        </div>
      </form>`;
    const form = dialog.querySelector('form')!;
    const status = dialog.querySelector<HTMLElement>('[data-api-test-status]');
    const modelInput = form.querySelector<HTMLInputElement>('input[name="model"]')!;
    const modelPicker = dialog.querySelector<HTMLElement>('[data-api-model-picker]')!;
    const modelSelect = dialog.querySelector<HTMLSelectElement>('[data-api-model-select]')!;
    modelSelect.addEventListener('change', () => {
      modelInput.value = modelSelect.value;
    });
    dialog.querySelector<HTMLButtonElement>('[data-action="fetch-models"]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      const data = new FormData(form);
      const config: ApiDriverConfig = {
        baseUrl: String(data.get('baseUrl') ?? ''),
        apiKey: String(data.get('apiKey') ?? ''),
        model: String(data.get('model') ?? ''),
        fallbackToLocal: false,
      };
      button.disabled = true;
      if (status) status.textContent = '正在拉取模型列表…';
      try {
        const ids = await new ApiDriver(config).listModels();
        modelSelect.replaceChildren(...ids.map((id) => {
          const option = document.createElement('option');
          option.value = id;
          option.textContent = id;
          return option;
        }));
        modelPicker.hidden = false;
        const currentModel = modelInput.value.trim();
        const selected = ids.includes(currentModel) ? currentModel : ids[0];
        modelSelect.value = selected;
        if (!ids.includes(currentModel)) modelInput.value = selected;
        if (status) {
          status.textContent = ids.includes(currentModel)
            ? `已拉取 ${ids.length} 个模型，当前模型可用。`
            : `已拉取 ${ids.length} 个模型；原模型不在列表中，已选择 ${selected}，可继续选择或直接测试。`;
        }
      } catch (error) {
        if (status) status.textContent = `拉取模型失败：${error instanceof Error ? error.message : '未知错误'}`;
      } finally {
        button.disabled = false;
      }
    });
    dialog.querySelector('[data-action="cancel-api"]')?.addEventListener('click', () => dialog.close('cancel'));
    dialog.querySelector<HTMLButtonElement>('[data-action="test-api"]')?.addEventListener('click', async (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      const data = new FormData(form);
      const config: ApiDriverConfig = {
        baseUrl: String(data.get('baseUrl') ?? ''),
        apiKey: String(data.get('apiKey') ?? ''),
        model: String(data.get('model') ?? ''),
        fallbackToLocal: false,
      };
      button.disabled = true;
      if (status) status.textContent = '正在测试连接…';
      try {
        const reply = await new ApiDriver(config).testConnection();
        if (status) status.textContent = `连接成功：${reply || 'API 已返回内容。'}`;
      } catch (error) {
        if (status) status.textContent = `连接失败：${error instanceof Error ? error.message : '未知错误'}`;
      } finally {
        button.disabled = false;
      }
    });
    dialog.addEventListener('close', () => {
      if (dialog.returnValue === 'save') {
        const data = new FormData(form);
        localStorage.setItem(API_KEY, JSON.stringify({
          baseUrl: String(data.get('baseUrl') ?? ''),
          apiKey: String(data.get('apiKey') ?? ''),
          model: String(data.get('model') ?? ''),
          narrativeMode: normalizeNarrativeMode(data.get('narrativeMode')),
        }));
        applyNarrativeSettings();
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
