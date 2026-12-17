import {
  DAYS_PER_MONTH, DAYS_PER_QUARTER, DAYS_PER_WEEK, DAYS_PER_YEAR,
  compareDates, dateToDayIndex, dayIndexToDate, type GameDate, type WorldClockDate,
} from './time.js';

export type PeriodKind = 'week' | 'month' | 'quarter' | 'year';

/** 同一时点多个周期边界的稳定执行顺序：由短周期到长周期。 */
export const PERIOD_KIND_ORDER: readonly PeriodKind[] = ['week', 'month', 'quarter', 'year'];

export const PERIOD_DAYS: Readonly<Record<PeriodKind, number>> = {
  week: DAYS_PER_WEEK,
  month: DAYS_PER_MONTH,
  quarter: DAYS_PER_QUARTER,
  year: DAYS_PER_YEAR,
};

const PERIOD_PRIORITY: Readonly<Record<PeriodKind, number>> = {
  week: 0,
  month: 1,
  quarter: 2,
  year: 3,
};

/**
 * 周期边界：dayIndex 为新周期第一日的统一整数坐标，即边界区间 (start, end] 的右端点。
 * completed 为已完成的周期序号（从 1 开始），例如第 1 年结束对应 completed=1、日期为第 2 年第 1 月第 1 周第 1 日。
 */
export interface PeriodBoundary {
  kind: PeriodKind;
  dayIndex: number;
  date: GameDate;
  completed: number;
}

export interface BoundaryBatch {
  dayIndex: number;
  date: GameDate;
  days: number;
  boundaries: PeriodBoundary[];
}

function normalizeKinds(kinds: readonly PeriodKind[] = PERIOD_KIND_ORDER): PeriodKind[] {
  const selected = new Set<PeriodKind>();
  for (const kind of kinds) {
    if (!(kind in PERIOD_DAYS)) throw new RangeError(`未知的周期类型：${String(kind)}`);
    selected.add(kind);
  }
  return [...selected].sort((a, b) => PERIOD_PRIORITY[a] - PERIOD_PRIORITY[b]);
}

function boundaryAt(kind: PeriodKind, dayIndex: number): PeriodBoundary {
  return {
    kind,
    dayIndex,
    date: dayIndexToDate(dayIndex),
    completed: dayIndex / PERIOD_DAYS[kind],
  };
}

function boundaryDaySet(dayIndex: number, kinds: readonly PeriodKind[]): PeriodBoundary[] {
  if (dayIndex <= 0) return [];
  return kinds
    .filter((kind) => dayIndex % PERIOD_DAYS[kind] === 0)
    .map((kind) => boundaryAt(kind, dayIndex));
}

/** 按时间顺序返回 (from, to] 内经过的所有周期边界，同一时点按周→月→季→年排序。 */
export function periodBoundariesBetween(
  from: WorldClockDate,
  to: WorldClockDate,
  kinds: readonly PeriodKind[] = PERIOD_KIND_ORDER,
): PeriodBoundary[] {
  const selected = normalizeKinds(kinds);
  const startIndex = dateToDayIndex(from);
  const endIndex = dateToDayIndex(to);
  if (endIndex < startIndex) {
    throw new RangeError('结束时间不能早于起始时间');
  }
  if (endIndex === startIndex || selected.length === 0) return [];
  const boundaries: PeriodBoundary[] = [];
  for (const kind of selected) {
    const size = PERIOD_DAYS[kind];
    const first = (Math.floor(startIndex / size) + 1) * size;
    for (let dayIndex = first; dayIndex <= endIndex; dayIndex += size) {
      boundaries.push(boundaryAt(kind, dayIndex));
    }
  }
  boundaries.sort((a, b) => (
    a.dayIndex - b.dayIndex || PERIOD_PRIORITY[a.kind] - PERIOD_PRIORITY[b.kind]
  ));
  return boundaries;
}

/**
 * 获取严格晚于当前时刻的下一个周期边界批次：
 * 返回下一到期日及该日发生的全部周期边界（稳定顺序），供逐步推进而无需逐日扫描。
 */
export function nextBoundaryBatch(
  current: WorldClockDate,
  kinds: readonly PeriodKind[] = PERIOD_KIND_ORDER,
): BoundaryBatch | undefined {
  const selected = normalizeKinds(kinds);
  if (selected.length === 0) return undefined;
  const startIndex = dateToDayIndex(current);
  let nextDay = Number.POSITIVE_INFINITY;
  for (const kind of selected) {
    const size = PERIOD_DAYS[kind];
    const candidate = (Math.floor(startIndex / size) + 1) * size;
    if (candidate < nextDay) nextDay = candidate;
  }
  if (!Number.isSafeInteger(nextDay)) return undefined;
  return {
    dayIndex: nextDay,
    date: dayIndexToDate(nextDay),
    days: nextDay - startIndex,
    boundaries: boundaryDaySet(nextDay, selected),
  };
}

/** 获取严格晚于当前时刻的下一个周期边界（如该日有多个边界，返回稳定顺序中的第一个）。 */
export function nextPeriodBoundary(
  current: WorldClockDate,
  kinds: readonly PeriodKind[] = PERIOD_KIND_ORDER,
): PeriodBoundary | undefined {
  return nextBoundaryBatch(current, kinds)?.boundaries[0];
}

/** 某一天发生的全部周期边界（按周→月→季→年稳定排序）；第 0 日没有边界。 */
export function periodBoundariesAt(
  date: WorldClockDate,
  kinds: readonly PeriodKind[] = PERIOD_KIND_ORDER,
): PeriodBoundary[] {
  return boundaryDaySet(dateToDayIndex(date), normalizeKinds(kinds));
}

/** 时间比较：now 是否已到达或越过 target。 */
export function isAtOrAfter(now: WorldClockDate, target: WorldClockDate): boolean {
  return compareDates(now, target) >= 0;
}

/** 到期判断：now 是否已到达或越过 due。 */
export function isDue(now: WorldClockDate, due: WorldClockDate): boolean {
  return isAtOrAfter(now, due);
}

/** 到期判断：now 是否已到达或越过指定周期边界。 */
export function isBoundaryDue(now: WorldClockDate, boundary: PeriodBoundary): boolean {
  return dateToDayIndex(now) >= boundary.dayIndex;
}

/** 距离目标时刻的天数；目标早于当前时返回负数。 */
export function daysUntil(now: WorldClockDate, target: WorldClockDate): number {
  return dateToDayIndex(target) - dateToDayIndex(now);
}
