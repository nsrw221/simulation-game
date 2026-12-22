import { applyLifeTransaction, LIFE_CHOICE_PREFIX } from '../core/life-runtime.js';
import type { GameSessionDeps } from '../core/session.js';
import type {
  LifeCommand, LifeGoal, LifeOffer, LifeResult, LifeRules, LifeState, WorldState,
} from '../core/types.js';

/**
 * urban-v1 真实目录:晋升(申请/暂缓/重申/离职)、项目预支与回款、
 * 独家签约与留任互斥、购买并使用工具。只读 offers/check 带 blocked 原因,
 * resolve 在副本上一次原子结算,不推进回合。不含任何引擎或运行时职责。
 */

export const URBAN_REVIEW_ADVANCE = 500;
export const URBAN_TOOL_PRICE = 200;

type OfferId =
  | 'apply-review' | 'reapply-review' | 'project-advance' | 'project-return'
  | 'buy-tool' | 'use-tool' | 'sign-exclusive' | 'keep-job' | 'resign';

function player(state: Readonly<WorldState>) {
  return state.characters[state.playerId];
}

function goalOf(life: LifeState, id: string): LifeGoal | undefined {
  return life.goals.find((goal) => goal.id === id);
}

function qualifiedForReview(state: Readonly<WorldState>): boolean {
  const life = state.life;
  if (!life) return false;
  const prepared = state.flags.includes('proven-skill')
    || life.commitments.includes('tool-ready');
  return player(state).stats.comprehension >= 50 && prepared;
}

/** 资格失去时 pursuing 必须落回 expired;只在结算侧执行,offers/check 保持只读。 */
function sweepGoals(state: WorldState): void {
  const life = state.life;
  if (!life) return;
  const promotion = goalOf(life, 'promotion');
  if (promotion?.status === 'pursuing' && !qualifiedForReview(state)) {
    promotion.status = 'expired';
    promotion.reason = 'lost-qualification';
    delete promotion.due;
  }
}

function blockedReason(state: Readonly<WorldState>, id: OfferId): string | undefined {
  const life = state.life;
  if (!life) return 'no-life';
  const promotion = goalOf(life, 'promotion');
  switch (id) {
    case 'apply-review': {
      if (promotion?.status === 'expired' && promotion.reason === 'resigned') return 'resigned';
      if (promotion && promotion.status !== 'available') return 'not-available';
      if (!qualifiedForReview(state)) {
        return player(state).stats.comprehension >= 50 ? 'need-proven-skill' : 'need-skill-50';
      }
      return undefined;
    }
    case 'reapply-review': {
      if (!promotion || (promotion.status !== 'cooldown' && promotion.status !== 'expired')) {
        return 'not-available';
      }
      if (promotion.status === 'cooldown' && promotion.due !== undefined && state.turn < promotion.due) {
        return 'cooldown-not-due';
      }
      if (!qualifiedForReview(state)) return 'need-proven-skill';
      return undefined;
    }
    case 'project-advance':
      return life.commitments.includes('project-sponsor') ? 'already-advanced' : undefined;
    case 'project-return':
      if (life.debt <= 0) return 'no-debt';
      return life.cash < Math.min(URBAN_REVIEW_ADVANCE, life.debt) ? 'insufficient-balance' : undefined;
    case 'buy-tool':
      return life.cash < URBAN_TOOL_PRICE ? 'insufficient-balance' : undefined;
    case 'use-tool':
      return (life.items.workstation ?? 0) < 1 ? 'no-tool' : undefined;
    case 'sign-exclusive':
      if (life.commitments.includes('stay-kept')) return 'mutex-stay';
      return life.commitments.includes('exclusive-signed') ? 'already-signed' : undefined;
    case 'keep-job':
      if (life.commitments.includes('exclusive-signed')) return 'mutex-exclusive';
      return life.commitments.includes('stay-kept') ? 'already-kept' : undefined;
    case 'resign':
      return promotion?.reason === 'resigned' ? 'resigned' : undefined;
    default:
      return 'unknown-offer';
  }
}

function offerOf(state: Readonly<WorldState>, id: OfferId): LifeOffer {
  const base: Record<OfferId, Omit<LifeOffer, 'blocked'>> = {
    'apply-review': {
      id, label: '申请晋升评审', needs: ['proven-skill 或备好工具', '专业能力 50'],
      costs: ['投入一回合准备'], risks: ['评审未过会转入暂缓'],
      goals: ['promotion'],
    },
    'reapply-review': {
      id, label: '重申晋升评审', needs: ['补齐申请条件'],
      costs: ['投入一回合准备'], risks: ['再次未过回到暂缓'], goals: ['promotion'],
    },
    'project-advance': {
      id, label: '预支项目经费', needs: ['项目合作方'],
      costs: ['背负债务 800'], risks: ['回款前债务压身'], goals: ['project'],
    },
    'project-return': {
      id, label: '项目回款', needs: ['项目债务'],
      costs: [`现金 ${URBAN_REVIEW_ADVANCE}`], risks: [], goals: ['project'],
    },
    'buy-tool': {
      id, label: '购买专业工具', needs: [],
      costs: [`现金 ${URBAN_TOOL_PRICE}`], risks: [], goals: [],
    },
    'use-tool': {
      id, label: '使用专业工具', needs: ['库存工具'],
      costs: ['消耗一件工具'], risks: [], goals: ['promotion'],
    },
    'sign-exclusive': {
      id, label: '独家签约', needs: [],
      costs: ['绑定独家合作'], risks: ['与留任路线互斥'], goals: [],
    },
    'keep-job': {
      id, label: '选择留任', needs: [],
      costs: [], risks: ['与独家签约互斥'], goals: [],
    },
    resign: {
      id, label: '主动离职', needs: [],
      costs: ['放弃当前晋升与项目'], risks: ['职场路线就此转向'], goals: ['promotion', 'project'],
    },
  };
  return { ...base[id], blocked: blockedReason(state, id) };
}

const OFFER_ORDER: OfferId[] = [
  'apply-review', 'reapply-review', 'project-return', 'project-advance',
  'use-tool', 'buy-tool', 'sign-exclusive', 'keep-job', 'resign',
];

function offerIdFrom(cmd: LifeCommand): OfferId | null {
  if (!cmd.choiceId.startsWith(LIFE_CHOICE_PREFIX)) return null;
  const id = cmd.choiceId.slice(LIFE_CHOICE_PREFIX.length);
  return (OFFER_ORDER as string[]).includes(id) ? id as OfferId : null;
}

/** 机会优先:合格/到期的晋升重申与申请最先,其次回款与项目,再资源与路线。 */
export const urbanLifePriority: NonNullable<GameSessionDeps['lifePriority']> = (state, offers) => {
  void state;
  const rank = new Map<string, number>(OFFER_ORDER.map((id, index) => [id, index] as [string, number]));
  return [...offers].sort((left, right) =>
    (rank.get(left.id) ?? OFFER_ORDER.length) - (rank.get(right.id) ?? OFFER_ORDER.length));
};

export const urbanLifeRules: LifeRules = {
  decodeLife: () => null,

  offers(state) {
    if (!state.life) return [];
    return OFFER_ORDER.map((id) => offerOf(state, id));
  },

  check(state, cmd) {
    const id = offerIdFrom(cmd);
    if (!id) return { ok: false, reason: '未知的人生选择。' };
    const blocked = blockedReason(state, id);
    return blocked ? { ok: false, reason: blocked } : { ok: true };
  },

  resolve(state, cmd): LifeResult {
    const id = offerIdFrom(cmd);
    if (!id) return { ok: false, reason: '未知的人生选择。' };
    const blocked = blockedReason(state, id);
    if (blocked) return { ok: false, reason: blocked };
    const next: WorldState = structuredClone(state);
    const life = next.life;
    if (!life) return { ok: false, reason: '本局未启用人生规则。' };
    sweepGoals(next);
    const turn = next.turn;
    const settled = (tx: Parameters<typeof applyLifeTransaction>[2]) => {
      const result = applyLifeTransaction(life, turn, tx);
      return result ? { ok: true as const, life: result } : { ok: false as const, reason: '资源结算被拒绝' };
    };
    let tx;
    switch (id) {
      case 'apply-review':
      case 'reapply-review':
        tx = settled({
          goals: [{ id: 'promotion', status: 'pursuing', since: turn, due: turn + 2 }],
          history: [{ eventId: 'life-entry', choiceId: id }],
        });
        break;
      case 'project-advance':
        tx = settled({
          cash: 800, debt: 800,
          commitments: { add: ['project-sponsor'] },
          history: [{ eventId: 'life-entry', choiceId: id }],
        });
        break;
      case 'project-return': {
        const amount = Math.min(URBAN_REVIEW_ADVANCE, life.debt);
        tx = settled({ cash: -amount, debt: -amount });
        break;
      }
      case 'buy-tool':
        tx = settled({ cash: -URBAN_TOOL_PRICE, items: { workstation: 1 } });
        break;
      case 'use-tool':
        tx = settled({
          items: { workstation: -1 },
          commitments: { add: ['tool-ready'] },
          history: [{ eventId: 'life-entry', choiceId: id }],
        });
        break;
      case 'sign-exclusive':
        tx = settled({
          cash: 1500,
          commitments: { add: ['exclusive-signed'] },
          history: [{ eventId: 'life-entry', choiceId: id }],
        });
        break;
      case 'keep-job':
        tx = settled({
          commitments: { add: ['stay-kept'] },
          history: [{ eventId: 'life-entry', choiceId: id }],
        });
        break;
      case 'resign':
        tx = settled({
          goals: [
            { id: 'promotion', status: 'expired', reason: 'resigned' },
            { id: 'project', status: 'expired', reason: 'resigned' },
          ],
          history: [{ eventId: 'life-entry', choiceId: id }],
        });
        break;
    }
    if (!tx.ok) return { ok: false, reason: tx.reason };
    next.life = tx.life;
    return { ok: true, state: next };
  },

  summary(state) {
    const life = state.life;
    if (!life) return [];
    const realm = state.worldSnapshot?.module?.realms[player(state).realmIndex]
      ?? player(state).realmIndex.toString();
    const lines = [
      `职级:${realm}`,
      ...life.goals.map((goal) => `goal:${goal.id}:${goal.status}${goal.reason ? `(${goal.reason})` : ''}`),
      `cash:${life.cash}`,
      `debt:${life.debt}`,
      `work:${life.work}`,
    ];
    if (Object.keys(life.items).length > 0) {
      lines.push(`items:${Object.entries(life.items).map(([id, count]) => `${id}x${count}`).join(',')}`);
    }
    if (life.commitments.length > 0) lines.push(`commitments:${life.commitments.join(',')}`);
    if (life.history.length > 0) {
      lines.push(`milestones:${life.history.length}:${life.history.map((entry) => entry.choiceId).join('>')}`);
    }
    return lines;
  },
};
