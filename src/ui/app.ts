import { projectNpcVisibility } from '../scenarios/urban-npc.js';
import { projectCompetitionVisibility } from '../scenarios/urban-competition.js';
import { urbanLifeRules, urbanLifePriority, URBAN_REST_WORK_BUFFER } from '../scenarios/urban-life-v1.js';
import { ApiDriver, type ApiDriverConfig, type NarrativeEnhancementFacts } from '../core/api-driver.js';
import type { ModeDriver } from '../core/driver.js';
import { LocalDriver } from '../core/local-driver.js';
import { isCharacterDead } from '../core/rules.js';
import { LIFE_CHOICE_PREFIX, REST_CHOICE_ID, REST_RECOVERY_HEALTH } from '../core/life-runtime.js';
import { GameSession, type SessionSnapshot } from '../core/session.js';
import {
  breakthroughChance, cultivationRequirementUnits, formatCultivationWeeks, growthCapacityForRealm, isGrowthRulesState,
  RECOVERY_LABELS,
} from '../core/growth-rules.js';
import type { GameMode, LifeOffer, LifeRules, TimeUnit, WorldState } from '../core/types.js';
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
import { TIMELINE_BATCH_SIZE, renderTimelineEntry } from './timeline-view.js';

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

/** C 可注入 A 的人生规则;B 接入后由茉莉在主入口接线,默认旧入口不变。 */
export interface MountAppOptions {
  lifeRules?: LifeRules;
  lifePriority?: (state: Readonly<WorldState>, offers: LifeOffer[]) => LifeOffer[];
}

const LIFE_GOAL_LABELS: Record<string, string> = {
  promotion: '晋升',
  project: '项目',
  wealth: '财富',
  custom: '自定义',
};
const LIFE_GOAL_STATUS_LABELS: Record<string, string> = {
  available: '可争取',
  pursuing: '进行中',
  cooldown: '冷却中',
  expired: '已过期',
  locked: '已锁定',
  achieved: '已达成',
};
const LIFE_WORK_LABELS: Record<string, string> = {
  normal: '正常',
  overwork: '过劳',
  resting: '休整中',
  suspended: '停职中',
};
/** 只做展示层中文映射,不替 B 推导规则或提供默认目录。未知代码保留可读回退。 */
const LIFE_BLOCKED_REASON_LABELS: Record<string, string> = {
  'not-promoted': '尚未晋升',
  'already-led': '已带过团队',
  'need-comp-55': '专业需达到 55',
  'need-comp-60': '专业需达到 60',
  'need-spirit-45': '人脉需达到 45',
  'already-partner': '已成为合伙人',
  'not-lead': '需要先带队',
  'already-prepared': '工具已备好',
  'no-sponsor': '请先预支项目经费',
  'review-not-due': '下回合可评审',
  'lost-qualification': '失去评审资格',
  'project-cleared': '项目已结清',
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
  'opportunity-not-open': '评审机会尚未开放：专业 50 且有实绩或工具后,最迟三个可行动回合出现',
  'lead-not-open': '带队机会尚未开放：通过评审后最迟三个可行动回合出现',
  'partner-not-open': '合伙机会尚未开放：带队且人脉 45、专业 60 后开放',
  'independent-not-open': '独立创业机会尚未开放',
  'opportunity-declined': '已放弃该机会,不再开放',
  'not-working': '需要先恢复到正常工作状态',
  'need-health-60': '精力不足（需 60）',
  'need-cash-500': '现金不足（需 500）',
  'need-affinity-60': '周主管好感不足（需 60）',
  'already-settled': '已安顿下来',
  'indie-not-ready': '需要先完成三次独立项目准备',
  'indie-ready-done': '独立准备已完成',
  'already-independent': '已走独立',
  'debt-not-cleared': '有未清债务,安顿前需先回款',
  'duty-not-enough': '需要持续履职证明（稳健履职三次）',
  'follow-up-capacity-full': '待回访事项已满（4 项），请先完成现有回访',
  'left-company': '已离开公司体系,该选项关闭',
  'duty-1': '履职证明 1/3', 'duty-2': '履职证明 2/3', 'duty-3': '履职证明 3/3',
  'indie-step-1': '独立准备 1/3', 'indie-step-2': '独立准备 2/3', 'indie-step-3': '独立准备 3/3',
  'indie-ready': '独立准备就绪', 'settled': '已安顿', 'independent': '独立经营中', 'indie-done': '独立站稳',
  'unknown-offer': '未识别的主动行动',
};
const LIFE_ITEM_LABELS: Record<string, string> = {
  workstation: '专业工具',
};
const LIFE_COMMITMENT_LABELS: Record<string, string> = {
  'project-sponsor': '已预支项目经费',
  'tool-ready': '专业工具已备好',
  'exclusive-signed': '已签独家协议',
  'referral-accepted': '已接受内部推荐，事业评价最高 B',
  'stay-kept': '已选择留任',
  'duty-1': '履职证明 1/3',
  'duty-2': '履职证明 2/3',
  'duty-3': '履职证明 3/3',
  'indie-step-1': '独立准备 1/3',
  'indie-step-2': '独立准备 2/3',
  'indie-step-3': '独立准备 3/3',
  'indie-ready': '独立准备就绪',
  settled: '已安顿',
  independent: '独立经营中',
};
const LIFE_GOAL_REASON_LABELS: Record<string, string> = {
  'review-pending': '等待评审',
  'lost-qualification': '失去评审资格',
  resigned: '已离职',
  independent: '转向独立发展',
};
const LIFE_INLINE_CODE_LABELS: Record<string, string> = {
  'proven-skill': '专业能力证明',
};
const LIFE_ACTION_LABELS: Record<string, string> = {
  'apply-review': '申请晋升评审',
  'reapply-review': '重申晋升评审',
  'project-advance': '预支项目经费',
  'project-return': '项目回款',
  'buy-tool': '购买专业工具',
  'use-tool': '使用专业工具',
  'sign-exclusive': '独家签约',
  'keep-job': '选择留任',
  resign: '主动离职',
};

function hasCjk(value: string): boolean {
  return /[\u3400-\u9fff]/.test(value);
}

function lifeCodeFallback(code: string, kind: string): string {
  return hasCjk(code) ? code : `${code}（未识别${kind}）`;
}

function lifeGoalLabel(id: string): string {
  return LIFE_GOAL_LABELS[id] ?? lifeCodeFallback(id, '目标');
}

function lifeGoalStatusLabel(status: string): string {
  return LIFE_GOAL_STATUS_LABELS[status] ?? lifeCodeFallback(status, '状态');
}

function lifeWorkLabel(work: string): string {
  return LIFE_WORK_LABELS[work] ?? lifeCodeFallback(work, '工作状态');
}

function lifeBlockedReasonLabel(code: string): string {
  return LIFE_BLOCKED_REASON_LABELS[code] ?? lifeCodeFallback(code, '原因');
}

function lifeCommitmentLabel(code: string): string {
  return LIFE_COMMITMENT_LABELS[code] ?? lifeCodeFallback(code, '承诺');
}

function lifeGoalReasonLabel(code: string): string {
  return LIFE_GOAL_REASON_LABELS[code] ?? lifeCodeFallback(code, '原因');
}

function lifeItemText(id: string, count: number): string {
  const label = LIFE_ITEM_LABELS[id];
  if (label) return `${label} ×${count}`;
  if (hasCjk(id)) return `${id} ×${count}`;
  return `${id} ×${count}（未识别物品）`;
}

/** proven-skill 等内部标记只可能在 B 的说明文本里出现,替换已知 token,其余中文原样保留。 */
function localizeOfferText(text: string): string {
  let localized = text;
  for (const [code, label] of Object.entries(LIFE_INLINE_CODE_LABELS)) {
    localized = localized.split(code).join(label);
  }
  return localized;
}

/** B 事实总结是逐行事实码;仅转换已知前缀,自定义中文或未知格式行原样保留。 */
function localizeLifeSummaryLine(line: string): string {
  const role = /^职级:(.+)$/.exec(line);
  if (role) return `职级：${role[1]}`;
  const cash = /^cash:(\d+)$/.exec(line);
  if (cash) return `资金：${cash[1]}`;
  const debt = /^debt:(\d+)$/.exec(line);
  if (debt) return `债务：${debt[1]}`;
  const work = /^work:([a-z][a-z0-9-]*)$/.exec(line);
  if (work) return `工作状态：${lifeWorkLabel(work[1])}`;
  const goal = /^goal:([a-z][a-z0-9-]*):([a-z]+)(?:\(([a-z][a-z0-9-]*)\))?$/.exec(line);
  if (goal) {
    const reason = goal[3] ? `（原因：${lifeGoalReasonLabel(goal[3])}）` : '';
    return `目标：${lifeGoalLabel(goal[1])} ${lifeGoalStatusLabel(goal[2])}${reason}`;
  }
  const items = /^items:(.+)$/.exec(line);
  if (items) {
    const parsed = items[1].split(',').map((part) => /^([a-z][a-z0-9-]*)x(\d+)$/.exec(part));
    if (parsed.every((part) => part !== null)) {
      return `物品：${parsed.map((part) => lifeItemText(part![1], Number(part![2]))).join('、')}`;
    }
  }
  const commitments = /^commitments:(.+)$/.exec(line);
  if (commitments) {
    const codes = commitments[1].split(',');
    if (codes.every((code) => /^[a-z][a-z0-9-]*$/.test(code))) {
      return `承诺：${codes.map(lifeCommitmentLabel).join('、')}`;
    }
  }
  const milestones = /^milestones:(\d+):(.*)$/.exec(line);
  if (milestones) {
    const actions = milestones[2].split('>').filter(Boolean)
      .map((id) => LIFE_ACTION_LABELS[id] ?? lifeCodeFallback(id, '行动'));
    return `重要经历：${milestones[1]} 条${actions.length > 0 ? `（${actions.join('、')}）` : ''}`;
  }
  return line;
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

/** 只读玩家可见的资金、准备进度和精力。独立机会永久拒绝后隐藏筹资;临时错过仍提示,强休与精力提示保留。 */
export function urbanGuidance(state: WorldState) {
  const life = state.life;
  if (state.scenarioId !== 'urban-life' || state.status !== 'playing' || life?.contract !== 2) {
    return { funding: '', energy: '' };
  }
  const remaining = life.commitments.includes('indie-ready') ? 0
    : Math.max(0, 3 - life.commitments.filter(id => id.startsWith('indie-step-')).length);
  const gap = remaining * 200 + 800 - life.cash;
  const cost = remaining ? `剩余准备 ${remaining} 次，每次 200，另加启动款 800` : '准备完成，启动款 800';
  const debt = life.debt > 0
    ? `清债另需 ${life.debt}，结局时仍有债务则路线评价最高 B。`
    : '可用履职收入自筹。预支经费会增加等额债务，带债结局的路线评价不超过 B。';
  const indiePermanentlyClosed = life.commitments.includes('independent')
    || (life.opportunities ?? []).some((opp) => opp.id === 'opp-independent' && opp.status === 'declined');
  const funding = indiePermanentlyClosed ? ''
    : `${cost}，${gap > 0 ? '还差 ' + gap : '资金已足'}。${debt}`;
  let energy = '';
  if (life.work === 'overwork' || state.pending?.choices.some(c => c.id === REST_CHOICE_ID)) {
    energy = `强制休整占一回合，不扣现金，基础精力保底 ${REST_RECOVERY_HEALTH}，返岗时至少恢复至 ${URBAN_REST_WORK_BUFFER}。`;
  } else if (state.characters[state.playerId].stats.health < REST_RECOVERY_HEALTH) {
    energy = life.cash >= 50 ? '精力偏低。规律作息花费 50 现金，恢复 8 点精力。'
      : `精力偏低。规律作息需要 50 现金，还差 ${50 - life.cash}。精力耗尽会过劳。`;
  }
  return { funding, energy };
}

export function mountApp(root: HTMLElement, options?: MountAppOptions): void {
  const lifeRules = options?.lifeRules ?? urbanLifeRules;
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
  let urbanLifeOptIn = false;
  let urbanProjectLiveOptIn = false;
  let localStories = true;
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
  // 历史时间线的分批窗口与“回看历史”状态：只改变展示，不改状态。
  let timelineStart = 0;
  let timelineEnd = 0;
  let timelineFollowing = true;
  let timelineInitialized = false;
  let timelineRunKey: string | undefined;
  let forceTimelineFollow = false;
  let prependTimelineAdjust: { oldHeight: number; oldTop: number } | undefined;
  let decisionOpen = true;
  let decisionKey: string | undefined;
  let growthPreviewOpen = false;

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

  function sameApiConfig(config: Pick<ApiSettings, 'baseUrl' | 'apiKey' | 'model'>): boolean {
    const current = readApiSettings();
    return config.baseUrl.trim() === current.baseUrl.trim()
      && config.apiKey.trim() === current.apiKey.trim()
      && config.model.trim() === current.model.trim();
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

  function visibleNpcUpdate(state: WorldState, id: string): string | undefined {
    if (!state.life?.npcPlans?.some(plan => plan.npcId === id)) return undefined;
    return [...projectCompetitionVisibility(state), ...projectNpcVisibility(state)]
      .find(line => line.npcId === id)?.text ?? '暂时没有公开近况';
  }

  /** 只抽取玩家当前能看到的公开上下文；不放隐藏分支、未来事件或未揭示秘密。 */
  function narrativeFactsFor(current: WorldState, target: NarrativeTarget): NarrativeEnhancementFacts {
    const player = current.characters[current.playerId];
    const eventText = `${target.title}\n${target.narration}\n${target.outcome ?? ''}`;
    const relatedCharacters = Object.values(current.characters)
      .filter((character) => character.id !== current.playerId && eventText.includes(character.name))
      .slice(0, 3)
      .map((character) => {
        const update = visibleNpcUpdate(current, character.id);
        if (update) return { name: character.name, lastAction: update, affinity: character.affinity };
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
      const driver = session.bindApiDriver(new ApiDriver({ baseUrl, apiKey, model, fallbackToLocal: false }));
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

  function applyNarrativeSettings(skipAutoEnhance = false): void {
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
    if (!skipAutoEnhance) maybeAutoEnhanceNarrative();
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
      const structuredEval = target.life?.contract === 2 && Array.isArray(target.life.evaluations);
      const ensured = ensurePreparedReward(meta, target.endingRank.rank, scopeForScenario(), target.runId, undefined, structuredEval);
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
    if (!state || !next.state || next.state.runId !== state.runId
      || next.state.turn !== state.turn || next.state.autoPlay !== state.autoPlay) {
      growthPreviewOpen = false;
    }
    // 手机端展开选项或输入自由行动后可能需要上滑。仅在同一局手动回合写入新历史时恢复跟随。
    if (state && next.state && (next.activity === 'turn' || next.activity === 'action')
      && !state.autoPlay && !next.state.autoPlay
      && next.state.runId === state.runId && next.state.timeline.length > state.timeline.length
      && !isWideLayout()) {
      forceTimelineFollow = true;
    }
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
    lifeRules,
    lifePriority: options?.lifePriority ?? (options?.lifeRules ? undefined : urbanLifePriority),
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
    if (snapshot.loadStatus === 'corrupted' || snapshot.loadStatus === 'unsupported' || metaStorageStatus === 'corrupted') {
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
    const phase1Rules = urbanLifeOptIn && !!scenario.createLifeState;
    const enableUrbanProjectLive = !phase1Rules && scenario.id === 'urban-life' && urbanProjectLiveOptIn;
    const storyEvents = mode === 'local' && localStories && !!scenario.enableStoryEvents;
    urbanLifeOptIn = false;
    localStories = true;
    urbanProjectLiveOptIn = false;
    actionDraft = '';
    resetTimelineView();
    void session.start(mode, autoPlay, (next) =>
      applyLoadoutToState({ ...next, timeUnit: selectedTimeUnit, week: 1 }, meta, session.getScenario()),
    { growthRules: 'v2', phase1Rules, urbanProjectLive: enableUrbanProjectLive, storyEvents });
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

  function resetTimelineView(): void {
    timelineStart = 0;
    timelineEnd = 0;
    timelineFollowing = true;
    timelineInitialized = false;
    timelineRunKey = undefined;
    forceTimelineFollow = false;
    prependTimelineAdjust = undefined;
  }

  function isWideLayout(): boolean {
    return window.innerWidth >= 900;
  }

  /** 对局界面占满视口，由时间线区域内部滚动；避免从已滚动的开局页继承滚动位置。 */
  function setGamePageLock(locked: boolean): void {
    document.body.classList.toggle('game-active', locked);
    if (locked) {
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  }

  function renderStatusBar(currentState: WorldState): string {
    const player = currentState.characters[currentState.playerId];
    const attrDefs = scenarioAttributes(scenario);
    const stats = attrDefs
      .map((attr) => `<span>${esc(attr.label)} <b>${player.stats[attr.key]}</b></span>`)
      .join('');
    const lifeLabel = lifespanLabel(scenario);
    const standing = getSocialStanding(currentState, scenario);
    const society = getSociety(currentState);
    const paused = currentState.paused ?? false;
    return `
      <header class="status-bar" aria-label="角色状态">
        <div class="status-primary">
          <span class="status-title">${esc(scenario.title)}</span>
          <span class="status-date">${formatDate(currentState.year, currentState.month, currentState.week, currentState.timeUnit ?? 'month')}</span>
          <span class="status-realm">${esc(scenario.realms[player.realmIndex])}</span>
          <span class="status-age">${player.age}<small> 岁</small></span>
        </div>
        <div class="status-secondary">
          <div class="compact-stats">${stats}</div>
          <details class="status-details">
            <summary>详情</summary>
            <div class="status-more">
              <div class="tags">${player.traits.map((trait) => `<span class="tag">${esc(trait)}</span>`).join('')}</div>
              <div class="status-meta">${esc(lifeLabel)} ${player.lifespan} · ${currentState.mode === 'api' ? 'API 驱动' : '本地随机'}${paused ? ' · 已暂停' : ''} · 每${TIME_UNIT_COSTS[currentState.timeUnit ?? 'month']}推进</div>
              <div class="status-meta">${esc(standing.name)} · 秩序 ${society.stability} / 民生 ${society.prosperity} · 影响×${standing.multiplier.toFixed(2)}</div>
            </div>
          </details>
        </div>
      </header>`;
  }

  function renderNpcPanel(currentState: WorldState): string {
    const npcs = Object.values(currentState.characters).filter((character) => character.id !== currentState.playerId);
    if (npcs.length === 0) return '';
    const lastTimelineYear = currentState.timeline[currentState.timeline.length - 1]?.year;
    const hasNpcNews = npcs.some((npc) => npc.lastActionYear !== undefined && npc.lastActionYear === lastTimelineYear);
    return `
      <details class="npc-panel">
        <summary class="npc-summary"><span>同行者 · ${npcs.length} 人</span>${hasNpcNews ? '<span class="npc-new">有新动态</span>' : ''}</summary>
        <div class="npc-body">
          ${npcs.map((npc) => {
            const update = visibleNpcUpdate(currentState, npc.id);
            const dead = isCharacterDead(npc);
            const relations = Object.entries(npc.relationships ?? {})
              .filter(([id]) => id !== currentState.playerId && currentState.characters[id])
              .map(([id, value]) => `${currentState.characters[id].name} ${value}`)
              .join(' · ');
            return `
              <div class="npc-row ${dead ? 'dead' : ''}">
                <div class="npc-head"><strong>${esc(npc.name)}</strong>${dead ? '<span class="npc-dead">已故</span>' : ''}<span class="npc-realm">${esc(scenario.realms[Math.min(npc.realmIndex, scenario.realms.length - 1)])}</span><span class="npc-aff">好感 ${npc.affinity ?? 50}</span></div>
                <div class="npc-goal">${update ? esc(update) : `目标：${esc(npc.goal ?? '')}`}</div>
                ${relations ? `<div class="npc-rel">关系：${esc(relations)}</div>` : ''}
                <div class="npc-action">${!update && npc.lastActionYear !== undefined ? `第 ${npc.lastActionYear} 年 · ` : ''}${update ? '' : esc(npc.lastAction ?? '')}</div>
              </div>`;
          }).join('')}
        </div>
      </details>`;
  }

  function growthPercent(value: number, digits = 1): string {
    return `${(value * 100).toFixed(digits)}%`;
  }

  function growthPoints(value: number): string {
    const points = value * 100;
    return `${points > 0 ? '+' : ''}${points.toFixed(1)}`;
  }

  // 只改变巩固状态，按当前属性比较。跨年后的实际属性可能不同。
  function consolidationEstimate(state: WorldState) {
    const player = state.characters[state.playerId];
    const before = breakthroughChance(player, player.realmIndex, false).probability;
    const after = breakthroughChance(player, player.realmIndex, true).probability;
    return `按当前属性，突破把握 ${growthPercent(before)} → ${growthPercent(after)}（${growthPoints(after - before)} 个百分点）`;
  }

  function renderGrowthBar(currentState: WorldState): string {
    if (!isGrowthRulesState(currentState) || !currentState.growth) return '';
    const player = currentState.characters[currentState.playerId];
    const growth = currentState.growth;
    const requirement = cultivationRequirementUnits(player.realmIndex);
    const capacity = growthCapacityForRealm(player.realmIndex);
    const recovery = growth.recovery
      ? ` · 恢复中：${RECOVERY_LABELS[growth.recovery.kind]}（还需 ${growth.recovery.remainingWeeks} 周）`
      : '';
    return `
      <div class="growth-bar" data-growth-bar>
        <span>修为 ${formatCultivationWeeks(growth.cultivation)}/${formatCultivationWeeks(requirement)} 周</span>
        <span>准备${growth.prepared ? '已完成' : '未完成'}</span>
        <span>巩固${growth.consolidated ? '已完成' : '未完成'}</span>
        <span>属性容量 ${capacity}</span>${recovery}
      </div>`;
  }

  function renderGrowthPreviewCard(currentState: WorldState): string {
    if (!isGrowthRulesState(currentState) || currentState.autoPlay || currentState.status !== 'playing') return '';
    const preview = session.growthBreakthroughPreview();
    if (!preview) return '';
    const player = currentState.characters[currentState.playerId];
    const capacity = growthCapacityForRealm(player.realmIndex);
    const failureTypes = preview.failure.types
      .map((entry) => `${entry.label} ${Math.round(entry.weight * 100)}%`)
      .join(' / ');
    const missing = preview.missing.length > 0
      ? `<ul class="growth-missing">${preview.missing.map((item) => `<li>${esc(item)}</li>`).join('')}</ul>`
      : '<p class="growth-ok">硬门槛已满足，确认后才消耗这一次突破骰。</p>';
    const consolidation = preview.consolidation.available
      ? `巩固 ${preview.consolidation.weeks} 周。${consolidationEstimate(currentState)}`
      : (preview.consolidation.reason ?? (preview.consolidated ? '本境已巩固' : '当前不可巩固'));
    return `
      <div class="panel growth-preview" data-growth-preview>
        <div class="growth-preview-head">
          <strong>闭关突破预览${preview.targetRealmName ? ` · ${esc(preview.targetRealmName)}` : ''}</strong>
          <button class="btn" data-action="growth-preview-close">取消</button>
        </div>
        ${missing}
        <div class="growth-preview-grid">
          <div><span>修为</span><b>${formatCultivationWeeks(preview.cultivation)}/${formatCultivationWeeks(preview.cultivationRequired)} 周</b></div>
          <div><span>准备 / 巩固</span><b>${preview.prepared ? '已准备' : '未准备'} / ${preview.consolidated ? '已巩固' : '未巩固'}</b></div>
          <div><span>灵力</span><b>${preview.spirit}（需 ${preview.spiritCost}）</b></div>
          <div><span>气血</span><b>${preview.health}（需 ≥ ${preview.minimumHealth}）</b></div>
          <div><span>闭关耗时</span><b>${preview.retreatWeeks} 周</b></div>
          <div><span>属性容量 / 悟性 / 心性</span><b>${capacity} / ${player.stats.comprehension} / ${player.stats.mindset}</b></div>
        </div>
        <div class="growth-chance">
          <div><span>基础把握</span><b>${growthPercent(preview.chance.base, 0)}</b></div>
          <div><span>悟性修正</span><b>${growthPoints(preview.chance.comprehensionAdjustment)} 个百分点</b></div>
          <div><span>心性修正</span><b>${growthPoints(preview.chance.mindsetAdjustment)} 个百分点</b></div>
          <div><span>合计修正（夹取 ±8）</span><b>${growthPoints(preview.chance.statAdjustment)} 个百分点</b></div>
          <div><span>${preview.consolidation.weeks} 周巩固（计入上限前）</span><b>${growthPoints(preview.chance.consolidationAdjustment)} 个百分点</b></div>
          <div><span>夹取前 → 最终</span><b>${growthPercent(preview.chance.unclamped)} → ${growthPercent(preview.chance.probability)}</b></div>
          <div><span>夹取区间</span><b>${growthPercent(preview.chance.minimum, 0)} – ${growthPercent(preview.chance.maximum, 0)}</b></div>
        </div>
        <div class="growth-risk">
          <span>失败追加：灵力 −${preview.failure.spiritPenalty}、寿元 −${preview.failure.lifespanPenalty} 年，恢复 ${preview.failure.recoveryWeeks} 周（${failureTypes}）</span>
          <span>${esc(consolidation)}</span>
          ${preview.discardPending ? `<span class="growth-warning">确认后将放弃当前待选事件《${esc(preview.pendingEventTitle ?? '')}》，不会返还本次预览或重抽。</span>` : ''}
        </div>
        <div class="row growth-actions">
          <button class="btn primary" data-action="growth-confirm-breakthrough"
            data-growth-turn="${preview.turn}" data-growth-run-id="${esc(preview.runId ?? '')}"
            ${!preview.allowed || busy ? 'disabled' : ''}>确认闭关突破（耗 ${preview.spiritCost} 灵力，${preview.retreatWeeks} 周）</button>
        </div>
      </div>`;
  }

  function renderActionRow(currentState: WorldState): string {
    const player = currentState.characters[currentState.playerId];
    const canBreak = currentState.status === 'playing' && scenario.allowBreakthrough !== false
      && player.realmIndex < scenario.realms.length - 1 && player.stats.spirit >= 30;
    const metaBlocked = metaStorageStatus === 'corrupted';
    const moreMenu = `
        <details class="more-menu">
          <summary class="btn">更多</summary>
          <div class="more-body">
            ${currentState.status === 'playing' ? `<button class="btn" data-action="toggle-mode">${currentState.autoPlay ? '回到手动抉择' : '切换看海模式'}</button>` : ''}
            <button class="btn" data-action="restart">重开一局</button>
            <button class="btn" data-action="inventory" ${metaBlocked ? 'disabled' : ''}>天赋与装备</button>
            <button class="btn" data-action="settings">API 设置</button>
          </div>
        </details>`;
    if (isGrowthRulesState(currentState) && currentState.growth) {
      const growth = currentState.growth;
      const requirement = cultivationRequirementUnits(player.realmIndex);
      const atMax = player.realmIndex >= scenario.realms.length - 1;
      const preview = session.growthBreakthroughPreview();
      const manualPlaying = currentState.status === 'playing' && !currentState.autoPlay;
      const trainTarget = !growth.prepared
        ? '完成准备，1 周'
        : growth.cultivation < requirement
          ? `至修为上限，${Math.ceil((requirement - growth.cultivation) / 4)} 周`
          : '';
      const canTrain = manualPlaying && !atMax && trainTarget !== '';
      const consolidateAvailable = manualPlaying && preview?.consolidation.available === true;
      const consolidateReason = consolidateAvailable ? consolidationEstimate(currentState) : preview?.consolidation.reason
        ?? (growth.consolidated ? '本境已巩固' : '当前不可巩固');
      const pendingHint = manualPlaying && currentState.pending
        ? '<span class="growth-hint">专修/巩固/突破会放弃当前待选事件，确认前请留意。</span>'
        : '';
      return `
      <div class="row action-row">
        ${manualPlaying ? `
          <button class="btn" data-action="growth-train" ${!canTrain || busy ? 'disabled' : ''}
            title="${esc(canTrain ? '连续专修到下一目标点，耗时按实际周数计入' : (atMax ? '已至最高境界' : '本轮无需专修'))}">专修${trainTarget ? `（${esc(trainTarget)}）` : ''}</button>
          <button class="btn" data-action="growth-consolidate" ${!consolidateAvailable || busy ? 'disabled' : ''}
            title="${esc(consolidateReason)}">巩固${preview ? `（${preview.consolidation.weeks} 周）` : ''}</button>
          <button class="btn" data-action="growth-preview" ${busy ? 'disabled' : ''}>闭关突破预览</button>
          ${consolidateAvailable ? `<span class="growth-hint">${esc(consolidateReason)}</span>` : ''}
          ${pendingHint}
        ` : ''}
        ${moreMenu}
      </div>`;
    }
    return `
      <div class="row action-row">
        ${currentState.status === 'playing' && scenario.allowBreakthrough !== false && player.realmIndex < scenario.realms.length - 1
          ? `<button class="btn" data-action="breakthrough" ${canBreak ? '' : 'disabled'}>闭关突破（耗 30 灵力${player.stats.spirit < 30 ? '，灵力不足' : ''}）</button>`
          : ''}
        ${moreMenu}
      </div>`;
  }

  function renderInputDock(currentState: WorldState): string {
    if (currentState.status === 'ended') {
      return '<footer class="input-dock ended-dock" aria-label="对局结束">本局已结束</footer>';
    }
    if (currentState.autoPlay) {
      const paused = currentState.paused ?? false;
      const playIcon = autoBusy ? '…' : paused ? '▶' : '⏸';
      return `
        <footer class="input-dock auto-dock" aria-label="看海控制">
          <button class="btn speed-btn" data-action="speed" title="切换速度">${speed}x</button>
          <button class="play-btn" data-action="toggle-auto" title="${paused ? '继续播放' : '暂停'}" aria-label="${paused ? '继续播放' : '暂停'}">${playIcon}</button>
          <button class="tap-flow" data-action="tap-next" ${autoBusy ? 'disabled' : ''}>${autoBusy ? '岁月流转中…' : '轻触，让岁月流转'}</button>
        </footer>`;
    }
    const actionBusy = snapshot.activity === 'action';
    const forcedRestPending = currentState.pending?.choices.some((choice) => choice.id === REST_CHOICE_ID) ?? false;
    const inputLocked = busy || forcedRestPending;
    return `
      <footer class="input-dock manual-dock" aria-label="自由行动">
        <div class="free-action-input">
          <textarea data-free-action rows="1" maxlength="300" placeholder="${forcedRestPending ? '精力耗尽，请先完成休整' : '自由行动，例如：夜探城主府偷兵符'}" aria-label="自由行动" ${inputLocked ? 'disabled' : ''}>${esc(actionDraft)}</textarea>
          <button class="btn primary" data-action="submit-action" ${inputLocked ? 'disabled' : ''}>${actionBusy ? '判定中…' : '执行'}</button>
        </div>
        <div class="input-hint${forcedRestPending ? ' rest-hint' : ''}">${forcedRestPending ? '精力耗尽：需先完成强制休整，再安排自由行动。' : `行动消耗${TIME_UNIT_COSTS[currentState.timeUnit ?? 'month']}，规则裁决；AI 只负责理解与叙述。`}</div>
      </footer>`;
  }

  function lifeOffersFor(currentState: WorldState): LifeOffer[] {
    if (!lifeRules || !currentState.life) return [];
    const listed = lifeRules.offers(currentState);
    const byId = new Map(listed.map((offer) => [offer.id, offer]));
    const ordered: LifeOffer[] = [];
    const seen = new Set<string>();
    for (const choice of currentState.pending?.choices ?? []) {
      if (!choice.id.startsWith(LIFE_CHOICE_PREFIX)) continue;
      const offer = byId.get(choice.id.slice(LIFE_CHOICE_PREFIX.length));
      if (offer && !seen.has(offer.id)) {
        ordered.push(offer);
        seen.add(offer.id);
      }
    }
    for (const offer of listed) {
      if (!seen.has(offer.id)) ordered.push(offer);
    }
    return ordered;
  }

  function renderOfferDetails(offer: LifeOffer): string {
    const isGainNote = (text: string) => text.startsWith('即时收益:') || text.startsWith('留任津贴：');
    const gainNotes = offer.risks.filter(isGainNote)
      .map((text) => localizeOfferText(text.replace(/^即时收益:/, '')));
    const riskNotes = offer.risks.filter((text) => !isGainNote(text)).map(localizeOfferText);
    const groups: Array<[string, string[]]> = [
      ['条件', offer.needs.map(localizeOfferText)],
      ['费用', offer.costs.map(localizeOfferText)],
      ['收益与说明', gainNotes],
      ['风险', riskNotes],
      ['目标', offer.goals.map((id) => lifeGoalLabel(id))],
    ];
    return groups
      .filter(([, values]) => values.length > 0)
      .map(([label, values]) => `<div class="life-offer-detail"><span class="life-offer-detail-key">${esc(label)}</span>：${esc(values.join('、'))}</div>`)
      .join('');
  }

  function renderLifePanel(currentState: WorldState): string {
    const life = currentState.life;
    if (!life) return '';
    const guidance = urbanGuidance(currentState);
    const workName = lifeWorkLabel(life.work);
    const recovery = life.until !== undefined ? `（第 ${life.until} 回合恢复）` : '';
    const warning = life.work === 'normal'
      ? ''
      : `<div class="life-work-warning" data-life-work-warning>${esc(workName)}：${life.work === 'overwork' ? '精力耗尽，下一回合先休整。' : '恢复前按当前状态受限。'}${life.until !== undefined ? `第 ${life.until} 回合恢复。` : ''}</div>`;
    const restPending = life.work !== 'normal'
      && (currentState.pending?.choices.some((choice) => choice.id === REST_CHOICE_ID) ?? false);
    const restCallout = restPending
      ? '<div class="life-rest-callout" data-life-rest-callout>当前必须先完成休整，其他行动暂不可用。</div>'
      : '';
    const goals = life.goals.length === 0
      ? '<span class="life-empty">暂无目标</span>'
      : `<ul class="life-goals" data-life-goals>${life.goals.map((goal) => {
          const due = goal.due !== undefined ? `<span class="life-goal-due">第 ${goal.due} 回合</span>` : '';
          const reason = goal.reason !== undefined ? `<span class="life-goal-reason">原因：${esc(lifeGoalReasonLabel(goal.reason))}</span>` : '';
          return `<li class="life-goal" data-goal-id="${esc(goal.id)}" data-goal-status="${esc(goal.status)}"><span class="life-goal-label">${esc(lifeGoalLabel(goal.id))}</span><span class="life-goal-status">${esc(lifeGoalStatusLabel(goal.status))}</span>${due}${reason}</li>`;
        }).join('')}</ul>`;
    const feedbackFacts = lifeRules
      ? lifeRules.summary(currentState).map(localizeLifeSummaryLine)
          .filter((line) => line.startsWith('回访反馈:') || line.startsWith('后续回访:'))
      : [];
    const feedbackBlock = feedbackFacts.length > 0
      ? `<div class="life-feedback" data-life-feedback><strong>近期回访</strong><ul>${feedbackFacts.map((line) => `<li>${esc(line)}</li>`).join('')}</ul></div>`
      : '';
    const items = Object.entries(life.items)
      .map(([id, count]) => lifeItemText(id, count))
      .join('、');
    const visibleCommitments = life.commitments.filter((id) => !id.startsWith('evp-'));
    const commitments = visibleCommitments.length > 0 ? visibleCommitments.map(lifeCommitmentLabel).join('、') : '无';
    const competition = life.competitions?.at(-1);
    const feedback = competition?.outcome === 'other-actor'
      ? (competition.reason === 'review-skill-below-60' ? '专业准备不足' : '林岚在本轮竞逐中胜出')
        + '，可提升专业或维护关系，等待下一轮机会。'
      : '';
    return `<section class="panel life-panel" data-life-panel aria-label="人生状态">
      <div class="life-panel-head"><strong class="life-title">人生</strong>${warning}</div>
      ${currentState.mode === 'local' && life.contract === 2 && !currentState.autoPlay && !busy
        ? '<a class="trial-link" href="?studio=1">工作室试验 · 创业或继续经营</a>' : ''}
      ${restCallout}
      ${guidance.energy ? `<p class="life-energy-tip" data-energy-tip>${esc(guidance.energy)}</p>` : ''}
      ${feedback ? `<p class="life-fact">${esc(feedback)}</p>` : ''}
      ${goals}
      <div class="life-facts">
        <span class="life-fact">资金 ${esc(life.cash)}</span>
        <span class="life-fact">债务 ${esc(life.debt)}</span>
        <span class="life-fact">物品 ${esc(items || '无')}</span>
        <span class="life-fact">承诺 ${esc(commitments)}</span>
        <span class="life-fact life-work-${esc(life.work)}">工作状态：${esc(workName)}${esc(recovery)}</span>
        ${renderLifeEvaluations(life)}
      </div>
      ${guidance.funding ? `<p class="life-funding-tip" data-funding-tip><strong>独立筹资</strong> ${esc(guidance.funding)}</p>` : ''}
      ${feedbackBlock}
    </section>`;
  }

  const OPPORTUNITY_OF_OFFER: Record<string, string> = {
    'apply-review': 'opp-review', 'reapply-review': 'opp-review',
    'accept-review': 'opp-review', 'defer-review': 'opp-review', 'decline-review': 'opp-review',
    'take-lead': 'opp-lead', 'join-partner': 'opp-partner', 'go-independent': 'opp-independent',
    'take-referral': 'opp-review', 'teach-team': 'opp-lead',
    'sell-share': 'opp-partner', 'license-project': 'opp-independent',
  };
  const OPPORTUNITY_STAGE_LABELS: Record<string, string> = {
    review: '评审', lead: '带队', partner: '合伙', independent: '独立',
  };

  const ROUTE_LABELS: Record<string, string> = { career: '事业', stable: '安稳', independent: '独立' };

  function renderLifeEvaluations(life: NonNullable<WorldState['life']>): string {
    if (!Array.isArray(life.evaluations) || life.evaluations.length === 0) return '';
    const evals = life.evaluations.map((item) =>
      `<span class="life-fact">评价·${ROUTE_LABELS[item.routeId] ?? item.routeId}:${esc(item.rank)}（${item.completion}%）</span>`).join('');
    return `<div class="life-evaluations">${evals}</div>`;
  }

  function renderWindowLinks(s: WorldState, available: LifeOffer[]): string {
    if (s.scenarioId !== 'urban-life' || s.life?.contract !== 2 || s.autoPlay || busy || s.status !== 'playing') return '';
    const links: { left: number; id: string; label: string }[] = [];
    for (const opp of s.life.opportunities ?? []) {
      if (!['offered', 'accepted'].includes(opp.status) || opp.windowLeft <= 0) continue;
      const event = opp.id.startsWith('opp-ev-');
      const offer = available.find(item => event
        ? item.id.startsWith(opp.id.slice(4) + '-')
        : OPPORTUNITY_OF_OFFER[item.id] === opp.id);
      if (!offer) continue;
      const label = event ? offer.label.split(':')[0] : OPPORTUNITY_STAGE_LABELS[opp.stage];
      if (label) links.push({ left: opp.windowLeft, id: offer.id, label });
    }
    if (!links.length) return '';
    const buttons = links.sort((a, b) => a.left - b.left).map(({ left, id, label }) =>
      `<button type="button" data-window-jump="${esc(id)}"${left === 1 ? ' class="due-now"' : ''}>${esc(label)} · ${left === 1 ? '本回合截止' : '剩 ' + left + ' 回合'}</button>`).join('');
    return `<nav class="window-links" aria-label="限时机会"><strong>限时机会</strong><span>点击定位，不消耗回合</span>${buttons}</nav>`;
  }

  function renderLifeOffers(currentState: WorldState): string {
    const offers = lifeOffersFor(currentState);
    if (offers.length === 0) return '';
    const pendingIds = new Set((currentState.pending?.choices ?? []).map((choice) => choice.id));
    const isAvailable = (offer: LifeOffer) => !offer.blocked && pendingIds.has(`${LIFE_CHOICE_PREFIX}${offer.id}`);
    const availableOffers = offers.filter(isAvailable);
    const unavailableOffers = offers.filter((offer) => !isAvailable(offer));
    const renderCard = (offer: LifeOffer, available: boolean): string => {
      const choiceId = `${LIFE_CHOICE_PREFIX}${offer.id}`;
      const blockedReason = offer.blocked ? lifeBlockedReasonLabel(offer.blocked) : undefined;
      const reason = blockedReason ?? (!available ? '当前回合不可选择' : undefined);
      const enabled = available && currentState.status === 'playing' && !currentState.autoPlay && !busy;
      const reasonId = reason ? `life-offer-reason-${esc(offer.id)}` : '';
      const oppId = OPPORTUNITY_OF_OFFER[offer.id];
      const opp = oppId ? (currentState.life?.opportunities ?? []).find((item) => item.id === oppId) : undefined;
      const window = opp && (opp.status === 'offered' || opp.status === 'accepted')
        ? `（${OPPORTUNITY_STAGE_LABELS[opp.stage] ?? opp.stage}机会,剩余 ${opp.windowLeft} 个可行动回合）`
        : '';
      return `<div class="life-offer${offer.blocked ? ' is-blocked' : ''}${available ? '' : ' is-unavailable'}" data-offer-id="${esc(offer.id)}">
        <button class="choice life-offer-button" type="button"${enabled ? ` data-choice="${esc(choiceId)}"` : ''}${enabled ? '' : ' disabled'}${reasonId ? ` aria-describedby="${reasonId}"` : ''}>${esc(localizeOfferText(offer.label))}${esc(window)}</button>
        ${reason ? `<div class="life-offer-blocked" id="${reasonId}">${offer.blocked ? '不可用：' : ''}${esc(reason)}</div>` : ''}
        <div class="life-offer-details">${renderOfferDetails(offer)}</div>
      </div>`;
    };
    const availableCards = availableOffers.map((offer) => renderCard(offer, true)).join('');
    const unavailableCards = unavailableOffers.map((offer) => renderCard(offer, false)).join('');
    const availableList = availableCards
      ? `<div class="life-offer-list">${availableCards}</div>`
      : '<div class="life-offer-empty">当前没有可执行的主动行动。</div>';
    const unavailable = unavailableCards
      ? `<details class="life-unavailable" data-life-unavailable>
          <summary>当前不可用（${unavailableOffers.length} 项）</summary>
          <div class="life-offer-list">${unavailableCards}</div>
        </details>`
      : '';
    return `<section class="panel life-offers" data-life-offers aria-label="主动行动">
      <div class="life-offers-head"><strong class="life-title">主动行动</strong><span class="life-offers-hint">${availableOffers.length} 项可执行</span></div>
      ${renderWindowLinks(currentState, availableOffers)}
      ${availableList}
      ${unavailable}
    </section>`;
  }

  function renderLifeSummary(currentState: WorldState): string {
    if (!lifeRules || !currentState.life) return '';
    const facts = lifeRules.summary(currentState).map(localizeLifeSummaryLine).filter((entry) => typeof entry === 'string' && entry.trim().length > 0);
    if (facts.length === 0) return '';
    return `<section class="life-summary" data-life-summary aria-label="人生总结">
      <h3>人生总结</h3>
      <ul>${facts.map((entry) => `<li>${esc(entry)}</li>`).join('')}</ul>
    </section>`;
  }

  function renderCurrentEventCard(currentState: WorldState): string {
    const presentation = currentState.pending ?? null;
    const narrativeTarget = narrativeTargetFor(currentState);
    const enhancedNarrative = narrativeTarget?.kind === 'pending' && narrativeMode !== 'off'
      && narrativeEnhancement?.key === narrativeTarget.key && narrativeView === 'enhanced'
      ? narrativeEnhancement.text : undefined;
    const badge = presentation
      ? `<span class="badge ${presentation.source === 'api' ? 'api' : ''}">${presentation.source === 'api' ? 'AI 生成' : '本地事件'}</span>`
      : '';
    const activity = snapshot.activity;
    const manualTitle = activity === 'action' ? '行动判定中…' : '推演天机中…';
    const manualText = activity === 'action' ? '正在裁定这次行动的后果……' : '正在读取你的命数……';
    const title = busy ? manualTitle : (presentation?.title ?? '等待命运');
    const offerChoiceIds = new Set(lifeOffersFor(currentState)
      .map((offer) => `${LIFE_CHOICE_PREFIX}${offer.id}`));
    const displayedChoices = (presentation?.choices ?? []).filter((choice) =>
      choice.id === REST_CHOICE_ID || !offerChoiceIds.has(choice.id));
    const choiceCount = displayedChoices.length;
    return `
      <details class="decision-card current-event" ${decisionOpen ? 'open' : ''}>
        <summary class="decision-summary">
          <span class="decision-kicker">当前事件</span>
          <strong class="decision-title">${esc(title)}</strong>
          <span class="decision-hint">${busy ? '推演中' : `${choiceCount} 个选择`}</span>
        </summary>
        <div class="decision-body">
          <div class="narration">
            <p>${busy ? manualText : esc(enhancedNarrative ?? presentation?.narration ?? '')}</p>
            ${badge}
          </div>
          ${!busy ? renderNarrativeEnhancementControl(narrativeTarget) : ''}
          <div class="choices">
            ${displayedChoices.map((choice) => {
              const rest = choice.id === REST_CHOICE_ID;
              return `<button class="choice${rest ? ' rest-choice' : ''}" data-choice="${esc(choice.id)}"${rest ? ' data-rest-choice="true"' : ''} ${busy ? 'disabled' : ''}>${esc(choice.label)}</button>`;
            }).join('')}
          </div>
        </div>
      </details>`;
  }

  function renderDecisionPane(currentState: WorldState): string {
    const growthBar = renderGrowthBar(currentState);
    const growthPreview = growthPreviewOpen ? renderGrowthPreviewCard(currentState) : '';
    const lifePanel = renderLifePanel(currentState);
    if (currentState.status === 'ended') {
      return `${renderEndingCard(currentState)}${lifePanel}${renderNpcPanel(currentState)}${growthBar}${renderActionRow(currentState)}`;
    }
    const currentCard = currentState.autoPlay ? '' : renderCurrentEventCard(currentState);
    const lifeOffers = currentState.autoPlay ? '' : renderLifeOffers(currentState);
    return `${lifePanel}${currentCard}${lifeOffers}${renderNpcPanel(currentState)}${growthBar}${growthPreview}${renderActionRow(currentState)}`;
  }

  function renderTimelinePane(currentState: WorldState): string {
    const total = currentState.timeline.length;
    const timeUnit = currentState.timeUnit ?? 'month';
    const target = narrativeTargetFor(currentState);
    const entries = currentState.timeline.slice(timelineStart, timelineEnd);
    const items = entries.map((entry, offset) => {
      const index = timelineStart + offset;
      const isCurrent = currentState.autoPlay && index === total - 1;
      const enhanced = isCurrent && target?.kind === 'timeline' && narrativeMode !== 'off'
        && narrativeEnhancement?.key === target.key && narrativeView === 'enhanced'
        ? narrativeEnhancement.text : undefined;
      const controlHtml = isCurrent && target ? renderNarrativeEnhancementControl(target) : '';
      return renderTimelineEntry(entry, { timeUnit, isCurrent, enhancedNarration: enhanced, controlHtml });
    }).join('');
    const earlier = timelineStart > 0
      ? `<button class="btn timeline-earlier" data-action="load-earlier">加载更早（还有 ${timelineStart} 条）</button>`
      : '';
    const empty = total === 0
      ? `<div class="timeline-empty">${currentState.autoPlay ? '轻触下方按钮，让岁月开始流转。' : '尚无已发生的历史；当前事件在下方等待你的抉择。'}</div>`
      : '';
    return `
      <section class="timeline-pane" aria-label="历史时间线">
        <div class="timeline-scroll">
          ${earlier}
          ${items}
          ${empty}
        </div>
      </section>`;
  }

  function updateTimelineLatestButton(): void {
    if (!state) return;
    const scrollEl = root.querySelector<HTMLElement>('[data-timeline-scroll]');
    const button = root.querySelector<HTMLButtonElement>('[data-action="return-latest"]');
    if (!scrollEl || !button) return;
    const total = state.timeline.length;
    const hasNewer = timelineEnd < total;
    const nearBottom = scrollEl.scrollHeight - scrollEl.scrollTop - scrollEl.clientHeight <= 48;
    const show = total > 0 && (hasNewer || !nearBottom);
    button.hidden = !show;
    if (show) button.textContent = hasNewer ? `返回最新（+${total - timelineEnd}）` : '返回最新';
    // 无未读且已滚回底部时恢复跟随；有未读或远离底部时保持冻结，由“返回最新”显式恢复。
    timelineFollowing = !hasNewer && nearBottom;
  }

  function render(): void {
    let timelineScrollPlan: { mode: 'bottom' | 'preserve' | 'prepend'; oldTop: number; oldHeight: number } | undefined;
    let freeInputFocus: { start: number | null; end: number | null } | undefined;
    if (showMeta) {
      setGamePageLock(false);
      clearTimer();
      mountMetaPanel(root, scopeForScenario(), () => {
        reloadMetaFromStorage();
        showMeta = false;
        refreshUi();
      }, { initialMeta: meta, commitMeta });
      return;
    }
    if (showWorlds) {
      setGamePageLock(false);
      clearTimer();
      mountWorldManager(root, activeWorldId, (selectedId) => {
        activeWorldId = selectedId;
        urbanLifeOptIn = false;
        localStories = true;
        urbanProjectLiveOptIn = false;
        showWorlds = false;
        session.setWorld(selectedId);
        refreshUi();
      });
      return;
    }
    const warning = [...new Set([snapshot.warning, metaWarning].filter((text): text is string => Boolean(text)))].join(' ');
    const storageBlocked = snapshot.loadStatus === 'corrupted' || snapshot.loadStatus === 'unsupported'
      || metaStorageStatus === 'corrupted';
    const metaBlocked = metaStorageStatus === 'corrupted';
    if (!state) {
      setGamePageLock(false);
      root.innerHTML = `
        <div class="wrap">
          ${storageWarningHtml(warning)}
          <h1>${esc(scenario.title)}</h1>
          <a class="trial-link" href="?studio=1">都市工作室 · 隔离试玩</a>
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
          ${scenario.createLifeState ? `
          <div class="panel">
            <label style="display:flex;align-items:flex-start;gap:6px;margin:0">
              <input type="checkbox" style="width:auto;margin-top:3px" data-action="toggle-urban-life" ${urbanLifeOptIn ? 'checked' : ''} />
              <span><strong>都市人生（试玩）</strong><br /><span class="sub">主动争取晋升、承接项目或另谋出路。资金与债务会保留，精力耗尽须休整。仅新局生效，与项目调整互斥。API 模式的事件与结算也由本地规则决定。</span></span>
            </label>
          </div>` : ''}
          ${scenario.enableStoryEvents ? `
          <div class="panel">
            <label style="display:flex;align-items:flex-start;gap:6px;margin:0">
              <input type="checkbox" style="width:auto;margin-top:3px" data-action="toggle-local-stories" ${localStories ? 'checked' : ''} />
              <span><strong>涌现故事</strong><br /><span class="sub">接下的事可能在日后引出回访。仅影响本地新局和本地看海，取消勾选可使用原事件池。API 新局和旧存档不受此开关影响。</span></span>
            </label>
          </div>` : ''}
          ${scenario.id === 'urban-life' ? `
          <div class="panel">
            <label style="display:flex;align-items:flex-start;gap:6px;margin:0">
              <input type="checkbox" style="width:auto;margin-top:3px" data-action="toggle-urban-project-live" ${urbanProjectLiveOptIn ? 'checked' : ''} />
              <span><strong>都市项目调整（试玩）</strong><br /><span class="sub">仅新开都市局可启用，默认关闭；旧局与旧档保持原事件池。</span></span>
            </label>
          </div>` : ''}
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
      setGamePageLock(true);
      const previousTimelineEl = root.querySelector<HTMLElement>('[data-timeline-scroll]');
      const previousScrollTop = previousTimelineEl?.scrollTop ?? 0;
      const previousScrollHeight = previousTimelineEl?.scrollHeight ?? 0;
      const previousNearBottom = previousTimelineEl
        ? previousTimelineEl.scrollHeight - previousTimelineEl.scrollTop - previousTimelineEl.clientHeight <= 48
        : true;
      const freeInputBefore = root.querySelector<HTMLTextAreaElement>('[data-free-action]');
      if (freeInputBefore && document.activeElement === freeInputBefore) {
        freeInputFocus = { start: freeInputBefore.selectionStart, end: freeInputBefore.selectionEnd };
      }

      const totalTimeline = state.timeline.length;
      const runKey = state.runId ?? `${state.scenarioId}:${state.seed}:${state.mode}`;
      const pendingKey = state.pending ? `${state.turn}:${state.pending.eventId ?? state.pending.title}` : '';
      if (pendingKey !== decisionKey) {
        decisionKey = pendingKey;
        // 旧入口手机端有历史时继续默认收起；M2 人生新事件在手机端直接展开。
        decisionOpen = totalTimeline === 0 || isWideLayout() || Boolean(state?.life);
      }
      if (!previousTimelineEl) timelineInitialized = false;
      timelineScrollPlan = { mode: 'preserve', oldTop: previousScrollTop, oldHeight: previousScrollHeight };
      if (forceTimelineFollow) {
        forceTimelineFollow = false;
        timelineInitialized = true;
        timelineRunKey = runKey;
        timelineFollowing = true;
        timelineStart = Math.max(0, totalTimeline - TIMELINE_BATCH_SIZE);
        timelineEnd = totalTimeline;
        timelineScrollPlan = { mode: 'bottom', oldTop: 0, oldHeight: 0 };
      } else if (prependTimelineAdjust) {
        timelineScrollPlan = { mode: 'prepend', oldTop: prependTimelineAdjust.oldTop, oldHeight: prependTimelineAdjust.oldHeight };
        prependTimelineAdjust = undefined;
        timelineFollowing = false;
        if (timelineEnd > totalTimeline) timelineEnd = totalTimeline;
        if (timelineStart > timelineEnd) timelineStart = timelineEnd;
      } else if (!timelineInitialized || timelineRunKey !== runKey || totalTimeline < timelineEnd) {
        timelineRunKey = runKey;
        timelineInitialized = true;
        timelineFollowing = true;
        timelineStart = Math.max(0, totalTimeline - TIMELINE_BATCH_SIZE);
        timelineEnd = totalTimeline;
        timelineScrollPlan = { mode: 'bottom', oldTop: 0, oldHeight: 0 };
      } else if (timelineFollowing) {
        if (previousNearBottom) {
          // 倍速等界面更新保留已加载的历史，新增记录时才切回最新一批。
          if (totalTimeline > timelineEnd) {
            timelineStart = Math.max(0, totalTimeline - TIMELINE_BATCH_SIZE);
            timelineEnd = totalTimeline;
          }
          timelineScrollPlan = { mode: 'bottom', oldTop: 0, oldHeight: 0 };
        } else {
          // 玩家正在回看历史：冻结当前渲染窗口，不强制跳到最新。
          timelineFollowing = false;
          timelineScrollPlan = { mode: 'preserve', oldTop: previousScrollTop, oldHeight: previousScrollHeight };
        }
      }
      // timelineFollowing 为 false 时保留已冻结的 [timelineStart, timelineEnd) 窗口。
      root.innerHTML = `
        <div class="wrap game-wrap ${state.autoPlay ? 'is-auto' : 'is-manual'}" data-game-shell>
          ${storageWarningHtml(warning)}
          ${renderStatusBar(state)}
          <main class="game-layout">
            <div class="game-feed" data-timeline-scroll>
              ${renderTimelinePane(state)}
              <section class="decision-pane" aria-label="当前决策">
                ${renderDecisionPane(state)}
              </section>
            </div>
            <button class="return-latest" data-action="return-latest" hidden>返回最新</button>
          </main>
          ${renderInputDock(state)}
        </div>`;
    }

    root.querySelector('[data-action="start-local"]')?.addEventListener('click', () => start('local'));
    root.querySelector('[data-action="start-api"]')?.addEventListener('click', () => start('api'));
    root.querySelector('[data-action="start-auto-local"]')?.addEventListener('click', () => start('local', true));
    root.querySelector('[data-action="start-auto-api"]')?.addEventListener('click', () => start('api', true));
    const stories = root.querySelector<HTMLInputElement>('[data-action="toggle-local-stories"]');
    stories?.addEventListener('change', () => { localStories = stories.checked; });
    const lifeToggle = root.querySelector<HTMLInputElement>('[data-action="toggle-urban-life"]');
    lifeToggle?.addEventListener('change', () => {
      urbanLifeOptIn = lifeToggle.checked;
      if (urbanLifeOptIn) {
        urbanProjectLiveOptIn = false;
        const project = root.querySelector<HTMLInputElement>('[data-action="toggle-urban-project-live"]');
        if (project) project.checked = false;
      }
    });
    root.querySelectorAll<HTMLInputElement>('[data-action="toggle-urban-project-live"]').forEach((el) => {
      el.addEventListener('change', () => {
        urbanProjectLiveOptIn = el.checked;
        if (el.checked && lifeToggle) {
          urbanLifeOptIn = false;
          lifeToggle.checked = false;
        }
      });
    });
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
      resetTimelineView();
      rewardSelection = [];
      const restarted = session.restart();
      // 恢复的静态快照没有开局钩子，新局重新从内置注册表取场景。
      if (restarted.ok && activeWorldId === 'urban-life') session.setWorld(activeWorldId);
    });
    root.querySelector('[data-action="breakthrough"]')?.addEventListener('click', () => {
      session.breakthrough();
    });
    root.querySelector('[data-action="growth-train"]')?.addEventListener('click', () => {
      growthPreviewOpen = false;
      void session.growthTrain();
    });
    root.querySelector('[data-action="growth-consolidate"]')?.addEventListener('click', () => {
      growthPreviewOpen = false;
      void session.growthConsolidate();
    });
    root.querySelector('[data-action="growth-preview"]')?.addEventListener('click', () => {
      growthPreviewOpen = true;
      refreshUi();
    });
    root.querySelector('[data-action="growth-preview-close"]')?.addEventListener('click', () => {
      growthPreviewOpen = false;
      refreshUi();
    });
    root.querySelector<HTMLButtonElement>('[data-action="growth-confirm-breakthrough"]')?.addEventListener('click', (event) => {
      const button = event.currentTarget as HTMLButtonElement;
      const turn = Number(button.dataset.growthTurn);
      const runId = button.dataset.growthRunId || undefined;
      void session.growthConfirmBreakthrough({
        ...(Number.isFinite(turn) ? { turn } : {}),
        ...(runId ? { runId } : {}),
      });
    });
    root.querySelector('[data-action="toggle-auto"]')?.addEventListener('click', () => {
      if (!state) return;
      session.setPaused(!(state.paused ?? false));
    });
    root.querySelectorAll<HTMLButtonElement>('[data-window-jump]').forEach(link => {
      link.addEventListener('click', () => {
        const target = root.querySelector<HTMLButtonElement>(`[data-offer-id="${link.dataset.windowJump}"] button:enabled`);
        target?.focus({ preventScroll: true });
        target?.scrollIntoView?.({ block: 'center' });
      });
    });
    root.querySelector('[data-action="speed"]')?.addEventListener('click', () => {
      speed = speed === 1 ? 2 : speed === 2 ? 4 : 1;
      refreshUi();
    });
    root.querySelector('[data-action="toggle-mode"]')?.addEventListener('click', () => {
      if (!state) return;
      growthPreviewOpen = false;
      const enteringManual = state.autoPlay;
      // 手机端切回手动并拿到待选事件后显示到最新；普通看海回读与桌面双栏保持原状。
      void session.setAutoPlay(!state.autoPlay).then((result) => {
        if (!result.ok || !enteringManual || isWideLayout()) return;
        const current = session.getState();
        if (!current || current.autoPlay || !current.pending) return;
        forceTimelineFollow = true;
        render();
      });
    });
    root.querySelector('[data-action="tap-next"]')?.addEventListener('click', () => {
      void session.stepAuto();
    });
    root.querySelector('[data-action="load-earlier"]')?.addEventListener('click', () => {
      const scrollEl = root.querySelector<HTMLElement>('[data-timeline-scroll]');
      if (!scrollEl) return;
      prependTimelineAdjust = { oldHeight: scrollEl.scrollHeight, oldTop: scrollEl.scrollTop };
      timelineFollowing = false;
      timelineStart = Math.max(0, timelineStart - TIMELINE_BATCH_SIZE);
      render();
    });
    root.querySelector('[data-action="return-latest"]')?.addEventListener('click', () => {
      forceTimelineFollow = true;
      render();
    });
    root.querySelectorAll<HTMLDetailsElement>('details.current-event').forEach((details) => {
      details.addEventListener('toggle', () => {
        const wasOpen = decisionOpen;
        decisionOpen = details.open;
        if (!wasOpen && details.open && !isWideLayout() && !state?.life) {
          const feed = root.querySelector<HTMLElement>('[data-timeline-scroll]');
          if (feed) {
            feed.scrollTop = feed.scrollHeight;
            updateTimelineLatestButton();
          }
        }
      });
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

    const timelineEl = root.querySelector<HTMLElement>('[data-timeline-scroll]');
    if (timelineEl && timelineScrollPlan) {
      if (timelineScrollPlan.mode === 'bottom') {
        timelineEl.scrollTop = timelineEl.scrollHeight;
      } else if (timelineScrollPlan.mode === 'prepend') {
        timelineEl.scrollTop = timelineEl.scrollHeight - timelineScrollPlan.oldHeight + timelineScrollPlan.oldTop;
      } else {
        timelineEl.scrollTop = timelineScrollPlan.oldTop;
      }
      timelineEl.addEventListener('scroll', updateTimelineLatestButton, { passive: true });
      updateTimelineLatestButton();
    }
    if (freeInputFocus) {
      const input = root.querySelector<HTMLTextAreaElement>('[data-free-action]');
      if (input) {
        input.focus();
        if (freeInputFocus.start !== null && freeInputFocus.end !== null) {
          try {
            input.setSelectionRange(freeInputFocus.start, freeInputFocus.end);
          } catch {
            // 某些输入控件不支持 selection，忽略即可。
          }
        }
      }
    }
  }

  async function submitFreeAction(): Promise<void> {
    const input = root.querySelector<HTMLTextAreaElement>('[data-free-action]');
    const text = (input?.value ?? actionDraft).trim();
    if (!text) return;
    actionDraft = text;
    const result = await session.submitAction(text);
    if (result.ok) {
      growthPreviewOpen = Boolean(result.value);
      actionDraft = '';
      refreshUi();
    }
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
        ${renderLifeSummary(currentState)}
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

  function openSettingsDialog(): void {
    const current = readApiSettings();
    let closed = false;
    const pendingTests = new Set<AbortController>();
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
      const controller = new AbortController();
      pendingTests.add(controller);
      button.disabled = true;
      if (status) status.textContent = '正在测试连接…';
      try {
        const reply = await new ApiDriver(config).testConnection(controller.signal);
        if (closed) return;
        if (status) status.textContent = `连接成功：${reply || 'API 已返回内容。'}`;
        if (sameApiConfig(config)) session.recoverApiHealth();
      } catch (error) {
        if (closed || controller.signal.aborted) return;
        if (status) status.textContent = `连接失败：${error instanceof Error ? error.message : '未知错误'}`;
      } finally {
        pendingTests.delete(controller);
        if (!closed) button.disabled = false;
      }
    });
    dialog.addEventListener('close', () => {
      closed = true;
      for (const controller of pendingTests) controller.abort();
      pendingTests.clear();
      if (dialog.returnValue === 'save') {
        const data = new FormData(form);
        localStorage.setItem(API_KEY, JSON.stringify({
          baseUrl: String(data.get('baseUrl') ?? ''),
          apiKey: String(data.get('apiKey') ?? ''),
          model: String(data.get('model') ?? ''),
          narrativeMode: normalizeNarrativeMode(data.get('narrativeMode')),
        }));
        applyNarrativeSettings(true);
        session.recoverApiHealth();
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
