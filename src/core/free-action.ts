import { nextRandom } from './rng.js';
import { isCharacterDead } from './rules.js';
import { checkConstraint } from './world-rules.js';
import { attributeLabel } from './attributes.js';
import { isGrowthRulesState } from './growth-rules.js';
import type {
  ActionCategory, ActionCheck, ActionIntent, ActionOutcome, ActionResolution, Character, ChoiceEffect,
  NpcEffect, Scenario, SocietyMetrics, Stats, WorldState,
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

function findNpcTarget(state: WorldState, intent: ActionIntent): Character | undefined {
  const npcs = Object.values(state.characters).filter((c) => c.id !== state.playerId);
  const target = intent.target?.trim();
  if (target) {
    const exact = npcs.find((n) => n.name === target);
    if (exact) return exact;
    const contains = npcs.find((n) => target.includes(n.name) || n.name.includes(target));
    if (contains) return contains;
  }
  return npcs.find((n) => intent.text.includes(n.name));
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

  const targetNpc = findNpcTarget(state, intent);
  if (targetNpc && (intent.actionType === 'social' || intent.actionType === 'fight') && isCharacterDead(targetNpc)) {
    return {
      resolution: {
        intent, allowed: false,
        check: {
          stat: rule.checkStat, chance: 0, roll: 1, outcome: 'failure',
          reasons: [`${targetNpc.name}已经不在人世。`],
        },
        effect: {},
        summary: `${targetNpc.name}已经不在了，这次行动只能作罢。`,
      },
      nextRngState: state.rngState,
    };
  }

  const { value, nextState } = nextRandom(state.rngState);
  const outcome: ActionOutcome = value < baseChance ? 'success' : value < baseChance + 0.12 ? 'partial' : 'failure';
  const effectStats = valueOfEffect(
    outcome === 'success' ? rule.success : outcome === 'partial' ? rule.partial : rule.failure,
  );
  // 新规则用吐纳/修为替换旧自由行动「修炼」的无代价回灵；其他自由行动与旧档不变。
  if (isGrowthRulesState(state) && intent.actionType === 'cultivate') {
    delete effectStats.spirit;
  }
  const socialBase = rule.social[outcome] ?? {};
  const hasSocialImpact = Object.values(socialBase).some((value) => typeof value === 'number' && value !== 0);
  const outcomeLabel = outcome === 'success' ? '成功' : outcome === 'partial' ? '勉强成功' : '失败';
  let npcEffects: NpcEffect[] | undefined;
  let relationNote = '';
  if (targetNpc && intent.actionType === 'social') {
    const delta = outcome === 'success' ? 3 : outcome === 'partial' ? 1 : -2;
    npcEffects = [{
      npcId: targetNpc.id,
      affinity: delta,
      memory: `与${player.name}交谈（${outcomeLabel}）`,
      lastAction: `${player.name}前来交谈。`,
    }];
    relationNote = `；${targetNpc.name} 好感 ${delta >= 0 ? '+' : ''}${delta}`;
  } else if (targetNpc && intent.actionType === 'fight') {
    const delta = outcome === 'success' ? -8 : outcome === 'partial' ? -4 : -3;
    npcEffects = [{
      npcId: targetNpc.id,
      affinity: delta,
      memory: `与${player.name}发生争斗（${outcomeLabel}）`,
      lastAction: `${player.name}与你交手。`,
    }];
    relationNote = `；${targetNpc.name} 好感 ${delta}`;
  }
  const check: ActionCheck = {
    stat: rule.checkStat,
    chance: baseChance,
    roll: value,
    outcome,
    reasons: [`${attributeLabel(scenario, rule.checkStat)} ${statValue}`],
  };
  return {
    resolution: {
      intent, allowed: true, check,
      effect: {
        stats: valueOfEffect(effectStats),
        addMemory: `自由行动：${intent.text.slice(0, 60)}`,
        ...(hasSocialImpact ? { society: socialBase } : {}),
        ...(npcEffects ? { npcEffects } : {}),
      },
      summary: `判定（${attributeLabel(scenario, rule.checkStat)} ${statValue}）：成功率 ${Math.round(baseChance * 100)}%，掷出 ${value.toFixed(2)}，${outcomeLabel}${relationNote}。`,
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
      narration: `你试图${intent.text}，但${resolution.check.reasons[0] ?? '规则不允许这样做'}。这一次尝试没有如愿。`,
    };
  }
  const target = intent.target ? `「${intent.target}」` : '';
  const outcome = resolution.check.outcome;
  const texts: Record<ActionCategory, Record<ActionOutcome, string[]>> = {
    cultivate: {
      success: [
        '你盘膝坐下，将呼吸压得又细又长。丹田里的灵气一点点聚起来，像夜露沿着叶脉汇进根须；等到窗外透出鱼肚白，你才缓缓睁眼。',
        '你收拢心神，把杂念一件件放到身前，再看着它们慢慢远去。灵气在经脉里走了几个周天，最后沉入气海，留下温热的余韵。',
      ],
      partial: [
        '你按法门吐纳了半日，气海刚有些暖意，心绪便像被风掀动的池水，怎么也静不下来。收功时，进境只有薄薄一层。',
        '这一回修行不算顺遂，灵气聚了又散。你没有再强求，只把功法上的几处关窍重新记了一遍。',
      ],
      failure: [
        '你急于行功，灵气在经脉里横冲直撞，胸口一阵发闷。你只得散功起身，扶着桌沿缓了很久。',
        '杂念比灵气来得更快。你越是想压下去，识海里越乱，最后只能长出一口气，把功法合上。',
      ],
    },
    explore: {
      success: [
        `你放轻脚步，沿着${target || '眼前'}一点点查看。灰尘、脚印、被翻动过的草叶都落进眼里，你终于在一处不起眼的地方发现了线索。`,
        `你在${target || '四周'}转了两圈，没有急着动手。等日光偏了一点，某处痕迹才对上你心里的猜测。你把发现的细节记下来，心跳有些快。`,
      ],
      partial: [
        `你仔细查看了${target || '四周'}，线索不多，倒把精神耗去大半。临走前，你只来得及记下其中一样。`,
        `你蹲在${target || '暗处'}看了许久，眼睛都酸了，才勉强看出一点眉目。起身时膝盖发麻，你把那点零碎线索记在心里，打算改日再来细查。`,
      ],
      failure: [
        `你搜遍了${target || '附近'}，除了自己的脚印什么也没找到。回过神时，日头已经偏西，腿脚也有些发软。`,
        `你把能藏东西的地方都翻了一遍，却只惊起几只麻雀。线索像故意躲着你，越找越远。`,
      ],
    },
    social: {
      success: [
        `你与${target || '对方'}找了个避风的角落坐下，先把来意说清楚。对方起初还有几分戒备，听着听着，眉间的褶子慢慢松开了。等到起身时，你们之间已经多了一层说不清的默契。`,
        `你耐心听${target || '对方'}把话说完，没有急着反驳。几句实在话落下去，气氛渐渐缓和，连周遭的嘈杂都像轻了些。`,
      ],
      partial: [
        `你与${target || '对方'}说了几句，话不算投机，倒也没有冷场。临别时对方点了下头，算是把这次见面记下了。`,
        `你把来意讲了大半，${target || '对方'}只应了一声，态度不冷不热。你摸不清对方的想法，只好先告辞。`,
      ],
      failure: [
        `话才起了个头，${target || '对方'}的脸色就沉了下去。你越解释，对方越不愿听，最后只丢下一句生硬的话，转身走了。`,
        `你原本想拉近距离，却在言语间碰了钉子。${target || '对方'}的目光冷下来，你站在原地，听见自己的话在风里散掉。`,
      ],
    },
    fight: {
      success: [
        '你抢先半步出手，逼得对方连连后退。拳脚相接的闷响在耳边炸开，你顾不上细想，只盯着那一点空门，终于抢下了先手。',
        '对手来势很急，你侧身让过锋芒，趁机近身反击。几个照面之后，对方的气势明显弱了下去，你虽然也挨了几下，却稳稳站住了。',
      ],
      partial: [
        '你们交手不过数合，谁也没占到太大便宜。你借着一记虚招抽身退开，掌心全是汗，呼吸也乱了。',
        '对方的招式比想象中难缠。你勉强撑过这一阵，身上添了几处青紫，好在没有被逼到绝境。',
      ],
      failure: [
        '你低估了对手。对方一招比你想的快，你只来得及抬手护住要害，整个人便被震退好几步，胸腔里一阵翻涌。',
        '局势很快失去控制。你勉力招架，却还是被对方抓住了破绽，跌坐在地时，耳边只剩下自己粗重的喘息。',
      ],
    },
    travel: {
      success: [
        '你沿着山路走走停停，鞋底沾了泥，袖口也被草木打湿。黄昏时回头望去，来时的山坳已缩成一道浅浅的轮廓。',
        '你一路问了几个赶路的行人，绕了些弯路，倒看见不少未曾留意过的风物。等找到落脚处时，天色已经暗了。',
      ],
      partial: [
        '路上遇到一段泥泞，你多花了不少工夫才走出来。赶到地方时，天边只剩一线余光。',
        '行程不算顺遂，你在岔路口来回走了两趟。等终于辨清方向，身上已经有些乏了。',
      ],
      failure: [
        '你走错了路，等察觉时已经偏离了主道。林子里光线暗得快，你深一脚浅一脚往回走，脚踝被碎石磕得生疼。',
        '半路上出了岔子，你不得不停下来歇息。原定的去处被耽搁了，只能望着天色叹了口气。',
      ],
    },
    rest: {
      success: [
        '你放下手头的事，踏踏实实睡了一觉。醒来时窗外的日头已经偏了，身上那层沉沉的倦意不知什么时候退了下去。',
        '你煮了碗热汤，慢慢喝完，又在榻上合了会儿眼。等再起身时，肩背松快了许多，脑子也清明了。',
      ],
      partial: [
        '你歇了一小会儿，虽没能完全缓过来，身上总算有了些力气。',
        '这一觉睡得很浅，醒来时天还早。你坐了一会儿，觉得胸口闷着的那口气散了些。',
      ],
      failure: [
        '你躺下却怎么也睡不安稳，梦里总有人在远处说话。天快亮时才迷迷糊糊合眼，醒来反而更累了。',
        '你想歇一歇，脑子里的事却一件接一件冒出来。直到起身，也没觉得轻松多少。',
      ],
    },
    other: {
      success: [
        '你按自己的法子试了试，起初有些生疏，试到后来竟摸出一点门道。',
        '你沉下心琢磨了一阵，虽然没有立刻见到成效，却把这件事的来龙去脉想明白了几分。收手时，心里反而比先前踏实。',
      ],
      partial: [
        '你试着做了做，结果谈不上好，也不算全无用处。至少下次再遇到相似的情形，你知道该从哪儿下手，也知道哪些弯路不必再走。',
        '这次尝试有些笨拙，忙了半天只得了些零碎经验。你把过程中的几处错漏默默记下，权当为下一回交了学费。',
      ],
      failure: [
        '你按自己的想法试了一回，却没有得到想要的结果。收手时，你把这回的错处默默记在了心里，只盼下回能少走一点弯路。',
        '事情比你想的难办。你试了几次都差了点意思，手心出了一层薄汗，只好暂且放下，另寻时机。',
      ],
    },
  };
  const variants = texts[intent.actionType]?.[outcome] ?? texts.other[outcome];
  const variant = Math.abs(Math.floor(resolution.check.roll * 1000)) % variants.length;
  return {
    title: `自由行动 · ${label}`,
    narration: variants[variant],
  };
}
