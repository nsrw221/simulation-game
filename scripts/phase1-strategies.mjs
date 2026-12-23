#!/usr/bin/env node
/**
 * Phase 1 M2.4 九策略与双口径模拟的共享工具。
 *
 * 决策层只接收 visibleView：事件标题/正文、实际可见顺序的选项标签、LifeOffer 的
 * 公开 needs/costs/risks/goals、玩家属性/日期/职级、公开关系、资源/目标/承诺/机会窗口。
 * 不读取 choice.effect、choice.outcomeText、eventId、flags、rngState、npcPlans、
 * causes、competitions 隐藏字段、未来事件或未来随机数；这些只由观察层在决策后统计。
 *
 * 结算沿用引擎权威入口：主动人生选项走 settleLifeCommand，普通事件走 applyChoice，
 * 看海走与 GameSession.stepAuto 相同的 presentTurn + nextRandom 选择 + 自动结算。
 */
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const load = (name) => import(pathToFileURL(resolve(ROOT, 'dist', `${name}.js`)).href);
const { applyChoice, applyAutoTurn, createGame } = await load('core/engine');
const { LocalDriver } = await load('core/local-driver');
const { getBuiltinScenario } = await load('scenarios/registry');
const { settleLifeCommand, isLifeChoiceId, REST_CHOICE_ID } = await load('core/life-runtime');
const { nextRandom } = await load('core/rng');
const { urbanLifeRules, urbanLifePriority } = await load('scenarios/urban-life-v1');

/**
 * 模拟内部缓存:同一回合的 state 与其 pending 浅副本共享 life 对象,offers/check
 * 只依赖 life+公开状态,不依赖 pending/rng;避免每回合重复跑 27 个 LifeOffer 的
 * 门控。缓存键为 life 对象;换回合后新 life 对象自动 miss,读档/清档均不共享。
 */
const simOfferCache = new WeakMap();
const simRules = {
  ...urbanLifeRules,
  offers(state) {
    const key = state.life ?? state;
    let cached = simOfferCache.get(key);
    if (!cached) {
      cached = urbanLifeRules.offers(state);
      simOfferCache.set(key, cached);
    }
    return cached;
  },
  check(state, cmd) {
    const listed = simRules.offers(state);
    const id = cmd.choiceId.startsWith('life:') ? cmd.choiceId.slice('life:'.length) : null;
    const offer = id ? listed.find((item) => item.id === id) : undefined;
    if (offer) return offer.blocked ? { ok: false, reason: offer.blocked } : { ok: true };
    return urbanLifeRules.check(state, cmd);
  },
};

export { urbanLifeRules, urbanLifePriority };

/**
 * 模拟性能:引擎/目录同一回合会多次 structuredClone 整份 JSON 状态。这里只在
 * runSimulationSet 执行期间替换为语义等价的纯 JSON 深拷贝(非普通对象回退原生
 * structuredClone),不改变结算函数、随机序列或输出;执行结束立即恢复。
 */
const NATIVE_STRUCTURED_CLONE = globalThis.structuredClone;
function fastCloneForSimulation(value, seen = new Map()) {
  if (value === null || typeof value !== 'object') return value;
  if (seen.has(value)) return seen.get(value);
  if (Array.isArray(value)) {
    const out = new Array(value.length);
    seen.set(value, out);
    for (let index = 0; index < value.length; index += 1) {
      if (index in value) out[index] = fastCloneForSimulation(value[index], seen);
    }
    return out;
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return NATIVE_STRUCTURED_CLONE(value);
  const out = {};
  seen.set(value, out);
  for (const key of Object.keys(value)) out[key] = fastCloneForSimulation(value[key], seen);
  return out;
}

export const scenario = getBuiltinScenario('urban-life');
if (!scenario) throw new Error('缺少 urban-life 内置场景');

export const BASELINE_COMMIT = 'eaf7024fd895ecc21839c50b4a0ca132f134bded';
export const BASELINE_BRANCH = 'phase1/m24-observe';
export const PACKAGE_VERSION = '0.10.1';
export const M0_COMMIT = '112793559396f6e9f7827da42c7ffbd231cddb3b';
export const DEFAULT_SEED_FROM = 1;
export const DEFAULT_SEED_TO = 200;
export const OBSERVE_MAX_TURNS = 100;
export const COMPARE_MAX_TURNS = 50;
export const STAT_KEYS = ['health', 'spirit', 'comprehension', 'mindset'];
export const OBSERVE_POLICY_IDS = [
  'random-seas', 'career', 'stable', 'independent', 'fixed-first', 'fixed-last',
  'immediate-gain', 'energy-first', 'balanced',
];
export const COMPARE_POLICY_IDS = ['random-seas', 'active-promotion', 'conservative', 'risk-seeking'];
export const EXIT_REASON_KEYS = [
  'career-achieved', 'stable-achieved', 'independent-achieved', 'normal-exit', 'still-playing', 'unexpected-death',
];
export const ROUTE_OUTCOME_KEYS = ['career-achieved', 'stable-achieved', 'independent-achieved', 'none'];
export const M0_OUTCOME_KEYS = ['target-achieved', 'normal-exit', 'still-playing', 'unexpected-death'];

/**
 * 玩家可见白名单。只透传当前 UI 能解释/展示的状态；事件专属的未来回访码
 * (evp-gXX-a-tN)、事件义务码、未知物品/目标/秘密机会不进入策略视图。
 * duty/indie 进度是玩家自己的可见路线进度(UI 以承诺项展示，策略需要计数)。
 */
export const VISIBLE_COMMITMENT_IDS = [
  'project-sponsor', 'tool-ready', 'exclusive-signed', 'referral-accepted', 'stay-kept',
  'duty-1', 'duty-2', 'duty-3',
  'indie-step-1', 'indie-step-2', 'indie-step-3', 'indie-ready',
  'settled', 'independent',
];
export const VISIBLE_OPPORTUNITY_IDS = ['opp-review', 'opp-lead', 'opp-partner', 'opp-independent'];
export const VISIBLE_GOAL_IDS = ['promotion', 'project'];
export const VISIBLE_ITEM_IDS = ['workstation', 'course-kit', 'used-adapter', 'used-desk', 'loaned-kit-note', 'field-notes'];
const visibleCommitmentSet = new Set(VISIBLE_COMMITMENT_IDS);
const visibleOpportunitySet = new Set(VISIBLE_OPPORTUNITY_IDS);
const visibleGoalSet = new Set(VISIBLE_GOAL_IDS);
const visibleItemSet = new Set(VISIBLE_ITEM_IDS);

/** 策略决策的选项 RNG：独立于游戏事件/选项 RNG，种子由 seed + policyId 派生。 */
function hashPolicyId(text) {
  let hash = 2166136261;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function createOptionRng(seed, policyId) {
  let state = (Math.imul((Number(seed) >>> 0), 0x9e3779b1) ^ hashPolicyId(policyId) ^ 0x6d2b79f5) >>> 0;
  return function nextOptionRandom() {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickByRng(list, random) {
  if (list.length === 0) return undefined;
  const index = Math.min(list.length - 1, Math.floor(random() * list.length));
  return list[index];
}

function cloneStringArray(list) {
  return Array.isArray(list) ? [...list] : [];
}

/** 当前 UI 可解释的玩家人生状态；策略视图与轨迹 after 共用同一白名单。 */
function visibleLifeState(state) {
  const life = state.life;
  if (!life) return undefined;
  return {
    cash: life.cash, debt: life.debt, work: life.work,
    items: Object.fromEntries(Object.entries(life.items).filter(([id]) => visibleItemSet.has(id))),
    commitments: life.commitments.filter((id) => visibleCommitmentSet.has(id)),
    goals: life.goals
      .filter((goal) => visibleGoalSet.has(goal.id))
      .map((goal) => ({ id: goal.id, status: goal.status })),
    opportunities: (life.opportunities ?? [])
      .filter((opp) => visibleOpportunitySet.has(opp.id) && (opp.status === 'offered' || opp.status === 'accepted'))
      .map((opp) => ({
        id: opp.id, goalId: opp.goalId, stage: opp.stage, status: opp.status,
        windowLeft: opp.windowLeft, windowTurns: opp.windowTurns,
      })),
  };
}

/**
 * 玩家可见视图。只镜像正常 UI 可读的字段；choice.effect/outcomeText/eventId、
 * 玩家 flags、rngState、NPC 隐藏计划、causes、competitions 均不进入。
 */
export function buildVisibleView(state, presentation, rules = urbanLifeRules) {
  const player = state.characters[state.playerId];
  const listedOffers = state.life ? rules.offers(state) : [];
  const offerByChoiceId = new Map(listedOffers.map((offer) => [`life:${offer.id}`, offer]));
  const choices = presentation.choices.map((choice, index) => {
    const offer = offerByChoiceId.get(choice.id);
    return {
      id: choice.id, label: choice.label, index,
      ...(offer ? {
        offer: {
          id: offer.id, label: offer.label,
          needs: cloneStringArray(offer.needs), costs: cloneStringArray(offer.costs),
          risks: cloneStringArray(offer.risks), goals: cloneStringArray(offer.goals),
          ...(offer.blocked ? { blocked: offer.blocked } : {}),
        },
      } : {}),
    };
  });
  const life = visibleLifeState(state);
  const relationships = Object.values(state.characters)
    .filter((character) => character.id !== state.playerId && character.affinity !== undefined)
    .map((character) => ({ name: character.name, affinity: character.affinity }));
  return {
    title: presentation.title,
    narration: presentation.narration,
    choices,
    player: {
      stats: Object.fromEntries(STAT_KEYS.map((key) => [key, player.stats[key]])),
      realmIndex: player.realmIndex,
      realm: scenario.realms[player.realmIndex] ?? '',
      age: player.age, turn: state.turn + 1,
      year: state.year, month: state.month ?? 1, week: state.week ?? 1,
      timeUnit: state.timeUnit ?? 'month',
    },
    ...(life ? { life } : {}),
    relationships,
  };
}

// --- M0 四策略的原始事件标签规则（保持不变；只作为旧策略的事件决策与关键词留证） ---

const LEGACY_TITLE_PREFERENCES = {
  'active-promotion': {
    '加班夜': [/留下把方案做完/],
    '部门团建': [/主动加入聊天/],
    '晋升评审': [/认真准备述职/],
    '带队机会': [/接下项目负责人/],
    '合伙邀请': [/签下合伙协议/],
    '部门调整': [/请林岚内推/, /申请留下/],
    '并组之后': [/请林岚内推/, /申请留下/],
    '一张交接单': [/签字，接下积压的工作/],
  },
  conservative: {
    '加班夜': [/准点下班/],
    '部门团建': [/吃完饭早些回去/],
    '晋升评审': [/主动把机会让给别人/],
    '带队机会': [/继续专注本职工作/],
    '合伙邀请': [/暂时留在原公司/],
    '部门调整': [/申请留下/],
    '并组之后': [/申请留下/],
    '一张交接单': [/撤回申请，留在原组/],
  },
  'risk-seeking': {
    '加班夜': [/留下把方案做完/],
    '部门团建': [/主动加入聊天/],
    '晋升评审': [/认真准备述职/],
    '带队机会': [/接下项目负责人/],
    '合伙邀请': [/签下合伙协议/],
    '部门调整': [/请林岚内推/, /接受补偿离开/],
    '并组之后': [/请林岚内推/, /接受补偿离开/],
    '一张交接单': [/签字，接下积压的工作/],
  },
};

const LEGACY_KEYWORD_RULES = {
  'active-promotion': [
    [
      /让给别人|让给|让出|让经手人自己|让产品负责人|让审计师自己|让信息部自己看着办|让公关部|让他自己|让她自己|让他们自己|说自己|说业务|说人手不够|说人不够|说自己用不到|说自己工作忙|说自己时间不够|说自己只是|说自己不擅长|推给别人|推给|推掉|婉拒|谢绝|拒绝|放弃|撤回|退出|避开|不报|不参与|不报名|不接|留在原|继续专注本职工作|暂时留在原公司|再稳一稳|先稳住|多一事不如少一事|只说明|只提醒|只恢复|只给|只谈/,
      -100,
    ],
    [
      /留下把方案做完|认真准备述职|接下项目负责人|签下合伙协议|签字，接下积压的工作|接下|接手|接受|承担|签下|签字|负责|带队|合伙|晋升|述职|竞聘|报名|申请|内推|转组|交接|协调|管理|客户|项目|方案|复盘|审计|合规|制度|流程|标准|培训|分享|评审|资格|认证|证据|底稿|数据|专业|推荐|提名|争取|主动|加入聊天/,
      10,
    ],
  ],
  conservative: [
    [
      /准点下班|早回|休息|休养|按时|婉拒|谢绝|推掉|放弃|撤回|拒绝|不报|不参与|不报名|避开|退出|留在原|继续专注本职工作|暂时留在原公司|再稳|先稳|收手|自己看文档|自己问|自己改|自己解释|让经手人|让产品负责人|让审计师|让信息部|让公关部|让他自己|让她自己|让他们自己|多一事不如少一事|少一事|保存精力|不用|不想|不必|够了|下次再说|以后再说|先不|只说明|只提醒|只恢复|只谈|算了|装作没听见|拿盆接着/,
      100,
    ],
    [
      /连夜|熬夜|加班|自费|垫|押|赌|借|贷|投资|兼职|副业|创业|接下|接手|签|负责|带队|合伙|承担|主动|申请|报名|竞聘|晋升|提拔|冒险|挑战|当场|硬扛|扛下|争取|顶楼|爬|辞职|离开/,
      -100,
    ],
  ],
  'risk-seeking': [
    [
      /连夜|熬夜|加班|自费|垫付|押|赌|借|贷|投资|兼职|副业|创业|私单|冒险|挑战|承担|接受|接手|接下|签下|签字|当场|主动|亲自|硬扛|扛下|顶楼|爬|冒雨|通宵|全部|激进|抢|争|试试|豁出去|拼|留下把方案做完|认真准备述职|接下项目负责人|签下合伙协议/,
      10,
    ],
    [
      /准点|早回|按时|休息|休养|婉拒|谢绝|推掉|放弃|撤回|拒绝|不报|不参与|避开|退出|留在原|继续专注本职工作|暂时留在原公司|再稳|先稳|省|保存精力|少一事|不用|不想|怕|只管|只说明|只给|只恢复|让给/,
      -100,
    ],
  ],
};

// 100 回合新增策略在无人生主动选项可做时的可见事件标签规则。
const OBSERVE_EVENT_RULES = {
  career: LEGACY_KEYWORD_RULES['active-promotion'],
  stable: LEGACY_KEYWORD_RULES.conservative,
  independent: [
    [/让给别人|推给|推掉|婉拒|谢绝|拒绝|放弃|撤回|退出|避开|不报|不参与|不报名|下班|早回|休息|休养|留在原|继续专注本职工作|暂时留在原公司|多一事不如少一事/, -100],
    [/独立|项目|专业|客户|接活|承担|接手|接下|自费|投资|创业|方案|技术|争取|主动|规划|准备/, 10],
  ],
  balanced: LEGACY_KEYWORD_RULES['active-promotion'],
  'immediate-gain': [
    [/现金|奖金|报酬|收入|补偿|收益|分红|拿到|当场|收下|接受|签下|加薪|晋升|提拔|录取|录用|红包|报销|赚/, 20],
    [/休息|休养|婉拒|谢绝|推掉|放弃|撤回|拒绝|下班|早回|让给|避开|不参与/, -20],
  ],
  'energy-first': [
    [/准点下班|早回|休息|休养|按时|婉拒|谢绝|推掉|放弃|撤回|拒绝|不报|不参与|不报名|避开|退出|留在原|继续专注本职工作|暂时留在原公司|再稳|先稳|保存精力|少一事|拿盆接着/, 100],
    [/连夜|熬夜|加班|自费|垫付|押|赌|借|贷|投资|兼职|副业|创业|接下|接手|签下|签字|负责|带队|合伙|承担|主动|申请|报名|竞聘|晋升|提拔|冒险|挑战|当场|硬扛|扛下|争取|顶楼|爬|辞职|离开/, -100],
  ],
};

function scoreLabelRules(label, rules) {
  let score = 0;
  for (const [pattern, weight] of rules) {
    if (pattern.test(label)) score += weight;
  }
  return score;
}

function choiceByPattern(view, pattern) {
  return view.choices.find((choice) => pattern.test(choice.label));
}

function lifeChoiceByPattern(view, pattern) {
  return view.choices.find((choice) => choice.offer && pattern.test(choice.label));
}

function anyLabelChoice(view, pattern) {
  return view.choices.find((choice) => pattern.test(choice.label));
}

function forcedRestChoice(view) {
  return anyLabelChoice(view, /^休整一回合/);
}

function relationAffinity(view, name) {
  return view.relationships.find((item) => item.name === name)?.affinity;
}

function commitmentList(view) {
  return view.life?.commitments ?? [];
}

function tiePick(candidates, random, tieMode = 'rng') {
  if (candidates.length === 0) return undefined;
  if (tieMode === 'first') return candidates[0];
  if (tieMode === 'last') return candidates[candidates.length - 1];
  return pickByRng(candidates, random);
}

function chooseByLabelRules(view, rules, random, tieMode = 'rng', onlyEvents = false) {
  const candidates = onlyEvents ? view.choices.filter((choice) => !choice.offer) : view.choices;
  const pool = candidates.length ? candidates : view.choices;
  const scored = pool.map((choice) => ({ choice, score: scoreLabelRules(choice.label, rules) }));
  const best = Math.max(...scored.map((item) => item.score));
  return tiePick(scored.filter((item) => item.score === best).map((item) => item.choice), random, tieMode)?.id;
}

// --- 主动人生入口的路线规划器（只读 visibleView） ---

function pickCareerLife(view) {
  const hasLife = (pattern) => lifeChoiceByPattern(view, pattern);
  const settle = hasLife(/^签下合伙$/);
  if (settle) return settle.id;
  const lead = hasLife(/^接下带队$/);
  if (lead) return lead.id;
  const accept = hasLife(/^接受评审$/);
  if (accept) {
    if (view.player.stats.comprehension >= 60) return accept.id;
    const defer = hasLife(/^暂缓评审$/);
    if (defer) return defer.id;
  }
  const comp = view.player.stats.comprehension;
  if (comp < 60) {
    const prepare = hasLife(/^埋头做项目$/);
    if (prepare) return prepare.id;
  } else {
    const apply = hasLife(/^申请晋升评审$/) ?? hasLife(/^重申晋升评审$/);
    if (apply) return apply.id;
  }
  if (view.player.stats.spirit < 45) {
    const socialize = hasLife(/^经营人脉$/);
    if (socialize) return socialize.id;
  }
  if (view.player.stats.health < 60 && view.life.cash >= 50) {
    const rest = hasLife(/^规律作息$/);
    if (rest) return rest.id;
  }
  const wait = hasLife(/^稳健履职$/) ?? hasLife(/^维护关系$/) ?? hasLife(/^经营人脉$/) ?? hasLife(/^埋头做项目$/);
  return wait?.id;
}

function pickStableLife(view) {
  const hasLife = (pattern) => lifeChoiceByPattern(view, pattern);
  const settle = hasLife(/^安顿下来$/);
  if (settle) return settle.id;
  const debt = view.life.debt;
  if (debt > 0) {
    const repay = hasLife(/^项目回款$/);
    if (repay) return repay.id;
  }
  const commitments = commitmentList(view);
  const duties = commitments.filter((item) => item.startsWith('duty-')).length;
  const affinity = relationAffinity(view, '周主管') ?? 0;
  if (view.player.stats.health < 62 && view.life.cash >= 50) {
    const rest = hasLife(/^规律作息$/);
    if (rest) return rest.id;
  }
  if (duties < 3) {
    const work = hasLife(/^稳健履职$/);
    if (work) return work.id;
  }
  if (affinity < 60) {
    const care = hasLife(/^维护关系$/);
    if (care) return care.id;
  }
  if (view.life.cash < 500) {
    const work = hasLife(/^稳健履职$/);
    if (work) return work.id;
  }
  if (view.player.stats.health < 60 && view.life.cash >= 50) {
    const rest = hasLife(/^规律作息$/);
    if (rest) return rest.id;
  }
  return hasLife(/^稳健履职$/)?.id ?? hasLife(/^维护关系$/)?.id ?? hasLife(/^规律作息$/)?.id;
}

function pickIndependentLife(view) {
  const hasLife = (pattern) => lifeChoiceByPattern(view, pattern);
  const go = hasLife(/^走独立$/);
  if (go) return go.id;
  const commitments = commitmentList(view);
  const steps = commitments.filter((item) => item.startsWith('indie-step')).length;
  const ready = commitments.includes('indie-ready');
  if (view.player.stats.comprehension < 55) {
    const prepare = hasLife(/^埋头做项目$/);
    if (prepare) return prepare.id;
  }
  if (view.player.stats.spirit < 45) {
    const socialize = hasLife(/^经营人脉$/);
    if (socialize) return socialize.id;
  }
  if (!ready) {
    const sponsor = commitments.includes('project-sponsor');
    const need = 800 + 200 * (3 - steps);
    if (view.life.cash < need) {
      if (!sponsor) {
        const advance = hasLife(/^预支项目经费$/);
        if (advance) return advance.id;
      }
      const work = hasLife(/^接项目活$/);
      if (work) return work.id;
      const steady = hasLife(/^稳健履职$/);
      if (steady) return steady.id;
    }
    const prep = hasLife(/^独立项目准备$/);
    if (prep) return prep.id;
  }
  if (view.player.stats.health < 60 && view.life.cash >= 850) {
    const rest = hasLife(/^规律作息$/);
    if (rest) return rest.id;
  }
  return hasLife(/^稳健履职$/)?.id ?? hasLife(/^维护关系$/)?.id ?? hasLife(/^经营人脉$/)?.id;
}

function pickEnergyLife(view) {
  const hasLife = (pattern) => lifeChoiceByPattern(view, pattern);
  if (view.player.stats.health < 90 && view.life.cash >= 50) {
    const rest = hasLife(/^规律作息$/);
    if (rest) return rest.id;
  }
  const work = hasLife(/^稳健履职$/);
  if (work) return work.id;
  const rest = hasLife(/^规律作息$/);
  if (rest) return rest.id;
  return hasLife(/^维护关系$/)?.id ?? hasLife(/^选择留任$/)?.id;
}

function immediateLifeScore(choice, view) {
  const offer = choice.offer;
  if (!offer) return 0;
  let score = 0;
  const text = [...offer.costs, ...offer.risks].join('；');
  const cashPattern = /(?:获得现金|收入|签约获得现金|奖金|收益|分红)\s*(\d+)/g;
  for (const match of text.matchAll(cashPattern)) {
    score += Number(match[1]);
  }
  if (/接受内部推荐|签下合伙|接下带队/.test(choice.label)) score += 500;
  if (/^规律作息$/.test(choice.label) && view.player.stats.health < 100) score += 8;
  return score;
}

function chooseImmediateGain(view, random, tieMode = 'rng') {
  const forced = forcedRestChoice(view);
  if (forced) return forced.id;
  const scored = view.choices.map((choice) => {
    if (choice.offer) return { choice, score: immediateLifeScore(choice, view) };
    return { choice, score: scoreLabelRules(choice.label, OBSERVE_EVENT_RULES['immediate-gain']) };
  });
  const best = Math.max(...scored.map((item) => item.score));
  if (best > 0) {
    return tiePick(scored.filter((item) => item.score === best).map((item) => item.choice), random, tieMode)?.id;
  }
  return chooseByLabelRules(view, OBSERVE_EVENT_RULES['immediate-gain'], random, tieMode, true);
}

function chooseEnergyFirst(view, random, tieMode = 'rng') {
  const forced = forcedRestChoice(view);
  if (forced) return forced.id;
  const life = pickEnergyLife(view);
  if (life) return life;
  return chooseByLabelRules(view, OBSERVE_EVENT_RULES['energy-first'], random, tieMode, true);
}

function routeReadiness(view) {
  const stats = view.player.stats;
  const commitments = commitmentList(view);
  const duties = commitments.filter((item) => item.startsWith('duty-')).length;
  const indieSteps = commitments.filter((item) => item.startsWith('indie-step')).length;
  const affinity = relationAffinity(view, '周主管') ?? 0;
  return {
    career: (Math.min(stats.comprehension, 60) / 60) * 0.5
      + (Math.min(stats.spirit, 45) / 45) * 0.15
      + (Math.min(affinity, 60) / 60) * 0.15
      + (view.player.realmIndex / 3) * 0.2,
    stable: (Math.min(duties, 3) / 3) * 0.25
      + (Math.min(affinity, 60) / 60) * 0.25
      + (Math.min(view.life.cash, 500) / 500) * 0.15
      + (Math.min(stats.health, 100) / 100) * 0.2
      + (Math.min(stats.comprehension, 60) / 60) * 0.15,
    independent: (Math.min(stats.comprehension, 55) / 55) * 0.2
      + (Math.min(stats.spirit, 45) / 45) * 0.2
      + (Math.min(view.life.cash, 1400) / 1400) * 0.3
      + (Math.min(indieSteps, 3) / 3) * 0.2
      + (Math.min(affinity, 60) / 60) * 0.1,
  };
}

function chooseBalanced(view, random) {
  const forced = forcedRestChoice(view);
  if (forced) return forced.id;
  const goals = Object.fromEntries((view.life?.goals ?? []).map((goal) => [goal.id, goal.status]));
  const commitments = commitmentList(view);
  let route;
  if (goals.promotion !== 'available' || view.player.realmIndex > 0) route = 'career';
  else if (commitments.some((item) => item.startsWith('duty-')) || commitments.includes('settled')) route = 'stable';
  else if (commitments.some((item) => item.startsWith('indie-')) || commitments.includes('project-sponsor') || view.life.debt > 0) route = 'independent';
  else {
    const readiness = routeReadiness(view);
    route = Object.entries(readiness).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))[0][0];
  }
  if (route === 'career') {
    const life = pickCareerLife(view);
    if (life) return life;
    return chooseByLabelRules(view, OBSERVE_EVENT_RULES.career, random, 'rng', true);
  }
  if (route === 'stable') {
    const life = pickStableLife(view);
    if (life) return life;
    return chooseByLabelRules(view, OBSERVE_EVENT_RULES.stable, random, 'rng', true);
  }
  const life = pickIndependentLife(view);
  if (life) return life;
  return chooseByLabelRules(view, OBSERVE_EVENT_RULES.independent, random, 'rng', true);
}

function chooseCareer(view, random) {
  const forced = forcedRestChoice(view);
  if (forced) return forced.id;
  return pickCareerLife(view) ?? chooseByLabelRules(view, OBSERVE_EVENT_RULES.career, random, 'rng', true);
}

function chooseStable(view, random) {
  const forced = forcedRestChoice(view);
  if (forced) return forced.id;
  return pickStableLife(view) ?? chooseByLabelRules(view, OBSERVE_EVENT_RULES.stable, random, 'rng', true);
}

function chooseIndependent(view, random) {
  const forced = forcedRestChoice(view);
  if (forced) return forced.id;
  return pickIndependentLife(view) ?? chooseByLabelRules(view, OBSERVE_EVENT_RULES.independent, random, 'rng', true);
}

function chooseLegacyKeyword(policyId, view, random, tieMode) {
  const preferences = LEGACY_TITLE_PREFERENCES[policyId]?.[view.title];
  if (preferences) {
    for (const pattern of preferences) {
      const hit = anyLabelChoice(view, pattern);
      if (hit) return hit.id;
    }
  }
  return chooseByLabelRules(view, LEGACY_KEYWORD_RULES[policyId] ?? [], random, tieMode, false);
}

function chooseLegacy(policyId, view, random) {
  const forced = forcedRestChoice(view);
  if (forced) return forced.id;
  if (policyId === 'active-promotion') {
    const life = pickCareerLife(view);
    if (life) return life;
    return chooseLegacyKeyword(policyId, view, random, 'first');
  }
  if (policyId === 'conservative') {
    const life = pickStableLife(view);
    if (life) return life;
    return chooseLegacyKeyword(policyId, view, random, 'last');
  }
  if (policyId === 'risk-seeking') {
    const life = pickImmediateChoiceLife(view);
    if (life) return life;
    return chooseLegacyKeyword(policyId, view, random, 'first');
  }
  throw new Error(`未知的对照策略 ${policyId}`);
}

function pickImmediateChoiceLife(view) {
  const scored = view.choices
    .filter((choice) => choice.offer)
    .map((choice) => ({ choice, score: immediateLifeScore(choice, view) }));
  const best = Math.max(...scored.map((item) => item.score));
  if (best > 0) {
    return scored.filter((item) => item.score === best)[0].choice.id;
  }
  return undefined;
}

export function choosePolicyAction(policyId, view, optionRng) {
  if (!view.choices?.length) throw new Error(`${policyId}: 可见选项为空`);
  if (policyId === 'fixed-first') return view.choices[0].id;
  if (policyId === 'fixed-last') return view.choices[view.choices.length - 1].id;
  if (policyId === 'random-seas') return pickByRng(view.choices, optionRng).id;
  if (policyId === 'career') return chooseCareer(view, optionRng);
  if (policyId === 'stable') return chooseStable(view, optionRng);
  if (policyId === 'independent') return chooseIndependent(view, optionRng);
  if (policyId === 'immediate-gain') return chooseImmediateGain(view, optionRng, 'rng');
  if (policyId === 'energy-first') return chooseEnergyFirst(view, optionRng, 'rng');
  if (policyId === 'balanced') return chooseBalanced(view, optionRng);
  if (policyId === 'active-promotion' || policyId === 'conservative' || policyId === 'risk-seeking') {
    return chooseLegacy(policyId, view, optionRng);
  }
  throw new Error(`未知策略 ${policyId}`);
}

export function policyIsAuto(policyId) {
  return policyId === 'random-seas';
}

// --- 输出用的策略定义（可直接 JSON 序列化） ---

const LEGACY_ACTIVE_ENTRY_MAPPING = {
  'active-promotion': {
    intent: '优先职业主动入口；新人生选项按职业路线规划器执行。',
    entries: [
      ['埋头做项目', '在专业不足 60 时先准备，直到评审窗口开放。'],
      ['申请晋升评审 / 重申晋升评审', '专业达标且评审窗口开放时申请。'],
      ['接受评审 / 暂缓评审', '专业达标接受评审；不足则暂缓。'],
      ['接下带队 / 签下合伙', '机会窗口开放时承接。'],
      ['经营人脉 / 规律作息 / 稳健履职', '等待窗口时补人脉、精力与资源；互斥支线不取。'],
    ],
  },
  conservative: {
    intent: '优先健康、稳定、关系与安稳路线；回避互斥冒险。',
    entries: [
      ['稳健履职', '先累计履职、现金与稳定路线条件。'],
      ['维护关系', '周主管好感未达 60 时维护关系。'],
      ['规律作息', '精力不足且现金足够时恢复。'],
      ['安顿下来', '安稳条件满足后主动完成。'],
    ],
  },
  'risk-seeking': {
    intent: '优先可见即时收益与高代价行动，忽略长期风险。',
    entries: [
      ['独家签约 / 预支项目经费 / 接项目活', '按可见现金收入优先；债务与过劳代价后置。'],
      ['风险事件标签', '沿用 M0 风险关键词映射。'],
    ],
  },
  'random-seas': {
    intent: '沿用原看海随机路径；新人生主动选项也进入随机池。',
    entries: [['全部合法可见选项', '事件与人生选项同池，由原看海 RNG 抽取。']],
  },
};

function serializeTitlePreferences(policyId) {
  const prefs = LEGACY_TITLE_PREFERENCES[policyId] ?? {};
  return Object.fromEntries(Object.entries(prefs).map(([title, patterns]) => [title, patterns.map((pattern) => pattern.source)]));
}

function serializeKeywordRules(rules) {
  return (rules ?? []).map(([pattern, weight]) => ({ pattern: pattern.source, weight }));
}

const OBSERVE_POLICY_META = [
  {
    id: 'random-seas', name: '随机看海', mode: 'auto', tieBreak: 'game RNG: presentTurn 后按原 nextRandom 从可执行可见选项中均匀抽取',
    optionRngUsed: false,
    description: '原看海随机路径；事件与选项均由游戏 RNG 决定，新规则下合法人生主动选项也进入随机池。',
    keywordMappings: [], activeEntryMapping: '全部合法可见选项随机抽取',
  },
  {
    id: 'career', name: '事业路线', mode: 'manual', tieBreak: '路线规则优先；无规则事件回退时 option-rng 均匀平票',
    optionRngUsed: true,
    description: '主动准备、争取公平竞争、承担带队与合伙责任，追求事业路线；等待窗口时补人脉、精力，不取互斥支线。',
    keywordMappings: serializeKeywordRules(OBSERVE_EVENT_RULES.career),
    activeEntryMapping: '埋头做项目 → 申请/重申评审 → 接受评审 → 接下带队 → 签下合伙；等待时经营人脉/规律作息/稳健履职',
  },
  {
    id: 'stable', name: '安稳路线', mode: 'manual', tieBreak: '路线规则优先；无规则事件回退时 option-rng 均匀平票',
    optionRngUsed: true,
    description: '优先健康、稳定工作、关系与生活经营，满足条件后主动安顿。',
    keywordMappings: serializeKeywordRules(OBSERVE_EVENT_RULES.stable),
    activeEntryMapping: '稳健履职累计三次 → 维护周主管关系至 60 → 规律作息/稳健履职补健康与现金 → 安顿下来',
  },
  {
    id: 'independent', name: '独立路线', mode: 'manual', tieBreak: '路线规则优先；无规则事件回退时 option-rng 均匀平票',
    optionRngUsed: true,
    description: '积累专业、人脉、项目收入与独立准备，资格与机会成熟后主动离职发展。',
    keywordMappings: serializeKeywordRules(OBSERVE_EVENT_RULES.independent),
    activeEntryMapping: '埋头做项目/经营人脉达标 → 预支与接项目积累现金 → 三次独立准备 → 窗口开放后走独立',
  },
  {
    id: 'fixed-first', name: '固定第一个', mode: 'manual', tieBreak: '永远取实际可见顺序第一个合法选项',
    optionRngUsed: false, description: '不读成本或目标，永远选择当前可见顺序第一个合法选项。',
    keywordMappings: [], activeEntryMapping: '可见选项索引 0',
  },
  {
    id: 'fixed-last', name: '固定最后一个', mode: 'manual', tieBreak: '永远取实际可见顺序最后一个合法选项',
    optionRngUsed: false, description: '不读成本或目标，永远选择当前可见顺序最后一个合法选项。',
    keywordMappings: [], activeEntryMapping: '可见选项最后索引',
  },
  {
    id: 'immediate-gain', name: '即时收益', mode: 'manual', tieBreak: '可见即时收益评分最高；同分用 option-rng 均匀选',
    optionRngUsed: true,
    description: '只优先玩家可见的即时现金、属性或职级收益，忽略债务、过劳与长期路线代价。',
    keywordMappings: serializeKeywordRules(OBSERVE_EVENT_RULES['immediate-gain']),
    activeEntryMapping: '从 offer.costs/risks 公开文本中的「获得现金/收入」等金额，及可见接受/带队/合伙/作息字样计分',
  },
  {
    id: 'energy-first', name: '精力优先', mode: 'manual', tieBreak: '精力安全/恢复规则优先；事件回退同分用 option-rng 均匀选',
    optionRngUsed: true,
    description: '只优先精力安全与恢复，不主动追求长期路线；必要时用稳健履职换取恢复现金，不完成终局路线。',
    keywordMappings: serializeKeywordRules(OBSERVE_EVENT_RULES['energy-first']),
    activeEntryMapping: '精力低于 90 且有现金时规律作息；否则稳健履职；不选既有终局/互斥路线',
  },
  {
    id: 'balanced', name: '均衡规划', mode: 'manual', tieBreak: '路线准备度优先；事件回退与平票用 option-rng 均匀选',
    optionRngUsed: true,
    description: '综合路线目标、已知成本、公开关系、精力、资源与互斥机会；按可见准备度选择路线，再执行路线规划器。',
    keywordMappings: serializeKeywordRules(OBSERVE_EVENT_RULES.balanced),
    activeEntryMapping: '按事业/安稳/独立可见准备度选择当前路线；进入路线后使用对应规划器并管理健康与互斥',
  },
];

const LEGACY_POLICY_META = [
  {
    id: 'random-seas', name: '随机看海', mode: 'auto', tieBreak: 'game RNG: presentTurn 后按原 nextRandom 从可执行可见选项中均匀抽取',
    optionRngUsed: false,
    description: '完全沿用 LocalDriver 看海：事件与选项均由原驱动随机决定；新规则下合法人生主动选项同样进入随机池。',
    keywordMappings: [], activeEntryMapping: '全部合法可见选项随机抽取',
  },
  {
    id: 'active-promotion', name: '主动追逐晋升', mode: 'manual', tieBreak: '原 M0 关键词平票取可见顺序靠前；新人生入口优先职业规划器',
    optionRngUsed: false,
    description: '沿用 M0 的可见标题/关键词偏好；新规则主动人生入口按职业路线规划器适配：准备、申请、评审、带队、合伙与专业/人脉积累。',
    keywordMappings: serializeKeywordRules(LEGACY_KEYWORD_RULES['active-promotion']),
    titlePreferences: serializeTitlePreferences('active-promotion'),
    activeEntryMapping: LEGACY_ACTIVE_ENTRY_MAPPING['active-promotion'],
  },
  {
    id: 'conservative', name: '稳健保守', mode: 'manual', tieBreak: '原 M0 关键词平票取可见顺序靠后；新人生入口优先安稳/健康规划器',
    optionRngUsed: false,
    description: '沿用 M0 的可见标题/关键词偏好；新规则主动人生入口按安稳、关系与精力规划器适配，回避互斥冒险。',
    keywordMappings: serializeKeywordRules(LEGACY_KEYWORD_RULES.conservative),
    titlePreferences: serializeTitlePreferences('conservative'),
    activeEntryMapping: LEGACY_ACTIVE_ENTRY_MAPPING.conservative,
  },
  {
    id: 'risk-seeking', name: '积极承担风险、追逐收益', mode: 'manual', tieBreak: '原 M0 关键词平票取可见顺序靠前；新人生入口优先可见即时收益',
    optionRngUsed: false,
    description: '沿用 M0 的可见标题/关键词偏好；新规则主动人生入口优先可见即时现金收益，忽略长期风险。',
    keywordMappings: serializeKeywordRules(LEGACY_KEYWORD_RULES['risk-seeking']),
    titlePreferences: serializeTitlePreferences('risk-seeking'),
    activeEntryMapping: LEGACY_ACTIVE_ENTRY_MAPPING['risk-seeking'],
  },
];

export function getStrategyDefinitions(policyIds) {
  const observe = new Map(OBSERVE_POLICY_META.map((item) => [item.id, item]));
  const legacy = new Map(LEGACY_POLICY_META.map((item) => [item.id, item]));
  return Object.fromEntries(policyIds.map((id) => [id, observe.get(id) ?? legacy.get(id)]));
}

export function getPolicyMeta(policyId) {
  return OBSERVE_POLICY_META.find((item) => item.id === policyId)
    ?? LEGACY_POLICY_META.find((item) => item.id === policyId)
    ?? null;
}

// ---------------------------------------------------------------------------
// 批量模拟:与 GameSession 相同的手动/看海路径,但直接走引擎权威结算以支持 1800 局
// ---------------------------------------------------------------------------

const SIM_DRIVER = new LocalDriver();
SIM_DRIVER.setLifeRules(simRules, urbanLifePriority);

function round(value, digits) {
  return Number(value.toFixed(digits));
}

function rate(numerator, denominator) {
  return denominator === 0 ? null : round(numerator / denominator, 6);
}

function stageLabel(index) {
  return `${index} ${scenario.realms[index] ?? '未知'}`;
}

function endingTitleOf(state) {
  return /^【([^】]+)】/.exec(state.ending ?? '')?.[1] ?? null;
}

function achievedRoutes(state) {
  const outcomes = state.life?.outcomes ?? [];
  const achieved = (id) => outcomes.some((item) => item.id === id && item.result === 'achieved');
  const title = endingTitleOf(state);
  return {
    career: achieved('out-career') || title === '合伙人之路',
    stable: achieved('out-stable') || title === '安稳人生',
    independent: achieved('out-independent') || title === '独立之路',
  };
}

function classifyExit(state) {
  if (state.status === 'playing') {
    return {
      exitReason: 'still-playing', route: 'none', m0Outcome: 'still-playing',
      unexpectedDeath: false, endingTitle: null,
    };
  }
  const routes = achievedRoutes(state);
  const route = routes.career ? 'career-achieved'
    : routes.stable ? 'stable-achieved'
      : routes.independent ? 'independent-achieved' : 'none';
  const player = state.characters[state.playerId];
  const endingTitle = endingTitleOf(state);
  const unexpectedDeath = route === 'none'
    && (endingTitle === '陨落' || player.stats.health <= 0);
  const exitReason = route !== 'none' ? route : unexpectedDeath ? 'unexpected-death' : 'normal-exit';
  const m0Outcome = route === 'career-achieved' ? 'target-achieved'
    : unexpectedDeath ? 'unexpected-death' : 'normal-exit';
  return { exitReason, route, m0Outcome, unexpectedDeath, endingTitle };
}

function visibleSnapshot(state) {
  const player = state.characters[state.playerId];
  const life = visibleLifeState(state);
  return {
    turn: state.turn, status: state.status,
    stats: Object.fromEntries(STAT_KEYS.map((key) => [key, player.stats[key]])),
    realmIndex: player.realmIndex, realm: scenario.realms[player.realmIndex] ?? '',
    age: player.age, year: state.year, month: state.month ?? 1, week: state.week ?? 1,
    ...(life ? { life } : {}),
    relationships: Object.values(state.characters)
      .filter((character) => character.id !== state.playerId && character.affinity !== undefined)
      .map((character) => ({ name: character.name, affinity: character.affinity })),
  };
}

function initialGameState(seed) {
  const state = createGame(scenario, 'local', seed, { storyEvents: true, phase1Rules: true });
  return { ...state, autoPlay: false, timeUnit: 'month', week: 1 };
}

function summarizeRun(policyId, seed, state, initialStats, peakStage, accum, lastAction) {
  const player = state.characters[state.playerId];
  const playerId = state.playerId;
  const exit = classifyExit(state);
  const finalStats = Object.fromEntries(STAT_KEYS.map((key) => [key, player.stats[key]]));
  const flags = [...state.flags].filter((flag) =>
    ['proven-skill', 'promoted', 'lead', 'partner', 'laid-off', 'independent', 'referral-accepted'].includes(flag));
  const offeredOpps = new Set(accum.offeredOpps);
  const offeredOppTurns = { ...accum.offeredOppTurns };
  for (const opp of state.life?.opportunities ?? []) {
    if (opp.status === 'offered') offeredOpps.add(opp.id);
  }
  const competitions = (state.life?.competitions ?? []).map((item) => ({
    opportunityId: item.opportunityId, outcome: item.outcome ?? 'pending', reason: item.reason ?? null,
  }));
  const npcOutcomes = {};
  for (const plan of state.life?.npcPlans ?? []) {
    npcOutcomes[plan.npcId] = plan.outcome ?? 'pending';
  }
  return {
    policyId, seed, status: state.status,
    turns: state.turn, ended: state.status === 'ended',
    reachedTurnLimit: state.turn === accum.maxTurns,
    peakStage, finalStage: player.realmIndex,
    initialStats: { ...initialStats }, finalStats, flags,
    ...exit,
    ending: state.ending ?? null,
    endingRank: state.endingRank ?? null,
    finalDebt: state.life?.debt ?? 0,
    lastAction,
    rest: {
      voluntaryRestActions: accum.voluntaryRestActions,
      forcedRestTurns: accum.forcedRestTurns,
      restActions: accum.voluntaryRestActions + accum.forcedRestTurns,
      overworkEntries: accum.overworkEntries,
      overworkTurns: accum.overworkTurns,
      healthRecoveredByForcedRest: accum.healthRecoveredByForcedRest,
      healthRecoveredByVoluntaryRest: accum.healthRecoveredByVoluntaryRest,
      forcedRestRuns: accum.forcedRestTurns > 0 ? 1 : 0,
      overworkRuns: accum.overworkEntries > 0 ? 1 : 0,
    },
    offeredOpps: [...offeredOpps].sort(),
    offeredOppTurns,
    competitions,
    npcOutcomes,
    finalWork: state.life?.work ?? null,
  };
}

async function simulateRun(policyId, seed, maxTurns, capture) {
  const meta = getPolicyMeta(policyId);
  if (!meta) throw new Error(`未知策略 ${policyId}`);
  const mode = meta.mode;
  let state = initialGameState(seed);
  const initialStats = Object.fromEntries(STAT_KEYS.map((key) => [key, state.characters[state.playerId].stats[key]]));
  let peakStage = state.characters[state.playerId].realmIndex;
  const optionRng = createOptionRng(seed, policyId);
  const accum = {
    maxTurns,
    voluntaryRestActions: 0,
    forcedRestTurns: 0,
    overworkEntries: 0,
    overworkTurns: 0,
    healthRecoveredByForcedRest: 0,
    healthRecoveredByVoluntaryRest: 0,
    offeredOpps: new Set(),
    offeredOppTurns: {},
  };
  const traceTurns = [];
  const capturedStates = capture ? [] : undefined;
  let lastAction = null;
  while (state.status === 'playing' && state.turn < maxTurns) {
    for (const opp of state.life?.opportunities ?? []) {
      if (opp.status !== 'offered') continue;
      accum.offeredOpps.add(opp.id);
      accum.offeredOppTurns[opp.id] = (accum.offeredOppTurns[opp.id] ?? 0) + 1;
    }
    const { presentation, nextRngState } = await SIM_DRIVER.presentTurn(state, scenario);
    const working = { ...state, pending: presentation, rngState: nextRngState };
    // presentTurn/withLifeOffers 已按权威 check 过滤人生选项;这里不再重复门控。
    const executable = presentation.choices;
    if (executable.length === 0) {
      throw new Error(`${policyId} seed ${seed}: 没有可执行的可见选项`);
    }
    const view = (mode === 'manual' || capture) ? buildVisibleView(state, presentation, simRules) : null;
    let selected;
    let optionNextRngState;
    if (mode === 'auto') {
      const draw = nextRandom(nextRngState);
      optionNextRngState = draw.nextState;
      selected = executable[Math.floor(draw.value * executable.length)];
    } else {
      const selectedId = choosePolicyAction(policyId, view, optionRng);
      selected = executable.find((choice) => choice.id === selectedId);
      if (!selected) {
        throw new Error(`${policyId} seed ${seed}: 策略选择了不在合法可见选项中的 ${selectedId}`);
      }
    }
    if (!selected) throw new Error(`${policyId} seed ${seed}: 抽取失败`);
    const healthBefore = state.characters[state.playerId].stats.health;
    const workBefore = state.life?.work;
    const lifeChoice = isLifeChoiceId(selected.id);
    lastAction = {
      source: lifeChoice ? 'life-action' : 'event-choice',
      choiceId: selected.id,
      label: selected.label,
      eventId: lifeChoice ? null : (presentation.eventId ?? null),
      eventTitle: lifeChoice ? null : (presentation.title ?? null),
    };
    let nextState;
    if (lifeChoice) {
      const settled = settleLifeCommand(working, simRules, {
        runId: working.runId ?? '', turn: working.turn,
        eventId: presentation.eventId ?? '', choiceId: selected.id,
      }, scenario);
      if (!settled.ok) throw new Error(`${policyId} seed ${seed}: ${settled.reason}`);
      nextState = settled.state;
      // 看海与 GameSession.stepAuto 相同:选项 RNG 的下一状态在人生结算后写回。
      if (mode === 'auto') nextState = { ...nextState, rngState: optionNextRngState };
    } else if (mode === 'auto') {
      nextState = applyAutoTurn(working, {
        eventId: presentation.eventId, title: presentation.title, narration: presentation.narration,
        label: selected.label, outcome: selected.outcomeText, effect: selected.effect,
      }, optionNextRngState, scenario);
    } else {
      nextState = applyChoice(working, selected, nextRngState, scenario);
    }
    if (nextState.life && nextState.turn > state.turn) urbanLifeRules.afterTurn?.(nextState);

    const healthAfter = nextState.characters[nextState.playerId].stats.health;
    if (selected.id === REST_CHOICE_ID) {
      accum.forcedRestTurns += 1;
      if (healthAfter > healthBefore) accum.healthRecoveredByForcedRest += healthAfter - healthBefore;
    }
    if (selected.id === 'life:maintain-health') {
      accum.voluntaryRestActions += 1;
      if (healthAfter > healthBefore) accum.healthRecoveredByVoluntaryRest += healthAfter - healthBefore;
    }
    const workAfter = nextState.life?.work;
    if (workAfter === 'overwork' && workBefore !== 'overwork') accum.overworkEntries += 1;
    if (workAfter === 'overwork') accum.overworkTurns += 1;
    peakStage = Math.max(peakStage, nextState.characters[nextState.playerId].realmIndex);

    if (capture) {
      const visibleOrder = view.choices.map((choice) => ({ id: choice.id, label: choice.label }));
      const selectedIndex = visibleOrder.findIndex((choice) => choice.id === selected.id);
      if (selectedIndex < 0) throw new Error(`${policyId} seed ${seed}: 轨迹选择不在可见顺序中`);
      traceTurns.push({
        turn: nextState.turn,
        eventTitle: presentation.title,
        visibleOrder,
        selectedIndex,
        selectedId: selected.id,
        selectedLabel: selected.label,
        after: visibleSnapshot(nextState),
      });
    }
    if (capture) capturedStates.push(nextState);
    state = nextState;
  }
  accum.offeredOpps = new Set([...accum.offeredOpps]);
  const summary = summarizeRun(policyId, seed, state, initialStats, peakStage, accum, lastAction);
  const trace = capture ? {
    policyId, seed, reason: null, exitReason: summary.exitReason, route: summary.route,
    turns: traceTurns,
    final: {
      status: state.status, turns: state.turn, ending: state.ending ?? null,
      endingTitle: summary.endingTitle, endingRank: state.endingRank ?? null,
      route: summary.route,
      outcomes: (state.life?.outcomes ?? []).map((item) => ({
        id: item.id, routeId: item.routeId, result: item.result,
      })),
    },
  } : undefined;
  return { summary, trace, finalState: state, ...(capture ? { states: capturedStates } : {}) };
}

/** 测试/复核辅助:不改变主模拟路径,只暴露固定种子初始状态与逐回合完整状态。 */
export function createObservationInitialState(seed) {
  return initialGameState(seed);
}

export async function simulateSeedForCheck(policyId, seed, maxTurns, capture = true) {
  return await simulateRun(policyId, seed, maxTurns, capture);
}

function sortedCounts(map) {
  return Object.fromEntries(
    [...map.entries()].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  );
}

function emptyOutcomeCounts(keys) {
  return Object.fromEntries(keys.map((key) => [key, 0]));
}

function numericHistogram(values) {
  const counts = new Map();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Object.fromEntries([...counts.entries()]
    .sort((left, right) => left[0] - right[0])
    .map(([value, count]) => [String(value), count]));
}

function medianOf(values) {
  if (values.length === 0) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : round((sorted[middle - 1] + sorted[middle]) / 2, 1);
}

function rankDistributionOf(summaries) {
  const counts = new Map();
  for (const summary of summaries) {
    const rank = summary.endingRank?.rank ?? 'none';
    counts.set(rank, (counts.get(rank) ?? 0) + 1);
  }
  return sortedCounts(counts);
}

function successBucket(summaries) {
  return {
    successRuns: summaries.length,
    medianTurns: medianOf(summaries.map((summary) => summary.turns)),
    turnHistogram: numericHistogram(summaries.map((summary) => summary.turns)),
    endingRankDistribution: rankDistributionOf(summaries),
  };
}

/** 每路线有效完成局:样本数、回合直方图/中位数、负债封顶拆分、未完成分列。 */
function buildRouteCompletion(summaries) {
  const routes = [
    ['career', 'career-achieved'],
    ['stable', 'stable-achieved'],
    ['independent', 'independent-achieved'],
  ];
  return Object.fromEntries(routes.map(([routeId, exitReason]) => {
    const successes = summaries.filter((summary) => summary.route === exitReason);
    const debtCapped = successes.filter((summary) => summary.finalDebt > 0);
    const debtFree = successes.filter((summary) => summary.finalDebt === 0);
    const incomplete = summaries.filter((summary) => summary.route !== exitReason);
    const incompleteMap = new Map();
    for (const summary of incomplete) {
      incompleteMap.set(summary.exitReason, (incompleteMap.get(summary.exitReason) ?? 0) + 1);
    }
    const all = successBucket(successes);
    const capped = successBucket(debtCapped);
    const free = successBucket(debtFree);
    return [routeId, {
      denominator: summaries.length,
      successRuns: all.successRuns,
      medianTurns: all.medianTurns,
      turnHistogram: all.turnHistogram,
      endingRankDistribution: all.endingRankDistribution,
      debtCappedSuccessRuns: capped.successRuns,
      debtCappedMedianTurns: capped.medianTurns,
      debtCappedTurnHistogram: capped.turnHistogram,
      debtCappedEndingRankDistribution: capped.endingRankDistribution,
      debtFreeSuccessRuns: free.successRuns,
      debtFreeMedianTurns: free.medianTurns,
      debtFreeTurnHistogram: free.turnHistogram,
      debtFreeEndingRankDistribution: free.endingRankDistribution,
      incompleteRuns: incomplete.length,
      incompleteByExitReason: sortedCounts(incompleteMap),
    }];
  }));
}

/** 退场直接触发事件/选择归因；保持原定分母并与早退保守口径并列。 */
function buildExitAttribution(summaries) {
  const categoryCounts = {
    'route-achieved': 0,
    'voluntary-resignation': 0,
    unemployment: 0,
    'unexpected-death': 0,
    'other-normal-exit': 0,
    'not-ended': 0,
  };
  const triggers = new Map();
  let endedRuns = 0;
  for (const summary of summaries) {
    let category;
    if (!summary.ended) {
      category = 'not-ended';
    } else {
      endedRuns += 1;
      if (summary.route !== 'none') category = 'route-achieved';
      else if (summary.exitReason === 'unexpected-death') category = 'unexpected-death';
      else if (summary.flags.includes('laid-off')) {
        category = summary.lastAction?.source === 'life-action' && summary.lastAction.choiceId === 'life:resign'
          ? 'voluntary-resignation' : 'unemployment';
      } else category = 'other-normal-exit';
      const action = summary.lastAction;
      if (action) {
        const key = [action.source, action.eventId ?? '', action.choiceId, action.label].join('|');
        const existing = triggers.get(key) ?? {
          source: action.source, eventId: action.eventId, eventTitle: action.eventTitle,
          choiceId: action.choiceId, label: action.label, count: 0,
        };
        existing.count += 1;
        triggers.set(key, existing);
      }
    }
    categoryCounts[category] += 1;
  }
  const directTriggerCounts = [...triggers.values()].sort((left, right) =>
    right.count - left.count
    || String(left.source).localeCompare(String(right.source))
    || String(left.eventId ?? '').localeCompare(String(right.eventId ?? ''))
    || String(left.choiceId).localeCompare(String(right.choiceId)));
  const earlyNonRouteExitRuns = summaries.filter((summary) =>
    summary.ended && !summary.reachedTurnLimit && summary.route === 'none').length;
  return {
    denominator: summaries.length,
    endedRuns,
    notEndedRuns: summaries.length - endedRuns,
    categoryCounts,
    directTriggerCounts,
    earlyNonRouteExitRuns,
    earlyNonRouteExitRate: rate(earlyNonRouteExitRuns, summaries.length),
    unexpectedDeathRuns: categoryCounts['unexpected-death'],
    unexpectedDeathRate: rate(categoryCounts['unexpected-death'], summaries.length),
    conservative: {
      earlyNonRouteExitRuns,
      earlyNonRouteExitRate: rate(earlyNonRouteExitRuns, summaries.length),
      unexpectedDeathRuns: categoryCounts['unexpected-death'],
      unexpectedDeathRate: rate(categoryCounts['unexpected-death'], summaries.length),
      voluntaryResignationRuns: categoryCounts['voluntary-resignation'],
      unemploymentRuns: categoryCounts.unemployment,
    },
  };
}

function randomSeasAttribution(policies) {
  const policy = policies.find((item) => item.id === 'random-seas');
  if (!policy) return null;
  return {
    policyId: 'random-seas',
    denominator: policy.runs,
    outcomeCounts: policy.outcomeCounts,
    exitReasonCounts: policy.exitReasonCounts,
    earlyExitRuns: policy.earlyExitRuns,
    earlyExitRate: policy.earlyExitRate,
    earlyNonRouteExitRuns: policy.earlyNonRouteExitRuns,
    earlyNonRouteExitRate: policy.earlyNonRouteExitRate,
    conservativeTarget: {
      threshold: 0.2,
      originalMetric: 'unexpected-death',
      originalRate: policy.outcomeRates['unexpected-death'],
      originalShortfall: policy.outcomeRates['unexpected-death'] >= 0.2,
      conservativeMetric: 'early-non-route-exit',
      conservativeRate: policy.earlyNonRouteExitRate,
      conservativeShortfall: policy.earlyNonRouteExitRate >= 0.2,
    },
    ...policy.exitAttribution,
  };
}

function aggregatePolicy(policyId, summaries, traces, maxTurns) {
  const meta = getPolicyMeta(policyId);
  const outcomeCounts = emptyOutcomeCounts(M0_OUTCOME_KEYS);
  const exitReasonCounts = emptyOutcomeCounts(EXIT_REASON_KEYS);
  const routeOutcomeCounts = emptyOutcomeCounts(ROUTE_OUTCOME_KEYS);
  const endingTypeCounts = new Map();
  const finalStageCounts = new Map();
  const peakStageCounts = new Map();
  const routeFlagCounts = new Map();
  const endingRankCounts = new Map();
  const standardFlags = ['proven-skill', 'promoted', 'lead', 'partner', 'laid-off'];
  let endedRuns = 0;
  let reachedTurnLimitRuns = 0;
  let turns = 0;
  let endingScoreSum = 0;
  let endingScoreRuns = 0;
  const initialStatSums = Object.fromEntries(STAT_KEYS.map((key) => [key, 0]));
  const finalStatSums = Object.fromEntries(STAT_KEYS.map((key) => [key, 0]));
  const rest = {
    voluntaryRestActions: 0, forcedRestTurns: 0, restActions: 0,
    overworkEntries: 0, overworkRuns: 0, overworkTurns: 0, forcedRestRuns: 0,
    healthRecoveredByForcedRest: 0, healthRecoveredByVoluntaryRest: 0,
  };
  const offeredOppRuns = new Map();
  const offeredOppTurns = new Map();
  const competitionOutcomes = { player: 0, 'other-actor': 0, failed: 0, abandoned: 0, pending: 0 };
  const competitionReasons = new Map();
  const competitionRuns = new Set();
  const npcOutcomes = {};
  const finalWorkCounts = new Map();
  const deathWitnesses = [];
  const overworkWitnesses = [];
  const forcedRestWitnesses = [];

  for (const summary of summaries) {
    turns += summary.turns;
    if (summary.ended) endedRuns += 1;
    if (summary.turns === maxTurns) reachedTurnLimitRuns += 1;
    outcomeCounts[summary.m0Outcome] += 1;
    exitReasonCounts[summary.exitReason] += 1;
    routeOutcomeCounts[summary.route] += 1;
    endingTypeCounts.set(summary.endingTitle ?? '进行中',
      (endingTypeCounts.get(summary.endingTitle ?? '进行中') ?? 0) + 1);
    finalStageCounts.set(stageLabel(summary.finalStage), (finalStageCounts.get(stageLabel(summary.finalStage)) ?? 0) + 1);
    peakStageCounts.set(stageLabel(summary.peakStage), (peakStageCounts.get(stageLabel(summary.peakStage)) ?? 0) + 1);
    for (const flag of standardFlags) {
      if (summary.flags.includes(flag)) routeFlagCounts.set(flag, (routeFlagCounts.get(flag) ?? 0) + 1);
    }
    for (const key of STAT_KEYS) {
      initialStatSums[key] += summary.initialStats[key];
      finalStatSums[key] += summary.finalStats[key];
    }
    if (summary.endingRank) {
      endingRankCounts.set(summary.endingRank.rank, (endingRankCounts.get(summary.endingRank.rank) ?? 0) + 1);
      endingScoreSum += summary.endingRank.score;
      endingScoreRuns += 1;
    }
    for (const key of Object.keys(rest)) rest[key] += summary.rest[key];
    for (const oppId of summary.offeredOpps) {
      offeredOppRuns.set(oppId, (offeredOppRuns.get(oppId) ?? 0) + 1);
    }
    for (const [oppId, count] of Object.entries(summary.offeredOppTurns)) {
      offeredOppTurns.set(oppId, (offeredOppTurns.get(oppId) ?? 0) + count);
    }
    if (summary.competitions.length > 0) competitionRuns.add(summary.seed);
    for (const competition of summary.competitions) {
      const key = competition.outcome in competitionOutcomes ? competition.outcome : 'pending';
      competitionOutcomes[key] += 1;
      if (competition.reason) competitionReasons.set(competition.reason, (competitionReasons.get(competition.reason) ?? 0) + 1);
    }
    for (const [npcId, outcome] of Object.entries(summary.npcOutcomes)) {
      npcOutcomes[npcId] ??= {};
      npcOutcomes[npcId][outcome] = (npcOutcomes[npcId][outcome] ?? 0) + 1;
    }
    finalWorkCounts.set(summary.finalWork ?? 'unknown', (finalWorkCounts.get(summary.finalWork ?? 'unknown') ?? 0) + 1);
    if (summary.unexpectedDeath && deathWitnesses.length < 6) {
      deathWitnesses.push({ seed: summary.seed, turn: summary.turns, ending: summary.ending, finalHealth: summary.finalStats.health });
    }
    if (summary.rest.overworkEntries > 0 && overworkWitnesses.length < 6) {
      overworkWitnesses.push({ seed: summary.seed, entries: summary.rest.overworkEntries, forcedRestTurns: summary.rest.forcedRestTurns });
    }
    if (summary.rest.forcedRestTurns > 0 && forcedRestWitnesses.length < 6) {
      forcedRestWitnesses.push({ seed: summary.seed, forcedRestTurns: summary.rest.forcedRestTurns, overworkEntries: summary.rest.overworkEntries });
    }
  }

  const runs = summaries.length;
  const routeCompletion = buildRouteCompletion(summaries);
  const exitAttribution = buildExitAttribution(summaries);
  const earlyExitSummaries = summaries.filter((summary) => summary.ended && summary.turns < maxTurns);
  const earlyNonRouteExitSummaries = earlyExitSummaries.filter((summary) => summary.route === 'none');
  const earlyExitReasonCounts = emptyOutcomeCounts(EXIT_REASON_KEYS.filter((key) => key !== 'still-playing'));
  for (const summary of earlyExitSummaries) earlyExitReasonCounts[summary.exitReason] += 1;
  const initialStatsAvg = Object.fromEntries(
    STAT_KEYS.map((key) => [key, round(initialStatSums[key] / runs, 4)]),
  );
  const finalStatsAvg = Object.fromEntries(
    STAT_KEYS.map((key) => [key, round(finalStatSums[key] / runs, 4)]),
  );
  const statDeltaAvg = Object.fromEntries(
    STAT_KEYS.map((key) => [key, round((finalStatSums[key] - initialStatSums[key]) / runs, 4)]),
  );
  const finalStatTotalAvg = round(
    STAT_KEYS.reduce((sum, key) => sum + finalStatSums[key], 0) / runs, 4,
  );
  const initialStatTotalAvg = round(
    STAT_KEYS.reduce((sum, key) => sum + initialStatSums[key], 0) / runs, 4,
  );
  const restActionsTotal = rest.restActions;
  const restMetrics = {
    restActions: restActionsTotal,
    voluntaryRestActions: rest.voluntaryRestActions,
    forcedRestTurns: rest.forcedRestTurns,
    averageRestActionsPerRun: round(restActionsTotal / runs, 4),
    averageRestActionsPer100Turns: turns === 0 ? null : round((restActionsTotal / turns) * 100, 4),
    restActionRuns: summaries.filter((summary) => summary.rest.restActions > 0).length,
    overworkEntries: rest.overworkEntries,
    overworkRuns: rest.overworkRuns,
    overworkTurns: rest.overworkTurns,
    forcedRestRuns: rest.forcedRestRuns,
    healthRecoveredByForcedRest: rest.healthRecoveredByForcedRest,
    healthRecoveredByVoluntaryRest: rest.healthRecoveredByVoluntaryRest,
    healthRecoveredByRest: rest.healthRecoveredByForcedRest + rest.healthRecoveredByVoluntaryRest,
  };
  const policy = {
    id: policyId, name: meta.name, mode: meta.mode, description: meta.description,
    runs, turns, averageTurns: round(turns / runs, 4),
    endedRuns, reachedTurnLimitRuns,
    earlyExitRuns: earlyExitSummaries.length,
    earlyExitRate: rate(earlyExitSummaries.length, runs),
    earlyNonRouteExitRuns: earlyNonRouteExitSummaries.length,
    earlyNonRouteExitRate: rate(earlyNonRouteExitSummaries.length, runs),
    earlyExitReasonCounts,
    earlyExitReasonRates: Object.fromEntries(Object.entries(earlyExitReasonCounts).map(([key, count]) => [key, rate(count, runs)])),
    outcomeCounts,
    outcomeRates: Object.fromEntries(Object.entries(outcomeCounts).map(([key, count]) => [key, rate(count, runs)])),
    exitReasonCounts,
    exitReasonRates: Object.fromEntries(Object.entries(exitReasonCounts).map(([key, count]) => [key, rate(count, runs)])),
    routeOutcomeCounts,
    routeOutcomeRates: Object.fromEntries(Object.entries(routeOutcomeCounts).map(([key, count]) => [key, rate(count, runs)])),
    routeCompletion,
    exitAttribution,
    endingTypeDistribution: sortedCounts(endingTypeCounts),
    career: {
      finalStageDistribution: sortedCounts(finalStageCounts),
      peakStageDistribution: sortedCounts(peakStageCounts),
      routeFlagRuns: sortedCounts(routeFlagCounts),
    },
    actualGains: {
      initialStatsAvg, finalStatsAvg, statDeltaAvg,
      finalStatTotalAvg,
      statTotalDeltaAvg: round(finalStatTotalAvg - initialStatTotalAvg, 4),
      endingRankDistribution: sortedCounts(endingRankCounts),
      endingScoreAvg: endingScoreRuns === 0 ? null : round(endingScoreSum / endingScoreRuns, 2),
      endingScoreRuns,
    },
    restMetrics,
    lifeMetrics: {
      opportunityOfferedRuns: sortedCounts(offeredOppRuns),
      opportunityOfferedTurns: sortedCounts(offeredOppTurns),
      competitionOutcomes,
      competitionReasons: sortedCounts(competitionReasons),
      competitionRuns: competitionRuns.size,
      npcOutcomes,
      finalWorkDistribution: sortedCounts(finalWorkCounts),
    },
    witnesses: {
      deaths: deathWitnesses,
      overwork: overworkWitnesses,
      forcedRest: forcedRestWitnesses,
    },
    traces,
  };
  return policy;
}

function selectTraceSeeds(summaries) {
  const picks = [];
  const add = (summary, reason) => {
    if (!summary || picks.some((item) => item.seed === summary.seed)) return;
    picks.push({ seed: summary.seed, reason });
  };
  add(summaries[0], 'first-seed');
  const firstRoute = summaries.find((item) => item.route !== 'none');
  add(firstRoute, firstRoute?.route ?? 'route');
  const firstDeath = summaries.find((item) => item.exitReason === 'unexpected-death');
  add(firstDeath, 'unexpected-death');
  const firstOverwork = summaries.find((item) => item.rest.overworkEntries > 0);
  add(firstOverwork, 'overwork');
  return picks.slice(0, 4);
}

export async function runSimulationSet({
  policyIds, seedFrom, seedTo, maxTurns, includeTraces,
}) {
  const previousClone = globalThis.structuredClone;
  globalThis.structuredClone = fastCloneForSimulation;
  try {
    const summariesByPolicy = {};
    const policies = [];
    for (const policyId of policyIds) {
      const summaries = [];
      for (let seed = seedFrom; seed <= seedTo; seed += 1) {
        const { summary } = await simulateRun(policyId, seed, maxTurns, false);
        summaries.push(summary);
      }
      summariesByPolicy[policyId] = summaries;
      let traces = [];
      if (includeTraces) {
        for (const pick of selectTraceSeeds(summaries)) {
          const { trace } = await simulateRun(policyId, pick.seed, maxTurns, true);
          trace.reason = pick.reason;
          traces.push(trace);
        }
      }
      policies.push(aggregatePolicy(policyId, summaries, traces, maxTurns));
    }
    return { policies, summariesByPolicy };
  } finally {
    globalThis.structuredClone = previousClone;
  }
}

function setupInitialState(seed) {
  return initialGameState(seed);
}

function decisionBoundary(mode) {
  return {
    manualEntry: 'LocalDriver.presentTurn(life rules) -> buildVisibleView -> policy -> settleLifeCommand / applyChoice',
    autoEntry: 'LocalDriver.presentTurn(life rules) -> executable choices -> nextRandom(option, game RNG) -> settleLifeCommand / applyAutoTurn',
    manualVisibleFields: [
      'title', 'narration', 'actual visible choice order and labels', 'LifeOffer needs/costs/risks/goals',
      'player stats', 'realm', 'age', 'date', 'life cash/debt/work',
      'white-listed player commitments/goals/items and currently offered/accepted public opportunity windows',
      'public relationship affinity',
    ],
    forbiddenDecisionInputs: [
      'choice.effect', 'choice.outcomeText', 'eventId', 'flags', 'rngState', 'future events or future random draws',
      'npcPlans progress/outcome', 'causes', 'competitions internal fields',
      'evp-* future follow-up markers', 'event-specific/unknown commitments, goals, items or non-public opportunities',
    ],
    optionRng: 'manual heuristic tie/fallback uses independent mulberry32 seeded by seed + policyId; random-seas uses original game option RNG per M0/acceptance',
    observationBoundary: '观察层在决策之后读取完整状态，仅用于统计、轨迹和反例，不回流策略。',
    mode,
  };
}

export function buildSetup({
  policyIds, seedFrom, seedTo, maxTurns, mode,
}) {
  const initial = setupInitialState(seedFrom);
  const player = initial.characters[initial.playerId];
  const seedCount = seedTo - seedFrom + 1;
  const definitionsUsed = policyIds.filter((id) => getPolicyMeta(id)?.optionRngUsed);
  return {
    world: 'urban-life', mode: 'local', timeUnit: 'month', inheritance: false,
    storyEvents: true, urbanProjectLive: false, phase1Rules: true,
    seeds: { from: seedFrom, to: seedTo, count: seedCount, pairedAcrossPolicies: true },
    maxTurns,
    policyRuns: policyIds.length,
    totalRuns: policyIds.length * seedCount,
    initialStats: Object.fromEntries(STAT_KEYS.map((key) => [key, player.stats[key]])),
    initialAge: player.age, initialLifespan: player.lifespan,
    initialRealmIndex: player.realmIndex, initialRealm: scenario.realms[player.realmIndex] ?? '',
    initialDate: { year: initial.year, month: initial.month ?? 1, week: initial.week ?? 1 },
    startupFlags: [...initial.flags].sort(),
    decisionBoundary: decisionBoundary(mode),
    visibilityBoundary: {
      commitmentIds: [...VISIBLE_COMMITMENT_IDS],
      opportunityIds: [...VISIBLE_OPPORTUNITY_IDS],
      opportunityStatuses: ['offered', 'accepted'],
      goalIds: [...VISIBLE_GOAL_IDS],
      itemIds: [...VISIBLE_ITEM_IDS],
      note: '仅当前 UI 可解释的玩家状态进入策略；evp-* 未来回访码、事件专属义务/标记、未知隐藏项和未公开机会不进入。',
    },
    routeMetricNotes: {
      success: 'route-achieved runs, separated by finalDebt>0 (debt-capped) vs finalDebt=0 (debt-free)',
      incomplete: 'all other runs of that policy, split by exitReason; denominator is policy runs',
      debtCap: 'evaluateLifeRoutes caps S/A to B while finalDebt>0',
    },
    optionRng: {
      algorithm: 'mulberry32',
      seedDerivation: 'mulberry32((seed*0x9e3779b1) ^ fnv1a(policyId) ^ 0x6d2b79f5)',
      usedBy: definitionsUsed,
      notUsedBy: policyIds.filter((id) => !definitionsUsed.includes(id)),
    },
    observationBoundary: '观察层可读取完整状态、隐藏计划、因果/竞争与已选效果用于统计；不回流策略。',
    networkCalls: 0,
  };
}

export function buildStrategyComparison(policies) {
  const ids = policies.map((policy) => policy.id);
  const per = (getter) => Object.fromEntries(policies.map((policy) => [policy.id, getter(policy)]));
  return {
    pairedSeeds: { from: null, to: null, count: null },
    metrics: {
      targetAchievedRate: per((policy) => policy.outcomeRates['target-achieved']),
      normalExitRate: per((policy) => policy.outcomeRates['normal-exit']),
      stillPlayingRate: per((policy) => policy.outcomeRates['still-playing']),
      unexpectedDeathRate: per((policy) => policy.outcomeRates['unexpected-death']),
      averageTurns: per((policy) => policy.averageTurns),
      finalStatTotalAvg: per((policy) => policy.actualGains.finalStatTotalAvg),
      statTotalDeltaAvg: per((policy) => policy.actualGains.statTotalDeltaAvg),
      finalStatsAvg: per((policy) => policy.actualGains.finalStatsAvg),
      statDeltaAvg: per((policy) => policy.actualGains.statDeltaAvg),
      routeOutcomeRates: per((policy) => policy.routeOutcomeRates),
      earlyExitRate: per((policy) => policy.earlyExitRate),
      earlyNonRouteExitRate: per((policy) => policy.earlyNonRouteExitRate),
      averageRestActionsPer100Turns: per((policy) => policy.restMetrics.averageRestActionsPer100Turns),
    },
    policyOrder: ids,
  };
}

function diffObject(oldValue, newValue) {
  const left = oldValue ?? {};
  const right = newValue ?? {};
  const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort();
  return Object.fromEntries(keys.map((key) => {
    const oldNumber = typeof left[key] === 'number' ? left[key] : 0;
    const newNumber = typeof right[key] === 'number' ? right[key] : 0;
    return [key, {
      old: oldValue ? oldNumber : null,
      new: newValue ? newNumber : null,
      delta: oldValue && newValue ? round(newNumber - oldNumber, 6) : null,
    }];
  }));
}

function diffNumber(oldValue, newValue) {
  return {
    old: oldValue ?? null, new: newValue ?? null,
    delta: typeof oldValue === 'number' && typeof newValue === 'number' ? round(newValue - oldValue, 6) : null,
  };
}

function compareWithM0(m0, policies, m0File) {
  const oldPolicies = Object.fromEntries((m0.policies ?? []).map((policy) => [policy.id, policy]));
  const compared = Object.fromEntries(policies.map((policy) => {
    const oldPolicy = oldPolicies[policy.id];
    if (!oldPolicy) {
      return [policy.id, { available: false, new: {
        outcomeCounts: policy.outcomeCounts, averageTurns: policy.averageTurns,
        routeOutcomeCounts: policy.routeOutcomeCounts, exitReasonCounts: policy.exitReasonCounts,
      } }];
    }
    return [policy.id, {
      outcomeCounts: diffObject(oldPolicy.outcomeCounts, policy.outcomeCounts),
      outcomeRates: diffObject(oldPolicy.outcomeRates, policy.outcomeRates),
      averageTurns: diffNumber(oldPolicy.averageTurns, policy.averageTurns),
      reachedTurnLimitRuns: diffNumber(oldPolicy.reachedTurnLimitRuns, policy.reachedTurnLimitRuns),
      endingTypeDistribution: diffObject(oldPolicy.endingTypeDistribution, policy.endingTypeDistribution),
      career: {
        finalStageDistribution: diffObject(oldPolicy.career?.finalStageDistribution, policy.career.finalStageDistribution),
        peakStageDistribution: diffObject(oldPolicy.career?.peakStageDistribution, policy.career.peakStageDistribution),
        routeFlagRuns: diffObject(oldPolicy.career?.routeFlagRuns, policy.career.routeFlagRuns),
      },
      actualGains: {
        initialStatsAvg: diffObject(oldPolicy.actualGains?.initialStatsAvg, policy.actualGains.initialStatsAvg),
        finalStatsAvg: diffObject(oldPolicy.actualGains?.finalStatsAvg, policy.actualGains.finalStatsAvg),
        statDeltaAvg: diffObject(oldPolicy.actualGains?.statDeltaAvg, policy.actualGains.statDeltaAvg),
        finalStatTotalAvg: diffNumber(oldPolicy.actualGains?.finalStatTotalAvg, policy.actualGains.finalStatTotalAvg),
        statTotalDeltaAvg: diffNumber(oldPolicy.actualGains?.statTotalDeltaAvg, policy.actualGains.statTotalDeltaAvg),
        endingRankDistribution: diffObject(oldPolicy.actualGains?.endingRankDistribution, policy.actualGains.endingRankDistribution),
        endingScoreAvg: diffNumber(oldPolicy.actualGains?.endingScoreAvg, policy.actualGains.endingScoreAvg),
      },
      newMetrics: {
        routeOutcomeCounts: policy.routeOutcomeCounts,
        exitReasonCounts: policy.exitReasonCounts,
        restMetrics: policy.restMetrics,
      },
    }];
  }));
  return {
    baseline: {
      schema: m0.schema, task: m0.task, commit: m0.baseline?.commit,
      file: m0File, policyIds: Object.keys(oldPolicies),
    },
    policies: compared,
  };
}

function runPerformance(summary) {
  const rankScore = { S: 5, A: 4, B: 3, C: 2, D: 1 }[summary.endingRank?.rank] ?? 0;
  const score = summary.endingRank?.score ?? 0;
  return (summary.route !== 'none' ? 1000 : 0) + score + rankScore;
}

function buildCounterexamples(policies, summariesByPolicy) {
  const byId = Object.fromEntries(policies.map((policy) => [policy.id, policy]));
  const all = (policyId) => summariesByPolicy[policyId] ?? [];
  const targetShortfalls = {};
  if (byId.career) {
    const misses = all('career').filter((summary) => summary.exitReason !== 'career-achieved');
    targetShortfalls.career = {
      threshold: 0.8, rate: byId.career.outcomeRates['target-achieved'],
      shortfall: byId.career.outcomeRates['target-achieved'] < 0.8,
      seeds: misses.slice(0, 10).map((summary) => ({ seed: summary.seed, exitReason: summary.exitReason })),
    };
  }
  if (byId['random-seas']) {
    const runs = all('random-seas');
    const deaths = runs.filter((summary) => summary.exitReason === 'unexpected-death');
    const unexpectedDeathRate = byId['random-seas'].outcomeRates['unexpected-death'];
    const earlyNonRouteExitRate = byId['random-seas'].earlyNonRouteExitRate;
    targetShortfalls['random-seas'] = {
      threshold: 0.2,
      rate: earlyNonRouteExitRate,
      unexpectedDeathRate,
      earlyNonRouteExitRate,
      earlyExitRate: byId['random-seas'].earlyExitRate,
      shortfall: unexpectedDeathRate >= 0.2 || earlyNonRouteExitRate >= 0.2,
      seeds: deaths.slice(0, 10).map((summary) => ({ seed: summary.seed, turn: summary.turns })),
      earlyExitSeeds: runs
        .filter((summary) => summary.ended && !summary.reachedTurnLimit)
        .slice(0, 10)
        .map((summary) => ({ seed: summary.seed, exitReason: summary.exitReason, turns: summary.turns })),
    };
  }
  if (byId.balanced) {
    const over = all('balanced').filter((summary) => summary.rest.restActions > 10);
    targetShortfalls.balancedRest = {
      threshold: 10,
      averageRestActionsPer100Turns: byId.balanced.restMetrics.averageRestActionsPer100Turns,
      averageRestActionsPerRun: byId.balanced.restMetrics.averageRestActionsPerRun,
      shortfall: (byId.balanced.restMetrics.averageRestActionsPer100Turns ?? 0) > 10,
      seeds: over.slice(0, 10).map((summary) => ({ seed: summary.seed, restActions: summary.rest.restActions })),
    };
  }
  const unexpectedDeathSeeds = [];
  for (const policy of policies) {
    for (const summary of all(policy.id)) {
      if (summary.exitReason === 'unexpected-death' && unexpectedDeathSeeds.length < 12) {
        unexpectedDeathSeeds.push({ policy: policy.id, seed: summary.seed, turn: summary.turns, endingTitle: summary.endingTitle });
      }
    }
  }
  const overworkSeeds = [];
  const forcedRestSeeds = [];
  for (const policy of policies) {
    for (const summary of all(policy.id)) {
      if (summary.rest.overworkEntries > 0 && overworkSeeds.length < 12) {
        overworkSeeds.push({ policy: policy.id, seed: summary.seed, entries: summary.rest.overworkEntries, turns: summary.turns });
      }
      if (summary.rest.forcedRestTurns > 0 && forcedRestSeeds.length < 12) {
        forcedRestSeeds.push({ policy: policy.id, seed: summary.seed, forcedRestTurns: summary.rest.forcedRestTurns, turns: summary.turns });
      }
    }
  }
  const fixedVsBalanced = [];
  if (byId.balanced) {
    const balancedRuns = new Map(all('balanced').map((summary) => [summary.seed, summary]));
    for (const fixedId of ['fixed-first', 'fixed-last', 'immediate-gain']) {
      if (!byId[fixedId]) continue;
      const fixedRuns = all(fixedId);
      const wins = [];
      let pairedWins = 0;
      let pairedLosses = 0;
      let pairedTies = 0;
      for (const summary of fixedRuns) {
        const balanced = balancedRuns.get(summary.seed);
        if (!balanced) continue;
        const delta = runPerformance(summary) - runPerformance(balanced);
        if (delta > 0) {
          pairedWins += 1;
          if (wins.length < 8) wins.push({ seed: summary.seed, fixed: summary.exitReason, balanced: balanced.exitReason });
        } else if (delta < 0) pairedLosses += 1;
        else pairedTies += 1;
      }
      const routeKeys = ['career-achieved', 'stable-achieved', 'independent-achieved'];
      const fixedCounts = byId[fixedId].routeOutcomeCounts;
      const balancedCounts = byId.balanced.routeOutcomeCounts;
      const fixedDeaths = byId[fixedId].outcomeCounts['unexpected-death'];
      const balancedDeaths = byId.balanced.outcomeCounts['unexpected-death'];
      const noWorse = routeKeys.every((key) => fixedCounts[key] >= balancedCounts[key]) && fixedDeaths <= balancedDeaths;
      const strictlyBetter = routeKeys.some((key) => fixedCounts[key] > balancedCounts[key]) || fixedDeaths < balancedDeaths;
      fixedVsBalanced.push({
        policy: fixedId,
        fixedRouteCompleted: routeKeys.reduce((sum, key) => sum + fixedCounts[key], 0),
        balancedRouteCompleted: routeKeys.reduce((sum, key) => sum + balancedCounts[key], 0),
        fixedUnexpectedDeaths: fixedDeaths,
        balancedUnexpectedDeaths: balancedDeaths,
        dominatesBalanced: noWorse && strictlyBetter,
        pairedWins, pairedLosses, pairedTies, examples: wins,
      });
    }
  }
  return { targetShortfalls, unexpectedDeathSeeds, overworkSeeds, forcedRestSeeds, fixedVsBalanced };
}

function buildTotals(policies) {
  const totals = {
    policies: policies.length,
    runs: 0, turns: 0, endingRuns: 0,
    outcomeCounts: emptyOutcomeCounts(M0_OUTCOME_KEYS),
    exitReasonCounts: emptyOutcomeCounts(EXIT_REASON_KEYS),
    routeOutcomeCounts: emptyOutcomeCounts(ROUTE_OUTCOME_KEYS),
  };
  for (const policy of policies) {
    totals.runs += policy.runs;
    totals.turns += policy.turns;
    totals.endingRuns += policy.endedRuns;
    for (const key of M0_OUTCOME_KEYS) totals.outcomeCounts[key] += policy.outcomeCounts[key];
    for (const key of EXIT_REASON_KEYS) totals.exitReasonCounts[key] += policy.exitReasonCounts[key];
    for (const key of ROUTE_OUTCOME_KEYS) totals.routeOutcomeCounts[key] += policy.routeOutcomeCounts[key];
  }
  totals.outcomeRates = Object.fromEntries(Object.entries(totals.outcomeCounts).map(([key, count]) => [key, rate(count, totals.runs)]));
  totals.exitReasonRates = Object.fromEntries(Object.entries(totals.exitReasonCounts).map(([key, count]) => [key, rate(count, totals.runs)]));
  return totals;
}

export async function buildObserveOutput({
  policyIds = OBSERVE_POLICY_IDS, seedFrom = DEFAULT_SEED_FROM, seedTo = DEFAULT_SEED_TO,
  maxTurns = OBSERVE_MAX_TURNS, includeTraces = true,
} = {}) {
  const { policies, summariesByPolicy } = await runSimulationSet({
    policyIds, seedFrom, seedTo, maxTurns, includeTraces,
  });
  const strategyComparison = buildStrategyComparison(policies);
  strategyComparison.pairedSeeds = { from: seedFrom, to: seedTo, count: seedTo - seedFrom + 1 };
  return {
    schema: 'phase1-m24-observe',
    task: 'ty8hih',
    baseline: {
      commit: BASELINE_COMMIT, branch: BASELINE_BRANCH,
      packageVersion: PACKAGE_VERSION, scenarioId: scenario.id,
    },
    setup: buildSetup({ policyIds, seedFrom, seedTo, maxTurns, mode: 'nine-strategy-observation' }),
    strategyDefinitions: getStrategyDefinitions(policyIds),
    policies,
    strategyComparison,
    randomSeasExitAttribution: randomSeasAttribution(policies),
    totals: buildTotals(policies),
    counterexamples: buildCounterexamples(policies, summariesByPolicy),
  };
}

export async function buildCompareOutput({
  policyIds = COMPARE_POLICY_IDS, seedFrom = DEFAULT_SEED_FROM, seedTo = DEFAULT_SEED_TO,
  maxTurns = COMPARE_MAX_TURNS, includeTraces = true,
  m0Path = resolve(ROOT, 'docs/phase1/m0-baseline.json'),
} = {}) {
  const m0 = JSON.parse(readFileSync(m0Path, 'utf8'));
  const { policies, summariesByPolicy } = await runSimulationSet({
    policyIds, seedFrom, seedTo, maxTurns, includeTraces,
  });
  const comparison = compareWithM0(m0, policies, m0Path);
  return {
    schema: 'phase1-m24-compare',
    task: 'ty8hih',
    baseline: {
      commit: BASELINE_COMMIT, branch: BASELINE_BRANCH,
      packageVersion: PACKAGE_VERSION, scenarioId: scenario.id,
    },
    setup: buildSetup({ policyIds, seedFrom, seedTo, maxTurns, mode: '50-turn-adapted-comparison' }),
    strategyDefinitions: getStrategyDefinitions(policyIds),
    m0Comparison: comparison,
    policies,
    strategyComparison: {
      ...buildStrategyComparison(policies),
      pairedSeeds: { from: seedFrom, to: seedTo, count: seedTo - seedFrom + 1 },
    },
    randomSeasExitAttribution: randomSeasAttribution(policies),
    totals: buildTotals(policies),
    counterexamples: buildCounterexamples(policies, summariesByPolicy),
  };
}
