import { clampGrowthStat } from '../core/stat-capacity.js';
import { decodeLife } from '../core/life-contract.js';
import { applyLifeTransaction, LIFE_CHOICE_PREFIX, REST_EVENT_ID } from '../core/life-runtime.js';
import { opportunityOpen, settleOpportunity, type LifeOpportunitySpec } from '../core/life-opportunity.js';
import { projectNpcVisibility } from './urban-npc.js';
import {
  advanceUrbanV2Events, getUrbanEventFeedbackLines, urbanV2EventCheck, urbanV2EventOffers, urbanV2EventResolve,
} from './urban-events-v2.js';
import {
  appendCompetitionResult, appendPublicCause, projectCompetitionVisibility, resolveCompetition, urbanMarket,
  type UrbanCompetitionResult,
} from './urban-competition.js';
import type { GameSessionDeps } from '../core/session.js';
import type {
  LifeCommand, LifeOffer, LifeResult, LifeRules, LifeState, WorldState,
} from '../core/types.js';

/**
 * urban-v1 真实目录(职业闭环):准备 → 申请评审 → 接受/暂缓 → 重申 →
 * 带队 → 合伙(触发原生结局),离职走 laid-off 原生退场,项目预支/干活/回款。
 * offers/check 只读且拒绝项带 blocked 原因;resolve 在副本上一次原子结算,
 * 晋升/结局事实交给引擎原生裁决,目录不私自终局(除标记 laid-off/partner 外)。
 */

export const URBAN_TOOL_PRICE = 200;
export const URBAN_REVIEW_PASS_SKILL = 60;
export const URBAN_REVIEW_APPLY_SKILL = 50;
export const URBAN_LEAD_SKILL = 55;
export const URBAN_PARTNER_SKILL = 60;
export const URBAN_PARTNER_NETWORK = 45;
export const URBAN_PREP_HEALTH_COST = 6;
export const URBAN_SOCIAL_HEALTH_COST = 4;
export const URBAN_PROJECT_WORK_INCOME = 400;
export const URBAN_PROJECT_WORK_HEALTH = 8;
export const URBAN_RETURN_CAP = 500;
export const URBAN_REVIEW_COOLDOWN = 2;
export const URBAN_EXCLUSIVE_SIGNING = 1500;
export const URBAN_RETENTION_BONUS = 10;
export const URBAN_PROFICIENCY_BONUS = 25;
export const URBAN_REST_WORK_BUFFER = 32;

type OfferId =
  | 'apply-review' | 'take-referral' | 'reapply-review' | 'accept-review' | 'defer-review' | 'decline-review'
  | 'take-lead' | 'join-partner' | 'teach-team' | 'sell-share' | 'license-project'
  | 'steady-work' | 'maintain-health' | 'care-relation' | 'settle-down'
  | 'indie-prep' | 'go-independent'
  | 'project-return' | 'project-advance' | 'project-work'
  | 'prepare-skill' | 'socialize' | 'use-tool' | 'buy-tool'
  | 'sign-exclusive' | 'keep-job' | 'resign';

function player(state: Readonly<WorldState>) {
  return state.characters[state.playerId];
}

function goalOf(life: LifeState, id: string) {
  return life.goals.find((goal) => goal.id === id);
}

function hasFlag(state: Readonly<WorldState>, flag: string): boolean {
  return state.flags.includes(flag);
}

function setFlag(state: WorldState, flag: string): void {
  if (!state.flags.includes(flag)) state.flags.push(flag);
}

function qualifiedForReview(state: Readonly<WorldState>): boolean {
  const life = state.life;
  if (!life) return false;
  const prepared = hasFlag(state, 'proven-skill') || life.commitments.includes('tool-ready');
  return player(state).stats.comprehension >= URBAN_REVIEW_APPLY_SKILL && prepared;
}

function reviewDue(promotion: { since: number }, state: Readonly<WorldState>): boolean {
  // 申请后的下一个可行动回合才可评审或暂缓。
  return state.turn > promotion.since;
}

function sweepGoals(state: WorldState): void {
  const life = state.life;
  if (!life) return;
  const promotion = goalOf(life, 'promotion');
  if (promotion?.status === 'pursuing'
    && !qualifiedForReview(state)) {
    promotion.status = 'expired';
    promotion.reason = 'lost-qualification';
    delete promotion.due;
  }
}

const OPPORTUNITY_OF: Partial<Record<OfferId, string>> = {
    'apply-review': 'opp-review', 'take-referral': 'opp-review', 'reapply-review': 'opp-review',
    'accept-review': 'opp-review', 'defer-review': 'opp-review', 'decline-review': 'opp-review',
    'teach-team': 'opp-lead', 'sell-share': 'opp-partner', 'license-project': 'opp-independent',
    'take-lead': 'opp-lead', 'join-partner': 'opp-partner', 'go-independent': 'opp-independent',
  };

const alternatives = {
  'teach-team': { label: '转任培训讲师', cash: 400, closes: '带队' },
  'sell-share': { label: '兑现团队分红', cash: 800, closes: '合伙' },
  'license-project': { label: '授权项目给公司', cash: 600, closes: '独立创业' },
} as const;
function alternativeOffer(id: keyof typeof alternatives): LifeOffer {
  const { label, cash, closes } = alternatives[id];
  return { id, label, needs: [closes + '机会开放中'], costs: ['占用一回合'],
    risks: [`获得现金 ${cash}，本局放弃${closes}机会`], goals: [] };
}

function blockedReason(state: Readonly<WorldState>, id: OfferId): string | undefined {
  const life = state.life;
  if (!life) return 'no-life';
  // M2.2 的在途待选尚未建 NPC 计划，首个正常结算后再开放新选项。
  if (!life.npcPlans?.length && (id === 'take-referral' || Object.hasOwn(alternatives, id))) return 'not-available';
  const promotion = goalOf(life, 'promotion');
  const me = player(state);
  // 世界机会门控:职业命令须经对应 offered 机会,可重复行动不受限。
  const oppId = OPPORTUNITY_OF[id];
  if (oppId && life.contract === 2 && !opportunityOpen(state, oppId)
    && !(id === 'go-independent'
      && (!life.commitments.includes('indie-ready') || life.cash < 800
        || life.commitments.includes('independent')
        || me.stats.comprehension < 55 || me.stats.spirit < 45))) {
    const opp = (life.opportunities ?? []).find((item) => item.id === oppId);
    if (opp?.status === 'declined') return 'opportunity-declined';
    if (oppId === 'opp-independent') return 'independent-not-open';
    if (oppId === 'opp-lead') return 'lead-not-open';
    if (oppId === 'opp-partner') return 'partner-not-open';
    return 'opportunity-not-open';
  }
  switch (id) {
    case 'teach-team':
    case 'sell-share':
    case 'license-project':
      return opportunityOpen(state, OPPORTUNITY_OF[id]!)?.status === 'offered' ? undefined : 'not-available';
    case 'prepare-skill':
    case 'socialize':
      return undefined;
    case 'apply-review': {
      if (promotion?.status !== 'available') return 'not-available';
      if (me.stats.comprehension < URBAN_REVIEW_APPLY_SKILL) return 'need-skill-50';
      if (!hasFlag(state, 'proven-skill') && !life.commitments.includes('tool-ready')) {
        return 'need-proven-skill';
      }
      return undefined;
    }
    case 'reapply-review': {
      if (!promotion || (promotion.status !== 'cooldown'
        && !(promotion.status === 'expired' && promotion.reason === 'lost-qualification'))) return 'not-available';
      if (promotion.status === 'cooldown' && promotion.due !== undefined && state.turn < promotion.due) {
        return 'cooldown-not-due';
      }
      if (me.stats.comprehension < URBAN_REVIEW_APPLY_SKILL) return 'need-skill-50';
      if (!hasFlag(state, 'proven-skill') && !life.commitments.includes('tool-ready')) {
        return 'need-proven-skill';
      }
      return undefined;
    }
    case 'accept-review':
    case 'defer-review': {
      if (promotion?.status !== 'pursuing') return 'not-available';
      if (!qualifiedForReview(state)) return 'lost-qualification';
      if (!reviewDue(promotion, state)) return 'review-not-due';
      return undefined;
    }
    case 'decline-review': {
      const target = opportunityOpen(state, 'opp-review');
      if (!target || target.status !== 'offered') return 'not-available';
      return undefined;
    }
    case 'take-referral': {
      const target = (life.opportunities ?? []).find((item) => item.id === 'opp-review');
      if (!target || target.status !== 'offered') return 'not-available';
      if (promotion?.status !== 'available') return 'not-available';
      if (!qualifiedForReview(state)) return 'lost-qualification';
      return undefined;
    }
    case 'take-lead': {
      if (me.realmIndex < 1 || !hasFlag(state, 'promoted')) return 'not-promoted';
      if (hasFlag(state, 'lead')) return 'already-led';
      if (me.stats.comprehension < URBAN_LEAD_SKILL) return 'need-comp-55';
      return undefined;
    }
    case 'join-partner': {
      if (me.realmIndex < 2 || !hasFlag(state, 'lead')) return 'not-lead';
      if (hasFlag(state, 'partner')) return 'already-partner';
      if (me.stats.spirit < URBAN_PARTNER_NETWORK) return 'need-spirit-45';
      if (me.stats.comprehension < URBAN_PARTNER_SKILL) return 'need-comp-60';
      return undefined;
    }
    case 'project-advance':
      if (goalOf(life, 'project')?.status === 'achieved') return 'project-cleared';
      return life.commitments.includes('project-sponsor') ? 'already-advanced' : undefined;
    case 'project-work':
      return life.commitments.includes('project-sponsor') ? undefined : 'no-sponsor';
    case 'project-return': {
      if (life.debt <= 0) return 'no-debt';
      return life.cash < Math.min(URBAN_RETURN_CAP, life.debt) ? 'insufficient-balance' : undefined;
    }
    case 'buy-tool':
      return life.cash < URBAN_TOOL_PRICE ? 'insufficient-balance' : undefined;
    case 'use-tool':
      if (life.commitments.includes('tool-ready')) return 'already-prepared';
      return (life.items.workstation ?? 0) < 1 ? 'no-tool' : undefined;
    case 'sign-exclusive':
      if (life.commitments.includes('stay-kept')) return 'mutex-stay';
      return life.commitments.includes('exclusive-signed') ? 'already-signed' : undefined;
    case 'keep-job':
      if (life.commitments.includes('exclusive-signed')) return 'mutex-exclusive';
      return life.commitments.includes('stay-kept') ? 'already-kept' : undefined;
    case 'resign':
      return hasFlag(state, 'laid-off') ? 'resigned' : undefined;
    case 'steady-work':
      return life.work === 'normal' ? undefined : 'not-working';
    case 'maintain-health':
      return life.cash < 50 ? 'insufficient-balance' : undefined;
    case 'care-relation':
      return undefined;
    case 'settle-down': {
      if (life.commitments.includes('settled')) return 'already-settled';
      if (life.commitments.includes('independent')) return 'left-company';
      if (life.debt > 0) return 'debt-not-cleared';
      if (!life.commitments.includes('duty-3')) return 'duty-not-enough';
      if (me.stats.health < 60) return 'need-health-60';
      if (life.cash < 500) return 'need-cash-500';
      const mentor = state.characters['npc-mentor'];
      if (!mentor || (mentor.affinity ?? 0) < 60) return 'need-affinity-60';
      return undefined;
    }
    case 'indie-prep': {
      const steps = life.commitments.filter((item) => item.startsWith('indie-step')).length;
      if (life.commitments.includes('indie-ready')) return 'indie-ready-done';
      return life.cash < 200 ? 'insufficient-balance' : undefined;
    }
    case 'go-independent': {
      if (life.commitments.includes('independent')) return 'already-independent';
      if (life.commitments.includes('settled')) return 'already-settled';
      if (!life.commitments.includes('indie-ready')) return 'indie-not-ready';
      if (me.stats.comprehension < 55) return 'need-comp-55';
      if (me.stats.spirit < 45) return 'need-spirit-45';
      return life.cash < 800 ? 'insufficient-balance' : undefined;
    }
    default:
      return 'unknown-offer';
  }
}

const departureFlags = ['resignation-notice', 'contract-reviewed', 'handover-complete'];

function hasEmploymentObligation(life: LifeState) {
  return life.debt > 0 || life.commitments.some(id => id === 'exclusive-signed' || id === 'stay-kept');
}

// 未接手工作或刚完成交割时可直接离开。已有雇佣承诺须先核清，离职不抹债。
function resignationStep(state: Readonly<WorldState>) {
  if (state.life?.contract !== 2) return 'direct';
  if (hasFlag(state, 'handover-complete')) return 'confirm';
  const obligations = hasEmploymentObligation(state.life);
  if (hasFlag(state, 'resignation-notice')) {
    return obligations && !hasFlag(state, 'contract-reviewed') ? 'review' : 'handover';
  }
  if (obligations) return 'notice';
  if (state.turn === 0 || opportunityOpen(state, 'opp-partner')
    || (state.timeline.at(-1)?.eventId === 'life-project-return' && state.life.debt === 0)) return 'direct';
  return 'notice';
}

function resignationOffer(state: Readonly<WorldState>): LifeOffer {
  const step = resignationStep(state);
  const goals = ['promotion', 'project'];
  if (step === 'direct') return { id: 'resign', label: '主动离职', needs: [],
    costs: ['放弃未完成的晋升与项目'], risks: ['就此离开公司'], goals };
  if (step === 'confirm') return { id: 'resign', label: '确认离职', needs: [],
    costs: ['放弃未完成的晋升与项目'], risks: ['立即结束本局，改选其他行动可留任'], goals };
  const review = state.life && hasEmploymentObligation(state.life) ? '核对合同、' : '';
  const details = {
    notice: ['主动离职', `提交意向后需${review}交接并确认，改选即撤回`],
    review: ['核对离职合同', '核对留任、独家或未清债务，下一步交接，离职不免债，改选即撤回'],
    handover: ['办理离职交接', '下次确认才退场，改选即撤回'],
  };
  const [label, risk] = details[step];
  return { id: 'resign', label, needs: [], costs: ['占用一回合'], risks: [risk], goals };
}

// 首单按合同结算；续单受订单周期影响，工具可降低淡季外包成本。
function projectIncome(state: Readonly<WorldState>) {
  const life = state.life;
  if (life?.contract !== 2 || !life.history.some(h => h.choiceId === 'project-work')) return URBAN_PROJECT_WORK_INCOME;
  const rate = { 收缩: 120, 平稳: 240, 旺季: 400 }[urbanMarket(state)];
  return Math.min(400, rate + (life.commitments.includes('tool-ready') ? 100 : 0));
}

/** 熟练津贴在既有「履职三次且主管好感 60」津贴之上叠加:还需专业 55/人脉 45/备好工具。 */
function hasDutyProficiency(state: Readonly<WorldState>, life: NonNullable<WorldState['life']>): boolean {
  const me = state.characters[state.playerId];
  return life.commitments.includes('duty-3')
    && (state.characters['npc-mentor']?.affinity ?? 0) >= 60
    && (me.stats.comprehension >= 55 || me.stats.spirit >= 45 || life.commitments.includes('tool-ready'));
}

function dutyIncome(state: Readonly<WorldState>) {
  const life = state.life;
  if (life?.contract !== 2) return 100;
  const base = { 收缩: 50, 平稳: 65, 旺季: 80 }[urbanMarket(state)];
  const retention = life.commitments.includes('stay-kept') ? URBAN_RETENTION_BONUS : 0;
  const proficiency = hasDutyProficiency(state, life) ? URBAN_PROFICIENCY_BONUS : 0;
  return base + retention + (life.commitments.includes('duty-3') && (state.characters['npc-mentor']?.affinity ?? 0) >= 60 ? 10 : 0)
    + proficiency;
}

/** 经历过强制休整后学会真正休息:精力 20–49 档恢复 16,其余口径不变。 */
function maintainHealthRecovery(state: Readonly<WorldState>): number {
  if (state.life?.contract !== 2) return 8;
  const health = player(state).stats.health;
  if (health < 20 || health >= 50) return 8;
  return state.timeline.some((entry) => entry.eventId === REST_EVENT_ID) ? 16 : 8;
}

function offerOf(state: Readonly<WorldState>, id: OfferId): LifeOffer {
  const life = state.life;
  const debt = life?.debt ?? 0;
  const market = life?.contract === 2 ? urbanMarket(state) : undefined;
  const base: Record<OfferId, Omit<LifeOffer, 'blocked'>> = {
    'teach-team': alternativeOffer('teach-team'),
    'sell-share': alternativeOffer('sell-share'),
    'license-project': alternativeOffer('license-project'),
    'apply-review': {
      id, label: '申请晋升评审', needs: ['专业 50', '项目实绩或备好工具'],
      costs: ['投入一回合准备'], risks: ['评审未过会转入暂缓'], goals: ['promotion'],
    },
    'take-referral': {
      id, label: '接受内部推荐', needs: ['评审机会开放中'],
      costs: ['放弃本次评审'], risks: ['晋升评价上限锁定为 B'], goals: ['promotion'],
    },
    'reapply-review': {
      id, label: '重申晋升评审', needs: ['暂缓期满', '申请条件仍然达标'],
      costs: ['投入一回合准备'], risks: ['再次未过回到暂缓'], goals: ['promotion'],
    },
    'accept-review': {
      id, label: '接受评审', needs: ['已提交申请'],
      costs: ['精力 4'], risks: ['专业不足 60 则暂缓两回合'], goals: ['promotion'],
    },
    'defer-review': {
      id, label: '暂缓评审', needs: ['已提交申请'],
      costs: [`${URBAN_REVIEW_COOLDOWN} 回合后再重申`], risks: ['晋升窗口后移'], goals: ['promotion'],
    },
    'decline-review': {
      id, label: '放弃本次评审机会', needs: ['评审机会开放中'],
      costs: [], risks: ['该机会不再出现'], goals: ['promotion'],
    },
    'take-lead': {
      id, label: '接下带队', needs: ['已通过评审', `专业 ${URBAN_LEAD_SKILL}`],
      costs: ['精力 4'], risks: ['带队占用精力'], goals: ['promotion'],
    },
    'join-partner': {
      id, label: '签下合伙', needs: ['带过队', `人脉 ${URBAN_PARTNER_NETWORK}`, `专业 ${URBAN_PARTNER_SKILL}`],
      costs: ['精力 6'], risks: ['从此绑定新团队'], goals: ['promotion'],
    },
    'project-return': {
      id, label: '项目回款', needs: ['项目债务'],
      costs: [`现金 ${Math.min(URBAN_RETURN_CAP, debt)}`], risks: [], goals: ['project'],
    },
    'project-advance': {
      id, label: '预支项目经费', needs: ['项目合作方'],
      costs: ['获得现金 800，负债 800'], risks: ['每次偿还 500，尾款按剩余债务计', '与不负债路线互斥：预支后须先清债'], goals: ['project'],
    },
    'project-work': {
      id, label: '接项目活', needs: ['已预支经费'],
      costs: [`精力 ${URBAN_PROJECT_WORK_HEALTH}`], risks: market ? [`订单${market}，收入 ${projectIncome(state)}，续单可用工具节省成本，可能过劳`] : ['收入 400，可能过劳'], goals: ['project'],
    },
    'prepare-skill': {
      id, label: '埋头做项目', needs: [],
      costs: [`精力 ${URBAN_PREP_HEALTH_COST}`], risks: ['长期熬夜伤身'], goals: ['promotion'],
    },
    'socialize': {
      id, label: '经营人脉', needs: [],
      costs: [`精力 ${URBAN_SOCIAL_HEALTH_COST}`], risks: [], goals: ['promotion'],
    },
    'use-tool': {
      id, label: '使用专业工具', needs: ['库存工具'],
      costs: ['消耗一件工具'], risks: [], goals: ['promotion'],
    },
    'buy-tool': {
      id, label: '购买专业工具', needs: [],
      costs: [`现金 ${URBAN_TOOL_PRICE}`], risks: [], goals: [],
    },
    'sign-exclusive': {
      id, label: '独家签约', needs: [],
      costs: [life?.contract === 2 ? '绑定独家合作' : '签约获得现金 1500'],
      risks: life?.contract === 2
        ? (life.commitments.includes('exclusive-signed')
          ? ['已签独家协议', '与留任路线互斥']
          : [
            `获得现金 ${URBAN_EXCLUSIVE_SIGNING}，同时记入等额债务 ${URBAN_EXCLUSIVE_SIGNING}`,
            '用「退还签约金/项目回款」每次最多还 500；未清前路线评价最高 B',
            '与留任路线互斥',
          ])
        : ['与留任路线互斥'],
      goals: [],
    },
    'keep-job': {
      id, label: '选择留任', needs: [],
      costs: [],
      risks: life?.contract === 2
        ? [`留任津贴：每次稳健履职收入 +${URBAN_RETENTION_BONUS}`, '与独家签约互斥']
        : ['与独家签约互斥'],
      goals: [],
    },
    resign: resignationOffer(state),
    'steady-work': {
      id, label: '稳健履职', needs: ['工作状态正常'],
      costs: ['精力 2'], risks: market ? [`订单${market}，收入 ${dutyIncome(state)}，履职三次后主管好感达 60 可获津贴；主管好感 60 且专业 55/人脉 45/备好工具再享熟练津贴 +${URBAN_PROFICIENCY_BONUS}`] : [], goals: [],
    },
    'maintain-health': {
      id, label: '规律作息', needs: [],
      costs: ['现金 50'], risks: [`恢复精力 ${Math.min(100 - player(state).stats.health, maintainHealthRecovery(state))}（经历强制休整后 20–49 档加强恢复）`], goals: [],
    },
    'care-relation': {
      id, label: '维护关系', needs: [],
      costs: ['精力 2'], risks: [], goals: [],
    },
    'settle-down': {
      id, label: '安顿下来', needs: ['累计履职三次证明', '无未清债务', '精力 60', '现金 500', '周主管好感 60'],
      costs: ['投入一回合', '现金 100'], risks: ['将迎来本局结局'], goals: [],
    },
    'indie-prep': {
      id, label: '独立项目准备', needs: [],
      costs: ['现金 200'],
      risks: (() => {
        const steps = life?.commitments.filter((item) => item.startsWith('indie-step')).length ?? 0;
        return [`分阶段兑现第 ${Math.min(3, steps + 1)}/3 段：主管好感达到 60 时再加 3（上限 100）`, '占用积蓄'];
      })(),
      goals: [],
    },
    'go-independent': {
      id, label: '走独立', needs: ['完成三次独立准备', '专业 55', '人脉 45', '现金 800'],
      costs: ['投入启动资金 800'], risks: ['离开公司体系,此行动将直接迎来本局结局'], goals: [],
    },
  };
  const exclusiveOnlyDebt = life?.contract === 2 && debt > 0
    && life.commitments.includes('exclusive-signed')
    && !life.commitments.includes('project-sponsor');
  const projected = id === 'project-return' && exclusiveOnlyDebt
    ? {
      ...base[id],
      label: '退还签约金',
      needs: ['未清签约金'],
      risks: ['还清前路线评价最高 B'],
      goals: [],
    }
    : base[id];
  const windowRisks: string[] = [];
  if (market && ['apply-review', 'accept-review', 'reapply-review'].includes(id)) {
    windowRisks.push(`本期订单${market}，收缩期同事有客户优势，可经营人脉或争取项目支持`);
  }
  const opp = opportunityOpen(state, OPPORTUNITY_OF[id] ?? '');
  if (opp?.status === 'offered') {
    const other = OFFER_ORDER.find(key => key !== id && OPPORTUNITY_OF[key] === opp.id
      && key !== 'decline-review' && !blockedReason(state, key));
    if (other && !blockedReason(state, id)) {
      windowRisks.push(`与「${base[other].label}」二选一`, `窗口截止：剩余 ${opp.windowLeft} 个可行动回合`);
    }
  }
  return {
    ...projected,
    risks: [...projected.risks, ...windowRisks],
    blocked: blockedReason(state, id),
  };
}

const OFFER_ORDER: OfferId[] = [
  'apply-review', 'take-referral', 'reapply-review', 'accept-review', 'defer-review', 'decline-review',
  'take-lead', 'join-partner',
  'prepare-skill', 'socialize',
  'project-return', 'project-advance', 'project-work',
  'use-tool', 'buy-tool', 'sign-exclusive', 'keep-job', 'resign',
  'steady-work', 'maintain-health', 'care-relation', 'settle-down',
  'indie-prep', 'go-independent', 'teach-team', 'sell-share', 'license-project',
];

function offerIdFrom(cmd: LifeCommand): OfferId | null {
  if (!cmd.choiceId.startsWith(LIFE_CHOICE_PREFIX)) return null;
  const id = cmd.choiceId.slice(LIFE_CHOICE_PREFIX.length);
  return (OFFER_ORDER as string[]).includes(id) ? id as OfferId : null;
}

/** 机会优先:评审链最先,其次准备与人脉,再项目与资源,最后路线选择。 */
export const urbanLifePriority: NonNullable<GameSessionDeps['lifePriority']> = (state, offers) => {
  void state;
  const rank = new Map<string, number>(OFFER_ORDER.map((id, index) => [id, index] as [string, number]));
  return [...offers].sort((left, right) =>
    (rank.get(left.id) ?? OFFER_ORDER.length) - (rank.get(right.id) ?? OFFER_ORDER.length));
};

/** 三阶段职业机会:条件满足后最迟 3 个可行动回合 offered,暂缓/过期可重申。 */
export function urbanLifeOpportunitySpecs(state: Readonly<WorldState>): LifeOpportunitySpec[] {
  const life = state.life;
  if (!life) return [];
  const me = player(state);
  const promotion = goalOf(life, 'promotion');
  return [
    {
      id: 'opp-review', goalId: 'promotion', stage: 'review', windowTurns: 2, repeatable: true,
      when: (s) => qualifiedForReview(s) && promotion?.status !== 'achieved',
      reentry: (s) => {
        const current = goalOf(s.life!, 'promotion');
        return current?.status === 'available' || current?.status === 'expired'
          || (current?.status === 'cooldown' && current.due !== undefined && s.turn >= current.due)
          || current?.status === 'pursuing';
      },
      onMissed: (s) => {
        // 已申请的评审被错失,本次申请失效,目标回到可重新申请。
        const current = goalOf(s.life!, 'promotion');
        if (current?.status === 'pursuing') {
          current.status = 'available';
          delete current.due;
          delete current.reason;
        }
      },
    },
    {
      id: 'opp-lead', goalId: 'promotion', stage: 'lead', windowTurns: 2, repeatable: true,
      when: (s) => s.flags.includes('promoted') && me.stats.comprehension >= URBAN_LEAD_SKILL && !s.flags.includes('lead'),
    },
    {
      id: 'opp-independent', goalId: 'project', stage: 'independent', windowTurns: 2, repeatable: true,
      when: (s) => (s.life?.commitments.includes('indie-ready') ?? false) && (s.life?.cash ?? 0) >= 800
        && s.characters[s.playerId].stats.comprehension >= 55 && s.characters[s.playerId].stats.spirit >= 45
        && !(s.life?.commitments.includes('independent') ?? false),
    },
    {
      id: 'opp-partner', goalId: 'promotion', stage: 'partner', windowTurns: 2, repeatable: true,
      when: (s) => s.flags.includes('lead') && me.stats.spirit >= URBAN_PARTNER_NETWORK
        && me.stats.comprehension >= URBAN_PARTNER_SKILL && !s.flags.includes('partner'),
    },
  ];
}

export const urbanLifeRules: LifeRules = {
  decodeLife,
  afterTurn(next) {
    sweepGoals(next);
    if (next.life?.contract === 2 && !['life-resign', 'life-rest'].includes(next.timeline.at(-1)?.eventId ?? '')) {
      next.flags = next.flags.filter(flag => !departureFlags.includes(flag));
    }
    advanceUrbanV2Events(next);
    if (next.life?.contract === 2 && next.status === 'playing'
      && next.timeline.at(-1)?.eventId === REST_EVENT_ID) {
      const me = next.characters[next.playerId];
      if (me.stats.health > 0 && me.stats.health < URBAN_REST_WORK_BUFFER) {
        // 时间线差值在结算时已按恢复下限算好,这里把返岗缓冲一并计入,保证显示与实收一致。
        const raised = URBAN_REST_WORK_BUFFER - me.stats.health;
        me.stats.health = URBAN_REST_WORK_BUFFER;
        const delta = next.timeline.at(-1)?.deltas.find((item) => item.key === 'health');
        if (delta) delta.delta += raised;
        else next.timeline.at(-1)?.deltas.push({ key: 'health', label: '精力', delta: raised });
      }
    }
  },

  offers(state) {
    if (!state.life) return [];
    // v1 旧档保持原选项集(无拒绝与三路线行动),职业命令行为原样。
    const V2_ONLY: OfferId[] = ['teach-team', 'sell-share', 'license-project', 'take-referral', 'decline-review', 'steady-work', 'maintain-health', 'care-relation',
      'settle-down', 'indie-prep', 'go-independent'];
    const base = OFFER_ORDER
      .filter((id) => state.life!.contract === 2 || !V2_ONLY.includes(id))
      .map((id) => offerOf(state, id));
    return state.life.catalog === 'urban-v2' ? [...base, ...urbanV2EventOffers(state)] : base;
  },

  check(state, cmd) {
    const id = offerIdFrom(cmd);
    if (!id) return urbanV2EventCheck(state, cmd) ?? { ok: false, reason: '未知的人生选择。' };
    const V2_ONLY: OfferId[] = ['teach-team', 'sell-share', 'license-project', 'take-referral', 'decline-review', 'steady-work', 'maintain-health', 'care-relation',
      'settle-down', 'indie-prep', 'go-independent'];
    if (state.life?.contract !== 2 && V2_ONLY.includes(id)) return { ok: false, reason: 'unknown-offer' };
    const blocked = blockedReason(state, id);
    return blocked ? { ok: false, reason: blocked } : { ok: true };
  },

  resolve(state, cmd): LifeResult {
    const id = offerIdFrom(cmd);
    if (!id) return urbanV2EventResolve(state, cmd) ?? { ok: false, reason: '未知的人生选择。' };
    const V2_RESOLVE: OfferId[] = ['teach-team', 'sell-share', 'license-project', 'take-referral', 'decline-review', 'steady-work', 'maintain-health', 'care-relation',
      'settle-down', 'indie-prep', 'go-independent'];
    if (state.life?.contract !== 2 && V2_RESOLVE.includes(id)) return { ok: false, reason: 'unknown-offer' };
    const blocked = blockedReason(state, id);
    if (blocked) return { ok: false, reason: blocked };
    const next: WorldState = structuredClone(state);
    const life = next.life;
    if (!life) return { ok: false, reason: '本局未启用人生规则。' };
    sweepGoals(next);
    const turn = next.turn;
    const me = next.characters[next.playerId];
    // 可重复的活动只记首次经历，交易本身仍按每回合的条件结算。
    const history = life.history.some(entry => entry.eventId === 'life-entry' && entry.choiceId === id)
      ? [] : [{ eventId: 'life-entry', choiceId: id }];
    let tx: ReturnType<typeof applyLifeTransaction> | null = null;
    let competitionResult: UrbanCompetitionResult | undefined;
    switch (id) {
      case 'prepare-skill':
        me.stats.health -= URBAN_PREP_HEALTH_COST;
        me.stats.comprehension = clampGrowthStat(next, me, 'comprehension', me.stats.comprehension + 4);
        setFlag(next, 'proven-skill');
        break;
      case 'socialize':
        me.stats.health -= URBAN_SOCIAL_HEALTH_COST;
        me.stats.spirit = clampGrowthStat(next, me, 'spirit', me.stats.spirit + 4);
        break;
      case 'apply-review':
      case 'reapply-review':
        settleOpportunity(next, 'opp-review', 'accepted');
        tx = applyLifeTransaction(life, turn, {
          goals: [{
            id: 'promotion', status: 'pursuing', since: turn,
            due: turn + 1, reason: 'review-pending',
          }],
          history,
        });
        break;
      case 'defer-review':
        settleOpportunity(next, 'opp-review', 'deferred');
        tx = applyLifeTransaction(life, turn, {
          goals: [{
            id: 'promotion', status: 'cooldown', since: turn,
            due: turn + URBAN_REVIEW_COOLDOWN,
          }],
          history,
        });
        break;
      case 'decline-review':
        settleOpportunity(next, 'opp-review', 'declined');
        tx = applyLifeTransaction(life, turn, {
          history,
        });
        break;
      case 'teach-team':
      case 'sell-share':
      case 'license-project':
        settleOpportunity(next, OPPORTUNITY_OF[id]!, 'declined');
        tx = applyLifeTransaction(life, turn, { cash: alternatives[id].cash, history });
        break;
      case 'take-referral':
        settleOpportunity(next, 'opp-review', 'declined');
        me.realmIndex = Math.max(me.realmIndex, 1);
        setFlag(next, 'promoted');
        tx = applyLifeTransaction(life, turn, {
          goals: [{ id: 'promotion', status: 'achieved', since: turn }],
          commitments: { add: ['referral-accepted'] },
          history,
        });
        break;
      case 'accept-review': {
        const legacy = life.contract !== 2;
        const competition = legacy ? undefined : resolveCompetition(state, 'opp-review', 'review');
        const passed = competition ? competition.competition.outcome === 'player'
          : me.stats.comprehension >= URBAN_REVIEW_PASS_SKILL;
        if (competition) competitionResult = competition;
        me.stats.health -= 4;
        settleOpportunity(next, 'opp-review', passed ? 'resolved' : 'deferred');
        if (passed) {
          me.realmIndex = Math.max(me.realmIndex, 1);
          setFlag(next, 'promoted');
          tx = applyLifeTransaction(life, turn, {
            goals: [{ id: 'promotion', status: 'achieved', since: turn }],
            history,
          });
        } else {
          tx = applyLifeTransaction(life, turn, {
            goals: [{
              id: 'promotion', status: 'cooldown', since: turn,
              due: turn + URBAN_REVIEW_COOLDOWN,
            }],
            history,
          });
        }
        break;
      }
      case 'take-lead': {
        const legacy = life.contract !== 2;
        const competition = legacy ? undefined : resolveCompetition(state, 'opp-lead', 'lead');
        const passed = competition ? competition.competition.outcome === 'player' : true;
        if (competition) competitionResult = competition;
        me.stats.health -= 4;
        settleOpportunity(next, 'opp-lead', passed ? 'resolved' : 'deferred');
        if (passed) {
          me.realmIndex = Math.max(me.realmIndex, 2);
          setFlag(next, 'lead');
        }
        tx = applyLifeTransaction(life, turn, { history });
        break;
      }
      case 'join-partner': {
        const legacy = life.contract !== 2;
        const competition = legacy ? undefined : resolveCompetition(state, 'opp-partner', 'partner');
        const passed = competition ? competition.competition.outcome === 'player' : true;
        if (competition) competitionResult = competition;
        me.stats.health -= 6;
        settleOpportunity(next, 'opp-partner', passed ? 'resolved' : 'deferred');
        if (passed) {
          me.realmIndex = Math.max(me.realmIndex, 3);
          setFlag(next, 'partner');
          tx = applyLifeTransaction(life, turn, {
            ...(life.contract === 2
              ? { outcomes: [{ id: 'out-career', routeId: 'career', result: 'achieved', factIds: [] }] } : {}),
            history,
          });
        } else {
          tx = applyLifeTransaction(life, turn, { history });
        }
        break;
      }
      case 'project-advance':
        tx = applyLifeTransaction(life, turn, {
          cash: 800, debt: 800,
          commitments: { add: ['project-sponsor'] },
          history,
        });
        break;
      case 'project-work':
        me.stats.health -= URBAN_PROJECT_WORK_HEALTH;
        tx = applyLifeTransaction(life, turn, {
          cash: projectIncome(state),
          history,
        });
        break;
      case 'project-return': {
        const amount = Math.min(URBAN_RETURN_CAP, life.debt);
        const cleared = life.debt - amount <= 0;
        const hadProjectSponsor = life.commitments.includes('project-sponsor');
        const completesProject = cleared && (life.contract !== 2 || hadProjectSponsor);
        tx = applyLifeTransaction(life, turn, {
          cash: -amount, debt: -amount,
          ...(cleared && hadProjectSponsor ? { commitments: { remove: ['project-sponsor'] } } : {}),
          ...(completesProject ? { goals: [{ id: 'project', status: 'achieved', since: turn }] } : {}),
          history,
        });
        break;
      }
      case 'buy-tool':
        tx = applyLifeTransaction(life, turn, {
          cash: -URBAN_TOOL_PRICE, items: { workstation: 1 },
        });
        break;
      case 'use-tool':
        tx = applyLifeTransaction(life, turn, {
          items: { workstation: -1 },
          commitments: { add: ['tool-ready'] },
          history,
        });
        break;
      case 'sign-exclusive':
        tx = applyLifeTransaction(life, turn, {
          cash: URBAN_EXCLUSIVE_SIGNING,
          ...(life.contract === 2 ? { debt: URBAN_EXCLUSIVE_SIGNING } : {}),
          commitments: { add: ['exclusive-signed'] },
          history,
        });
        break;
      case 'keep-job':
        tx = applyLifeTransaction(life, turn, {
          commitments: { add: ['stay-kept'] },
          history,
        });
        break;
      case 'steady-work': {
        me.stats.health -= 2;
        const duties = life.commitments.filter((item) => item.startsWith('duty-')).length;
        tx = applyLifeTransaction(life, turn, {
          cash: dutyIncome(state),
          commitments: duties < 3 ? { add: [`duty-${duties + 1}`] } : {},
          history,
        });
        break;
      }
      case 'maintain-health':
        me.stats.health = Math.min(100, me.stats.health + maintainHealthRecovery(state));
        tx = applyLifeTransaction(life, turn, { cash: -50, history });
        break;
      case 'care-relation': {
        me.stats.health -= 2;
        const mentor = next.characters['npc-mentor'];
        if (mentor) mentor.affinity = Math.min(100, (mentor.affinity ?? 0) + 3);
        const friend = next.characters['npc-friend'];
        if (friend) friend.affinity = Math.min(100, (friend.affinity ?? 0) + 5);
        tx = applyLifeTransaction(life, turn, { history });
        break;
      }
      case 'settle-down':
        tx = applyLifeTransaction(life, turn, {
          cash: -100,
          commitments: { add: ['settled'] },
          outcomes: [{ id: 'out-stable', routeId: 'stable', result: 'achieved', factIds: [] }],
          history,
        });
        if (tx) {
          next.ending = '【安稳人生】你在城里扎下根,有积蓄、有健康,也有还说得过去的人情往来。';
        }
        break;
      case 'indie-prep': {
        const steps = life.commitments.filter((item) => item.startsWith('indie-step')).length;
        const nextStep = `indie-step-${steps + 1}`;
        tx = applyLifeTransaction(life, turn, {
          cash: -200,
          commitments: { add: [nextStep, ...(steps + 1 >= 3 ? ['indie-ready' as const] : [])] },
          history,
        });
        const mentor = next.characters['npc-mentor'];
        if (next.life?.contract === 2 && mentor && (mentor.affinity ?? 0) >= 60) {
          mentor.affinity = Math.min(100, (mentor.affinity ?? 0) + 3);
        }
        break;
      }
      case 'go-independent':
        settleOpportunity(next, 'opp-independent', 'resolved');
        setFlag(next, 'independent');
        tx = applyLifeTransaction(life, turn, {
          cash: -800,
          commitments: { add: ['independent'] },
          goals: [
            ...(goalOf(life, 'promotion')?.status === 'achieved' ? [] : [{ id: 'promotion', status: 'expired' as const, reason: 'independent' }]),
            ...(goalOf(life, 'project')?.status === 'achieved' ? [] : [{ id: 'project', status: 'expired' as const, reason: 'independent' }]),
          ],
          outcomes: [{ id: 'out-independent', routeId: 'independent', result: 'achieved', factIds: [] }],
          history,
        });
        if (tx) {
          next.ending = '【独立之路】自己的项目站稳了脚跟,你靠手艺和口碑吃饭,不再属于任何一家公司。';
        }
        break;
      case 'resign': {
        const step = resignationStep(state);
        if (step !== 'direct' && step !== 'confirm') {
          setFlag(next, { notice: 'resignation-notice', review: 'contract-reviewed', handover: 'handover-complete' }[step]);
          tx = applyLifeTransaction(life, turn, {});
          break;
        }
        next.flags = next.flags.filter(flag => !departureFlags.includes(flag));
        setFlag(next, 'laid-off');
        tx = applyLifeTransaction(life, turn, {
          goals: life.goals.filter(goal => goal.status !== 'achieved')
            .map(goal => ({ id: goal.id, status: 'expired', reason: 'resigned' })),
          history,
        });
        break;
      }
    }
    if (id !== 'prepare-skill' && id !== 'socialize') {
      if (!tx) return { ok: false, reason: '资源结算被拒绝' };
      next.life = tx;
    }
    if (competitionResult) {
      if (!appendCompetitionResult(next, competitionResult)) return { ok: false, reason: '竞争记录已满' };
      const outcome = next.life?.outcomes?.find(item => item.id === 'out-career');
      if (outcome && id === 'join-partner') {
        outcome.competitionId = competitionResult.competition.id;
        outcome.causeIds = [...competitionResult.competition.causeIds];
      }
    }
    if (id === 'care-relation' && next.characters['npc-friend']) {
      appendPublicCause(next, 'choice', 'friend-contact', [{
        path: 'friend.affinity', before: state.characters['npc-friend'].affinity ?? 0,
        after: next.characters['npc-friend'].affinity ?? 0,
      }], id);
    }
    const windowId = OPPORTUNITY_OF[id];
    const prior = state.life?.opportunities?.find(item => item.id === windowId);
    if (prior?.status === 'offered' && id !== 'take-referral') {
      const status = next.life?.opportunities?.find(item => item.id === windowId)?.status;
      if (status && status !== prior.status) appendPublicCause(next, 'opportunity', id, [
        { path: `opportunities.${windowId}.status`, before: prior.status, after: status },
      ], id);
    }
    if (id === 'take-referral' && next.life) {
      appendPublicCause(next, 'opportunity', 'referral-accepted', [
        { path: 'opportunities.opp-review.status', before: 'offered', after: 'declined' },
      ], id);
    }
    return { ok: true, state: next };
  },

  summary(state) {
    const life = state.life;
    if (!life) return [];
    const me = player(state);
    const rank = state.worldSnapshot?.module?.realms[me.realmIndex] ?? `阶段 ${me.realmIndex}`;
    const goalLabel: Record<string, string> = {
      available: '可申请', pursuing: '推进中', cooldown: '暂缓', expired: '已结束',
      locked: '已锁定', achieved: '已达成',
    };
    const lines = [
      `职级:${rank}`,
      ...life.goals.map((goal) => `目标:${goal.id === 'promotion' ? '晋升' : '项目'}:${goalLabel[goal.status] ?? goal.status}`),
      `现金:${life.cash}`,
      `债务:${life.debt}`,
      `精力:${me.stats.health}`,
      `工作态:${{ normal: '正常', overwork: '过劳', resting: '休整', suspended: '停职' }[life.work]}`,
    ];
    const ACTION_LABEL: Record<string, string> = {
      'apply-review': '申请评审', 'reapply-review': '重申评审', 'accept-review': '接受评审',
      'defer-review': '暂缓评审', 'take-lead': '接下带队', 'join-partner': '签下合伙',
      'project-return': '项目回款', 'project-advance': '预支经费', 'project-work': '接项目活',
      'prepare-skill': '埋头做项目', 'socialize': '经营人脉', 'use-tool': '使用工具',
      'buy-tool': '购买工具', 'sign-exclusive': '独家签约', 'keep-job': '选择留任', resign: '主动离职', 'decline-review': '放弃评审',
      'steady-work': '稳健履职', 'maintain-health': '规律作息', 'care-relation': '维护关系',
      'settle-down': '安顿下来', 'indie-prep': '独立项目准备', 'go-independent': '走独立',
      'take-referral': '接受内部推荐',
      'teach-team': '转任培训讲师', 'sell-share': '兑现团队分红', 'license-project': '授权项目给公司',
    };
    if (life.history.length > 0) {
      lines.push(`里程碑:${life.history.map((entry) => ACTION_LABEL[entry.choiceId] ?? '经历').join('、')}`);
    }
    if (Object.keys(life.items).length > 0) {
      lines.push(`物品:${Object.entries(life.items).map(([id, count]) => `${id === 'workstation' ? '专业工具' : '其他物品'}×${count}`).join('、')}`);
    }
    const commitments: Record<string, string> = {
      'project-sponsor': '已预支项目经费', 'tool-ready': '专业工具已备好',
      'stay-kept': '已选择留任', 'exclusive-signed': '已签独家协议',
      'referral-accepted': '已接受内部推荐',
      'duty-1': '履职证明 1/3', 'duty-2': '履职证明 2/3', 'duty-3': '履职证明 3/3',
      'indie-step-1': '独立准备 1/3', 'indie-step-2': '独立准备 2/3', 'indie-step-3': '独立准备 3/3',
      'indie-ready': '独立准备就绪', settled: '已安顿', independent: '独立经营中',
    };
    const visibleCommitments = life.commitments.filter((id) => !id.startsWith('evp-'));
    if (visibleCommitments.length > 0) {
      lines.push(`承诺:${visibleCommitments.map((id) => commitments[id] ?? '其他承诺').join('、')}`);
    }
    const relations = Object.values(state.characters)
      .filter((character) => character.id !== state.playerId && character.affinity !== undefined);
    if (relations.length > 0) {
      lines.push(`关系:${relations.map((character) => `${character.name}(${character.affinity})`).join('、')}`);
    }
    if (life.debt > 0) lines.push(`影响:债务 ${life.debt} 未清,回款前影响项目目标`);
    const RESULT_LABEL: Record<string, string> = { achieved: '已达成', partial: '部分达成', failed: '未达成', abandoned: '已放弃' };
    for (const line of projectNpcVisibility(state)) {
      if (line.npcId === 'npc-peer') continue;
      lines.push(`${line.visibility === 'rumor' ? '传闻' : '近况'}:${line.text}`);
    }
    for (const line of projectCompetitionVisibility(state)) {
      lines.push(`${line.visibility === 'rumor' ? '传闻' : '近况'}:${line.text}`);
    }
    const STAGE_LABEL: Record<string, string> = { review: '评审', lead: '带队', partner: '合伙' };
    const OUTCOME_LABEL: Record<string, string> = {
      player: '你胜出', 'other-actor': '对手胜出', failed: '未能完成', abandoned: '已放弃',
    };
    const REASON_LABEL: Record<string, string> = {
      'review-skill-below-60': '专业准备不足',
      'peer-progress-higher': '林岚准备更充分',
      'peer-progress-tied': '双方势均力敌',
      'referral-accepted': '接受内部推荐',
    };
    for (const competition of life.competitions ?? []) {
      const stage = STAGE_LABEL[competition.opportunityId.replace('opp-', '')] ?? '职业';
      const outcome = competition.outcome ? OUTCOME_LABEL[competition.outcome] ?? competition.outcome : '进行中';
      const reason = competition.reason ? `（${REASON_LABEL[competition.reason] ?? '条件未满足'}）` : '';
      lines.push(`竞争:${stage}:${outcome}${reason}`);
    }
    for (const feedback of getUrbanEventFeedbackLines(state, 2)) {
      lines.push(`回访反馈:${feedback}`);
    }
    for (const outcome of life.outcomes ?? []) {
      lines.push(`路线:${outcome.routeId === 'career' ? '事业' : outcome.routeId === 'stable' ? '安稳' : '独立'}:${RESULT_LABEL[outcome.result] ?? outcome.result}`);
    }
    return lines;
  },
};
