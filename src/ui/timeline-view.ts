import { formatDate } from '../core/time.js';
import type { TimeUnit, TimelineEntry } from '../core/types.js';

/** 每次渲染的时间线批量，避免长局一次性创建过多 DOM 节点。 */
export const TIMELINE_BATCH_SIZE = 20;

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
      ${people.length > 0 ? `<div class="tl-section tl-people" aria-label="人物动态"><div class="tl-label">人物动态</div>${people.map((line) => `<p>${esc(line)}</p>`).join('')}</div>` : ''}
      ${entry.social ? `<div class="tl-section tl-world" aria-label="天下局势"><div class="tl-label">天下局势</div><p>${esc(entry.social.summary)}</p></div>` : ''}
      ${entry.secret ? `<div class="tl-section tl-secret" aria-label="隐藏事件"><div class="tl-label">隐藏事件</div><p class="tl-secret-title">${esc(entry.secret)}</p>${hidden.map((line) => `<p>${esc(line)}</p>`).join('')}</div>` : ''}
      ${options.controlHtml ?? ''}
    </article>`;
}
