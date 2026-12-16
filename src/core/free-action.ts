import { nextRandom } from './rng.js';
import { checkConstraint } from './world-rules.js';
import type {
  ActionCategory, ActionCheck, ActionIntent, ActionOutcome, ActionResolution, ChoiceEffect, Scenario,
  SocietyMetrics, Stats, WorldState,
} from './types.js';

export const ACTION_LABELS: Record<ActionCategory, string> = {
  cultivate: '修炼',
  explore: '探索',
  social: '交际',
  fight: '争斗',
  travel: '出行',
  rest: '休憩',
  other: '尝试',
};

export const ACTION_TYPES: ActionCategory[] = ['cultivate', 'explore', 'social', 'fight', 'travel', 'rest', 'other'];

interface ActionRule {
  checkStat: keyof Stats;
  riskBonus: number;
  success: Partial<Stats>;
  partial: Partial<Stats>;
  failure: Partial<Stats>;
  social: Partial<Record<ActionOutcome, Partial<SocietyMetrics>>>;
}

/** 规则表是自由行动后果的唯一来源；模型只负责理解意图，不决定奖惩。 */
const ACTION_RULES: Record<ActionCategory, ActionRule> = {
  cultivate: {
    checkStat: 'comprehension', riskBonus: 0.08,
    success: { spirit: 8, comprehension: 2, mindset: 1 },
    partial: { spirit: 3 },
    failure: { mindset: -2 },
    social: { success: { prosperity: 1 } },
  },
  explore: {
    checkStat: 'comprehension', riskBonus: 0,
    success: { comprehension: 3, spirit: 2, health: -2 },
    partial: { comprehension: 1, health: -2 },
    failure: { health: -5 },
    social: {
      success: { prosperity: 2, stability: 1 },
      partial: { prosperity: 1 },
    },
  },
  social: {
    checkStat: 'mindset', riskBonus: 0.08,
    success: { mindset: 3, comprehension: 1 },
    partial: { mindset: 1 },
    failure: { mindset: -3 },
    social: {
      success: { stability: 2 },
      partial: { stability: 1 },
      failure: { stability: -1 },
    },
  },
  fight: {
    checkStat: 'spirit', riskBonus: -0.14,
    success: { comprehension: 3, health: -4 },
    partial: { health: -6 },
    failure: { health: -10, mindset: -2 },
    social: {
      success: { stability: -2, prosperity: -1 },
      partial: { stability: -1 },
      failure: { stability: -2, prosperity: -1 },
    },
  },
  travel: {
    checkStat: 'spirit', riskBonus: 0,
    success: { comprehension: 2, spirit: -2 },
    partial: { health: -3 },
    failure: { health: -4, spirit: -2 },
    social: { success: { prosperity: 1 } },
  },
  rest: {
    checkStat: 'mindset', riskBonus: 0.12,
    success: { health: 6, mindset: 1 },
    partial: { health: 3 },
    failure: { health: 1 },
    social: {},
  },
  other: {
    checkStat: 'comprehension', riskBonus: -0.05,
    success: { comprehension: 1 },
    partial: {},
    failure: { mindset: -1 },
    social: { success: { prosperity: 1 } },
  },
};

const STAT_LABELS: Record<keyof Stats, string> = {
  health: '气血', spirit: '灵力', comprehension: '悟性', mindset: '心性',
};

/** 本地模式：不依赖网络，用关键词把自然语言行动分类。 */
export function parseLocalAction(text: string): ActionIntent {
  const raw = text.trim();
  let actionType: ActionCategory = 'other';
  if (/修炼|打坐|闭关|吐纳|冥想|炼丹|炼器|参悟|练功|突破/.test(raw)) actionType = 'cultivate';
  else if (/战斗|攻击|挑战|击杀|斩杀|决斗|打架|比武|刺杀|袭击/.test(raw)) actionType = 'fight';
  else if (/探索|搜索|调查|寻找|侦查|偷|潜|探|寻宝|采药|挖|查看|观察/.test(raw)) actionType = 'explore';
  else if (/前往|去往|出发|赶路|启程|离开|回到|来到|走去|动身/.test(raw)) actionType = 'travel';
  else if (/交谈|聊天|拜访|结交|询问|请求|劝说|谈判|帮助|送礼|请客|说服|对话|打听/.test(raw)) actionType = 'social';
  else if (/休息|睡觉|休养|养伤|放松|吃饭|喝茶|等候|等待/.test(raw)) actionType = 'rest';

  const targetMatch = raw.match(/(?:前往|回到|来到|拜访|寻找|跟踪|偷取?|刺杀|挑战|帮助|询问|打听)([\u4e00-\u9fa5A-Za-z0-9·]{1,12})/);
  const target = targetMatch?.[1]?.replace(/[偷取走做]$/, '') || undefined;
  return {
    text: raw,
    actionType,
    ...(target ? { target } : {}),
    approach: raw.slice(0, 200),
  };
}

function valueOfEffect(stats: Partial<Stats> | undefined): Partial<Stats> {
  return stats ? { ...stats } : {};
}

/**
 * 规则裁决：检查世界铁律与属性判定，使用传入的局内 RNG 状态掷骰。
 * 返回新的 RNG 状态，确保自由行动可复现且不能靠改文本刷结果。
 */
export function adjudicateAction(
  state: WorldState,
  scenario: Scenario,
  intent: ActionIntent,
): { resolution: ActionResolution; nextRngState: number } {
  const player = state.characters[state.playerId];
  const rule = ACTION_RULES[intent.actionType] ?? ACTION_RULES.other;
  const statValue = player.stats[rule.checkStat];
  const baseChance = Math.max(0.05, Math.min(0.95, 0.55 + (statValue - 50) * 0.004 + rule.riskBonus));

  const violation = checkConstraint(state, { label: intent.text, outcomeText: intent.approach }, scenario.worldRules);
  if (!violation.ok) {
    const constraint = violation.constraint;
    const penalty = constraint.penalty ?? { stats: { health: -12, mindset: -5 } as Partial<Stats>, addMemory: `触犯${constraint.description}` };
    const check: ActionCheck = {
      stat: rule.checkStat, chance: 0, roll: 1, outcome: 'failure',
      reasons: [`${constraint.description}：${constraint.message}`],
    };
    return {
      resolution: {
        intent, allowed: false, check,
        effect: { ...penalty, addMemory: penalty.addMemory ?? intent.text.slice(0, 60) },
        summary: `触犯铁律：${constraint.message}`,
      },
      nextRngState: state.rngState,
    };
  }

  const { value, nextState } = nextRandom(state.rngState);
  const outcome: ActionOutcome = value < baseChance ? 'success' : value < baseChance + 0.12 ? 'partial' : 'failure';
  const effectStats = outcome === 'success' ? rule.success : outcome === 'partial' ? rule.partial : rule.failure;
  const socialBase = rule.social[outcome] ?? {};
  const hasSocialImpact = Object.values(socialBase).some((value) => typeof value === 'number' && value !== 0);
  const outcomeLabel = outcome === 'success' ? '成功' : outcome === 'partial' ? '勉强成功' : '失败';
  const check: ActionCheck = {
    stat: rule.checkStat,
    chance: baseChance,
    roll: value,
    outcome,
    reasons: [`${STAT_LABELS[rule.checkStat]} ${statValue}`],
  };
  return {
    resolution: {
      intent, allowed: true, check,
      effect: {
        stats: valueOfEffect(effectStats),
        addMemory: `自由行动：${intent.text.slice(0, 60)}`,
        ...(hasSocialImpact ? { society: socialBase } : {}),
      },
      summary: `判定（${STAT_LABELS[rule.checkStat]} ${statValue}）：成功率 ${Math.round(baseChance * 100)}%，掷出 ${value.toFixed(2)}，${outcomeLabel}。`,
    },
    nextRngState: nextState,
  };
}

/** 本地模式的模板叙述：结果已经由规则确定，这里只做文字描述。 */
export function localActionNarration(
  intent: ActionIntent,
  resolution: ActionResolution,
): { title: string; narration: string } {
  const label = ACTION_LABELS[intent.actionType];
  if (!resolution.allowed) {
    return {
      title: `自由行动 · ${label}受阻`,
      narration: `你试图${intent.text}，但${resolution.check.reasons[0] ?? '规则不允许这样做'}。这一次尝试被此界铁律拦了下来。`,
    };
  }
  const target = intent.target ? `「${intent.target}」` : '';
  const outcome = resolution.check.outcome;
  const texts: Record<ActionCategory, Record<ActionOutcome, string>> = {
    cultivate: {
      success: '你依循法门静心吐纳，气海渐盈，心境也沉稳了几分。',
      partial: '修行略有进境，但心绪不宁，收获有限。',
      failure: '你强行行功，气息紊乱，不得不停下调息。',
    },
    explore: {
      success: `你仔细勘察${target || '周遭'}，发现了此前忽略的线索。`,
      partial: `你查看了${target || '四周'}，得到一点线索，也耗费了精神。`,
      failure: `你搜寻${target || '许久'}却一无所获，反而有些疲惫。`,
    },
    social: {
      success: `你与${target || '对方'}坦诚交谈，彼此都多了一分理解。`,
      partial: `你与${target || '对方'}说了几句，气氛尚可。`,
      failure: `话不投机，你与${target || '对方'}之间反而生出几分隔阂。`,
    },
    fight: {
      success: `你出手果断，占了上风，但也有些消耗。`,
      partial: `一番交手后你勉强脱身，身上添了伤。`,
      failure: `你低估了对手，力有不逮，吃了大亏。`,
    },
    travel: {
      success: `你一路赶路，途中见闻让眼界开阔了些。`,
      partial: `路途不算顺利，你耽搁了一些时日。`,
      failure: `途中出了岔子，你受了些伤，行程受阻。`,
    },
    rest: {
      success: '你好好休息了一阵，精神与气血都恢复了不少。',
      partial: '你休息了一小会儿，身体稍稍舒缓。',
      failure: '这一觉并不安稳，但好歹缓过一口气。',
    },
    other: {
      success: '你按自己的方式尝试了一番，略有心得。',
      partial: '这次尝试结果平平，只留下一点经验。',
      failure: '这次尝试没有成功，你记下了教训。',
    },
  };
  return {
    title: `自由行动 · ${label}`,
    narration: texts[intent.actionType]?.[outcome] ?? texts.other[outcome],
  };
}
