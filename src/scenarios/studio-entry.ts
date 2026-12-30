import { decodeOrganization, receiveCapital, type Organization } from '../core/organization.js';
import { LIFE_CATALOG_URBAN_V2, LIFE_CONTRACT_V2 } from '../core/life-contract.js';
import { opportunityOpen } from '../core/life-opportunity.js';
import { MONTHS_PER_YEAR } from '../core/time.js';
import type { WorldState } from '../core/types.js';
import { urbanLifeOpportunitySpecs } from './urban-life-v1.js';

export const STUDIO_ID = 'studio';
export const STUDIO_RULES = 'studio-1';
export const STUDIO_DIRECT_CASH = 1200;
export const STUDIO_FOUNDING_CAPITAL = 800;
export const STUDIO_RENT = 100;
export const STUDIO_INDEPENDENT_OPPORTUNITY = 'opp-independent';

export interface StudioEntryCheck {
  ok: boolean;
  reason?: string;
}

/**
 * 待应用的计划：不扣个人款、不推进时钟、不消费机会。
 * 应用方把个人现金设为 personalCashAfterFunding，写入已含 800 出资和首期租约的
 * organization；founding 计划另需按 opportunityId 消费原独立机会。
 */
export interface StudioEntryPlan {
  kind: 'direct' | 'founding';
  ownerId: string;
  runId: string;
  settledMonth: number;
  personalCashBeforeFunding: number;
  funding: number;
  personalCashAfterFunding: number;
  organization: Organization;
  opportunityId?: 'opp-independent';
}

export interface StudioEntryPlanResult {
  ok: boolean;
  plan?: StudioEntryPlan;
  reason?: string;
}

function monthIndex(world: Readonly<WorldState>): number {
  return (world.year - 1) * MONTHS_PER_YEAR + (world.month ?? 1) - 1;
}

/** Shared empty studio template: founder as worker, no authority, first rent next month. */
export function createStudioOrganizationTemplate(ownerId: string, settledMonth: number): Organization {
  if (typeof ownerId !== 'string' || !ownerId.trim()
    || !Number.isSafeInteger(settledMonth) || settledMonth < 0) {
    throw new Error('Invalid studio template');
  }
  const organization: Organization = {
    version: 1,
    rules: STUDIO_RULES,
    id: STUDIO_ID,
    settledMonth,
    owner: ownerId,
    workers: [ownerId],
    authority: [],
    cash: 0,
    resources: {},
    contracts: [{ id: 'rent', party: 'landlord', direction: 'out', due: settledMonth + 1, remaining: STUDIO_RENT }],
    status: 'active',
    history: [],
  };
  const decoded = decodeOrganization(organization);
  if (!decoded) throw new Error('Invalid studio template');
  return decoded;
}

function worldReason(world: Readonly<WorldState>): string | undefined {
  if (world.version !== 6 || world.scenarioId !== 'urban-life') {
    return '仅内置都市契约 2 本地新局支持工作室';
  }
  if (world.mode !== 'local') return '仅本地都市局支持工作室';
  if (!world.life || world.life.contract !== LIFE_CONTRACT_V2
    || world.life.catalog !== LIFE_CATALOG_URBAN_V2) {
    return '仅内置都市契约 2 人生支持工作室';
  }
  if (world.worldSnapshot?.source !== 'card' || world.worldSnapshot.module?.id !== 'urban-life') {
    return '仅内置都市快照支持工作室';
  }
  if (!world.runId) return '缺少 runId';
  if (world.status !== 'playing') return '仅进行中的本地局可创办工作室';
  if (typeof world.playerId !== 'string' || !world.playerId.trim()
    || !world.characters?.[world.playerId]) {
    return '缺少玩家身份';
  }
  const month = monthIndex(world);
  if (!Number.isSafeInteger(month) || month < 0) return '缺少有效世界月份';
  return undefined;
}

export function canStartStudioDirect(world: Readonly<WorldState>): StudioEntryCheck {
  const reason = worldReason(world);
  if (reason) return { ok: false, reason };
  if (world.turn !== 0) return { ok: false, reason: '直接开局仅用于尚未推进的新局' };
  return { ok: true };
}

/** Natural founding reuses the original independent opportunity's conditions. */
export function canFoundStudio(world: Readonly<WorldState>): StudioEntryCheck {
  const reason = worldReason(world);
  if (reason) return { ok: false, reason };
  const life = world.life!;
  if (life.commitments.includes('settled')) {
    return { ok: false, reason: '已安顿的人生产生原结局，不能创办工作室' };
  }
  if (life.commitments.includes('independent')) {
    return { ok: false, reason: '已走独立路线，不能再次创办工作室' };
  }
  const spec = urbanLifeOpportunitySpecs(world).find(item => item.id === STUDIO_INDEPENDENT_OPPORTUNITY);
  if (!spec || !spec.when(world)) {
    return { ok: false, reason: '未满足原独立机会条件' };
  }
  if (!opportunityOpen(world, STUDIO_INDEPENDENT_OPPORTUNITY)) {
    return { ok: false, reason: '独立机会未开放' };
  }
  return { ok: true };
}

function fundedOrganization(ownerId: string, settledMonth: number): Organization {
  const template = createStudioOrganizationTemplate(ownerId, settledMonth);
  return receiveCapital(template, ownerId, STUDIO_FOUNDING_CAPITAL);
}

export function planStudioDirectStart(world: Readonly<WorldState>): StudioEntryPlanResult {
  const check = canStartStudioDirect(world);
  if (!check.ok) return { ok: false, reason: check.reason };
  try {
    const settledMonth = monthIndex(world);
    const money = STUDIO_DIRECT_CASH - STUDIO_FOUNDING_CAPITAL;
    return {
      ok: true,
      plan: {
        kind: 'direct',
        ownerId: world.playerId,
        runId: world.runId!,
        settledMonth,
        personalCashBeforeFunding: STUDIO_DIRECT_CASH,
        funding: STUDIO_FOUNDING_CAPITAL,
        personalCashAfterFunding: money,
        organization: fundedOrganization(world.playerId, settledMonth),
      },
    };
  } catch {
    return { ok: false, reason: '无法生成直接开局计划' };
  }
}

export function planStudioFounding(world: Readonly<WorldState>): StudioEntryPlanResult {
  const check = canFoundStudio(world);
  if (!check.ok) return { ok: false, reason: check.reason };
  try {
    const before = world.life!.cash;
    const settledMonth = monthIndex(world);
    return {
      ok: true,
      plan: {
        kind: 'founding',
        ownerId: world.playerId,
        runId: world.runId!,
        settledMonth,
        personalCashBeforeFunding: before,
        funding: STUDIO_FOUNDING_CAPITAL,
        personalCashAfterFunding: before - STUDIO_FOUNDING_CAPITAL,
        organization: fundedOrganization(world.playerId, settledMonth),
        opportunityId: STUDIO_INDEPENDENT_OPPORTUNITY,
      },
    };
  } catch {
    return { ok: false, reason: '无法生成创办计划' };
  }
}
