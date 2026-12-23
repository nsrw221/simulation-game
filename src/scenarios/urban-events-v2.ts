import { decodeLife } from '../core/life-contract.js';
import { applyLifeTransaction, LIFE_CHOICE_PREFIX } from '../core/life-runtime.js';
import type { LifeCauseChange, LifeCheck, LifeCommand, LifeOffer, LifeResult, LifeState, WorldState } from '../core/types.js';
import { appendCauseRecord } from './urban-causes.js';

/**
 * urban-v2 十二组真实代表事件(M2.4)。仅 catalog='urban-v2' 生效;
 * 走 LifeRules 统一原子结算、afterTurn 窗口与延迟回访,不写世界卡、不改 v1。
 * 四对知情限时互斥(g01/g02、g03/g04、g05/g06、g07/g08)+ 四组独立事件(g09..g12),
 * 每组均有两项各自有价值的状态选项与「拒绝/放弃」出口,拒绝有后果且不重推。
 */

export interface UrbanEventOptionSpec {
  key: 'a' | 'b';
  label: string;
  needs: string[];
  costs: string[];
  risks: string[];
  /** 立即现金变动 */
  cashDelta: number;
  healthDelta: number;
  spiritDelta?: number;
  skillDelta?: number;
  /** 即时物品/承诺增量 */
  itemAdd?: string;
  itemRemove?: string;
  commitAdd?: string;
  /** 延迟回访(若声明,窗口关闭后按延迟触发一次) */
  followUp?: {
    delay: number;
    label: string;
    /** 回访基础结算;条件分支在 runner 中按因果事实决定 */
    effect: 'repair-reimburse' | 'repair-share' | 'training-gain' | 'study-gain' | 'rent-rise' | 'shop-return' | 'loan-save' | 'debt-penalty';
  };
}

export interface UrbanEventGroupSpec {
  id: string;               // g01..g12
  title: string;
  goalId: string;           // life.goals 已有目标 ID
  stage: 'review' | 'lead' | 'partner' | 'stable' | 'independent';
  pair?: string;            // 互斥对另一方 ID
  triggerTurn: number;
  windowTurns: number;      // 1–3
  triggerNote: string;
  options: [UrbanEventOptionSpec, UrbanEventOptionSpec];
  exit: {
    label: string; costs: string[]; risks: string[]; followUp?: UrbanEventOptionSpec['followUp'];
  };
}

export const URBAN_EVENT_REVISION_DELAY = 2;

const OPT = (
  key: 'a' | 'b', label: string, cashDelta: number, healthDelta: number,
  rest: Partial<UrbanEventOptionSpec> = {},
): UrbanEventOptionSpec => ({
  key, label, needs: [], costs: [], risks: [], cashDelta, healthDelta, ...rest,
});

export const URBAN_EVENT_GROUPS: readonly UrbanEventGroupSpec[] = [
  {
    id: 'g01', title: '外部集训名额与加班冲刺', goalId: 'promotion', stage: 'review', pair: 'g02',
    triggerTurn: 4, windowTurns: 3, triggerNote: '季度初两个名额同时下达,只能全身心投入一项',
    options: [
      OPT('a', '请假参加外部集训', -140, -4, {
        costs: ['现金 140', '精力 4'], risks: ['占用本期加班机会'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '集训复盘认证', effect: 'training-gain' },
      }),
      OPT('b', '留岗冲刺重点项目', 0, -10, {
        cashDelta: 140, costs: ['精力 10'], risks: ['错过外部集训名额'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '项目奖金与述职素材', effect: 'study-gain' },
      }),
    ],
    exit: { label: '两项都不接', costs: ['本窗口放弃两项'], risks: ['错失本次资源分配'], },
  },
  {
    id: 'g02', title: '项目专项奖金分配', goalId: 'project', stage: 'partner', pair: 'g01',
    triggerTurn: 4, windowTurns: 3, triggerNote: '与外部集训同一窗口下发',
    options: [
      OPT('a', '领个人项目奖金', 200, -3, { costs: ['精力 3'], risks: ['占用精力且关闭集训窗口'] }),
      OPT('b', '转作团队设备基金', 60, 0, {
        spiritDelta: 5, costs: [], risks: ['个人现金较少', '关闭集训窗口'],
      }),
    ],
    exit: { label: '放弃本次分配', costs: [], risks: ['本窗口奖金作废'], },
  },
  {
    id: 'g03', title: '整租续约与合租分摊', goalId: 'project', stage: 'stable', pair: 'g04',
    triggerTurn: 8, windowTurns: 3, triggerNote: '租约到期前同一谈判窗口',
    options: [
      OPT('a', '自费整租锁一年价', -120, 0, {
        costs: ['现金 120'], risks: ['关闭合租分摊窗口'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '稳定居住环境回血', effect: 'loan-save' },
      }),
      OPT('b', '换合租分摊租金', 0, -3, {
        spiritDelta: -3, commitAdd: 'shared-lease', costs: ['人脉 -3', '精力 3'], risks: ['合租关系欠人情'],
      }),
    ],
    exit: { label: '暂不续约再看', costs: [], risks: ['房东临时加租风险'] },
  },
  {
    id: 'g04', title: '合租维修分摊方案', goalId: 'project', stage: 'stable', pair: 'g03',
    triggerTurn: 8, windowTurns: 3, triggerNote: '与整租续约同一谈判窗口',
    options: [
      OPT('a', '承担大头换室友口碑', -100, -2, { costs: ['现金 100', '精力 2'], spiritDelta: 4, risks: ['关闭整租窗口'] }),
      OPT('b', '按房平摊省现金', -40, -4, { costs: ['现金 40', '精力 4'], risks: ['室友略不满,关闭整租窗口'] }),
    ],
    exit: { label: '拒绝分摊谈判', costs: [], risks: ['分摊延后但不保证原价'] },
  },
  {
    id: 'g05', title: '专业工具包采购', goalId: 'promotion', stage: 'lead', pair: 'g06',
    triggerTurn: 13, windowTurns: 3, triggerNote: '供应商到货截止窗口,两套采购只能选一套',
    options: [
      OPT('a', '购入正版专业工具包', -200, 0, {
        itemAdd: 'course-kit', costs: ['现金 200'], risks: ['关闭二手淘换窗口'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '工具包磨合提效', effect: 'training-gain' },
      }),
      OPT('b', '买二手转接线套装', -60, -2, {
        itemAdd: 'used-adapter', costs: ['现金 60', '精力 2'], risks: ['成色一般,关闭正版采购窗口'],
      }),
    ],
    exit: { label: '暂不采购', costs: [], risks: ['窗口内不再补货'] },
  },
  {
    id: 'g06', title: '旧货渠道应急淘换', goalId: 'promotion', stage: 'lead', pair: 'g05',
    triggerTurn: 13, windowTurns: 3, triggerNote: '与正版采购同一截止窗口',
    options: [
      OPT('a', '找熟人淘二手工作台', -90, -4, { costs: ['现金 90', '精力 4'], itemAdd: 'used-desk', risks: ['关闭正版工具包窗口'] }),
      OPT('b', '只借不借设备过渡', 0, -5, {
        spiritDelta: -4, costs: ['精力 5', '人脉 -4'], risks: ['欠人情'],
      }),
    ],
    exit: { label: '不淘旧货', costs: [], risks: [] },
  },
  {
    id: 'g07', title: '闲置储蓄与现金周转', goalId: 'project', stage: 'partner', pair: 'g08',
    triggerTurn: 19, windowTurns: 3, triggerNote: '季度末理财窗口,资金只能配置一边',
    options: [
      OPT('a', '定存一笔稳健理财', -150, 0, {
        commitAdd: 'fixed-deposit', costs: ['现金 150'], risks: ['锁定流动性,关闭周转窗口'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '定存到期本息', effect: 'loan-save' },
      }),
      OPT('b', '预留日常周转现金', -30, 0, {
        commitAdd: 'liquid-buffer', costs: ['现金 30'], risks: ['关闭定存窗口'],
      }),
    ],
    exit: { label: '暂不理会', costs: [], risks: [] },
  },
  {
    id: 'g08', title: '朋友短期周转借款', goalId: 'project', stage: 'independent', pair: 'g07',
    triggerTurn: 19, windowTurns: 3, triggerNote: '与定存窗口同期,借出与定存互斥',
    options: [
      OPT('a', '借给靠谱朋友周转', -120, 0, {
        commitAdd: 'friend-loan', spiritDelta: 4, costs: ['现金 120'], risks: ['到期前不可动,关闭定存窗口'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '朋友归还本息', effect: 'loan-save' },
      }),
      OPT('b', '只出借闲置设备', -20, -3, {
        itemAdd: 'loaned-kit-note', spiritDelta: 2, costs: ['现金 20', '精力 3'], risks: ['无利息'],
      }),
    ],
    exit: { label: '不借出资金', costs: [], risks: ['人情上稍显生分'] },
  },
  {
    id: 'g09', title: '租房水管渗漏抢修', goalId: 'project', stage: 'stable',
    triggerTurn: 2, windowTurns: 3, triggerNote: '夜里水管渗水,房东电话未接,先处理与否影响居住',
    options: [
      OPT('a', '自费请师傅连夜修', -180, -4, {
        costs: ['现金 180', '精力 4'], risks: ['垫付后等房东报销,关闭房东报修'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '房东报销回访', effect: 'repair-reimburse' },
      }),
      OPT('b', '先关总阀等房东报修', 0, -6, {
        costs: ['精力 6'], risks: ['夜里看水,报销比例低'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '房东上门分摊回访', effect: 'repair-share' },
      }),
    ],
    exit: {
      label: '先睡了明天再说', costs: [], risks: ['渗水扩大,下回合泡坏地板'],
      followUp: { delay: 1, label: '渗水扩大损失', effect: 'debt-penalty' },
    },
  },
  {
    id: 'g10', title: '年度体检异常复查', goalId: 'project', stage: 'stable',
    triggerTurn: 17, windowTurns: 3, triggerNote: '体检单提示指标偏高,复查有窗口期',
    options: [
      OPT('a', '预约专家深度复查', -120, -2, {
        costs: ['现金 120', '精力 2'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '复查调理见效', effect: 'repair-reimburse' },
      }),
      OPT('b', '先调整作息一周', 0, 6, {
        spiritDelta: 2, costs: [], risks: ['未做专科确认'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '作息跟踪复评', effect: 'study-gain' },
      }),
    ],
    exit: {
      label: '把报告塞抽屉', costs: [], risks: ['指标持续异常,健康后续受损'],
      followUp: { delay: 1, label: '指标恶化', effect: 'debt-penalty' },
    },
  },
  {
    id: 'g11', title: '旧友工作室邀约', goalId: 'promotion', stage: 'independent',
    triggerTurn: 24, windowTurns: 3, triggerNote: '老朋友拉你一起接外单,窗口期有限',
    options: [
      OPT('a', '小额入股共同接单', -200, -3, {
        costs: ['现金 200', '精力 3'], spiritDelta: 3,
        followUp: { delay: 2, label: '外单分成回访', effect: 'shop-return' },
      }),
      OPT('b', '不投钱只帮技术忙', 0, -8, {
        costs: ['精力 8'], spiritDelta: 6,
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '帮工谢礼回访', effect: 'repair-reimburse' },
      }),
    ],
    exit: {
      label: '婉拒邀约', costs: [], risks: ['老朋友略失望,人脉 -4'],
      followUp: { delay: 1, label: '旧友疏远', effect: 'debt-penalty' },
    },
  },
  {
    id: 'g12', title: '旧书摊的测绘笔记', goalId: 'promotion', stage: 'review',
    triggerTurn: 30, windowTurns: 3, triggerNote: '旧书摊主清库,一批带批注的笔记待出手',
    options: [
      OPT('a', '买下批注笔记研读', -80, -2, {
        itemAdd: 'field-notes', costs: ['现金 80', '精力 2'],
        followUp: { delay: URBAN_EVENT_REVISION_DELAY, label: '研读批注所得', effect: 'training-gain' },
      }),
      OPT('b', '帮摊主整理书目换书单', 0, -5, {
        costs: ['精力 5'], spiritDelta: 4,
        followUp: { delay: 1, label: '摊主赠书回访', effect: 'study-gain' },
      }),
    ],
    exit: { label: '随便翻翻不买', costs: [], risks: ['笔记被他人买走'] },
  },
];

export const URBAN_EVENT_PAIR_IDS: readonly [string, string][] = [
  ['g01', 'g02'], ['g03', 'g04'], ['g05', 'g06'], ['g07', 'g08'],
];

const GROUP_MAP = new Map(URBAN_EVENT_GROUPS.map((g) => [g.id, g]));
const MAX_OPEN_FOLLOWUPS = 4;

const oppIdOf = (groupId: string) => `opp-ev-${groupId}`;
const closedFlag = (groupId: string) => `ev-closed-${groupId}`;

function isV2(state: Readonly<WorldState>): boolean {
  return state.life?.contract === 2 && state.life.catalog === 'urban-v2';
}

function findOpp(state: Readonly<WorldState>, groupId: string) {
  return (state.life?.opportunities ?? []).find((item) => item.id === oppIdOf(groupId));
}

function isWindowOpen(state: Readonly<WorldState>, group: UrbanEventGroupSpec): boolean {
  const opp = findOpp(state, group.id);
  return !!opp && opp.status === 'offered' && opp.windowLeft > 0 && opp.since <= state.turn;
}

function isFollowUpMarker(value: string): boolean {
  return /^evp-g\d{2}-[abx]-t\d+$/.test(value);
}

function markerFor(groupId: string, key: 'a' | 'b' | 'x', turn: number, delay: number): string {
  return `evp-${groupId}-${key}-t${turn + delay}`;
}

function statAfter(value: number, delta: number): number {
  return Math.max(0, Math.min(100, value + delta));
}

/** 选项是否可执行(纯只读):现金不足不可交易;其他条件返回公开原因。 */
function optionBlocker(state: Readonly<WorldState>, group: UrbanEventGroupSpec, key: 'a' | 'b' | 'x'): string | undefined {
  if (!isV2(state)) return 'unknown-offer';
  if (!isWindowOpen(state, group)) return 'opportunity-not-open';
  if (state.flags.includes(closedFlag(group.id))) return 'opportunity-not-open';
  if (key === 'x') return undefined;
  const option = group.options.find((item) => item.key === key)!;
  if (option.cashDelta < 0 && state.life!.cash < -option.cashDelta) return 'insufficient-balance';
  if (option.itemRemove && (state.life!.items[option.itemRemove] ?? 0) < 1) return 'no-tool';
  if (option.followUp) {
    const activeFollowUps = state.life!.commitments.filter(isFollowUpMarker).length;
    if (activeFollowUps >= MAX_OPEN_FOLLOWUPS) return 'follow-up-capacity-full';
  }
  return undefined;
}

/** 追加当前开启中的事件窗口选项(每窗 a/b/x 三项),不在待选区长期堆放已关闭窗口。 */
export function urbanV2EventOffers(state: Readonly<WorldState>): LifeOffer[] {
  if (!isV2(state)) return [];
  const list: LifeOffer[] = [];
  for (const group of URBAN_EVENT_GROUPS) {
    if (!isWindowOpen(state, group) || state.flags.includes(closedFlag(group.id))) continue;
    const opp = findOpp(state, group.id)!;
    const windowRisk = `窗口剩余 ${opp.windowLeft} 个可行动回合`;
    const pairNote = group.pair ? '；与另一窗口方案互斥,选一项即关闭另一项' : '';
    for (const option of group.options) {
      const costs = option.costs.length > 0 ? option.costs : ['无直接现金成本'];
      list.push({
        id: `ev-${group.id}-${option.key}`,
        label: `${group.title}:${option.label}`,
        needs: option.needs,
        costs: [...costs, `窗口剩余 ${opp.windowLeft} 回合`],
        risks: [...option.risks, windowRisk + pairNote],
        goals: [],
        ...(optionBlocker(state, group, option.key) ? { blocked: optionBlocker(state, group, option.key)! } : {}),
      });
    }
    list.push({
      id: `ev-${group.id}-x`,
      label: `${group.title}:${group.exit.label}`,
      needs: [], costs: group.exit.costs.length > 0 ? group.exit.costs : ['放弃本次窗口'],
      risks: [...group.exit.risks, windowRisk],
      goals: [],
      ...(optionBlocker(state, group, 'x') ? { blocked: optionBlocker(state, group, 'x')! } : {}),
    });
  }
  return list;
}

function parseEventChoice(choiceId: string): { groupId: string; key: 'a' | 'b' | 'x' } | null {
  if (!choiceId.startsWith(LIFE_CHOICE_PREFIX)) return null;
  const raw = choiceId.slice(LIFE_CHOICE_PREFIX.length);
  const match = /^ev-(g\d{2})-([abx])$/.exec(raw);
  if (!match) return null;
  const group = GROUP_MAP.get(match[1]);
  if (!group) return null;
  return { groupId: match[1], key: match[2] as 'a' | 'b' | 'x' };
}

export function urbanV2EventCheck(state: Readonly<WorldState>, cmd: LifeCommand): LifeCheck | null {
  const parsed = parseEventChoice(cmd.choiceId);
  if (!parsed) return null;
  if (!isV2(state)) return { ok: false, reason: 'unknown-offer' };
  const group = GROUP_MAP.get(parsed.groupId)!;
  const blocked = optionBlocker(state, group, parsed.key);
  return blocked ? { ok: false, reason: blocked } : { ok: true };
}

/** 只读结算(在克隆上原子执行):现金/承诺经 applyLifeTransaction,因果用 appendCauseRecord,写前校验结构。 */
export function urbanV2EventResolve(state: Readonly<WorldState>, cmd: LifeCommand): LifeResult | null {
  const parsed = parseEventChoice(cmd.choiceId);
  if (!parsed) return null;
  if (!isV2(state)) return { ok: false, reason: 'unknown-offer' };
  const group = GROUP_MAP.get(parsed.groupId)!;
  const gate = urbanV2EventCheck(state, cmd);
  if (gate && !gate.ok) return { ok: false, reason: gate.reason };

  const next: WorldState = structuredClone(state);
  const life = next.life!;
  const turn = next.turn;
  const me = next.characters[next.playerId];
  const cashBefore = life.cash;
  const healthBefore = me.stats.health;

  let tx: LifeState | null;
  const closedIds: string[] = [group.id];

  if (parsed.key === 'x') {
    tx = applyLifeTransaction(life, turn, {});
    if (tx && group.exit.followUp) {
      const marker = markerFor(group.id, 'x', turn, group.exit.followUp.delay);
      tx = applyLifeTransaction(tx, turn, { commitments: { add: [marker] } });
      if (!tx) return { ok: false, reason: '延迟队列已满,已拒绝' };
    }
  } else {
    const option = group.options.find((item) => item.key === parsed.key)!;
    const commitmentsAdd: string[] = [];
    if (option.commitAdd) commitmentsAdd.push(option.commitAdd);
    if (option.followUp) commitmentsAdd.push(markerFor(group.id, option.key, turn, option.followUp.delay));
    tx = applyLifeTransaction(life, turn, {
      ...(option.cashDelta ? { cash: option.cashDelta } : {}),
      ...(option.itemAdd ? { items: { [option.itemAdd]: 1 } } : {}),
      ...(commitmentsAdd.length ? { commitments: { add: commitmentsAdd } } : {}),
    });
    if (!tx) return { ok: false, reason: '资源或延迟槽不足,已拒绝' };
    // 互斥关闭另一方(两个选项都算主动选择本组方案)
    if (group.pair) {
      const partner = GROUP_MAP.get(group.pair)!;
      const partnerOpp = tx.opportunities?.find((item) => item.id === oppIdOf(partner.id));
      if (partnerOpp && partnerOpp.status === 'offered') {
        partnerOpp.status = 'declined';
      }
      closedIds.push(partner.id);
    }
  }

  me.stats.health = statAfter(healthBefore, parsed.key === 'x' ? 0 : group.options.find((o) => o.key === parsed.key)!.healthDelta);
  if (parsed.key !== 'x') {
    const option = group.options.find((o) => o.key === parsed.key)!;
    me.stats.spirit = statAfter(me.stats.spirit, option.spiritDelta ?? 0);
    me.stats.comprehension = statAfter(me.stats.comprehension, option.skillDelta ?? 0);
  }

  for (const closedId of closedIds) {
    if (!next.flags.includes(closedFlag(closedId))) next.flags.push(closedFlag(closedId));
  }

  // 写选择根因果(变更数组填实际前后值),互斥关闭因果引用根因果。
  if (!tx) return { ok: false, reason: '资源结算被拒绝' };
  next.life = tx;
  const nextLife = next.life;
  const selfOpp = nextLife.opportunities?.find((item) => item.id === oppIdOf(group.id));
  if (selfOpp) selfOpp.status = parsed.key === 'x' ? 'declined' : 'resolved';
  const rootCause = appendCauseRecord(nextLife, {
    idPrefix: `cause-ev-${group.id}-${parsed.key}`, turn, kind: 'choice',
    change: [
      { path: 'life.cash', before: cashBefore, after: nextLife.cash },
      { path: 'player.health', before: healthBefore, after: me.stats.health },
    ],
    visibility: 'public',
    result: `ev-${group.id}-${parsed.key}-chosen`,
    choiceId: `${group.id}-${parsed.key}`,
    actorId: next.playerId,
  });
  if (!rootCause) return { ok: false, reason: '因果容量不足,未发生结算' };

  if (group.pair && parsed.key !== 'x') {
    const partner = GROUP_MAP.get(group.pair)!;
    appendCauseRecord(nextLife, {
      idPrefix: `cause-ev-${group.id}-mutex`, turn, kind: 'opportunity',
      change: [{ path: `opp-ev-${partner.id}.status`, before: 'offered', after: 'declined' }],
      visibility: 'public',
      result: `mutex-${group.id}-closes-${partner.id}`,
      causeIds: [rootCause.id],
    });
  }

  pruneClosedEventOpps(nextLife);

  const checked = decodeLife(JSON.parse(JSON.stringify(nextLife)), turn);
  if (!checked || canonical(checked) !== canonical(nextLife)) {
    return { ok: false, reason: '事件结算未通过结构复核' };
  }
  return { ok: true, state: next };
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
  if (opps.length < 13) return;
  // 只清理非 offered 的本模块事件机会,且不影响历史记录
  const keep: typeof opps = [];
  const closedEv: typeof opps = [];
  for (const item of opps) {
    if (!item.id.startsWith('opp-ev-')) keep.push(item);
    else if (item.status === 'offered') keep.push(item);
    else closedEv.push(item);
  }
  // 保留最近少量已关闭机会,其余移除(关闭状态同时由 flags 记录,不重推)
  life.opportunities = [...keep, ...closedEv.slice(-4)];
}

/** 回合推进后调用(仅 urban-v2):窗口倒计时、过期记 missed、执行到期回访、开启新窗口。 */
export function advanceUrbanV2Events(next: WorldState): void {
  if (!isV2(next) || !next.life) return;
  const life = next.life;
  const turn = next.turn;
  // 本回合若为强制休整,窗口与延迟回访不推进可行动计时(回访仍在到期月执行?按契约休整不计窗口)
  const lastTimelineId = next.timeline.at(-1)?.eventId;
  const isRest = lastTimelineId === 'life-rest';

  // 1) 窗口倒计时(仅可行动回合)
  if (!isRest) {
    for (const group of URBAN_EVENT_GROUPS) {
      const opp = findOpp(next, group.id);
      if (!opp || opp.status !== 'offered') continue;
      if (next.flags.includes(closedFlag(group.id))) continue;
      opp.windowLeft = Math.max(0, opp.windowLeft - 1);
      if (opp.windowLeft === 0) {
        // 过窗:非主动放弃,记 missed 且永不重推
        opp.status = 'missed';
        if (!next.flags.includes(closedFlag(group.id))) next.flags.push(closedFlag(group.id));
        appendCauseRecord(life, {
          idPrefix: `cause-ev-${group.id}-missed`, turn, kind: 'opportunity',
          change: [{ path: `opp-ev-${group.id}.windowLeft`, before: 1, after: 0 }],
          visibility: 'public', result: `window-missed-${group.id}`,
        });
        // 互斥对未选而失效的另一方同样记 missed,不冒充主动拒绝
        if (group.pair && !next.flags.includes(closedFlag(group.pair))) {
          const partnerOpp = findOpp(next, group.pair);
          if (partnerOpp && partnerOpp.status === 'offered') {
            partnerOpp.status = 'missed';
            next.flags.push(closedFlag(group.pair));
            appendCauseRecord(life, {
              idPrefix: `cause-ev-${group.pair}-missed`, turn, kind: 'opportunity',
              change: [{ path: `opp-ev-${group.pair}.status`, before: 'offered', after: 'missed' }],
              visibility: 'public', result: `window-missed-${group.pair}`,
            });
          }
        }
      }
    }
  }

  // 2) 到期回访:由 commitment 标记定位,处理即消费,读档后不会重放
  const dueMarkers = life.commitments.filter((item) => {
    const m = /^evp-(g\d{2})-([abx])-t(\d+)$/.exec(item);
    return m && Number(m[3]) <= turn;
  });
  for (const marker of dueMarkers) {
    const match = /^evp-(g\d{2})-([abx])-t(\d+)$/.exec(marker)!;
    const groupId = match[1];
    const key = match[2] as 'a' | 'b' | 'x';
    const group = GROUP_MAP.get(groupId)!;
    const effect = key === 'x' ? group.exit.followUp?.effect : group.options.find((o) => o.key === key)!.followUp?.effect;
    if (!effect) continue;
    const rootPrefix = `cause-ev-${group.id}-`;
    const root = (life.causes ?? []).find((c) => c.kind === 'choice' && c.result === `ev-${group.id}-${key}-chosen` && c.turn < turn);
    const resultTag = `ev-${groupId}-followup-${key}`;
    // 已写过同 tag 回访则不再重放
    if ((life.causes ?? []).some((c) => c.result === resultTag)) {
      removeMarker(life, marker);
      continue;
    }
    // 消费标记
    if (!removeMarker(life, marker)) continue;
    const cause = applyFollowUpEffect(next, effect, group, key);
    appendCauseRecord(life, {
      idPrefix: `cause-ev-${groupId}-followup`, turn, kind: 'outcome',
      change: cause.changes, visibility: 'public', result: resultTag,
      ...(root ? { causeIds: [root.id] } : {}),
      actorId: group.id === 'g09' || group.id === 'g10' ? undefined : next.playerId,
    });
  }

  // 3) 开启新触发窗口(拒绝/完成/过窗由 closedFlag 永久拦截,不重推)
  for (const group of URBAN_EVENT_GROUPS) {
    if (next.flags.includes(closedFlag(group.id))) continue;
    if (findOpp(next, group.id)) continue;
    if (turn < group.triggerTurn) continue;
    if (!openCauseCapacity(life)) continue;
    const rootCause = appendCauseRecord(life, {
      idPrefix: `cause-ev-${group.id}-open`, turn, kind: 'opportunity',
      change: [{ path: `opportunities.opp-ev-${group.id}`, before: 'closed', after: 'offered' }],
      visibility: 'public', result: `window-open-${group.id}`,
    });
    life.opportunities = [...(life.opportunities ?? []), {
      id: oppIdOf(group.id), goalId: group.goalId, stage: group.stage, status: 'offered',
      since: turn, windowTurns: group.windowTurns, windowLeft: group.windowTurns, qualifiedWait: 0,
      seenTurn: turn, causeIds: rootCause ? [rootCause.id] : [],
    }];
  }
  pruneClosedEventOpps(life);
}

function openCauseCapacity(life: LifeState): boolean {
  return (life.causes ?? []).length < 126;
}

function removeMarker(life: LifeState, marker: string): boolean {
  const index = life.commitments.indexOf(marker);
  if (index < 0) return false;
  life.commitments.splice(index, 1);
  return true;
}

/** 回访实际结算:返回因果变更载荷。所有数值经边界收敛,保证可存读无损。 */
function applyFollowUpEffect(
  next: WorldState,
  effect: NonNullable<UrbanEventOptionSpec['followUp']>['effect'],
  group: UrbanEventGroupSpec,
  key: string,
): { changes: LifeCauseChange[] } {
  const life = next.life!;
  const me = next.characters[next.playerId];
  const changes: LifeCauseChange[] = [];
  const addCash = (delta: number) => {
    const before = life.cash;
    life.cash = Math.max(0, Math.min(9999999, life.cash + delta));
    changes.push({ path: 'life.cash', before, after: life.cash });
  };
  const addHealth = (delta: number) => {
    const before = me.stats.health;
    me.stats.health = statAfter(before, delta);
    changes.push({ path: 'player.health', before, after: me.stats.health });
  };
  const addSkill = (delta: number) => {
    const before = me.stats.comprehension;
    me.stats.comprehension = statAfter(before, delta);
    changes.push({ path: 'player.comprehension', before, after: me.stats.comprehension });
  };

  switch (effect) {
    case 'repair-reimburse':
      if (group.id === 'g09' && key === 'a') addCash(90);
      else addHealth(6);
      break;
    case 'repair-share':
      // B 找房东报修:报销但分摊一笔,金额取 min(60, cash)
      addCash(-Math.min(60, life.cash));
      addHealth(4);
      break;
    case 'training-gain':
      addSkill(5);
      break;
    case 'study-gain':
      addSkill(3);
      addHealth(2);
      break;
    case 'rent-rise':
      addCash(-90);
      break;
    case 'shop-return':
      if (life.cash >= 200) addCash(80);
      else addCash(20);
      break;
    case 'loan-save':
      addCash(40);
      break;
    case 'debt-penalty':
      addHealth(-6);
      if (group.id === 'g09') addCash(-50);
      if (group.id === 'g11') {
        const friend = next.characters['npc-friend'];
        if (friend) {
          const before = friend.affinity ?? 40;
          friend.affinity = Math.max(0, before - 4);
          changes.push({ path: 'npc-friend.affinity', before, after: friend.affinity });
        }
      }
      break;
  }
  return { changes };
}
