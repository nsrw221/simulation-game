import type { Organization } from '../core/organization.js';

export type StudioOrderKind = 'small' | 'large';
export type StudioOrderContract = Organization['contracts'][number];

export const STUDIO_MONTHLY_RENT = 100;

/** STUDIO_PROPOSAL 纸面推演参数：小单 1 工时当月收 400 耗材 100；大单 2 工时次月收 900 耗材 250 工资 300。 */
export const STUDIO_ORDER_TRIAL: Record<StudioOrderKind, {
  workUnits: number;
  materialCost: number;
  wage: number;
  revenue: number;
  paymentDelayMonths: number;
}> = {
  small: { workUnits: 1, materialCost: 100, wage: 0, revenue: 400, paymentDelayMonths: 0 },
  large: { workUnits: 2, materialCost: 250, wage: 300, revenue: 900, paymentDelayMonths: 1 },
};

/** 纸面延付/撤单风险假设（仅用于带 seed 的确定性抽样，非正式概率承诺）。 */
export const STUDIO_PAYMENT_RISK: Record<StudioOrderKind, { cancel: number; delay: number }> = {
  small: { cancel: 0, delay: 0.15 },
  large: { cancel: 0.05, delay: 0.25 },
};

export interface StudioOrderRequest {
  id: string;
  kind: StudioOrderKind;
  clientId: string;
  assignees: string[];
}

export interface StudioPaymentOutcome {
  outcome: 'on-time' | 'delayed' | 'cancelled';
  delayMonths: number;
  trace?: { seed: number; orderId: string; roll: number };
}

export interface StudioOrderPlanItem {
  id: string;
  kind: StudioOrderKind;
  clientId: string;
  assignees: string[];
  workUnits: number;
  materialCost: number;
  wage: number;
  revenue: number;
  baseDueMonth: number;
}

export interface StudioOrderPlan {
  monthIndex: number;
  /** 下单时组织现金快照（仅用于现金流试算，不读写个人资金）。 */
  orgCash: number;
  orders: StudioOrderPlanItem[];
  materialOut: number;
  wageOut: number;
  rentOut: number;
  costLines: { kind: 'material' | 'wage'; label: string; amount: number; orderId: string }[];
  dueContracts: StudioOrderContract[];
  paymentOutcomes: Record<string, StudioPaymentOutcome>;
  paymentDraws?: (StudioPaymentOutcome & { orderId: string })[];
  notes: string[];
  cashAfterMonth: number;
  shortfallNow: number;
  delayRisk: {
    nextMonthFixedOut: number;
    nextMonthStartCash: number;
    delayShortfall: number;
  };
}

function hashSeed(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 显式种子的客户回款抽样：纯函数，不读系统随机。 */
export function drawStudioPaymentEvent(input: {
  seed: number; orderId: string; kind: StudioOrderKind;
}): StudioPaymentOutcome {
  if (!Number.isFinite(input.seed)) throw new Error('Invalid seed');
  const kind: StudioOrderKind = input.kind === 'large' ? 'large' : 'small';
  const seedInt = Math.trunc(input.seed);
  const prng = mulberry32(hashSeed(`studio-payment:${seedInt}:${input.orderId}`));
  const roll = prng();
  const risk = STUDIO_PAYMENT_RISK[kind];
  const trace = { seed: seedInt, orderId: input.orderId, roll };
  if (roll < risk.cancel) return { outcome: 'cancelled', delayMonths: 0, trace };
  if (roll < risk.cancel + risk.delay) return { outcome: 'delayed', delayMonths: 1, trace };
  return { outcome: 'on-time', delayMonths: 0, trace };
}

function assemblePlan(input: {
  monthIndex: number;
  orgCash: number;
  orders: StudioOrderPlanItem[];
  materialOut: number;
  wageOut: number;
  rentOut: number;
  costLines: StudioOrderPlan['costLines'];
  paymentOutcomes: Record<string, StudioPaymentOutcome>;
  paymentDraws?: StudioOrderPlan['paymentDraws'];
}): StudioOrderPlan {
  const dueContracts: StudioOrderContract[] = [];
  const notes: string[] = [];
  for (const item of input.orders) {
    const applied = input.paymentOutcomes[item.id] ?? { outcome: 'on-time' as const, delayMonths: 0 };
    if (applied.outcome === 'cancelled') {
      notes.push(`订单 ${item.id} 客户撤单，应收 ${item.revenue} 取消`);
    } else {
      const due = item.baseDueMonth + (applied.outcome === 'delayed' ? applied.delayMonths : 0);
      dueContracts.push({ id: `${item.id}:revenue`, party: item.clientId, direction: 'in', due, remaining: item.revenue });
      if (applied.outcome === 'delayed') {
        notes.push(`订单 ${item.id} 客户延付 ${applied.delayMonths} 个月，到期月改为 ${due}`);
      }
    }
    if (item.wage > 0) {
      dueContracts.push({ id: `${item.id}:wage`, party: 'payroll', direction: 'out', due: input.monthIndex, remaining: item.wage });
    }
  }
  const monthDueIn = dueContracts
    .filter((c) => c.direction === 'in' && c.due <= input.monthIndex)
    .reduce((sum, c) => sum + c.remaining, 0);
  const totalOut = input.materialOut + input.wageOut + input.rentOut;
  const cashAfterMonth = input.orgCash + monthDueIn - totalOut;
  const nextMonthFixedOut = input.wageOut + input.rentOut;
  return {
    monthIndex: input.monthIndex,
    orgCash: input.orgCash,
    orders: input.orders,
    materialOut: input.materialOut,
    wageOut: input.wageOut,
    rentOut: input.rentOut,
    costLines: input.costLines,
    dueContracts,
    paymentOutcomes: input.paymentOutcomes,
    ...(input.paymentDraws ? { paymentDraws: input.paymentDraws } : {}),
    notes,
    cashAfterMonth,
    shortfallNow: Math.max(0, totalOut - (input.orgCash + monthDueIn)),
    delayRisk: {
      nextMonthFixedOut,
      nextMonthStartCash: cashAfterMonth,
      delayShortfall: Math.max(0, nextMonthFixedOut - cashAfterMonth),
    },
  };
}

type OrderBuildInput = {
  org: Organization;
  monthIndex: number;
  requests: StudioOrderRequest[];
  seed?: number;
};

function buildPlan(input: OrderBuildInput): { plan: StudioOrderPlan; reasons: string[] } {
  const reasons: string[] = [];
  const org = input.org;
  const validMonth = Number.isSafeInteger(input.monthIndex) && input.monthIndex >= org.settledMonth && input.monthIndex >= 0;
  if (!validMonth) reasons.push('past-month:月份早于组织已结月份');
  const validCash = Number.isSafeInteger(org.cash) && org.cash >= 0;
  if (!validCash) reasons.push('insufficient-funds:组织现金非法');
  const orgCash = validCash ? org.cash : 0;
  const monthIndex = validMonth ? input.monthIndex : org.settledMonth;

  const requests = Array.isArray(input.requests) ? input.requests : [];
  const existingContractIds = new Set((org.contracts ?? []).map((c) => c.id));
  const seenOrderIds = new Set<string>();
  const busy = new Map<string, string>();
  const allowedWorkers = new Set([...org.workers, org.owner]);

  const items: StudioOrderPlanItem[] = [];
  const costLines: StudioOrderPlan['costLines'] = [];
  let materialOut = 0;
  let wageOut = 0;
  for (const req of requests) {
    const kind: StudioOrderKind = req?.kind === 'large' ? 'large' : 'small';
    const spec = STUDIO_ORDER_TRIAL[kind];
    if (req?.kind !== 'small' && req?.kind !== 'large') reasons.push(`invalid-kind:${req?.id ?? ''}`);
    if (typeof req?.id !== 'string' || !req.id.trim() || seenOrderIds.has(req.id)
      || existingContractIds.has(`${req.id}:revenue`) || existingContractIds.has(`${req.id}:wage`)) {
      reasons.push(`duplicate-order-id:${req?.id ?? ''}`);
    }
    seenOrderIds.add(req?.id);
    if (typeof req?.clientId !== 'string' || !req.clientId.trim()) reasons.push(`invalid-client:${req?.id}`);

    const assignees = Array.isArray(req?.assignees) ? req.assignees : [];
    if (new Set(assignees).size !== assignees.length || assignees.length !== spec.workUnits) {
      reasons.push(`workload-mismatch:${req.id}(${assignees.length}/${spec.workUnits})`);
    }
    for (const who of assignees) {
      if (!allowedWorkers.has(who)) reasons.push(`unknown-worker:${who}`);
      if (busy.has(who)) reasons.push(`worker-busy:${who}`);
      else busy.set(who, req.id);
    }

    materialOut += spec.materialCost;
    wageOut += spec.wage;
    costLines.push({ kind: 'material', label: `${req.id} 耗材`, amount: spec.materialCost, orderId: req.id });
    if (spec.wage > 0) costLines.push({ kind: 'wage', label: `${req.id} 雇工工资`, amount: spec.wage, orderId: req.id });
    items.push({
      id: req.id, kind, clientId: req.clientId, assignees: [...assignees],
      workUnits: spec.workUnits, materialCost: spec.materialCost, wage: spec.wage,
      revenue: spec.revenue, baseDueMonth: monthIndex + spec.paymentDelayMonths,
    });
  }

  const rentOut = items.length > 0 ? STUDIO_MONTHLY_RENT : 0;
  if (validCash && materialOut > orgCash) reasons.push(`insufficient-funds:耗材现结 ${materialOut} 超组织现金 ${orgCash}`);

  const seedProvided = typeof input.seed === 'number';
  const paymentDraws = seedProvided
    ? items.map((item) => ({ orderId: item.id, ...drawStudioPaymentEvent({ seed: input.seed!, orderId: item.id, kind: item.kind }) }))
    : undefined;

  const plan = assemblePlan({
    monthIndex, orgCash, orders: items, materialOut, wageOut, rentOut, costLines,
    paymentOutcomes: {}, ...(paymentDraws ? { paymentDraws } : {}),
  });
  return { plan, reasons };
}

/** 报价试算：只读不耗时，资金不足/工时超载体现在 feasible=false，仍返回成本与到期合同计划。 */
export function quoteStudioOrders(input: OrderBuildInput): {
  feasible: boolean;
  reasons: string[];
  plan: StudioOrderPlan;
} {
  const { plan, reasons } = buildPlan(input);
  return { feasible: reasons.length === 0, reasons, plan };
}

/** 确认订单计划：产出成本行与到期合同计划（应收、应付工资），不自行月结、不触碰个人资金。 */
export function confirmStudioOrders(input: OrderBuildInput): {
  ok: boolean;
  reasons: string[];
  plan?: StudioOrderPlan;
} {
  const { plan, reasons } = buildPlan(input);
  return { ok: reasons.length === 0, reasons, plan };
}

/** 交付后客户回款结果应用：延期按基准到期月计算（幂等不叠加），撤单取消对应应收。 */
export function applyStudioPaymentOutcome(
  plan: StudioOrderPlan,
  orderId: string,
  event: StudioPaymentOutcome,
): StudioOrderPlan {
  const target = plan.orders.find((item) => item.id === orderId);
  const paymentOutcomes = { ...plan.paymentOutcomes };
  if (target) {
    const delayMonths = event.outcome === 'delayed'
      ? Math.max(1, Math.trunc(Number.isFinite(event.delayMonths) ? event.delayMonths : 1))
      : 0;
    paymentOutcomes[orderId] = {
      outcome: event.outcome, delayMonths, ...(event.trace ? { trace: { ...event.trace } } : {}),
    };
  }
  return assemblePlan({
    monthIndex: plan.monthIndex,
    orgCash: plan.orgCash,
    orders: plan.orders.map((item) => ({ ...item, assignees: [...item.assignees] })),
    materialOut: plan.materialOut,
    wageOut: plan.wageOut,
    rentOut: plan.rentOut,
    costLines: plan.costLines.map((line) => ({ ...line })),
    paymentOutcomes,
    ...(plan.paymentDraws ? { paymentDraws: plan.paymentDraws } : {}),
  });
}
