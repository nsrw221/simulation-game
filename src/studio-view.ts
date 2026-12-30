import { canOperate, type Organization } from './core/organization.js';
import type { WorldState } from './core/types.js';
import { performBusiness, type StudioAction } from './scenarios/studio-business.js';
import { STUDIO_ORDER_TRIAL } from './scenarios/studio-orders.js';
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

/** 只在 world/org 副本上调用 performBusiness，仅取成功或拒绝，丢弃结果对象。 */
function disabledReasonFor(world: WorldState, org: Organization, action: StudioAction): string | undefined {
  const selfManaged = org.owner === world.playerId && org.workers.includes(world.playerId)
    && canOperate(org, world.playerId, 'manage', 0);
  if (!selfManaged) return '仅限本人持有的自营工作室可操作';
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

function isRent(c: Organization['contracts'][number]): boolean {
  return c.party === 'landlord';
}

function isMaterial(c: Organization['contracts'][number]): boolean {
  return c.party === 'supplier';
}

/** 脱敏面板映射：白名单输出，不暴露种子、抽样结果、内部合同 ID 与原始对象。 */
export function studioPanelView(snapshot: StudioSnapshot): StudioPanelView {
  const world = snapshot.world;
  const org = snapshot.organization;
  const settledMonth = org.settledMonth;
  const staffIds = org.workers.filter((w) => w !== org.owner);

  const receivables: StudioPanelLedgerItem[] = org.contracts
    .filter((c) => c.direction === 'in' && c.remaining > 0)
    .map((c) => ({
      label: c.party === 'client-small' ? '小单客户回款' : c.party === 'client-large' ? '大单客户回款' : '客户回款',
      amount: c.remaining,
      due: dueText(c.due, settledMonth),
      note: c.due <= settledMonth ? '已逾期，等待客户支付' : '已确认应收，按合同到期结算',
    }))
    .sort((a, b) => a.amount - b.amount);

  const payables: StudioPanelLedgerItem[] = org.contracts
    .filter((c) => c.direction === 'out' && c.remaining > 0)
    .map((c) => {
      const label = isRent(c) ? '工作室月租' : isMaterial(c) ? '材料采购款' : '员工工资';
      const overdue = c.due <= settledMonth;
      const note = overdue
        ? isMaterial(c) ? '材料款逾期未付' : '欠薪/欠租逾期，员工欠薪未清将离职'
        : undefined;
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
      status: owes ? '欠薪未清，面临离职' : '在职留用',
    };
  });

  const briefs: string[] = [
    '个人现金与组织现金分开记账，个人资金不会自动填补工作室缺口。',
    '成本与时间：接单或招募各推进 1 个月并消耗精力 4；月结先收已到期款，再付材料、工资与月租，未付部分记为应付。',
  ];
  const unpaidWages = org.contracts.some((c) => c.direction === 'out' && !isRent(c) && !isMaterial(c)
    && c.remaining > 0 && c.due <= settledMonth);
  if (unpaidWages) briefs.push('欠薪提醒：存在已到期未付工资，员工将因欠薪离职（离职不免除欠薪）。');
  if (org.status === 'arrears') briefs.push('欠付提醒：当前存在逾期未付账款，处于欠付状态时不能招募新员工。');

  const smallSpec = STUDIO_ORDER_TRIAL.small;
  const largeSpec = STUDIO_ORDER_TRIAL.large;
  const hireReason = disabledReasonFor(world, org, 'hire');
  const smallReason = disabledReasonFor(world, org, 'small');
  const largeReason = disabledReasonFor(world, org, 'large');

  const mkAction = (id: StudioPanelActionId, label: string, cost: string, risk: string | undefined, reason: string | undefined): StudioPanelAction => ({
    id, label, cost, disabled: reason !== undefined,
    ...(risk ? { risk } : {}),
    ...(reason !== undefined ? { disabledReason: reason } : {}),
  });

  const actions: StudioPanelAction[] = [
    mkAction('hire', '招募一名员工', `本月新增工资支出 0；下月起月工资 ${STUDIO_STAFF_WAGE}（月租另计）`,
      `招募占用 1 个月；次月上岗预记一笔工资；月工资未付清将欠薪离职`, hireReason),
    mkAction('small', '承接小单', `耗材 ${smallSpec.materialCost}；精力 -4、耗时 1 个月`,
      `报价回款 ${smallSpec.revenue}（基准当月到期）；客户可能延付`, smallReason),
    mkAction('large', '承接大单', `耗材 ${largeSpec.materialCost}；工资 ${STUDIO_STAFF_WAGE} 走预记雇佣合同；精力 -4、耗时 1 个月`,
      `应收 ${largeSpec.revenue} 基准次月到期；客户延付将放大现金缺口`, largeReason),
    mkAction('back', '返回个人生活', `不扣组织资金（月租参考 ${STUDIO_RENT}/月由月结处理）`, undefined, undefined),
  ];

  return {
    personalCash: world.life?.cash ?? 0,
    organizationVisibleCash: org.cash,
    receivables,
    payables,
    staff,
    briefs,
    actions,
  };
}
