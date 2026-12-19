#!/usr/bin/env node
/**
 * 巩固结算与真实 GameSession 对照（tes9sw）。
 *
 * 同一份已保存的种子存档分别载入两个真实 GameSession：
 *   1. 两个会话都用真实的 growthTrain() 完成准备与修为上限（1 周 + 11 周）；
 *   2. 直接突破：直接 growthConfirmBreakthrough()；
 *   3. 巩固后突破：先 growthConsolidate()（4 周），再确认突破。
 * 为了只比较“巩固多花 4 周 + 巩固后的实际概率”对同一枚突破骰的影响，
 * 注入的展示驱动只返回固定的占位待选事件且不推进 rngState；
 * GameSession 的行动校验、结算、存档读写和突破骰仍全部走真实实现。
 * 正常 UI 游戏会在行动后为新事件抽签，本脚本刻意不抽签，避免同种子对照
 * 被额外的待选事件随机消耗干扰。
 *
 * 不改变任何规则数值或存档协议。运行前先 npm test 编译：
 *   node scripts/consolidation-compare.mjs [seedStart=1] [seedCount=30]
 */
import { createGame } from '../dist/core/engine.js';
import { saveGame } from '../dist/core/save.js';
import { GameSession } from '../dist/core/session.js';
import { nextRandom } from '../dist/core/rng.js';
import { WEEKS_PER_MONTH, WEEKS_PER_YEAR } from '../dist/core/time.js';
import { getBuiltinScenario } from '../dist/scenarios/registry.js';

const scenario = getBuiltinScenario('cultivation');
if (!scenario) throw new Error('缺少 cultivation 世界');

const SAVE_KEY = 'consolidation-compare';

function positiveInt(value, fallback, name) {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) throw new Error(`${name} 必须是正整数`);
  return parsed;
}

const seedStart = positiveInt(process.argv[2], 1, 'seedStart');
const seedCount = positiveInt(process.argv[3], 30, 'seedCount');
const seeds = Array.from({ length: seedCount }, (_, index) => seedStart + index);

const round = (value, digits = 2) => Number(value.toFixed(digits));
const weeksFromStart = (state) =>
  (state.year - 1) * WEEKS_PER_YEAR + (state.month - 1) * WEEKS_PER_MONTH + (state.week - 1);

function memoryStorage(initial) {
  const map = new Map();
  if (initial !== undefined) map.set(SAVE_KEY, initial);
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    removeItem: (key) => void map.delete(key),
  };
}

function makeNoDrawDriver() {
  return {
    mode: 'local',
    async presentTurn(state) {
      return {
        presentation: {
          title: '对照占位事件',
          narration: '对照脚本只隔离突破骰，不抽取额外待选事件。',
          source: 'local',
          choices: [{ id: 'continue', label: '继续', outcomeText: '继续', effect: {} }],
        },
        nextRngState: state.rngState,
      };
    },
    async presentAutoTurn() {
      throw new Error('对照脚本不使用看海自动事件。');
    },
    async interpretAction(_state, _scenario, text) {
      return { text, actionType: 'other', approach: text };
    },
    async narrateAction() {
      return { title: '自由行动', narration: '对照脚本不执行自由行动。' };
    },
  };
}

function makeSession(rawSave) {
  return new GameSession({
    storage: memoryStorage(rawSave),
    saveKey: SAVE_KEY,
    resolveScenario: () => scenario,
    initialWorldId: 'cultivation',
    createDriver: makeNoDrawDriver,
  });
}

function lastOutcome(state, title) {
  for (let index = state.timeline.length - 1; index >= 0; index -= 1) {
    const entry = state.timeline[index];
    if (entry.title === title) return entry.outcome ?? '';
  }
  return '';
}

function stateOf(session) {
  const state = session.getState();
  if (!state) throw new Error('GameSession 没有已读取的状态');
  return state;
}

function rawSaveForSeed(seed) {
  const seeded = createGame(scenario, 'local', seed, { growthRules: 'v2' });
  const seedStorage = memoryStorage();
  const saved = saveGame(seedStorage, SAVE_KEY, seeded);
  if (!saved.ok) throw new Error(`种子 ${seed} 存档准备失败：${saved.error}`);
  const rawSave = seedStorage.getItem(SAVE_KEY);
  if (!rawSave) throw new Error(`种子 ${seed} 未生成存档`);
  return rawSave;
}

async function trainToReady(session) {
  for (let step = 0; step < 2; step += 1) {
    const trained = await session.growthTrain();
    if (!trained.ok) throw new Error(`专修失败（${step + 1}/2）：${trained.error ?? 'unknown'}`);
  }
}

function summarizeResult(state, readyState, title) {
  const readyRealm = readyState.characters[readyState.playerId].realmIndex;
  const endRealm = state.characters[state.playerId].realmIndex;
  const outcome = lastOutcome(state, title);
  const success = outcome.startsWith('突破成功');
  if (success !== (endRealm > readyRealm)) {
    throw new Error(`突破结果与境界变化不一致：success=${success}, realm=${readyRealm}->${endRealm}`);
  }
  if (!outcome) throw new Error(`没有找到 ${title} 历史记录`);
  return {
    success,
    realmAfter: endRealm,
    weeksFromReady: weeksFromStart(state) - weeksFromStart(readyState),
    weeksFromStart: weeksFromStart(state),
    turnsFromReady: state.turn - readyState.turn,
    outcome,
  };
}

async function runSeed(seed) {
  const rawSave = rawSaveForSeed(seed);
  const directSession = makeSession(rawSave);
  const consolidatedSession = makeSession(rawSave);
  try {
    await trainToReady(directSession);
    await trainToReady(consolidatedSession);
    const directReady = stateOf(directSession);
    const consolidatedReady = stateOf(consolidatedSession);
    if (JSON.stringify(directReady) !== JSON.stringify(consolidatedReady)) {
      throw new Error(`种子 ${seed} 两个会话在准备完成时状态不一致`);
    }
    const directPreview = directSession.growthBreakthroughPreview();
    if (!directPreview) throw new Error(`种子 ${seed} 直接突破预览为空`);
    if (!directPreview.allowed) {
      throw new Error(`种子 ${seed} 直接突破不可用：${directPreview.missing.join('；')}`);
    }

    const rollInput = directReady.rngState;
    const { value: roll, nextState: rngAfterRoll } = nextRandom(rollInput);
    const directChance = directPreview.chance.probability;

    const directConfirm = await directSession.growthConfirmBreakthrough({
      runId: directPreview.runId,
      turn: directPreview.turn,
    });
    if (!directConfirm.ok) throw new Error(`种子 ${seed} 直接突破提交失败：${directConfirm.error ?? 'unknown'}`);
    const directState = stateOf(directSession);
    if (directState.rngState !== rngAfterRoll) {
      throw new Error(`种子 ${seed} 直接突破没有且只消耗一次突破骰`);
    }
    const direct = {
      chance: round(directChance, 4),
      ...summarizeResult(directState, directReady, '闭关突破'),
    };
    if (direct.success !== (roll < directChance)) {
      throw new Error(`种子 ${seed} 直接突破结果与同一枚突破骰不一致`);
    }

    const consolidate = await consolidatedSession.growthConsolidate();
    if (!consolidate.ok) throw new Error(`种子 ${seed} 巩固失败：${consolidate.error ?? 'unknown'}`);
    const consolidatedAfterConsolidate = stateOf(consolidatedSession);
    if (consolidatedAfterConsolidate.rngState !== rollInput) {
      throw new Error(`种子 ${seed} 巩固不应消耗随机数`);
    }
    if (!consolidatedAfterConsolidate.growth?.consolidated) {
      throw new Error(`种子 ${seed} 巩固后没有置位 consolidated`);
    }
    const consolidateOutcome = lastOutcome(consolidatedAfterConsolidate, '巩固');
    const consolidatedPreview = consolidatedSession.growthBreakthroughPreview();
    if (!consolidatedPreview?.allowed || !consolidatedPreview.consolidated) {
      throw new Error(`种子 ${seed} 巩固后突破不可用或未标记已巩固`);
    }
    const consolidatedChance = consolidatedPreview.chance.probability;
    if (consolidatedChance < directChance) {
      throw new Error(`种子 ${seed} 巩固后的实际概率反而降低`);
    }

    const consolidatedConfirm = await consolidatedSession.growthConfirmBreakthrough({
      runId: consolidatedPreview.runId,
      turn: consolidatedPreview.turn,
    });
    if (!consolidatedConfirm.ok) {
      throw new Error(`种子 ${seed} 巩固后突破提交失败：${consolidatedConfirm.error ?? 'unknown'}`);
    }
    const consolidatedState = stateOf(consolidatedSession);
    if (consolidatedState.rngState !== rngAfterRoll) {
      throw new Error(`种子 ${seed} 巩固后突破没有复用同一枚突破骰`);
    }
    const consolidated = {
      chance: round(consolidatedChance, 4),
      consolidationOutcome: consolidateOutcome,
      weeksForConsolidation: weeksFromStart(consolidatedAfterConsolidate) - weeksFromStart(consolidatedReady),
      ...summarizeResult(consolidatedState, consolidatedReady, '闭关突破'),
    };
    if (consolidated.success !== (roll < consolidatedChance)) {
      throw new Error(`种子 ${seed} 巩固后突破结果与同一枚突破骰不一致`);
    }

    return {
      seed,
      readyWeeksFromStart: weeksFromStart(directReady),
      roll: round(roll, 8),
      direct,
      consolidated,
      flippedToSuccess: !direct.success && consolidated.success,
    };
  } finally {
    directSession.dispose();
    consolidatedSession.dispose();
  }
}

const runs = [];
for (const seed of seeds) runs.push(await runSeed(seed));

const directSuccess = runs.filter((run) => run.direct.success).length;
const consolidatedSuccess = runs.filter((run) => run.consolidated.success).length;
const flippedSeeds = runs.filter((run) => run.flippedToSuccess).map((run) => run.seed);
const bothSuccess = runs.filter((run) => run.direct.success && run.consolidated.success).length;
const bothFailure = runs.filter((run) => !run.direct.success && !run.consolidated.success).length;
const directOnlySuccess = runs.filter((run) => run.direct.success && !run.consolidated.success).length;
const commonReadyWeeks = runs[0].readyWeeksFromStart;
const directRetreatWeeks = runs[0].direct.weeksFromReady;
const consolidationWeeks = runs[0].consolidated.weeksForConsolidation;
const extraWeeksForConsolidation = runs[0].consolidated.weeksFromReady - runs[0].direct.weeksFromReady;
for (const run of runs) {
  if (run.readyWeeksFromStart !== commonReadyWeeks
    || run.direct.weeksFromReady !== directRetreatWeeks
    || run.consolidated.weeksForConsolidation !== consolidationWeeks) {
    throw new Error(`种子 ${run.seed} 的耗时与其它种子不一致`);
  }
}

const output = {
  scenario: scenario.id,
  rulesVersion: 'growthRules: v2 / version 4',
  seeds: { start: seedStart, count: seedCount },
  method: {
    session: 'real GameSession with save/load and growthTrain/growthConsolidate/growthConfirmBreakthrough',
    driver: 'deterministic placeholder presentation; no RNG draw, so direct and consolidated paths share the same breakthrough roll',
    readySequence: 'growthTrain x2 (1 week prepare + 11 weeks to current-realm requirement)',
  },
  common: {
    readyWeeksFromStart: commonReadyWeeks,
    breakthroughRetreatWeeks: directRetreatWeeks,
    consolidationWeeks,
    extraWeeksForConsolidation,
  },
  runs,
  summary: {
    directSuccess,
    consolidatedSuccess,
    bothSuccess,
    bothFailure,
    directOnlySuccess,
    flippedToSuccess: flippedSeeds.length,
    flippedSeeds,
    extraWeeksForConsolidation,
  },
};

console.log(JSON.stringify(output, null, 2));
