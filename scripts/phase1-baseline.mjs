#!/usr/bin/env node
/**
 * Phase 1 M0 都市四策基准。
 *
 * 用法（在固定基线工作树根目录）：
 *   npm run build
 *   node scripts/phase1-baseline.mjs > /tmp/phase1-baseline.json
 *
 * 口径来自 a081eb8:docs/PHASE1_CORE_GAMEPLAY.md 的 M0/M3：
 * - 固定都市、本地、月、原始开局属性、无局外继承、storyEvents 开启、项目调整关闭；
 * - 种子 1–200；随机看海、主动追逐晋升、稳健保守、积极承担风险四策各一局；
 * - 每局最多 50 回合，结束或到 50 回合即停。
 *
 * 手动策略只收到 visibleView 的白名单字段：事件标题、事件正文、可见选项标签和
 * 当前可见的日期/年龄/阶段/四维属性。它不接触 eventId、choice.id 之外的隐藏信息，
 * 不读取 choice.effect、outcomeText、flags、rngState、后续事件或未来随机数。
 * 看海策略完全走原 LocalDriver.presentAutoTurn；手动策略走 presentTurn 生成待选、
 * 再以 pending 提交 applyChoice，复现 GameSession 的合法手动入口。
 *
 * 观察层另行读取完整状态、事件 ID、效果骨架与静态事件定义，用于统计和五问题留证；
 * 这些观察结果不回流到策略决策。
 */
import assert from 'node:assert/strict';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const BASE_COMMIT = '112793559396f6e9f7827da42c7ffbd231cddb3b';
const PHASE1_INSTRUCTION_COMMIT = 'a081eb8';
const SEED_FROM = 1;
const SEED_TO = 200;
const MAX_TURNS = 50;
const SEED_COUNT = SEED_TO - SEED_FROM + 1;
const STORY_PREFIX = 'story-';
const STAT_KEYS = ['health', 'spirit', 'comprehension', 'mindset'];

const load = (name) => import(pathToFileURL(resolve('dist', `${name}.js`)));
const { applyChoice, applyAutoTurn, createGame } = await load('core/engine');
const { LocalDriver, isEventEligible } = await load('core/local-driver');
const { getBuiltinScenario } = await load('scenarios/registry');

const scenario = getBuiltinScenario('urban-life');
assert.ok(scenario, '缺少 urban-life 内置场景');
const driver = new LocalDriver();

const CRITICAL_EVENTS = {
  'urban-review': {
    key: 'review',
    title: '晋升评审',
    flag: 'promoted',
    acceptLabel: '认真准备述职',
    declineLabel: '主动把机会让给别人',
    source: 'src/scenarios/urban.ts:105-110',
  },
  'urban-lead': {
    key: 'lead',
    title: '带队机会',
    flag: 'lead',
    acceptLabel: '接下项目负责人',
    declineLabel: '继续专注本职工作',
    source: 'src/scenarios/urban.ts:114-119',
  },
  'urban-partner': {
    key: 'partner',
    title: '合伙邀请',
    flag: 'partner',
    acceptLabel: '签下合伙协议',
    declineLabel: '暂时留在原公司',
    source: 'src/scenarios/urban.ts:123-128',
  },
};
const CRITICAL_IDS = Object.keys(CRITICAL_EVENTS);
const criticalDefinitions = Object.fromEntries(
  CRITICAL_IDS.map((id) => {
    const event = scenario.eventPool.find((item) => item.id === id);
    assert.ok(event, `缺少关键职业事件 ${id}`);
    assert.equal(event.once, true, `${id} 应保持 once`);
    return [id, event];
  }),
);

const POLICIES = [
  {
    id: 'random-seas',
    name: '随机看海',
    mode: 'auto',
    description: '完全沿用 LocalDriver.presentAutoTurn：事件与选项均由原驱动随机决定。',
  },
  {
    id: 'active-promotion',
    name: '主动追逐晋升',
    mode: 'manual',
    description: '以成为合伙人为目标；在可见标题/标签中选择承担、接手、申请、准备、带队、合伙与专业积累，回避让出机会和把责任推给他人。',
  },
  {
    id: 'conservative',
    name: '稳健保守',
    mode: 'manual',
    description: '回避健康、关系与职业风险；在可见标题/标签中优先下班、休息、婉拒、撤回、留任与维持现状。',
  },
  {
    id: 'risk-seeking',
    name: '积极承担风险、追逐收益',
    mode: 'manual',
    description: '在可见标题/标签中优先连夜、自费、加班、接下、签下、投资、冒险和承担；接受高成本、高不确定性的行动。',
  },
];

/** 玩家可见信息白名单。注意：不含效果、结果文案、事件 ID、旗标、随机数。 */
function visibleView(state, presentation) {
  const player = state.characters[state.playerId];
  return {
    title: presentation.title,
    narration: presentation.narration,
    choices: presentation.choices.map((choice) => ({ id: choice.id, label: choice.label })),
    player: {
      stats: Object.fromEntries(STAT_KEYS.map((key) => [key, player.stats[key]])),
      realmIndex: player.realmIndex,
      realm: scenario.realms[player.realmIndex] ?? '',
      age: player.age,
      turn: state.turn + 1,
      year: state.year,
      month: state.month ?? 1,
      week: state.week ?? 1,
      timeUnit: state.timeUnit ?? 'month',
    },
  };
}

/**
 * 手动策略的可见标题专用规则。只写事件标题和选项标签，不写事件 ID、效果或结果。
 * 作用是把玩家在界面上能读到的职业选项，按四种策略的意图固定下来。
 */
const TITLE_PREFERENCES = {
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

const KEYWORD_RULES = {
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

function chooseManual(policyId, view) {
  assert.ok(policyId !== 'random-seas', '随机看海不得使用手动策略');
  const preferences = TITLE_PREFERENCES[policyId]?.[view.title];
  if (preferences) {
    for (const pattern of preferences) {
      const hit = view.choices.find((choice) => pattern.test(choice.label));
      if (hit) return hit.id;
    }
  }
  const rules = KEYWORD_RULES[policyId] ?? [];
  const ranked = view.choices.map((choice, index) => {
    let score = 0;
    for (const [pattern, weight] of rules) {
      if (pattern.test(choice.label)) score += weight;
    }
    return { choice, index, score };
  });
  const bestScore = Math.max(...ranked.map((item) => item.score));
  const tied = ranked.filter((item) => item.score === bestScore);
  // 主动/冒险在信息不足时先做，保守在信息不足时先退；顺序是玩家可见信息。
  const pick = policyId === 'conservative' ? tied[tied.length - 1] : tied[0];
  return pick.choice.id;
}

/** 只用于观察与静态证据的效果骨架；归一事件专属旗标，凸出机制模板重复。 */
function mechanismSignature(effect = {}) {
  const parts = [];
  const stats = Object.entries(effect.stats ?? {})
    .filter(([, value]) => typeof value === 'number' && value !== 0)
    .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0));
  if (stats.length > 0) {
    parts.push(`stats:${stats.map(([key, value]) => `${key}${value >= 0 ? '+' : ''}${value}`).join(',')}`);
  }
  if (effect.setStage !== undefined) parts.push(`stage:${effect.setStage}`);
  const flagCount = (effect.setFlag ? 1 : 0) + (effect.setFlags?.length ?? 0);
  if (flagCount > 0) parts.push(`flags:${flagCount}`);
  if (effect.addMemory) parts.push('memory:1');
  if (effect.npcEffects?.length) parts.push(`npc:${effect.npcEffects.length}`);
  if (effect.society && Object.keys(effect.society).length > 0) {
    parts.push(`society:${Object.keys(effect.society).length}`);
  }
  if (effect.lifespan) parts.push(`lifespan:${effect.lifespan}`);
  return parts.length > 0 ? parts.join(';') : 'empty';
}

function sortedCounts(map) {
  return Object.fromEntries(
    [...map.entries()].sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0)),
  );
}

function topCounts(map, limit) {
  return [...map.entries()]
    .sort(([leftKey, leftCount], [rightKey, rightCount]) => {
      if (leftCount !== rightCount) return rightCount - leftCount;
      return leftKey < rightKey ? -1 : leftKey > rightKey ? 1 : 0;
    })
    .slice(0, limit)
    .map(([key, count]) => ({ key, count }));
}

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

function outcomeOf(state, endingTitle) {
  if (state.status === 'playing') return 'still-playing';
  if (endingTitle === '合伙人之路') return 'target-achieved';
  if (endingTitle === '陨落') return 'unexpected-death';
  return 'normal-exit';
}

function choiceSummary(choice) {
  return {
    id: choice.id,
    label: choice.label,
    outcomeText: choice.outcomeText,
    effect: choice.effect,
    mechanism: mechanismSignature(choice.effect),
  };
}

function emptyCriticalStats() {
  return Object.fromEntries(
    CRITICAL_IDS.map((id) => [
      id,
      {
        title: CRITICAL_EVENTS[id].title,
        once: true,
        eligibleTurns: 0,
        eligibleRuns: 0,
        drawnTurns: 0,
        drawnRuns: 0,
        acceptedRuns: 0,
        declinedRuns: 0,
        neverSeenRuns: 0,
        eligibleButUnseenRuns: 0,
      },
    ]),
  );
}

async function simulatePolicy(policy) {
  const agg = {
    id: policy.id,
    name: policy.name,
    mode: policy.mode,
    description: policy.description,
    runs: 0,
    turns: 0,
    endedRuns: 0,
    reachedTurnLimitRuns: 0,
    outcomeCounts: {
      'target-achieved': 0,
      'normal-exit': 0,
      'still-playing': 0,
      'unexpected-death': 0,
    },
    endingTypeCounts: new Map(),
    finalStageCounts: new Map(),
    peakStageCounts: new Map(),
    routeFlagRuns: new Map(),
    finalStatSums: Object.fromEntries(STAT_KEYS.map((key) => [key, 0])),
    initialStatSums: Object.fromEntries(STAT_KEYS.map((key) => [key, 0])),
    endingRankCounts: new Map(),
    endingScoreSum: 0,
    endingScoreRuns: 0,
    critical: emptyCriticalStats(),
    declineLockRuns: 0,
    eligibleButUnseenAnyRuns: 0,
    neverSeenAnyRuns: 0,
    storyTurns: 0,
    staticTurns: 0,
    interludeTurns: 0,
    eventIdRepeats: 0,
    mechanismRepeats: 0,
    eventCounts: new Map(),
    mechanismCounts: new Map(),
    seenEventIds: new Set(),
    seenMechanisms: new Set(),
    declineWitnesses: [],
    unseenWitnesses: [],
    deathWitnesses: [],
  };
  for (let seed = SEED_FROM; seed <= SEED_TO; seed += 1) {
    let state = createGame(scenario, 'local', seed, { storyEvents: true });
    const initialStats = Object.fromEntries(
      STAT_KEYS.map((key) => [key, state.characters[state.playerId].stats[key]]),
    );
    state = {
      ...state,
      autoPlay: policy.mode === 'auto',
      timeUnit: 'month',
      week: 1,
    };

    const seenIds = new Set();
    const seenMechanisms = new Set();
    const seenCritical = new Set();
    const criticalChoiceLabels = new Map();
    const criticalSeenTurns = new Map();
    const criticalEligibleTurns = Object.fromEntries(CRITICAL_IDS.map((id) => [id, 0]));
    const declinedThisRun = [];
    let peakStage = state.characters[state.playerId].realmIndex;

    while (state.status === 'playing' && state.turn < MAX_TURNS) {
      // 观察层：记录关键机会在候选池中的可得性；不参与策略决策。
      for (const id of CRITICAL_IDS) {
        if (isEventEligible(state, scenario, criticalDefinitions[id])) {
          criticalEligibleTurns[id] += 1;
        }
      }

      let eventId;
      let selectedLabel;
      let selectedEffect;
      if (policy.mode === 'auto') {
        const { result, nextRngState } = await driver.presentAutoTurn(state, scenario);
        assert.ok(result.eventId, `${policy.id} seed ${seed}: 自动事件缺少 eventId`);
        eventId = result.eventId;
        selectedLabel = result.label;
        selectedEffect = result.effect;
        state = applyAutoTurn(state, result, nextRngState, scenario);
      } else {
        const { presentation, nextRngState } = await driver.presentTurn(state, scenario);
        assert.ok(presentation.eventId, `${policy.id} seed ${seed}: 手动待选缺少 eventId`);
        assert.ok(presentation.choices.length > 0, `${policy.id} seed ${seed}: 待选缺少选项`);
        const pendingState = { ...state, rngState: nextRngState, pending: presentation };
        const view = visibleView(pendingState, presentation);
        const selectedId = chooseManual(policy.id, view);
        const selected = presentation.choices.find((choice) => choice.id === selectedId);
        assert.ok(selected, `${policy.id} seed ${seed}: 策略选择不在可见选项中`);
        eventId = presentation.eventId;
        selectedLabel = selected.label;
        selectedEffect = selected.effect;
        state = applyChoice(pendingState, selected, pendingState.rngState, scenario);
      }

      if (state.turn > MAX_TURNS) {
        throw new Error(`${policy.id} seed ${seed}: 超过最大回合 ${MAX_TURNS}`);
      }
      if (seenIds.has(eventId)) agg.eventIdRepeats += 1;
      seenIds.add(eventId);
      if (seenMechanisms.has(mechanismSignature(selectedEffect))) agg.mechanismRepeats += 1;
      seenMechanisms.add(mechanismSignature(selectedEffect));
      if (eventId.startsWith(STORY_PREFIX)) agg.storyTurns += 1;
      else if (eventId === 'quiet-interlude') agg.interludeTurns += 1;
      else agg.staticTurns += 1;
      agg.eventCounts.set(eventId, (agg.eventCounts.get(eventId) ?? 0) + 1);
      agg.seenEventIds.add(eventId);
      const mechanism = mechanismSignature(selectedEffect);
      agg.mechanismCounts.set(mechanism, (agg.mechanismCounts.get(mechanism) ?? 0) + 1);
      agg.seenMechanisms.add(mechanism);
      if (CRITICAL_EVENTS[eventId]) {
        seenCritical.add(eventId);
        criticalChoiceLabels.set(eventId, selectedLabel);
        criticalSeenTurns.set(eventId, state.turn);
      }
      peakStage = Math.max(peakStage, state.characters[state.playerId].realmIndex);
    }

    const player = state.characters[state.playerId];
    const finalFlags = new Set(state.flags);
    const endingTitle = endingTitleOf(state);
    const outcome = outcomeOf(state, endingTitle);
    agg.runs += 1;
    agg.turns += state.turn;
    if (state.status === 'ended') agg.endedRuns += 1;
    if (state.turn === MAX_TURNS) agg.reachedTurnLimitRuns += 1;
    agg.outcomeCounts[outcome] += 1;
    agg.endingTypeCounts.set(endingTitle ?? '进行中', (agg.endingTypeCounts.get(endingTitle ?? '进行中') ?? 0) + 1);
    agg.finalStageCounts.set(stageLabel(player.realmIndex), (agg.finalStageCounts.get(stageLabel(player.realmIndex)) ?? 0) + 1);
    agg.peakStageCounts.set(stageLabel(peakStage), (agg.peakStageCounts.get(stageLabel(peakStage)) ?? 0) + 1);
    for (const flag of ['proven-skill', 'promoted', 'lead', 'partner', 'laid-off']) {
      if (finalFlags.has(flag)) agg.routeFlagRuns.set(flag, (agg.routeFlagRuns.get(flag) ?? 0) + 1);
    }
    for (const key of STAT_KEYS) {
      agg.initialStatSums[key] += initialStats[key];
      agg.finalStatSums[key] += player.stats[key];
    }
    if (state.endingRank) {
      agg.endingRankCounts.set(
        state.endingRank.rank,
        (agg.endingRankCounts.get(state.endingRank.rank) ?? 0) + 1,
      );
      agg.endingScoreSum += state.endingRank.score;
      agg.endingScoreRuns += 1;
    }

    let eligibleButUnseen = false;
    let neverSeenAny = false;
    const unseenThisRun = [];
    for (const id of CRITICAL_IDS) {
      const critical = agg.critical[id];
      const eligibleTurns = criticalEligibleTurns[id];
      critical.eligibleTurns += eligibleTurns;
      if (eligibleTurns > 0) critical.eligibleRuns += 1;
      if (seenCritical.has(id)) {
        critical.drawnRuns += 1;
        critical.drawnTurns += 1;
        const accepted = finalFlags.has(CRITICAL_EVENTS[id].flag);
        if (accepted) critical.acceptedRuns += 1;
        else {
          critical.declinedRuns += 1;
          declinedThisRun.push(id);
          if (agg.declineWitnesses.length < 8) {
            agg.declineWitnesses.push({
              seed,
              eventId: id,
              title: CRITICAL_EVENTS[id].title,
              choiceLabel: criticalChoiceLabels.get(id),
              turn: criticalSeenTurns.get(id),
            });
          }
        }
      } else {
        critical.neverSeenRuns += 1;
        neverSeenAny = true;
        if (eligibleTurns > 0) {
          critical.eligibleButUnseenRuns += 1;
          eligibleButUnseen = true;
          unseenThisRun.push({ eventId: id, eligibleTurns });
        }
      }
    }
    if (declinedThisRun.length > 0) agg.declineLockRuns += 1;
    if (eligibleButUnseen) {
      agg.eligibleButUnseenAnyRuns += 1;
      if (agg.unseenWitnesses.length < 8) {
        agg.unseenWitnesses.push({ seed, turn: state.turn, events: unseenThisRun });
      }
    }
    if (neverSeenAny) agg.neverSeenAnyRuns += 1;
    if (endingTitle === '陨落' && agg.deathWitnesses.length < 8) {
      agg.deathWitnesses.push({
        seed,
        turn: state.turn,
        finalHealth: player.stats.health,
        ending: state.ending,
      });
    }
  }

  const finalStatsAvg = Object.fromEntries(
    STAT_KEYS.map((key) => [key, round(agg.finalStatSums[key] / agg.runs, 4)]),
  );
  const initialStatsAvg = Object.fromEntries(
    STAT_KEYS.map((key) => [key, round(agg.initialStatSums[key] / agg.runs, 4)]),
  );
  const statDeltaAvg = Object.fromEntries(
    STAT_KEYS.map((key) => [key, round((agg.finalStatSums[key] - agg.initialStatSums[key]) / agg.runs, 4)]),
  );
  const finalStatTotalAvg = round(
    STAT_KEYS.reduce((sum, key) => sum + agg.finalStatSums[key], 0) / agg.runs,
    4,
  );
  const initialStatTotalAvg = round(
    STAT_KEYS.reduce((sum, key) => sum + agg.initialStatSums[key], 0) / agg.runs,
    4,
  );

  return {
    id: agg.id,
    name: agg.name,
    mode: agg.mode,
    description: agg.description,
    runs: agg.runs,
    turns: agg.turns,
    averageTurns: round(agg.turns / agg.runs, 4),
    endedRuns: agg.endedRuns,
    reachedTurnLimitRuns: agg.reachedTurnLimitRuns,
    outcomeCounts: agg.outcomeCounts,
    outcomeRates: Object.fromEntries(
      Object.entries(agg.outcomeCounts).map(([key, count]) => [key, rate(count, agg.runs)]),
    ),
    endingTypeDistribution: sortedCounts(agg.endingTypeCounts),
    career: {
      finalStageDistribution: sortedCounts(agg.finalStageCounts),
      peakStageDistribution: sortedCounts(agg.peakStageCounts),
      routeFlagRuns: sortedCounts(agg.routeFlagRuns),
    },
    careerOpportunities: {
      critical: Object.fromEntries(
        Object.entries(agg.critical).map(([id, value]) => [
          id,
          {
            ...value,
          },
        ]),
      ),
      declineLockRuns: agg.declineLockRuns,
      declineWitnesses: agg.declineWitnesses,
      eligibleButUnseenAnyRuns: agg.eligibleButUnseenAnyRuns,
      unseenWitnesses: agg.unseenWitnesses,
      neverSeenAnyRuns: agg.neverSeenAnyRuns,
    },
    repetition: {
      turns: agg.turns,
      eventIdRepeats: agg.eventIdRepeats,
      eventIdRepeatRate: rate(agg.eventIdRepeats, agg.turns),
      mechanismRepeats: agg.mechanismRepeats,
      mechanismRepeatRate: rate(agg.mechanismRepeats, agg.turns),
      distinctEventIdsObserved: agg.seenEventIds.size,
      distinctMechanismsObserved: agg.seenMechanisms.size,
      storyTurns: agg.storyTurns,
      staticTurns: agg.staticTurns,
      interludeTurns: agg.interludeTurns,
      topEventIds: topCounts(agg.eventCounts, 12),
      topMechanisms: topCounts(agg.mechanismCounts, 8),
    },
    actualGains: {
      initialStatsAvg,
      finalStatsAvg,
      statDeltaAvg,
      finalStatTotalAvg,
      statTotalDeltaAvg: round(finalStatTotalAvg - initialStatTotalAvg, 4),
      endingRankDistribution: sortedCounts(agg.endingRankCounts),
      endingScoreAvg: agg.endingScoreRuns === 0 ? null : round(agg.endingScoreSum / agg.endingScoreRuns, 2),
      endingScoreRuns: agg.endingScoreRuns,
    },
    witnesses: {
      deaths: agg.deathWitnesses,
    },
  };
}

const policyResults = [];
for (const policy of POLICIES) {
  policyResults.push(await simulatePolicy(policy));
}

const initialAuditState = (() => {
  const state = createGame(scenario, 'local', SEED_FROM, { storyEvents: true });
  return { ...state, timeUnit: 'month', week: 1 };
})();
const initialStats = Object.fromEntries(
  STAT_KEYS.map((key) => [key, initialAuditState.characters[initialAuditState.playerId].stats[key]]),
);
const storyEvents = (scenario.buildDynamicEvents?.(initialAuditState) ?? [])
  .filter((event) => event.id.startsWith(STORY_PREFIX));
const storyMain = storyEvents.filter((event) => !event.id.endsWith('-return'));
const storyReturn = storyEvents.filter((event) => event.id.endsWith('-return'));

function countMechanisms(events, pick) {
  const counts = new Map();
  for (const event of events) {
    const effect = pick(event);
    const key = mechanismSignature(effect);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return sortedCounts(counts);
}

const storyPairAudit = {
  dynamicStoryEvents: storyEvents.length,
  mainEvents: storyMain.length,
  returnEvents: storyReturn.length,
  allMainHaveTwoChoices: storyMain.every((event) => event.choices.length === 2),
  allReturnHaveTwoChoices: storyReturn.every((event) => event.choices.length === 2),
  mainTakeEffectSignatures: countMechanisms(storyMain, (event) => event.choices[0]?.effect ?? {}),
  mainPassEffectSignatures: countMechanisms(storyMain, (event) => event.choices[1]?.effect ?? {}),
  returnFollowEffectSignatures: countMechanisms(storyReturn, (event) => event.choices[0]?.effect ?? {}),
  returnDeclineEffectSignatures: countMechanisms(storyReturn, (event) => event.choices[1]?.effect ?? {}),
  standardPairSkeleton: {
    mainTake: '{health:-2, one stat +1, one event-specific flag}',
    mainPass: '{}',
    returnFollow: '{health:-1, spirit:+2}',
    returnDecline: '{}',
  },
};

const rentalMain = storyEvents.find((event) => event.title === '合租屋的漏水');
const rentalReturn = storyEvents.find((event) => event.title === '房东的托付');
assert.ok(rentalMain && rentalReturn, '找不到合租屋漏水/房东的托付事件');
const rentalPass = rentalMain.choices.find((choice) => /拿盆接着/.test(choice.label));
const rentalFollow = rentalReturn.choices.find((choice) => /接下小修小补/.test(choice.label));
assert.ok(rentalPass && rentalFollow, '找不到押金/减租证据选项');

const criticalEventAudit = Object.fromEntries(
  CRITICAL_IDS.map((id) => {
    const event = criticalDefinitions[id];
    const accepted = event.choices.find((choice) =>
      (choice.effect.setFlag === CRITICAL_EVENTS[id].flag) ||
      (choice.effect.setFlags?.includes(CRITICAL_EVENTS[id].flag) ?? false),
    );
    const declined = event.choices.find((choice) => choice !== accepted);
    return [
      id,
      {
        title: event.title,
        once: event.once === true,
        requirement: event.requirement ?? null,
        acceptLabel: accepted?.label ?? null,
        acceptEffect: accepted?.effect ?? null,
        declineLabel: declined?.label ?? null,
        declineEffect: declined?.effect ?? null,
        source: CRITICAL_EVENTS[id].source,
      },
    ];
  }),
);

const aggregateDeclines = Object.fromEntries(
  policyResults.map((policy) => [
    policy.id,
    {
      lockRuns: policy.careerOpportunities.declineLockRuns,
      declinedByEvent: Object.fromEntries(
        CRITICAL_IDS.map((id) => [id, policy.careerOpportunities.critical[id].declinedRuns]),
      ),
      acceptedByEvent: Object.fromEntries(
        CRITICAL_IDS.map((id) => [id, policy.careerOpportunities.critical[id].acceptedRuns]),
      ),
      witnesses: policy.careerOpportunities.declineWitnesses,
    },
  ]),
);
const aggregateEligibleButUnseen = Object.fromEntries(
  policyResults.map((policy) => [
    policy.id,
    {
      anyRuns: policy.careerOpportunities.eligibleButUnseenAnyRuns,
      witnesses: policy.careerOpportunities.unseenWitnesses,
    },
  ]),
);
const allDeathWitnesses = policyResults.flatMap((policy) =>
  policy.witnesses.deaths.map((witness) => ({ policy: policy.id, ...witness })),
);
const totalTurns = policyResults.reduce((sum, policy) => sum + policy.repetition.turns, 0);
const totalDeaths = policyResults.reduce((sum, policy) => sum + policy.outcomeCounts['unexpected-death'], 0);
const healthAttribute = scenario.attributes?.find((attribute) => attribute.key === 'health');
const stateResourceFields = Object.keys(initialAuditState).filter((key) =>
  /money|cash|debt|deposit|rent|item|inventory|资金|押金|租金|物品/i.test(key),
);
const choiceEffectResourceFields = new Set();
for (const event of [...scenario.eventPool, ...storyEvents]) {
  for (const choice of event.choices) {
    for (const key of Object.keys(choice.effect ?? {})) {
      if (/money|cash|debt|deposit|rent|item|inventory|资金|押金|租金|物品/i.test(key)) {
        choiceEffectResourceFields.add(key);
      }
    }
  }
}

const knownIssues = [
  {
    id: 'once-promotion-lock',
    title: '晋升评审/带队/合伙为 once，暂缓或拒绝会永久阻断职业链',
    source: ['src/scenarios/urban.ts:105-128', 'src/core/local-driver.ts:40 (once 不再次进入时间线)'],
    evidence: {
      events: criticalEventAudit,
      observedDeclineLocks: aggregateDeclines,
      note: '三事件均 once:true；拒绝选项不写 promoted/lead/partner 旗标，下一段晋升的前置条件因此无法满足。',
    },
  },
  {
    id: 'career-opportunity-pool-competition',
    title: '普通故事与重要职业机会在同一候选池竞争',
    source: ['src/core/local-driver.ts:77-100'],
    evidence: {
      poolComposition: {
        staticEventPool: scenario.eventPool.length,
        dynamicStoryEvents: storyEvents.length,
        activeCriticalEvents: CRITICAL_IDS.length,
      },
      byPolicy: Object.fromEntries(
        policyResults.map((policy) => [
          policy.id,
          {
            turns: policy.turns,
            storyTurns: policy.repetition.storyTurns,
            staticTurns: policy.repetition.staticTurns,
            interludeTurns: policy.repetition.interludeTurns,
            critical: policy.careerOpportunities.critical,
          },
        ]),
      ),
      observedEligibleButUnseen: aggregateEligibleButUnseen,
      note: '关键职业事件在多次成为合法候选时仍未被抽中；同池动态故事为每世界数百个权重 3/4 事件。',
    },
  },
  {
    id: 'story-pair-identical-effects',
    title: 'storyPair 大量事件共享同一选择效果模板',
    source: ['src/scenarios/story-events.ts:129-157'],
    evidence: storyPairAudit,
  },
  {
    id: 'energy-depletion-generic-death',
    title: '都市精力耗尽仍触发通用“气血耗尽/陨落”结局',
    source: ['src/core/engine.ts:866-867', 'src/scenarios/urban.ts:53 (health 属性名为精力)'],
    evidence: {
      healthAttributeLabel: healthAttribute?.label ?? null,
      totalUnexpectedDeathsAcrossPolicies: totalDeaths,
      deathsByPolicy: Object.fromEntries(
        policyResults.map((policy) => [policy.id, policy.outcomeCounts['unexpected-death']]),
      ),
      witnessSamples: allDeathWitnesses.slice(0, 8),
      genericEndingTemplate: '【陨落】<日期>，<玩家> 气血耗尽，旅途终止。',
      note: '都市是健康属性而非修仙气血；M3 目标要求非预期提前死亡率不高于 30%。',
    },
  },
  {
    id: 'rental-transaction-facts-missing',
    title: '合租屋漏水的押金扣除/减租只写在结果文案，状态无对应资源事实',
    source: [
      'src/scenarios/story-text.ts:1043-1054 (urbanWave3 story-urban-33/33-return 文案)',
      'src/core/types.ts:170-182 (ChoiceEffect 无资金/押金/租金字段)',
    ],
    evidence: {
      mainEvent: {
        id: rentalMain.id,
        title: rentalMain.title,
        passChoice: choiceSummary(rentalPass),
      },
      returnEvent: {
        id: rentalReturn.id,
        title: rentalReturn.title,
        followChoice: choiceSummary(rentalFollow),
      },
      stateResourceFieldMatches: stateResourceFields,
      choiceEffectResourceFieldMatches: [...choiceEffectResourceFields],
      note: '“押金扣了一半”的 pass 选项效果为 {}；“减租/降续租价”的 follow 选项只结算 health -1、spirit +2，没有押金或租金状态。',
    },
  },
];

const strategyComparison = {
  pairedSeeds: { from: SEED_FROM, to: SEED_TO, count: SEED_COUNT },
  metrics: {
    targetAchievedRate: Object.fromEntries(policyResults.map((policy) => [policy.id, policy.outcomeRates['target-achieved']])),
    normalExitRate: Object.fromEntries(policyResults.map((policy) => [policy.id, policy.outcomeRates['normal-exit']])),
    stillPlayingRate: Object.fromEntries(policyResults.map((policy) => [policy.id, policy.outcomeRates['still-playing']])),
    unexpectedDeathRate: Object.fromEntries(policyResults.map((policy) => [policy.id, policy.outcomeRates['unexpected-death']])),
    averageTurns: Object.fromEntries(policyResults.map((policy) => [policy.id, policy.averageTurns])),
    finalStatTotalAvg: Object.fromEntries(policyResults.map((policy) => [policy.id, policy.actualGains.finalStatTotalAvg])),
    statTotalDeltaAvg: Object.fromEntries(policyResults.map((policy) => [policy.id, policy.actualGains.statTotalDeltaAvg])),
    finalStatsAvg: Object.fromEntries(policyResults.map((policy) => [policy.id, policy.actualGains.finalStatsAvg])),
    statDeltaAvg: Object.fromEntries(policyResults.map((policy) => [policy.id, policy.actualGains.statDeltaAvg])),
  },
};

const output = {
  schema: 'phase1-m0-baseline',
  task: 'te5k2c',
  baseline: {
    commit: BASE_COMMIT,
    phase1InstructionCommit: PHASE1_INSTRUCTION_COMMIT,
    packageVersion: '0.10.1',
    scenarioId: scenario.id,
  },
  setup: {
    world: 'urban-life',
    mode: 'local',
    timeUnit: 'month',
    inheritance: false,
    storyEvents: true,
    urbanProjectLive: false,
    seeds: { from: SEED_FROM, to: SEED_TO, count: SEED_COUNT, pairedAcrossPolicies: true },
    maxTurns: MAX_TURNS,
    initialStats,
    initialAge: initialAuditState.characters[initialAuditState.playerId].age,
    initialLifespan: initialAuditState.characters[initialAuditState.playerId].lifespan,
    initialRealmIndex: initialAuditState.characters[initialAuditState.playerId].realmIndex,
    initialRealm: `${initialAuditState.characters[initialAuditState.playerId].realmIndex} ${scenario.realms[initialAuditState.characters[initialAuditState.playerId].realmIndex] ?? '未知'}`,
    initialDate: {
      year: initialAuditState.year,
      month: initialAuditState.month ?? 1,
      week: initialAuditState.week ?? 1,
    },
    startupFlags: ['story-events-live'],
    policyRuns: POLICIES.length,
    totalRuns: POLICIES.length * SEED_COUNT,
    decisionBoundary: {
      manualEntry: 'LocalDriver.presentTurn -> visibleView -> strategy -> pending + applyChoice',
      autoEntry: 'LocalDriver.presentAutoTurn -> applyAutoTurn',
      manualVisibleFields: ['title', 'narration', 'choice.label', 'player stats', 'realm', 'age', 'date'],
      forbiddenDecisionInputs: [
        'choice.effect',
        'choice.id (except as the eventual selected key)',
        'choice.outcomeText',
        'eventId',
        'flags',
        'rngState',
        'future events or future random draws',
      ],
      note: '当前 v0.10.1 都市事件卡只显示标签，不显示成本/结果预览；四策没有读取任何隐藏效果。',
    },
    observationBoundary: '观察层可读取完整状态、静态事件定义和已选效果骨架；只用于统计与已知问题留证，不回传策略。',
  },
  policies: policyResults,
  strategyComparison,
  staticAudit: {
    storyPair: storyPairAudit,
    criticalCareerEvents: criticalEventAudit,
    rentalLeakEvents: {
      main: { id: rentalMain.id, title: rentalMain.title, passChoice: choiceSummary(rentalPass) },
      return: { id: rentalReturn.id, title: rentalReturn.title, followChoice: choiceSummary(rentalFollow) },
    },
  },
  knownIssues,
  totals: {
    policies: policyResults.length,
    runs: policyResults.reduce((sum, policy) => sum + policy.runs, 0),
    turns: totalTurns,
    unexpectedDeaths: totalDeaths,
  },
};

console.log(JSON.stringify(output, null, 2));
