import { settleOrganizationArchive, type OrganizationArchive, type OrganizationArchiveTier } from '../core/organization-archive.js';
import { applyAutoTurn } from '../core/engine.js';
import { settleOpportunity } from '../core/life-opportunity.js';
import { forcedRestPresentation } from '../core/life-runtime.js';
import { canOperate, changeRole, settleThrough, type Organization } from '../core/organization.js';
import { sameJsonValue } from '../core/save.js';
import type { WorldState } from '../core/types.js';
import { snapshotForScenario } from '../core/world-module.js';
import { getBuiltinScenario } from './registry.js';
import { planStudioDirectStart, planStudioFounding, STUDIO_RENT } from './studio-entry.js';
import { applyStudioPaymentOutcome, confirmStudioOrders, type StudioOrderKind } from './studio-orders.js';
import { planStaffMonth, STUDIO_STAFF_WAGE } from './studio-staff.js';
import { urbanLifeRules } from './urban-life-v1.js';

export const BUSINESS_RULES = 'module:studio-operations-1';
const EMPLOYEE = 'studio-assistant';
export type StudioAction = 'hire' | StudioOrderKind;

function spendTurn(world: WorldState, action: StudioAction | 'found', label: string) {
  if (!world.pending || world.autoPlay || world.status !== 'playing' || world.mode !== 'local'
    || (world.timeUnit ?? 'month') !== 'month' || forcedRestPresentation(world)
    || world.characters[world.playerId].stats.health <= 4) throw Error('当前不能亲自经营');
  const next = applyAutoTurn(world,{
    eventId:'studio-'+action, title:label, label, narration:'你把这个月投入工作室。',
    outcome:label, effect:{stats:{health:-4}},
  },world.rngState,getBuiltinScenario('urban-life')!);
  urbanLifeRules.afterTurn?.(next);
  return next;
}

export function enterBusiness(source: WorldState, direct: boolean) {
  if (!sameJsonValue(source.worldSnapshot,snapshotForScenario(getBuiltinScenario('urban-life')!))) {
    throw Error('仅支持当前内置都市');
  }
  const result = direct ? planStudioDirectStart(source) : planStudioFounding(source);
  if (!result.plan) throw Error(result.reason);
  const {organization,ownerId,opportunityId,personalCashAfterFunding} = result.plan;
  const world = structuredClone(source);
  world.life!.cash = personalCashAfterFunding;
  organization.rules = BUSINESS_RULES;
  organization.authority.push({actor:ownerId,scope:'manage',limit:1000,through:12000});
  if (!opportunityId) return {world,organization};
  settleOpportunity(world,opportunityId,'resolved');
  return {world:spendTurn(world,'found','出资创办工作室'),organization};
}

// Book the next obligations once, even when the player spends the month elsewhere.
export function advanceBusiness(org: Organization, target: number, recruit = false) {
  if (org.rules !== BUSINESS_RULES) return settleThrough(org,target,'background').state;
  if (!Number.isSafeInteger(target) || target < org.settledMonth || target-org.settledMonth > 12000) {
    throw Error('月份无效');
  }
  let state = structuredClone(org);
  while (state.settledMonth < target) {
    state = settleThrough(state,state.settledMonth+1,'direct').state;
    const due = state.settledMonth+1;
    const staff = planStaffMonth({org:state,monthIndex:due,
      recruit:recruit && state.settledMonth===target ? {id:EMPLOYEE} : undefined});
    if (staff.rejections.length) throw Error('无法招募');
    for (const departure of staff.departures) {
      state = changeRole(state,{kind:'leave',actor:departure.employeeId});
    }
    state.workers = staff.workersAfter;
    state.contracts.push(...staff.newContracts,
      {id:'rent-'+due,party:'landlord',direction:'out',due,remaining:STUDIO_RENT});
  }
  return state;
}

export function performBusiness(world: WorldState, org: Organization, action: StudioAction) {
  const actor = world.playerId;
  const due = org.settledMonth+1;
  if (org.rules !== BUSINESS_RULES || !org.workers.includes(actor)
    || !canOperate(org,actor,'manage',0)) throw Error('尚未获得经营权限');
  const candidate = structuredClone(org);
  if (action === 'hire') {
    if (org.workers.includes(EMPLOYEE) || org.status === 'arrears'
      || !canOperate(org,actor,'manage',STUDIO_STAFF_WAGE)) throw Error('当前不能招募');
    return {world:spendTurn(world,action,'招募助理，下月上岗'),organization:candidate};
  }
  if (action !== 'small' && action !== 'large') throw Error('未知订单');
  const id = action+'-'+due;
  const assignees = action === 'small' ? [actor] : [actor,EMPLOYEE];
  const result = confirmStudioOrders({org,monthIndex:due,seed:world.seed,
    requests:[{id,kind:action,clientId:'client-'+action,assignees}]});
  if (!result.ok || !result.plan || !canOperate(org,actor,'manage',result.plan.materialOut+result.plan.wageOut)) {
    throw Error('工时、预算或材料款不足');
  }
  const overdue = org.contracts.filter(c=>c.direction==='out' && c.due<due)
    .reduce((total,c)=>total+c.remaining,0);
  if (org.cash-overdue < result.plan.materialOut) throw Error('偿还欠款后材料款不足');
  const draw = result.plan.paymentDraws![0];
  const plan = applyStudioPaymentOutcome(result.plan,id,draw);
  // Payroll was committed at hiring/renewal. Never post a second payable for the order.
  if (plan.wageOut && !org.contracts.some(c=>c.party===EMPLOYEE && c.direction==='out'
    && c.due===due && c.remaining===plan.wageOut)) throw Error('缺少雇佣合同');
  candidate.contracts.unshift({id:id+':material',direction:'out',party:'supplier',due,remaining:plan.materialOut});
  candidate.contracts.push(...plan.dueContracts.filter(c=>c.direction==='in'));
  return {world:spendTurn(world,action,action==='small'?'亲自交付小单':'与助理交付大单'),organization:candidate};
}

export function settleStudioArchive(archive: OrganizationArchive, target: number,
  tier: OrganizationArchiveTier = 'background') {
  if (!['studio-1',BUSINESS_RULES].includes(archive.organization.rules)) throw Error('未知经营规则');
  return settleOrganizationArchive(archive,target,tier,archive.organization.rules === BUSINESS_RULES
    ? {rules:BUSINESS_RULES,advance:(org,month)=>advanceBusiness(org,month)} : undefined);
}
