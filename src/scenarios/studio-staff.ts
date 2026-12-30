import type { Organization } from '../core/organization.js';
import { STUDIO_ORDER_TRIAL, type StudioOrderPlan } from './studio-orders.js';

type StaffContract = Organization['contracts'][number];

/** 复用大订单工资口径 300。 */
export const STUDIO_STAFF_WAGE = STUDIO_ORDER_TRIAL.large.wage;
export const STUDIO_STAFF_MONTHLY_UNITS = 1;
/** 雇员上限 1 人（不含所有者本人；老板亲自做 1 份工时，加 1 名员工正好满足大单 2 份工时）。 */
export const STUDIO_MAX_STAFF = 1;

export interface StaffAssignment {
  employeeId: string;
  units: number;
  orderId?: string;
}

export interface StaffRejection {
  target: string;
  reason: string;
}

export interface StaffDeparture {
  employeeId: string;
  reason: 'wage-arrears';
  unpaidAmount: number;
  contractIds: string[];
}

export interface StaffWageAssignment {
  employeeId: string;
  contractId: string;
  source: 'order' | 'staff';
  amount: number;
  due: number;
  sourceOrderId?: string;
}

export interface StaffMonthPlan {
  monthIndex: number;
  /** 应用招募与离职后的 workers 名单（保留所有者等非雇员项）。 */
  workersAfter: string[];
  /** 应用后的雇员名单（不含所有者）。 */
  staffAfter: string[];
  recruited: string[];
  departures: StaffDeparture[];
  acceptedAssignments: StaffAssignment[];
  /** 本模块新增的工资应付合同；调用方并入 org.contracts 后由月结统一结算。 */
  newContracts: StaffContract[];
  /** 本月每名在职雇员恰好一条工资映射（订单工资或本模块工资，不重复）。 */
  wageAssignments: StaffWageAssignment[];
  /** 离职员工仍保留未结清的欠薪合同（离职不免债）。 */
  retainedDebts: StaffContract[];
  rejections: StaffRejection[];
}

export interface StaffMonthInput {
  org: Organization;
  monthIndex: number;
  recruit?: { id: string };
  assignments?: StaffAssignment[];
  orderPlans?: StudioOrderPlan[];
}

function employeeContracts(org: Organization, employeeId: string): StaffContract[] {
  return (org.contracts ?? []).filter((c) => c.direction === 'out' && c.party === employeeId);
}

/** 单员工月度用工纯规则：只产计划与原因，不改组织、不扣款、不碰存档。 */
export function planStaffMonth(input: StaffMonthInput): StaffMonthPlan {
  const { org, monthIndex } = input;
  const rejections: StaffRejection[] = [];
  const baseWorkers = Array.isArray(org.workers) ? [...org.workers] : [];
  const baseStaff = baseWorkers.filter((w) => w !== org.owner);

  const empty = (reason: string): StaffMonthPlan => ({
    monthIndex,
    workersAfter: baseWorkers,
    staffAfter: baseStaff,
    recruited: [],
    departures: [],
    acceptedAssignments: [],
    newContracts: [],
    wageAssignments: [],
    retainedDebts: [],
    rejections: [{ target: String(monthIndex), reason }],
  });

  if (!Number.isSafeInteger(monthIndex) || monthIndex < org.settledMonth || monthIndex < 0) {
    return empty('past-month:月份早于组织已结月份或非法');
  }

  const staffSet = new Set(baseStaff);
  let workers = [...baseWorkers];
  const recruited: string[] = [];
  const departures: StaffDeparture[] = [];
  const retainedDebts: StaffContract[] = [];

  // 1. 欠薪离职：上月或更早到期的工资仍未结清 → 员工另谋出路；欠薪合同全部保留。
  for (const empId of [...staffSet]) {
    const overdue = employeeContracts(org, empId).filter((c) => c.remaining > 0 && c.due < monthIndex);
    if (overdue.length > 0) {
      departures.push({
        employeeId: empId,
        reason: 'wage-arrears',
        unpaidAmount: overdue.reduce((sum, c) => sum + c.remaining, 0),
        contractIds: overdue.map((c) => c.id),
      });
      for (const c of overdue) retainedDebts.push(structuredClone(c));
      staffSet.delete(empId);
      workers = workers.filter((w) => w !== empId);
    }
  }

  // 2. 招募一名员工（同月重复请求幂等：已在职不重复加人）。
  if (input.recruit !== undefined) {
    const id = input.recruit?.id;
    if (typeof id !== 'string' || !id.trim()) {
      rejections.push({ target: String(id ?? ''), reason: 'invalid-staff-id:员工 ID 非法' });
    } else if (id === org.owner || staffSet.has(id)) {
      rejections.push({ target: id, reason: 'already-employed:该人员已在工作室任职' });
    } else if (staffSet.size >= STUDIO_MAX_STAFF) {
      rejections.push({ target: id, reason: 'staff-limit:首期限定最多一名雇员' });
    } else {
      staffSet.add(id);
      if (!workers.includes(id)) workers.push(id);
      recruited.push(id);
    }
  }

  // 3. 工时校验：每人每月一份工时，超负荷整批拒绝（不影响留用工资）。
  const requested = Array.isArray(input.assignments) ? input.assignments : [];
  const totalUnits = new Map<string, number>();
  for (const a of requested) {
    totalUnits.set(a.employeeId, (totalUnits.get(a.employeeId) ?? 0) + a.units);
  }
  const acceptedAssignments: StaffAssignment[] = [];
  for (const a of requested) {
    if (!staffSet.has(a.employeeId)) {
      rejections.push({ target: a.employeeId, reason: 'not-employed:未在职不可派工' });
    } else if (!Number.isSafeInteger(a.units) || a.units < 0 || (totalUnits.get(a.employeeId) ?? 0) > STUDIO_STAFF_MONTHLY_UNITS) {
      rejections.push({ target: a.employeeId, reason: 'overwork:每人每月只有一份工时，超负荷拒绝' });
    } else {
      acceptedAssignments.push({ ...a });
    }
  }

  // 4. 工资计划：订单已计薪则关联该订单合同；已有本月工资合同则复用；否则新增一笔留用工资。
  const orderPlans = Array.isArray(input.orderPlans) ? input.orderPlans : [];
  const newContracts: StaffContract[] = [];
  const wageAssignments: StaffWageAssignment[] = [];
  const existingIds = new Set((org.contracts ?? []).map((c) => c.id));

  for (const empId of workers.filter((w) => staffSet.has(w))) {
    let linked = false;
    for (const op of orderPlans) {
      const covered = op.orders.some((o) => o.assignees.includes(empId) && op.dueContracts.some(
        (c) => c.id === `${o.id}:wage` && c.direction === 'out',
      ));
      if (!covered) continue;
      const orderItem = op.orders.find((o) => o.assignees.includes(empId))!;
      const wageContract = op.dueContracts.find((c) => c.id === `${orderItem.id}:wage`)!;
      wageAssignments.push({
        employeeId: empId, contractId: wageContract.id, source: 'order',
        amount: wageContract.remaining, due: wageContract.due, sourceOrderId: orderItem.id,
      });
      linked = true;
      break;
    }
    if (linked) continue;

    const posted = employeeContracts(org, empId).find((c) => c.due === monthIndex);
    if (posted) {
      wageAssignments.push({
        employeeId: empId, contractId: posted.id, source: 'staff', amount: posted.remaining, due: posted.due,
      });
      continue;
    }

    let id = `staff-wage-${empId}-${monthIndex}`;
    let suffix = 1;
    while (existingIds.has(id) || newContracts.some((c) => c.id === id)) {
      id = `staff-wage-${empId}-${monthIndex}-${suffix}`;
      suffix += 1;
    }
    newContracts.push({ id, party: empId, direction: 'out', due: monthIndex, remaining: STUDIO_STAFF_WAGE });
    wageAssignments.push({ employeeId: empId, contractId: id, source: 'staff', amount: STUDIO_STAFF_WAGE, due: monthIndex });
  }

  return {
    monthIndex,
    workersAfter: workers,
    staffAfter: workers.filter((w) => staffSet.has(w)),
    recruited,
    departures,
    acceptedAssignments,
    newContracts,
    wageAssignments,
    retainedDebts,
    rejections,
  };
}
