import { canOperate, type Organization } from './core/organization.js';
import type { WorldState } from './core/types.js';
import { performBusiness, type StudioAction } from './scenarios/studio-business.js';
import { STUDIO_ORDER_TRIAL, type StudioOrderKind } from './scenarios/studio-orders.js';
import { STUDIO_STAFF_WAGE } from './scenarios/studio-staff.js';
import { STUDIO_RENT } from './scenarios/studio-entry.js';
import type { StudioSnapshot } from './scenarios/studio-save.js';
import type {
  StudioPanelAction, StudioPanelActionId, StudioPanelLedgerItem, StudioPanelStaff, StudioPanelView,
} from './studio-panel.js';

const REASON_MAP: Record<string, string> = {
  '当前不能亲自经营': '当前状态无法亲自经营（如精力不足、强制休整或非手动）',
  '尚未获得经营权限': '尚未获得经营权限（仅限本人在自营工作室操作）',
  '当前不能招募': '已有员工、处于欠付状态或权限不足，暂不能招募',
  '工时、预算或材料款不足': '工时不足、材料款不足或预算超限',
  '偿还欠款后材料款不足': '偿还已到期欠款后材料款不足',
  '缺少雇佣合同': '员工尚未上岗或雇佣工资未就绪',
};

const NO_ACCESS_REASON = '仅限本人持有的自营工作室可操作';

/** 自营可见性统一判定：本人为所有者、在职且保有管理权限。 */
function selfManaged(world: WorldState, org: Organization): boolean {
  return org.owner === world.playerId && org.workers.includes(world.playerId)
    && canOperate(org, world.playerId, 'manage', 0);
}

/** 供界面在打开面板前判断是否有查看权限。 */
export function canViewStudioPanel(snapshot: StudioSnapshot): boolean {
  return selfManaged(snapshot.world, snapshot.organization);
}

/** 只在 world/org 副本上调用 performBusiness，仅取成功或拒绝，丢弃结果对象。 */
function disabledReasonFor(world: WorldState, org: Organization, action: StudioAction): string | undefined {
  if (!selfManaged(world, org)) return NO_ACCESS_REASON;
  const probeWorld = structuredClone(world);
  // manage 后不立即带 pending（需 resume 生成下一次待选）；探针副本补占位待选以检验订单/工时/资金资格，结果丢弃。
  if (!probeWorld.pending) {
    probeWorld.pending = {
      eventId: 'studio-view-probe', title: '', narration: '', source: 'local',
      choices: [{ id: 'studio-view-probe', label: '', outcomeText: '', effect: {} }],
    };
  }
  try {
    performBusiness(probeWorld, structuredClone(org), action);
    return undefined;
  } catch (error) {
    const msg = error instanceof Error ? error.message : '';
    return REASON_MAP[msg] ?? '当前不可执行';
  }
}

function dueText(due: number, settledMonth: number): string {
  if (due <= settledMonth) return '已到期';
  if (due === settledMonth + 1) return '下个结算月';
  return `${due - settledMonth} 个结算月后`;
}

/** 首次约定到期月：从订单合同标识取下单月加订单约定账期，用于防止提前暴露延付调整后的到期月。 */
function baseDueMonth(c: Organization['contracts'][number]): number {
  const m = /^(small|large)-(\d+):revenue$/.exec(c.id);
  if (!m) return c.due;
  const kind = m[1] as StudioOrderKind;
  return Number(m[2]) + STUDIO_ORDER_TRIAL[kind].paymentDelayMonths;
}

function isRent(c: Organization['contracts'][number]): boolean {
  return c.party === 'landlord';
}

function isMaterial(c: Organization['contracts'][number]): boolean {
  return c.party === 'supplier';
}

function buildActions(world: WorldState, org: Organization, canView: boolean): StudioPanelAction[] {
  const smallSpec = STUDIO_ORDER_TRIAL.small;
  const largeSpec = STUDIO_ORDER_TRIAL.large;
  const hireReason = canView ? disabledReasonFor(world, org, 'hire') : NO_ACCESS_REASON;
  const smallReason = canView ? disabledReasonFor(world, org, 'small') : NO_ACCESS_REASON;
  const largeReason = canView ? disabledReasonFor(world, org, 'large') : NO_ACCESS_REASON;

  const mkAction = (id: StudioPanelActionId, label: string, cost: string, risk: string | undefined, reason: string | undefined): StudioPanelAction => ({
    id, label, cost, disabled: reason !== undefined,
    ...(risk ? { risk } : {}),
    ...(reason !== undefined ? { disabledReason: reason } : {}),
  });

  return [
    mkAction('hire', '招募一名员工', canView ? `本月新增工资支出 0；下月起月工资 ${STUDIO_STAFF_WAGE}（月租另计）` : '—',
      canView ? '招募占用 1 个月；次月上岗预记一笔工资' : undefined, hireReason),
    mkAction('small', '承接小单', canView ? `耗材 ${smallSpec.materialCost}；精力 -4、耗时 1 个月` : '—',
      canView ? `报价回款 ${smallSpec.revenue}（基准当月到期）；客户可能延付` : undefined, smallReason),
    mkAction('large', '承接大单', canView ? `耗材 ${largeSpec.materialCost}；工资 ${STUDIO_STAFF_WAGE} 走预记雇佣合同；精力 -4、耗时 1 个月` : '—',
      canView ? `应收 ${largeSpec.revenue} 基准次月到期；客户可能延付或撤单，撤单仍需承担材料和人工` : undefined, largeReason),
    mkAction('back', '返回个人生活', '不扣组织资金', undefined, undefined),
  ];
}

/** 脱敏面板映射：白名单输出；非自营失权隐藏组织账目；未到期前不暴露延付结果。 */
export function studioPanelView(snapshot: StudioSnapshot): StudioPanelView {
  const world = snapshot.world;
  const org = snapshot.organization;
  const canView = canViewStudioPanel(snapshot);
  const actions = buildActions(world, org, canView);
  const personalCash = world.life?.cash ?? 0;

  if (!canView) {
    return {
      personalCash,
      organizationVisibleCash: Number.NaN,
      receivables: [],
      payables: [],
      staff: [],
      briefs: ['仅本人持有的自营工作室可查看组织账目，当前金额以 — 占位。', '返回个人生活可继续个人行动。'],
      actions,
    };
  }

  const settledMonth = org.settledMonth;
  const staffIds = org.workers.filter((w) => w !== org.owner);

  const receivables: StudioPanelLedgerItem[] = org.contracts
    .filter((c) => c.direction === 'in' && c.remaining > 0)
    .map((c) => {
      const overdue = settledMonth >= baseDueMonth(c);
      return {
        label: c.party === 'client-small' ? '小单客户回款' : c.party === 'client-large' ? '大单客户回款' : '客户回款',
        amount: c.remaining,
        due: dueText(baseDueMonth(c), settledMonth),
        note: overdue ? '已逾期，客户延期未付' : '已确认应收，按约定到期日结算',
      };
    })
    .sort((a, b) => a.amount - b.amount);

  const payables: StudioPanelLedgerItem[] = org.contracts
    .filter((c) => c.direction === 'out' && c.remaining > 0)
    .map((c) => {
      const label = isRent(c) ? '工作室月租' : isMaterial(c) ? '材料采购款' : '员工工资';
      const overdue = c.due <= settledMonth;
      const note = overdue
        ? isRent(c) ? '月租已逾期未付' : isMaterial(c) ? '材料款已逾期未付' : '工资逾期未付（离职不免债）'
        : !isRent(c) && !isMaterial(c) ? '当月末未付清工资即离职' : undefined;
      return { label, amount: c.remaining, due: dueText(c.due, settledMonth), ...(note ? { note } : {}) };
    })
    .sort((a, b) => a.amount - b.amount);

  const staff: StudioPanelStaff[] = staffIds.map((id) => {
    const owes = org.contracts.some((c) => c.direction === 'out' && c.party === id
      && c.remaining > 0 && c.due <= settledMonth);
    return {
      name: id === 'studio-assistant' ? '工作室助理' : '员工',
      wage: STUDIO_STAFF_WAGE,
      workload: '每人每月 1 份工时',
      status: owes ? '欠薪中，当月末未付清即离职' : '在职留用（工资当月末未付清即离职）',
    };
  });

  const briefs: string[] = [
    '个人现金与组织现金分开记账，个人资金不会自动填补工作室缺口。',
    '成本与时间：接单或招募各推进 1 个月并消耗精力 4；月结先收已到期款，再付材料、工资与月租，未付部分记为应付。',
    '员工工资按当月末结算：当月末仍未付清的，员工当月末即离职，未清欠薪继续保留。',
  ];
  const payments = org.history.filter(e=>e.month===settledMonth && e.action.kind==='payment');
  if (payments.length) {
    const received = payments.reduce((total,e)=>total+Math.max(0,e.delta),0);
    const paid = payments.reduce((total,e)=>total+Math.max(0,-e.delta),0);
    briefs.push(`最近月结 · 实收 ${received}，实付 ${paid}，净变化 ${received-paid}。`);
  }
  const order = 'large-'+settledMonth;
  if (payments.some(e=>e.cause===order+':material')
    && !org.contracts.some(c=>c.id===order+':revenue')) {
    briefs.push('大单客户已撤单。本单没有应收款，已投入的材料与人工仍计入成本。');
  }
  const unpaidWages = org.contracts.some((c) => c.direction === 'out' && !isRent(c) && !isMaterial(c)
    && c.remaining > 0 && c.due <= settledMonth);
  if (unpaidWages) briefs.push('欠薪提醒：存在工资当月末未结清，相关员工已离职；未清欠薪仍保留在应付中（离职不免债）。');
  if (org.status === 'arrears') briefs.push('欠付提醒：当前存在逾期未付账款，处于欠付状态时不能招募新员工。');

  return {
    personalCash,
    organizationVisibleCash: org.cash,
    receivables,
    payables,
    staff,
    briefs,
    actions,
  };
}
