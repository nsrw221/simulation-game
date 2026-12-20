import { resolveModularEvent } from '../core/event-composition.js';
import { isCharacterDead } from '../core/rules.js';
import type {
  Choice,
  ChoiceEffect,
  EventPredicate,
  EventSlot,
  Scenario,
  ScenarioEvent,
  WorldState,
} from '../core/types.js';
import { classifyCompanionGoal } from './cultivation.js';
import { inheritanceTrial } from './inheritance-trial.js';

export const STUDY_CAUSE_EVENT_ID = 'study-cause-visit';
export const STUDY_CAUSE_READY = 'study-cause-ready';
export const STUDY_CAUSE_COMPLETED = 'study-cause-completed';
export const STUDY_CAUSE_EXITED = 'study-cause-exited';

const STUDY_PARTNER_ID = 'npc_su';
const historyFlags = ['study-cross', 'study-split', 'study-returned'] as const;
const causeMemories = [
  '苏晚晴破境后，与你重走互校批注里卡住的两处关口。',
  '苏晚晴破境后，与你交换分篇里新补的批注。',
  '苏晚晴破境后，与你按交还总纲时的约定补验了缺页。',
];
const causeNpcMemories = [
  '破境后照互校旧注，和你把卡住的两处关口重新对过。',
  '破境后把分篇里新补的两页交给你看。',
  '破境后按还纲时的约定，和你补验了缺页。',
];

const has = (flag: string): EventPredicate => ({ op: 'hasFlag', flag });
const lacks = (flag: string): EventPredicate => ({ op: 'notFlag', flag });
const all = (...nodes: EventPredicate[]): EventPredicate => ({ op: 'all', nodes });
const any = (...nodes: EventPredicate[]): EventPredicate => ({ op: 'any', nodes });

function hasStudyHistory(flags: readonly string[]): boolean {
  // study-closed 也由成功合作写入，不能作为退出证据；各读各的没有这三个正向旗标。
  return historyFlags.some((flag) => flags.includes(flag));
}

function partnerAvailable(state: WorldState): boolean {
  const partner = state.characters[STUDY_PARTNER_ID];
  return Boolean(
    partner
    && !isCharacterDead(partner)
    && classifyCompanionGoal(partner.goal) === 'cultivation',
  );
}

function causeAvailable(state: WorldState): boolean {
  return hasStudyHistory(state.flags)
    && partnerAvailable(state)
    && state.flags.includes(STUDY_CAUSE_READY)
    && !state.flags.includes(STUDY_CAUSE_COMPLETED)
    && !state.flags.includes(STUDY_CAUSE_EXITED);
}

function carriesCauseExclusive(effect: ChoiceEffect): boolean {
  const flags = [effect.setFlag, ...(effect.setFlags ?? [])].filter((flag): flag is string => Boolean(flag));
  if (flags.some((flag) => flag.startsWith('study-cause-'))) return true;
  if (effect.addMemory && causeMemories.includes(effect.addMemory)) return true;
  return (effect.npcEffects ?? []).some((npcEffect) => Boolean(
    npcEffect.memory && causeNpcMemories.includes(npcEffect.memory),
  ));
}

function causeChoice(
  id: string,
  label: string,
  outcomeText: string,
  memory: string,
  npcMemory: string,
  stats: ChoiceEffect['stats'],
  branchFlag: string,
): Choice {
  return {
    id,
    label,
    outcomeText,
    effect: {
      stats,
      setFlags: [STUDY_CAUSE_COMPLETED, branchFlag],
      addMemory: memory,
      npcEffects: [{ npcId: STUDY_PARTNER_ID, memory: npcMemory }],
    },
  };
}

function causeHistorySlot(): EventSlot {
  return {
    id: 'study-cause-history',
    priority: 10,
    exclusive: true,
    variants: [
      {
        id: 'returned',
        priority: 4,
        condition: has('study-returned'),
        bodyAppend: '她翻到交还总纲时缺的那几页，想请你按当时的约定补验一遍。',
        extraChoices: [causeChoice(
          'study-cause-returned-check',
          '按交还总纲时的约定，补验缺页',
          '你按她还纲时的次序把缺页对了一遍，指出两处仍会走岔的时辰。她提笔记下，你又耗去些精神。',
          causeMemories[2],
          causeNpcMemories[2],
          { health: -1, spirit: -1, comprehension: 1 },
          'study-cause-returned',
        )],
      },
      {
        id: 'cross',
        priority: 3,
        condition: has('study-cross'),
        bodyAppend: '她破境后再看互校的批注，仍有两处关口想请你再对一遍。',
        extraChoices: [causeChoice(
          'study-cause-cross-check',
          '陪她重走互校时卡住的关口',
          '你把她新写的批注和旧稿并排放好，两处关口很快又对上。苏晚晴记得比你细，你却在复盘里把这段路走稳了。',
          causeMemories[0],
          causeNpcMemories[0],
          { health: -2, comprehension: 1 },
          'study-cause-cross',
        )],
      },
      {
        id: 'split',
        priority: 2,
        condition: has('study-split'),
        bodyAppend: '她带着分篇里新写的批注，想和你把两半再对一次。',
        extraChoices: [causeChoice(
          'study-cause-split-check',
          '交换分篇里新补的批注',
          '你把行气那半篇摊开，她把药引这半篇推来。两半批注一对，先前各自卡住的地方都松了，只是这一夜又耗神不少。',
          causeMemories[1],
          causeNpcMemories[1],
          { spirit: -2, comprehension: 1 },
          'study-cause-split',
        )],
      },
    ],
  };
}

function studyCauseEvent(): ScenarioEvent {
  return {
    id: STUDY_CAUSE_EVENT_ID,
    title: '印证回访',
    narration: '苏晚晴破境出关，先来寻你。她把旧稿摊在石桌上，翻到你们做过记号的那一页。',
    weight: 8,
    once: true,
    condition: all(
      has(STUDY_CAUSE_READY),
      lacks(STUDY_CAUSE_COMPLETED),
      lacks(STUDY_CAUSE_EXITED),
      any(...historyFlags.map((flag) => has(flag))),
      { op: 'npcPresent', npcId: STUDY_PARTNER_ID },
    ),
    choices: [
      {
        id: 'study-cause-exit',
        label: '只向她道一声恭喜，不再翻旧卷',
        outcomeText: '你合上旧稿，只祝她境界稳固。她收起批注，没有再追问。',
        effect: { setFlags: [STUDY_CAUSE_EXITED] },
      },
    ],
    slots: [causeHistorySlot()],
    exitChoiceId: 'study-cause-exit',
  };
}

/**
 * 只观察既有年度结算：先记住年度前的真实 npc_su 境界与历史，再调用原 evolveYear。
 * 不抽取随机数、不重算人物行动，只在真实境界上升且因果条件仍成立时记一次正向机会。
 */
export function studyCauseTrial(): Scenario {
  const base = inheritanceTrial();
  return {
    ...base,
    evolveYear(state, effect, scenario) {
      const partnerBefore = state.characters[STUDY_PARTNER_ID];
      const historyBefore = hasStudyHistory(state.flags);
      const realmBefore = partnerBefore?.realmIndex;
      const aliveBefore = Boolean(partnerBefore && !isCharacterDead(partnerBefore));
      const cultivationBefore = Boolean(
        partnerBefore && classifyCompanionGoal(partnerBefore.goal) === 'cultivation',
      );
      const news = base.evolveYear?.(state, effect, scenario) ?? [];
      const partnerAfter = state.characters[STUDY_PARTNER_ID];
      if (
        historyBefore
        && aliveBefore
        && cultivationBefore
        && realmBefore !== undefined
        && partnerAfter
        && !isCharacterDead(partnerAfter)
        && partnerAfter.realmIndex > realmBefore
        && classifyCompanionGoal(partnerAfter.goal) === 'cultivation'
        && !state.flags.includes(STUDY_CAUSE_READY)
        && !state.flags.includes(STUDY_CAUSE_COMPLETED)
        && !state.flags.includes(STUDY_CAUSE_EXITED)
      ) {
        state.flags.push(STUDY_CAUSE_READY);
      }
      return news;
    },
    buildDynamicEvents(state) {
      const pool = base.buildDynamicEvents?.(state) ?? [];
      if (causeAvailable(state)) pool.push(studyCauseEvent());
      return pool;
    },
    canPresentEvent(state, eventId) {
      if (eventId === STUDY_CAUSE_EVENT_ID) return causeAvailable(state);
      return base.canPresentEvent?.(state, eventId) ?? true;
    },
    resolveDynamicEvent(state, event, rngState) {
      if (event.id === STUDY_CAUSE_EVENT_ID) {
        if (!causeAvailable(state)) return undefined;
        const resolved = resolveModularEvent(event, state);
        if (!resolved) return undefined;
        return {
          presentation: {
            eventId: resolved.id,
            title: resolved.title,
            narration: resolved.narration,
            choices: resolved.choices.map((choice) => ({ ...choice, eventId: resolved.id })),
            source: 'local' as const,
          },
          nextRngState: rngState,
        };
      }
      return base.resolveDynamicEvent?.(state, event, rngState);
    },
    canAcceptApiEffect(state, effect) {
      if (carriesCauseExclusive(effect)) return false;
      return base.canAcceptApiEffect?.(state, effect) ?? true;
    },
  };
}
