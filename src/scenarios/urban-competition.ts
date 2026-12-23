import { reserveUrbanCause } from './urban-causes.js';
import type {
  LifeCauseChange, LifeCauseRecord, LifeCompetition, WorldState,
} from '../core/types.js';

/** M2.3-B 职业竞逐:玩家与林岚按结构化事实裁决,不读 summary。 */

export const URBAN_COMPETITION_CRITERIA: readonly string[] = ['skill', 'organization', 'resources'];
export const URBAN_COMPETITION_PEER_ID = 'npc-peer';
export const URBAN_REVIEW_READY_SKILL = 60;
export type UrbanCompetitionStage = 'review' | 'lead' | 'partner';

export interface UrbanCompetitionResult {
  competition: LifeCompetition;
  cause?: LifeCauseRecord;
  playerScore: number;
  peerScore: number;
}

function nextId(prefix: string, existing: ReadonlySet<string>): string {
  if (!existing.has(prefix)) return prefix;
  let suffix = 2;
  while (existing.has(`${prefix}-${suffix}`)) suffix += 1;
  return `${prefix}-${suffix}`;
}

// 半年为一个订单周期。沿用存档种子与回合，查询报价不触碰抽签状态。
export function urbanMarket(state: Readonly<WorldState>): '收缩' | '平稳' | '旺季' {
  return (['收缩', '平稳', '旺季'] as const)[(state.seed + Math.floor(state.turn / 6)) % 3];
}

/** 竞争评分:专业(skill)/组织评价(职级、实绩、带队)/部门资源(直属领导好感),对照林岚项目进度。 */
export function competitionScores(state: Readonly<WorldState>): {
  skill: number; organization: number; resources: number; total: number; peerProgress: number;
} {
  const player = state.characters[state.playerId];
  const life = state.life;
  const mentor = state.characters['npc-mentor'];
  const skill = player.stats.comprehension;
  const organization = player.realmIndex * 20
    + (state.flags.includes('proven-skill') ? 10 : 0)
    + (state.flags.includes('promoted') ? 20 : 0)
    + (state.flags.includes('lead') ? 20 : 0)
    + (state.flags.includes('partner') ? 20 : 0);
  const network = Math.min(10, Math.max(0, Math.floor((player.stats.spirit - 35) / 2)));
  const resources = network + Math.min(30, Math.max(0, Math.floor((mentor?.affinity ?? 0) / 2)))
    + (life?.commitments.includes('project-sponsor') ? 5 : 0);
  const peerProgress = Math.min(100, Math.max(0,
    life?.npcPlans?.find((plan) => plan.npcId === URBAN_COMPETITION_PEER_ID)?.progress ?? 0));
  return { skill, organization, resources, total: skill + organization + resources, peerProgress };
}

/** 纯计算一次竞逐,由调用方追加 competition/cause 并走引擎统一结算。 */
export function resolveCompetition(
  state: Readonly<WorldState>,
  opportunityId: string,
  stage: UrbanCompetitionStage,
): UrbanCompetitionResult {
  const scores = competitionScores(state);
  // 后续职位的对手同样有职级积累。林岚已获晋升后,下一轮岗位竞争更强。
  const peer = state.life?.npcPlans?.find(plan => plan.npcId === URBAN_COMPETITION_PEER_ID);
  // 订单收缩时，已交付首阶段成果的同事在评审中有现成的客户资源。
  // 玩家可用人脉、主管支持或预支项目抵消，竞争仍取决于实际准备。
  const tight = stage === 'review' && urbanMarket(state) === '收缩'
    && scores.peerProgress >= 25 && !peer?.outcome;
  const clientBase = tight ? 95 + Math.floor(scores.peerProgress / 5) : 0;
  const peerScore = Math.max(clientBase, scores.peerProgress) + (stage === 'partner' ? 80 : stage === 'lead' ? 40 : 0)
    + (peer?.outcome === 'achieved' ? 1 : 0);
  let outcome: LifeCompetition['outcome'] = 'other-actor';
  let reason: string | undefined;
  if (stage === 'review' && scores.skill < URBAN_REVIEW_READY_SKILL) {
    reason = 'review-skill-below-60';
  } else if (scores.total > peerScore) {
    outcome = 'player';
  } else {
    reason = scores.total === peerScore ? 'peer-progress-tied' : 'peer-progress-higher';
  }
  const life = state.life;
  const usedCompetitionIds = new Set((life?.competitions ?? []).map((item) => item.id));
  const competitionId = nextId(`comp-${opportunityId}-${state.turn}`, usedCompetitionIds);
  const usedCauseIds = new Set((life?.causes ?? []).map((item) => item.id));
  let cause: LifeCauseRecord | undefined;
  if (life?.contract === 2) {
    const change: LifeCauseChange[] = [
      { path: `competition.${opportunityId}.stage`, before: 'pending', after: stage },
      { path: `competition.${opportunityId}.outcome`, before: 'pending', after: outcome },
    ];
    cause = {
      id: nextId(`cause-${state.turn}-comp`, usedCauseIds),
      turn: state.turn,
      actorId: state.playerId,
      kind: 'outcome',
      choiceId: { review: 'accept-review', lead: 'take-lead', partner: 'join-partner' }[stage],
      change,
      ...(reason ? { result: reason } : {}),
      causeIds: [],
      visibility: 'public',
    };
  }
  const competition: LifeCompetition = {
    id: competitionId,
    opportunityId,
    actorIds: [state.playerId, URBAN_COMPETITION_PEER_ID],
    criteria: [...URBAN_COMPETITION_CRITERIA],
    outcome,
    ...(reason ? { reason } : {}),
    causeIds: cause ? [cause.id] : [],
  };
  return { competition, ...(cause ? { cause } : {}), playerScore: scores.total, peerScore };
}

/** 把竞逐结果追加到 contract=2 状态;容量满时不写半条记录。 */
export function appendCompetitionResult(state: WorldState, result: UrbanCompetitionResult): boolean {
  const life = state.life;
  if (!life || life.contract !== 2) return false;
  if (!Array.isArray(life.competitions)) return false;
  if (life.competitions.length >= 16) {
    const protectedIds = new Set(life.outcomes?.map(item => item.competitionId));
    const index = life.competitions.findIndex(item => item.outcome !== undefined && !protectedIds.has(item.id));
    if (index < 0) return false;
    life.competitions.splice(index, 1);
  }
  if (result.cause) {
    if (!reserveUrbanCause(life)) return false;
  }
  life.competitions.push(result.competition);
  if (result.cause && result.competition.causeIds.length) life.causes!.push(result.cause);
  return true;
}

/** 追加公开因果记录(推荐/互斥关闭等);不改变结算结果。 */
export function appendPublicCause(
  state: WorldState,
  kind: LifeCauseRecord['kind'],
  result: string,
  change: LifeCauseChange[],
  choiceId?: string,
): LifeCauseRecord | null {
  const life = state.life;
  if (!life || life.contract !== 2 || !Array.isArray(life.causes) || !reserveUrbanCause(life)) return null;
  const used = new Set(life.causes.map((item) => item.id));
  const cause: LifeCauseRecord = {
    id: nextId(`cause-${state.turn}-${kind}`, used),
    turn: state.turn,
    ...(choiceId ? { choiceId } : {}),
    actorId: state.playerId,
    kind,
    change,
    result,
    causeIds: [],
    visibility: 'public',
  };
  life.causes.push(cause);
  return cause;
}

/** UI/摘要只投影林岚的传闻级状态,不暴露权威 progress 数值。 */
export function projectCompetitionVisibility(state: Readonly<WorldState>): {
  npcId: string; text: string; visibility: 'rumor';
}[] {
  const peer = state.life?.npcPlans?.find((plan) => plan.npcId === URBAN_COMPETITION_PEER_ID);
  if (!peer || peer.progress <= 0) return [];
  if (peer.outcome) {
    const text = peer.outcome === 'achieved' ? '听说林岚已经晋升' :
      peer.outcome === 'settled' ? '听说林岚转向了其他岗位' : '听说林岚离开了原来的团队';
    return [{ npcId: URBAN_COMPETITION_PEER_ID, text, visibility: 'rumor' }];
  }
  const text = peer.progress >= 100
    ? '听说林岚的项目已经收尾，正在等一个机会'
    : peer.progress >= 50
      ? '听说林岚的项目最近推进得很快'
      : '听说林岚最近在忙自己的项目';
  return [{ npcId: URBAN_COMPETITION_PEER_ID, text, visibility: 'rumor' }];
}
