import { decodeLife } from '../core/life-contract.js';
import { applyLifeTransaction, enterOverworkInsteadOfEnding, LIFE_CHOICE_PREFIX, REST_EVENT_ID } from '../core/life-runtime.js';
import type { LifeCauseChange, LifeCheck, LifeCommand, LifeOffer, LifeResult, LifeState, WorldState } from '../core/types.js';
import { appendCauseRecord } from './urban-causes.js';

/**
 * urban-v2 十二组真实代表事件(M2.4 返修)。
 * 效果与文案共用 EFFECT_TEXT 与 applyEffect,保证展示与实际结算严格一致。
 * 仅 catalog='urban-v2' 生效,不改 v1、不写世界卡、零网络。
 */

type EffectId =
  | 'skill-plus-5' | 'skill-plus-4' | 'skill-plus-3'
  | 'cash-plus-165' | 'cash-plus-138' | 'cash-plus-90' | 'cash-plus-80' | 'cash-plus-60' | 'cash-plus-70' | 'cash-plus-50' | 'cash-plus-260'
  | 'health-plus-8' | 'health-plus-4' | 'repair-share'
  | 'penalty-health-6' | 'penalty-health-4' | 'penalty-rent-50' | 'penalty-friend';

const EFFECT_TEXT: Record<EffectId, string> = {
  'skill-plus-5': '专业 +5',
  'skill-plus-4': '专业 +4',
  'skill-plus-3': '专业 +3、精力 +2',
  'cash-plus-165': '现金 +165(本金 150 与利息 15)',
  'cash-plus-138': '现金 +138(本金 120 与利息 18)',
  'cash-plus-90': '现金 +90',
  'cash-plus-80': '现金 +80(外单分成)',
  'cash-plus-60': '现金 +60',
  'cash-plus-70': '现金 +70',
  'cash-plus-50': '现金 +50',
  'cash-plus-260': '现金 +260(本金 200 与分成 60)',
  'health-plus-8': '精力 +8',
  'health-plus-4': '精力 +4',
  'repair-share': '分摊(至多 60 现金)、精力 +4',
  'penalty-health-6': '精力 -6',
  'penalty-health-4': '精力 -4',
  'penalty-rent-50': '临时加租支出(至多 50 现金)',
  'penalty-friend': '老友好感 -4',
};

export interface UrbanEventOptionSpec {
  key: 'a' | 'b';
  name: string;
  cashDelta: number;
  healthDelta: number;
  spiritDelta?: number;
  itemAdd?: string;         // 仅用已有中文映射物品 id
  followUp?: { delay: number; effect: EffectId };
}

export interface UrbanEventGroupSpec {
  id: string;
  title: string;
  goalId: string;
  stage: 'review' | 'lead' | 'partner' | 'stable' | 'independent';
  pair?: string;
  triggerTurn: number;
  windowTurns: number;
  options: [UrbanEventOptionSpec, UrbanEventOptionSpec];
  exit: { name: string; followUp?: { delay: number; effect: EffectId } };
}

export const URBAN_EVENT_REVISION_DELAY = 2;

const OPT = (
  key: 'a' | 'b', name: string, cashDelta: number, healthDelta: number,
  extra: Partial<Omit<UrbanEventOptionSpec, 'key' | 'name' | 'cashDelta' | 'healthDelta'>> = {},
): UrbanEventOptionSpec => ({ key, name, cashDelta, healthDelta, ...extra });

const FU = (delay: number, effect: EffectId) => ({ delay, effect });

export const URBAN_EVENT_GROUPS: readonly UrbanEventGroupSpec[] = [
  // 四对知情限时互斥(同触发、同窗口,同时可见)
  {
    id: 'g01', title: '季度外部集训', goalId: 'promotion', stage: 'review', pair: 'g02',
    triggerTurn: 4, windowTurns: 3,
    options: [
      OPT('a', '自费参训', -140, -4, { followUp: FU(2, 'skill-plus-5') }),
      OPT('b', '留岗攻坚拿津贴', 140, -10, { followUp: FU(2, 'skill-plus-3') }),
    ],
    exit: { name: '本窗口两项不接', followUp: FU(1, 'penalty-health-4') },
  },
  {
    id: 'g02', title: '季度项目奖金', goalId: 'project', stage: 'partner', pair: 'g01',
    triggerTurn: 4, windowTurns: 3,
    options: [
      OPT('a', '领个人项目奖金', 200, -3),
      OPT('b', '共享团队设备池', 60, -2, { spiritDelta: 5 }),
    ],
    exit: { name: '放弃本次分配', followUp: FU(1, 'penalty-health-4') },
  },
  {
    id: 'g03', title: '整租续约方案', goalId: 'project', stage: 'stable', pair: 'g04',
    triggerTurn: 8, windowTurns: 3,
    options: [
      OPT('a', '自费整租锁一年价', -120, 0, { followUp: FU(2, 'health-plus-8') }),
      OPT('b', '合租分摊省首期', 20, -3, { spiritDelta: -3 }),
    ],
    exit: { name: '暂不续约再观望', followUp: FU(1, 'penalty-rent-50') },
  },
  {
    id: 'g04', title: '合租分摊方案', goalId: 'project', stage: 'stable', pair: 'g03',
    triggerTurn: 8, windowTurns: 3,
    options: [
      OPT('a', '多承担换室友口碑', -100, -2, { spiritDelta: 4 }),
      OPT('b', '按房平摊省现金', -40, -4),
    ],
    exit: { name: '拒绝参与分摊谈判', followUp: FU(1, 'penalty-rent-50') },
  },
  {
    id: 'g05', title: '正版专业工具采购', goalId: 'promotion', stage: 'lead', pair: 'g06',
    triggerTurn: 13, windowTurns: 3,
    options: [
      OPT('a', '购入正版专业工具', -200, 0, { itemAdd: 'workstation', followUp: FU(2, 'skill-plus-5') }),
      OPT('b', '改造手头旧工具', -20, -8, { followUp: FU(2, 'skill-plus-3') }),
    ],
    exit: { name: '本窗口不采购', followUp: FU(1, 'penalty-health-4') },
  },
  {
    id: 'g06', title: '熟人二手设备渠道', goalId: 'promotion', stage: 'lead', pair: 'g05',
    triggerTurn: 13, windowTurns: 3,
    options: [
      OPT('a', '淘二手工作台', -90, -4, { itemAdd: 'workstation' }),
      OPT('b', '请朋友借工具过渡', 0, -4, { spiritDelta: -5, followUp: FU(2, 'skill-plus-4') }),
    ],
    exit: { name: '不淘旧货', followUp: FU(1, 'penalty-health-4') },
  },
  {
    id: 'g07', title: '季度稳健理财', goalId: 'project', stage: 'partner', pair: 'g08',
    triggerTurn: 19, windowTurns: 3,
    options: [
      OPT('a', '定存 150 理财', -150, 0, { followUp: FU(2, 'cash-plus-165') }),
      OPT('b', '小额流动理财 60', -60, 0, { followUp: FU(2, 'cash-plus-70') }),
    ],
    exit: { name: '暂不配置资金', followUp: FU(1, 'penalty-health-4') },
  },
  {
    id: 'g08', title: '朋友周转往来', goalId: 'project', stage: 'independent', pair: 'g07',
    triggerTurn: 19, windowTurns: 3,
    options: [
      OPT('a', '借给朋友 120 周转', -120, 0, { followUp: FU(2, 'cash-plus-138') }),
      OPT('b', '免费帮工攒人情', 0, -6, { spiritDelta: 5, followUp: FU(2, 'cash-plus-50') }),
    ],
    exit: { name: '暂不往来周转', followUp: FU(1, 'penalty-health-4') },
  },
  // 四组独立代表事件
  {
    id: 'g09', title: '租房水管抢修', goalId: 'project', stage: 'stable',
    triggerTurn: 2, windowTurns: 3,
    options: [
      OPT('a', '自费 180 连夜请师傅修', -180, -4, { followUp: FU(2, 'cash-plus-90') }),
      OPT('b', '关总阀等房东报修', 0, -6, { followUp: FU(2, 'repair-share') }),
    ],
    exit: { name: '先睡明天再说', followUp: FU(1, 'penalty-health-6') },
  },
  {
    id: 'g10', title: '年度体检异常复查', goalId: 'project', stage: 'stable',
    triggerTurn: 17, windowTurns: 3,
    options: [
      OPT('a', '专家深度复查 120', -120, 4, { followUp: FU(2, 'health-plus-8') }),
      OPT('b', '自我调息观察一周', 0, 3, { followUp: FU(2, 'health-plus-4') }),
    ],
    exit: { name: '忽略体检报告', followUp: FU(1, 'penalty-health-6') },
  },
  {
    id: 'g11', title: '旧友工作室邀约', goalId: 'promotion', stage: 'independent',
    triggerTurn: 24, windowTurns: 3,
    options: [
      OPT('a', '小额入股 200 接外单', -200, -3, { spiritDelta: 3, followUp: FU(2, 'cash-plus-260') }),
      OPT('b', '不投钱只帮技术忙', 0, -8, { spiritDelta: 6, followUp: FU(2, 'cash-plus-60') }),
    ],
    exit: { name: '婉拒旧友邀约', followUp: FU(1, 'penalty-friend') },
  },
  {
    id: 'g12', title: '旧书摊批注笔记', goalId: 'promotion', stage: 'review',
    triggerTurn: 30, windowTurns: 3,
    options: [
      OPT('a', '买下笔记研读', -80, -2, { followUp: FU(2, 'skill-plus-5') }),
      OPT('b', '帮摊主整理换书单', 0, -5, { followUp: FU(2, 'skill-plus-3') }),
    ],
    exit: { name: '翻一翻不买', followUp: FU(1, 'penalty-health-4') },
  },
];

export const URBAN_EVENT_PAIR_IDS: readonly [string, string][] = [
  ['g01', 'g02'], ['g03', 'g04'], ['g05', 'g06'], ['g07', 'g08'],
];

const GROUP_MAP = new Map(URBAN_EVENT_GROUPS.map((g) => [g.id, g]));
const MAX_OPEN_FOLLOWUPS = 4;
const G11_A_V2_ID_PREFIX = 'cause-ev-g11-a-v2';
const G11_A_V2_ROOT_PREFIX = `${G11_A_V2_ID_PREFIX}-`;
const G11_A_LEGACY_EFFECT: EffectId = 'cash-plus-80';

const oppIdOf = (groupId: string) => `opp-ev-${groupId}`;
const closedFlag = (groupId: string) => `ev-closed-${groupId}`;
const isV2 = (state: Readonly<WorldState>) => state.life?.contract === 2 && state.life.catalog === 'urban-v2';
const findOpp = (state: Readonly<WorldState>, groupId: string) =>
  (state.life?.opportunities ?? []).find((item) => item.id === oppIdOf(groupId));

function statAfter(value: number, delta: number): number {
  return Math.max(0, Math.min(100, value + delta));
}

function isWindowOpen(state: Readonly<WorldState>, group: UrbanEventGroupSpec): boolean {
  const opp = findOpp(state, group.id);
  return !!opp && opp.status === 'offered' && opp.windowLeft > 0
    && opp.since <= state.turn && !state.flags.includes(closedFlag(group.id));
}

function followUpMarker(groupId: string, key: 'a' | 'b' | 'x', turn: number, delay: number): string {
  return `evp-${groupId}-${key}-t${turn + delay}`;
}

function isFollowUpMarker(value: string): boolean {
  return value.startsWith('evp-');
}

function signed(n: number): string {
  return n > 0 ? `+${n}` : `${n}`;
}

/** 即时成本/收益中文描述,完全由数值字段生成。 */
function immediateCostText(opt: { cashDelta: number; healthDelta: number; spiritDelta?: number }): string {
  const parts: string[] = [];
  if (opt.cashDelta < 0) parts.push(`现金 ${opt.cashDelta}`);
  if (opt.healthDelta < 0) parts.push(`精力 ${opt.healthDelta}`);
  if ((opt.spiritDelta ?? 0) < 0) parts.push(`人脉 ${opt.spiritDelta}`);
  return parts.length ? parts.join('、') : '无直接损耗';
}

function immediateGainText(opt: { cashDelta: number; healthDelta: number; spiritDelta?: number; itemAdd?: string }): string {
  const parts: string[] = [];
  if (opt.cashDelta > 0) parts.push(`现金 ${signed(opt.cashDelta)}`);
  if (opt.healthDelta > 0) parts.push(`精力 ${signed(opt.healthDelta)}`);
  if ((opt.spiritDelta ?? 0) > 0) parts.push(`人脉 ${signed(opt.spiritDelta ?? 0)}`);
  if (opt.itemAdd === 'workstation') parts.push('专业工具 ×1');
  return parts.length ? parts.join('、') : '无即时收益';
}

const EARLY_REASONS: Partial<Record<string, string>> = {
  g10: '精力降至 20 或以下',
  g11: '筹备独立项目时人脉达到 45',
  g12: '评审失利，可趁等待期补专业',
};

export function urbanV2EventOffers(state: Readonly<WorldState>): LifeOffer[] {
  if (!isV2(state)) return [];
  const list: LifeOffer[] = [];
  for (const group of URBAN_EVENT_GROUPS) {
    if (!isWindowOpen(state, group)) continue;
    const opp = findOpp(state, group.id)!;
    const reason = opp.since < group.triggerTurn ? EARLY_REASONS[group.id] : undefined;
    const windowText = `${reason ? reason + '，提前开放。' : ''}窗口剩余 ${opp.windowLeft} 个可行动回合`;
    const partner = group.pair ? GROUP_MAP.get(group.pair)! : undefined;
    const partnerOpen = partner !== undefined && isWindowOpen(state, partner);
    const isRestPending = state.pending?.eventId === REST_EVENT_ID;
    const partnerLeftAfterThisTurn = partnerOpen
      ? (isRestPending ? partnerOppLeft(state, partner!.id) : Math.max(0, partnerOppLeft(state, partner!.id) - 1))
      : 0;
    const pairText = !partner ? ''
      : partnerOpen
        ? `；互斥「${partner.title}」:选本组任一行动关闭对方,过窗未选则两组均错过`
        : `；互斥「${partner.title}」已关闭,本组选择不再影响对方`;
    for (const option of group.options) {
      const blocked = optionBlocker(state, group, option.key);
      const fuText = option.followUp ? `${option.followUp.delay} 回合后:${EFFECT_TEXT[option.followUp.effect]}` : '无延迟结算';
      list.push({
        id: `ev-${group.id}-${option.key}`,
        label: `${group.title}:${option.name}`,
        needs: [],
        costs: [immediateCostText(option)],
        risks: [`即时收益:${immediateGainText(option)}；后续 ${fuText}${pairText}`, windowText],
        goals: [],
        ...(blocked ? { blocked } : {}),
      });
    }
    const exitBlocked = optionBlocker(state, group, 'x');
    const exitDelay = group.exit.followUp ? `${group.exit.followUp.delay} 回合后 ${EFFECT_TEXT[group.exit.followUp.effect]}` : '无延迟后果';
    let exitCost = '放弃本组窗口';
    let exitLead = `拒绝后果:${exitDelay}；本组不再重推`;
    if (partner && partnerOpen && partnerLeftAfterThisTurn > 0) {
      exitCost = '仅放弃本组,不影响配对窗口';
      exitLead = `拒绝后果(仅拒本组,配对窗口仍保留):${exitDelay}；本组不再重推`;
    } else if (partner && partnerOpen) {
      exitCost = '仅放弃本组（对方窗口本轮到期）';
      exitLead = `拒绝后果:${exitDelay}；本组不再重推（对方窗口也仅剩本回合，本次行动后同因过窗关闭）`;
    } else if (partner) {
      exitCost = '放弃本组窗口（配对已关闭）';
      exitLead = `拒绝后果:${exitDelay}；本组不再重推（配对已关闭，本项不再影响对方）`;
    }
    list.push({
      id: `ev-${group.id}-x`,
      label: `${group.title}:${group.exit.name}`,
      needs: [],
      costs: [exitCost],
      risks: [exitLead, windowText],
      goals: [],
      ...(exitBlocked ? { blocked: exitBlocked } : {}),
    });
  }
  return list;
}

function partnerOppLeft(state: Readonly<WorldState>, groupId: string): number {
  return findOpp(state, groupId)?.windowLeft ?? 0;
}

/** 拒绝项与 A/B 共用同一并发延迟权限槽。 */
function optionBlocker(state: Readonly<WorldState>, group: UrbanEventGroupSpec, key: 'a' | 'b' | 'x'): string | undefined {
  if (!isV2(state) || !isWindowOpen(state, group)) return 'opportunity-not-open';
  if (key !== 'x') {
    const option = group.options.find((item) => item.key === key)!;
    if (option.cashDelta < 0 && state.life!.cash < -option.cashDelta) return 'insufficient-balance';
  }
  const fu = key === 'x' ? group.exit.followUp : group.options.find((o) => o.key === key)!.followUp;
  if (fu) {
    const active = state.life!.commitments.filter(isFollowUpMarker).length;
    if (active >= MAX_OPEN_FOLLOWUPS) return 'follow-up-capacity-full';
  }
  return undefined;
}

function parseEventChoice(choiceId: string): { groupId: string; key: 'a' | 'b' | 'x' } | null {
  if (!choiceId.startsWith(LIFE_CHOICE_PREFIX)) return null;
  const m = /^ev-(g\d{2})-([abx])$/.exec(choiceId.slice(LIFE_CHOICE_PREFIX.length));
  if (!m) return null;
  return GROUP_MAP.has(m[1]) ? { groupId: m[1], key: m[2] as 'a' | 'b' | 'x' } : null;
}

export function urbanV2EventCheck(state: Readonly<WorldState>, cmd: LifeCommand): LifeCheck | null {
  const parsed = parseEventChoice(cmd.choiceId);
  if (!parsed) return null;
  if (!isV2(state)) return { ok: false, reason: 'unknown-offer' };
  const blocked = optionBlocker(state, GROUP_MAP.get(parsed.groupId)!, parsed.key);
  return blocked ? { ok: false, reason: blocked } : { ok: true };
}

export function urbanV2EventResolve(state: Readonly<WorldState>, cmd: LifeCommand): LifeResult | null {
  const parsed = parseEventChoice(cmd.choiceId);
  if (!parsed) return null;
  if (!isV2(state)) return { ok: false, reason: 'unknown-offer' };
  const group = GROUP_MAP.get(parsed.groupId)!;
  const gate = optionBlocker(state, group, parsed.key);
  if (gate) return { ok: false, reason: gate };

  const next: WorldState = structuredClone(state);
  const life = next.life!;
  const turn = next.turn;
  const me = next.characters[next.playerId];
  const cashBefore = life.cash;
  const healthBefore = me.stats.health;
  const spiritBefore = me.stats.spirit;
  const commitmentsAdd: string[] = [];
  let tx: LifeState | null;

  if (parsed.key === 'x') {
    const fu = group.exit.followUp;
    if (fu) commitmentsAdd.push(followUpMarker(group.id, 'x', turn, fu.delay));
    tx = applyLifeTransaction(life, turn, { commitments: { add: commitmentsAdd } });
  } else {
    const option = group.options.find((item) => item.key === parsed.key)!;
    if (option.followUp) commitmentsAdd.push(followUpMarker(group.id, option.key, turn, option.followUp.delay));
    tx = applyLifeTransaction(life, turn, {
      ...(option.cashDelta ? { cash: option.cashDelta } : {}),
      ...(option.itemAdd ? { items: { [option.itemAdd]: 1 } } : {}),
      ...(commitmentsAdd.length ? { commitments: { add: commitmentsAdd } } : {}),
    });
  }
  if (!tx) return { ok: false, reason: '资源或延迟槽不足,已拒绝' };

  const healthDelta = parsed.key === 'x' ? 0 : group.options.find((o) => o.key === parsed.key)!.healthDelta;
  me.stats.health = statAfter(healthBefore, healthDelta);
  if (parsed.key !== 'x') {
    const option = group.options.find((o) => o.key === parsed.key)!;
    me.stats.spirit = statAfter(me.stats.spirit, option.spiritDelta ?? 0);
  }

  next.life = tx;
  const nextLife = next.life;
  const selfOpp = nextLife.opportunities?.find((item) => item.id === oppIdOf(group.id));
  if (selfOpp) selfOpp.status = parsed.key === 'x' ? 'declined' : 'resolved';

  const change: LifeCauseChange[] = [];
  const pushDelta = (path: string, before: number, after: number) => {
    if (before !== after) change.push({ path, before, after });
  };
  pushDelta('life.cash', cashBefore, nextLife.cash);
  pushDelta('player.health', healthBefore, me.stats.health);
  pushDelta('player.spirit', spiritBefore, me.stats.spirit);
  for (const itemId of new Set([...Object.keys(state.life!.items), ...Object.keys(nextLife.items)])) {
    pushDelta(`life.items.${itemId}`, state.life!.items[itemId] ?? 0, nextLife.items[itemId] ?? 0);
  }
  const rootCause = appendCauseRecord(nextLife, {
    idPrefix: group.id === 'g11' && parsed.key === 'a' ? G11_A_V2_ID_PREFIX : `cause-ev-${group.id}-${parsed.key}`, turn, kind: 'choice',
    change,
    visibility: 'public',
    result: `ev-${group.id}-${parsed.key}-chosen`,
    choiceId: `${group.id}-${parsed.key}`,
    actorId: next.playerId,
  });
  if (!rootCause) return { ok: false, reason: '因果容量不足,未发生结算' };

  next.flags.push(closedFlag(group.id));
  if (group.pair && parsed.key !== 'x') {
    const partner = GROUP_MAP.get(group.pair)!;
    const partnerOpp = nextLife.opportunities?.find((item) => item.id === oppIdOf(partner.id));
    if (partnerOpp && partnerOpp.status === 'offered') {
      partnerOpp.status = 'declined';
      partnerOpp.windowLeft = 0;
      appendCauseRecord(nextLife, {
        idPrefix: `cause-ev-${group.id}-mutex`, turn, kind: 'opportunity',
        change: [{ path: `opp-ev-${partner.id}.status`, before: 'offered', after: 'declined' }],
        visibility: 'public',
        result: `mutex-${group.id}-closes-${partner.id}`,
        causeIds: [rootCause.id],
      });
    }
    if (!next.flags.includes(closedFlag(partner.id))) next.flags.push(closedFlag(partner.id));
  }

  pruneClosedEventOpps(nextLife);
  const checked = decodeLife(JSON.parse(JSON.stringify(nextLife)), turn);
  if (!checked || canonical(checked) !== canonical(nextLife)) {
    return { ok: false, reason: '事件结算未通过结构复核' };
  }
  return { ok: true, state: next };
}

/**
 * 回合推进后的生命周期:整体在临时副本上执行并一次性校验提交,
 * 回访与因果/标记消费原子,回访批结束后精力归零同步进入过劳;ended 或非 v2 一律原样不动。
 */
export function advanceUrbanV2Events(next: WorldState): void {
  if (!isV2(next) || !next.life || next.status === 'ended') return;
  const work: WorldState = structuredClone(next);
  let life = work.life!;
  const turn = work.turn;
  const lastTimelineId = work.timeline.at(-1)?.eventId;
  const isRest = lastTimelineId === 'life-rest';

  // 1) 窗口倒计时(仅可行动回合);过窗双方 windowLeft 清零,已拒绝的伙伴不改不写假关闭
  if (!isRest) {
    for (const group of URBAN_EVENT_GROUPS) {
      const opp = findOpp(work, group.id);
      if (!opp || opp.status !== 'offered') continue;
      if (work.flags.includes(closedFlag(group.id))) continue;
      opp.windowLeft = Math.max(0, opp.windowLeft - 1);
      if (opp.windowLeft > 0) continue;
      opp.status = 'missed';
      if (!work.flags.includes(closedFlag(group.id))) work.flags.push(closedFlag(group.id));
      appendCauseRecord(life, {
        idPrefix: `cause-ev-${group.id}-missed`, turn, kind: 'opportunity',
        change: [{ path: `opp-ev-${group.id}.windowLeft`, before: 1, after: 0 }],
        visibility: 'public', result: `window-missed-${group.id}`,
      });
      if (group.pair) {
        const partner = GROUP_MAP.get(group.pair)!;
        const partnerOpp = findOpp(work, partner.id);
        // 只处理仍处于 offered 的伙伴:已拒绝/已关闭的不改状态、不写假关闭
        if (partnerOpp && partnerOpp.status === 'offered' && !work.flags.includes(closedFlag(partner.id))) {
          partnerOpp.status = 'missed';
          partnerOpp.windowLeft = 0;
          work.flags.push(closedFlag(partner.id));
          appendCauseRecord(life, {
            idPrefix: `cause-ev-${partner.id}-missed`, turn, kind: 'opportunity',
            change: [{ path: `opp-ev-${partner.id}.windowLeft`, before: 1, after: 0 }],
            visibility: 'public', result: `window-missed-${partner.id}`,
          });
        }
      }
    }
  }

  // 2) 到期回访:根因缺失时不发奖只清理;原子成功才消费标记
  const dueMarkers = life.commitments.filter((item) => {
    const m = /^evp-(g\d{2})-([abx])-t(\d+)$/.exec(item);
    return m && Number(m[3]) <= turn;
  });
  for (const marker of dueMarkers) {
    const m = /^evp-(g\d{2})-([abx])-t(\d+)$/.exec(marker)!;
    const groupId = m[1];
    const key = m[2] as 'a' | 'b' | 'x';
    const group = GROUP_MAP.get(groupId);
    const resultTag = `ev-${groupId}-followup-${key}`;
    // 已结算过或未知组:清理标记,不发奖励
    if ((life.causes ?? []).some((c) => c.result === resultTag) || !group) {
      removeMarker(life, marker);
      if (!group) {
        appendCauseRecord(life, {
          idPrefix: 'cause-ev-orphan', turn, kind: 'state', change: [],
          visibility: 'public', result: 'orphan-followup-dropped',
        });
      }
      continue;
    }
    const specEffect = key === 'x' ? group.exit.followUp?.effect : group.options.find((o) => o.key === key)!.followUp?.effect;
    const root = (life.causes ?? []).find((c) => c.kind === 'choice' && c.result === `ev-${groupId}-${key}-chosen`);
    // 旧档在途 g11-a 根因无 v2 前缀,按原定价结算不被重定价;不依赖人脉差值推断
    const effect = groupId === 'g11' && key === 'a' && root && !root.id.startsWith(G11_A_V2_ROOT_PREFIX)
      ? G11_A_LEGACY_EFFECT
      : specEffect;
    if (!effect || !root) {
      // 无根不发奖:只消费标记并写失效记录
      removeMarker(life, marker);
      appendCauseRecord(life, {
        idPrefix: `cause-ev-${groupId}-orphan`, turn, kind: 'state', change: [],
        visibility: 'public', result: `orphan-followup-${groupId}`,
      });
      continue;
    }
    // 在临时克隆上执行,保证回访效果+因果+消费标记原子
    const trialLife: LifeState = structuredClone(life);
    const trialNext: WorldState = { ...work, life: trialLife, characters: structuredClone(work.characters) };
    const changes = applyEffect(trialNext, effect);
    const cause = appendCauseRecord(trialLife, {
      idPrefix: `cause-ev-${groupId}-followup`, turn, kind: 'outcome',
      change: changes, visibility: 'public', result: resultTag,
      causeIds: [root.id], actorId: work.playerId,
    });
    if (!cause) continue; // 容量不可回收:保留标记下回合重试,当前回合不动
    removeMarker(trialLife, marker);
    // 整体替换 work.life,现金/物品/承诺/因果一并原子生效
    work.life = trialLife;
    life = work.life;
    work.characters = trialNext.characters;
  }

  // 清理不属于本模块已知格式的畸形 evp 标记,避免占住并发权限槽
  for (const stray of life.commitments.filter((item) => isFollowUpMarker(item) && !/^evp-(g\d{2})-([abx])-t\d+$/.test(item))) {
    removeMarker(life, stray);
  }

  // 3) 开启新窗口:默认限定在触发回合(可容忍顺延 1 可行动回合),每回合最多开 1 组、
  //    同时在开窗口数不超过 4;晚入场旧局绝不补开已过期触发窗口。
  if (!isRest) {
    const units: string[][] = [];
    for (const group of URBAN_EVENT_GROUPS) {
      if (group.pair && group.pair < group.id) continue;
      units.push(group.pair ? [group.id, group.pair] : [group.id]);
    }
    let openedUnits = 0;
    for (const unit of units) {
      if (openedUnits >= 1) break;
      if ((life.causes?.length ?? 0) >= 118) continue;
      if (unit.some((id) => work.flags.includes(closedFlag(id)) || findOpp(work, id))) continue;
      const inTrigger = unit.every((id) => {
        const g = GROUP_MAP.get(id)!;
        return turn >= g.triggerTurn && turn <= g.triggerTurn + 1;
      });
      // 带队后领到足够办理小额理财的工资，可提前面对理财与人情的取舍。
      // 未触发者保留原窗口；已有机会或关闭标记时沿用上面的防重规则。
      const earlyFinance = unit[0] === 'g07' && turn < GROUP_MAP.get('g07')!.triggerTurn
        && work.flags.includes('lead') && work.timeline.at(-1)?.eventId === 'life-steady-work'
        && life.cash >= 60;
      // 原定配对在前，仍共用每回合一个单元、最多四扇窗口的限制。
      const { health, spirit } = work.characters[work.playerId].stats;
      const earlyPersonal = turn < GROUP_MAP.get(unit[0])!.triggerTurn && (
        (unit[0] === 'g10' && life.work === 'normal' && health > 0 && health <= 20)
        || (unit[0] === 'g11' && lastTimelineId === 'life-indie-prep' && spirit >= 45)
        || (unit[0] === 'g12' && lastTimelineId === 'life-accept-review'
          && life.goals.some(goal => goal.id === 'promotion' && goal.status === 'cooldown'))
      );
      if (!inTrigger && !earlyFinance && !earlyPersonal) continue;
      const openSoFar = (life.opportunities ?? []).filter((o) => o.id.startsWith('opp-ev-') && o.status === 'offered').length;
      if (openSoFar + unit.length > 4) continue;
      const created: typeof life.opportunities = [];
      for (const id of unit) {
        const group = GROUP_MAP.get(id)!;
        const rootCause = appendCauseRecord(life, {
          idPrefix: `cause-ev-${id}-open`, turn, kind: 'opportunity',
          change: [{ path: `opportunities.${oppIdOf(id)}`, before: 'closed', after: 'offered' }],
          visibility: 'public', result: `window-open-${id}`,
        });
        if (!rootCause) { created.length = 0; break; }
        created.push({
          id: oppIdOf(id), goalId: group.goalId, stage: group.stage, status: 'offered',
          since: turn, windowTurns: group.windowTurns, windowLeft: group.windowTurns, qualifiedWait: 0,
          seenTurn: turn, causeIds: [rootCause.id],
        });
      }
      if (created.length !== unit.length) {
        // 组内因果写失败则整单元不开(回滚本次刚写入的开窗因果与机会)
        for (const c of created) removeCauseByRef(life, c.causeIds[0]);
        continue;
      }
      life.opportunities = [...(life.opportunities ?? []), ...created];
      openedUnits += 1;
    }
  }

  if (work.status !== 'ended' && work.characters[work.playerId].stats.health <= 0) {
    enterOverworkInsteadOfEnding(work);
  }

  pruneClosedEventOpps(life);
  // 原子提交前结构复核;不满足则完全不写回
  const checked = decodeLife(JSON.parse(JSON.stringify(life)), turn);
  if (checked && canonical(checked) === canonical(life)) {
    next.life = life;
    next.characters = work.characters;
    next.flags = work.flags;
  }
}

function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}

function pruneClosedEventOpps(life: LifeState): void {
  const opps = life.opportunities ?? [];
  // 12 组各最多开启一次 + 4 职业机会 = 16 上限内,正常不丢弃任何关闭状态供读档核验。
  if (opps.length <= 16) return;
  const nonEv = opps.filter((item) => !item.id.startsWith('opp-ev-'));
  const ev = opps.filter((item) => item.id.startsWith('opp-ev-'));
  const openEv = ev.filter((item) => item.status === 'offered');
  const closedEv = ev.filter((item) => item.status !== 'offered');
  const room = Math.max(0, 16 - nonEv.length - openEv.length);
  life.opportunities = [...nonEv, ...openEv, ...closedEv.slice(-room)];
}

function removeCauseByRef(life: LifeState, id?: string): void {
  if (!id || !life.causes) return;
  // 仅清理本次刚写、尚无下游引用的开窗记录
  const referenced = new Set(life.causes.flatMap((c) => c.causeIds));
  if (referenced.has(id)) return;
  life.causes = life.causes.filter((c) => c.id !== id);
}

function removeMarker(life: LifeState, marker: string): boolean {
  const index = life.commitments.indexOf(marker);
  if (index < 0) return false;
  life.commitments.splice(index, 1);
  return true;
}

/** 回访结算单一实现;EFFECT_TEXT 与此表一一对应,文案即结算。 */
function applyEffect(next: WorldState, effect: EffectId): LifeCauseChange[] {
  const life = next.life!;
  const me = next.characters[next.playerId];
  const changes: LifeCauseChange[] = [];
  const cash = (delta: number) => {
    const before = life.cash;
    life.cash = Math.max(0, Math.min(9999999, life.cash + delta));
    if (life.cash !== before) changes.push({ path: 'life.cash', before, after: life.cash });
  };
  const health = (delta: number) => {
    const before = me.stats.health;
    me.stats.health = statAfter(before, delta);
    if (me.stats.health !== before) changes.push({ path: 'player.health', before, after: me.stats.health });
  };
  const skill = (delta: number) => {
    const before = me.stats.comprehension;
    me.stats.comprehension = statAfter(before, delta);
    if (me.stats.comprehension !== before) changes.push({ path: 'player.comprehension', before, after: me.stats.comprehension });
  };

  switch (effect) {
    case 'skill-plus-5': skill(5); break;
    case 'skill-plus-4': skill(4); break;
    case 'skill-plus-3': skill(3); health(2); break;
    case 'cash-plus-165': cash(165); break;
    case 'cash-plus-138': cash(138); break;
    case 'cash-plus-90': cash(90); break;
    case 'cash-plus-80': cash(80); break;
    case 'cash-plus-60': cash(60); break;
    case 'cash-plus-70': cash(70); break;
    case 'cash-plus-50': cash(50); break;
    case 'cash-plus-260': cash(260); break;
    case 'health-plus-8': health(8); break;
    case 'health-plus-4': health(4); break;
    case 'repair-share': cash(-Math.min(60, life.cash)); health(4); break;
    case 'penalty-health-6': health(-6); break;
    case 'penalty-health-4': health(-4); break;
    case 'penalty-rent-50': cash(-Math.min(50, life.cash)); break;
    case 'penalty-friend': {
      const friend = next.characters['npc-friend'];
      if (friend) {
        const before = friend.affinity ?? 40;
        friend.affinity = Math.max(0, before - 4);
        changes.push({ path: 'npc-friend.affinity', before, after: friend.affinity });
      }
      break;
    }
  }
  return changes;
}

const PATH_LABEL: Record<string, string> = {
  'life.cash': '现金', 'player.health': '精力', 'player.comprehension': '专业', 'npc-friend.affinity': '老友好感',
};

/**
 * 提供给 UI 的中文回访反馈接口:只输出公开回访的真实变化,
 * 不含 cause id、evp 标记或内部组号。最近 limit 条,按时间从新到旧。
 */
export function getUrbanEventFeedbackLines(state: Readonly<WorldState>, limit = 5): string[] {
  if (!isV2(state) || !state.life?.causes) return [];
  const lines: string[] = [];
  for (let i = state.life.causes.length - 1; i >= 0 && lines.length < limit; i -= 1) {
    const cause = state.life.causes[i];
    if (cause.kind !== 'outcome' || cause.visibility !== 'public') continue;
    if (!cause.result?.includes('-followup-')) continue;
    const deltas = cause.change.map((c) => {
      const name = PATH_LABEL[c.path];
      if (!name || typeof c.after !== 'number' || typeof c.before !== 'number') return null;
      const delta = c.after - c.before;
      return `${name} ${signed(delta)}`;
    }).filter((v): v is string => !!v);
    lines.push(deltas.length ? `后续回访:${deltas.join('、')}` : '后续回访:已处理');
  }
  return lines;
}
