import { DEFAULT_ATTRIBUTES } from '../core/attributes.js';
import { ACTION_LABELS } from '../core/free-action.js';
import { formatDate } from '../core/time.js';
import type { ActionCategory, ActionOutcome, TimeUnit, TimelineEntry } from '../core/types.js';

/** 每次渲染的时间线批量，避免长局一次性创建过多 DOM 节点。 */
export const TIMELINE_BATCH_SIZE = 20;

const ACTION_OUTCOME_LABELS: Record<ActionOutcome, string> = {
  success: '成功',
  partial: '勉强成功',
  failure: '失败',
};

export interface TimelineEntryRenderOptions {
  timeUnit: TimeUnit;
  isCurrent: boolean;
  /** 最近一回合的 AI 增强正文；只影响展示，不回写状态。 */
  enhancedNarration?: string;
  /** 仅附加在当前最新记录上的操作区（如 AI 叙事增强控制），不改动历史数据。 */
  controlHtml?: string;
}

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * 将已有 timeline 数据拆成“人物动态”和“隐藏事件”两类展示内容。
 * 不生成、不推测任何未存在于存档中的消息。
 */
export function splitTimelineNews(entry: TimelineEntry): { people: string[]; hidden: string[] } {
  const news = entry.news ?? [];
  if (!entry.secret) return { people: news, hidden: [] };
  const hidden = news.filter((line) => line.startsWith('隐藏机缘「'));
  return {
    people: news.filter((line) => !hidden.includes(line)),
    hidden,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanText(value: unknown, maxLength: number): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, maxLength) : undefined;
}

function unitInterval(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;
}

function resolveStatLabel(stat: unknown, reasons: string[]): string {
  const recordedLabel = reasons[0]?.match(/^([^\s：:]{1,20})\s+-?\d+(?:\.\d+)?$/)?.[1];
  if (recordedLabel) return recordedLabel;
  if (typeof stat === 'string') {
    return DEFAULT_ATTRIBUTES.find((attr) => attr.key === stat)?.label ?? cleanText(stat, 40) ?? '未记录';
  }
  return '未记录';
}

/**
 * 自由行动「判定详情」：默认折叠，只展示存档中已有的判定记录。
 * 规则层在铁律拦截或目标已故时写入 chance=0、roll=1 且不消耗随机数；
 * 正常掷骰 chance 在 [0.05, 0.95] 且 roll 在 [0, 1)，据此区分「受阻未掷骰」与掷骰结果，不把未掷骰显示成掷出 1.00。
 */
export function renderActionDetails(action: unknown): string {
  if (!isRecord(action)) return '';
  const intent = isRecord(action.intent) ? action.intent : undefined;
  const check = isRecord(action.check) ? action.check : undefined;
  const input = cleanText(action.text, 300) ?? cleanText(intent?.text, 300);
  const category = typeof intent?.actionType === 'string' && intent.actionType in ACTION_LABELS
    ? ACTION_LABELS[intent.actionType as ActionCategory] : undefined;
  const target = cleanText(intent?.target, 80);
  const source = action.source === 'api' ? 'API 解析' : action.source === 'local' ? '本地规则' : undefined;
  const meta = [category, target ? `目标：${target}` : undefined, source].filter(Boolean).join(' · ');
  const reasons = Array.isArray(check?.reasons)
    ? check.reasons.map((line) => cleanText(line, 300)).filter((line): line is string => Boolean(line)).slice(0, 10)
    : [];
  const chance = unitInterval(check?.chance);
  const roll = unitInterval(check?.roll);
  const hasCheckData = Boolean(check) && (chance !== undefined || roll !== undefined
    || typeof check?.outcome === 'string' || reasons.length > 0);

  let checkHtml: string;
  if (!hasCheckData) {
    checkHtml = '<div class="tl-action-note">判定记录不完整（可能来自旧存档），无法还原成功率与掷骰。</div>';
  } else {
    const noRoll = (chance !== undefined && chance <= 0) || (roll !== undefined && roll >= 1);
    const outcome = typeof check?.outcome === 'string' && check.outcome in ACTION_OUTCOME_LABELS
      ? (check.outcome as ActionOutcome) : undefined;
    const outcomeLabel = noRoll ? '受阻（未掷骰）' : outcome ? ACTION_OUTCOME_LABELS[outcome] : '未记录';
    const outcomeClass = noRoll ? 'is-blocked' : outcome ? `is-${outcome}` : '';
    const chanceText = noRoll ? '未掷骰' : chance !== undefined ? `${Math.round(chance * 100)}%` : '未记录';
    const rollText = noRoll ? '未掷骰' : roll !== undefined ? roll.toFixed(2) : '未记录';
    const statText = resolveStatLabel(check?.stat, reasons);
    const reasonsHtml = reasons.length > 0
      ? `<ul>${reasons.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`
      : '<div class="tl-action-note">未记录判定原因</div>';
    checkHtml = `
      <div class="tl-action-checks">
        <span class="tl-action-badge ${outcomeClass}">${esc(outcomeLabel)}</span>
        <span>判定属性：${esc(statText)}</span>
        <span>成功率：${esc(chanceText)}</span>
        <span>掷骰：${esc(rollText)}</span>
      </div>
      <div class="tl-action-reasons">
        <div class="tl-action-key">判定原因</div>
        ${reasonsHtml}
      </div>`;
  }

  return `
    <details class="tl-action-details">
      <summary class="tl-action-summary">判定详情</summary>
      <div class="tl-action-body">
        <div class="tl-action-line">
          <span class="tl-action-key">原始输入</span>
          <span class="tl-action-val tl-action-input">${input ? esc(input) : '未记录原始输入'}</span>
        </div>
        ${meta ? `<div class="tl-action-line"><span class="tl-action-key">行动分类</span><span class="tl-action-val">${esc(meta)}</span></div>` : ''}
        ${checkHtml}
      </div>
    </details>`;
}

/** 渲染单条时间线记录；只读取 TimelineEntry 既有字段，不修改数据。 */
export function renderTimelineEntry(entry: TimelineEntry, options: TimelineEntryRenderOptions): string {
  const { people, hidden } = splitTimelineNews(entry);
  const narration = options.enhancedNarration ?? entry.narration;
  const dateLabel = formatDate(entry.year, entry.month, entry.week, options.timeUnit);
  return `
    <article class="tl-item${options.isCurrent ? ' current' : ''}">
      <div class="tl-year">${esc(dateLabel)} · ${entry.age} 岁${options.isCurrent ? ' <span class="current-mark">当前</span>' : ''}</div>
      <div class="tl-title">${esc(entry.title)}</div>
      <p class="tl-narration">${esc(narration)}</p>
      ${entry.outcome ? `<p class="tl-outcome">${esc(entry.outcome)}</p>` : ''}
      ${entry.deltas.length > 0 ? `<div class="deltas" aria-label="属性变化">${entry.deltas.map((delta) => `<span class="delta ${delta.delta > 0 ? 'plus' : 'minus'}">${esc(delta.label)} ${delta.delta > 0 ? '+' : ''}${delta.delta}</span>`).join('')}</div>` : ''}
      ${renderActionDetails(entry.action)}
      ${people.length > 0 ? `<div class="tl-section tl-people" aria-label="人物动态"><div class="tl-label">人物动态</div>${people.map((line) => `<p>${esc(line)}</p>`).join('')}</div>` : ''}
      ${entry.social ? `<div class="tl-section tl-world" aria-label="天下局势"><div class="tl-label">天下局势</div><p>${esc(entry.social.summary)}</p></div>` : ''}
      ${entry.secret ? `<div class="tl-section tl-secret" aria-label="隐藏事件"><div class="tl-label">隐藏事件</div><p class="tl-secret-title">${esc(entry.secret)}</p>${hidden.map((line) => `<p>${esc(line)}</p>`).join('')}</div>` : ''}
      ${options.controlHtml ?? ''}
    </article>`;
}
