import type { Choice, EventPredicate, EventSlot, Scenario, ScenarioEvent, WorldModule } from '../core/types.js';
import { compileWorldModule } from '../core/world-module.js';
import { urbanWorld } from './urban.js';

export const URBAN_PROJECT_ADJUSTMENT_ID = 'urban-project-adjustment';
export const URBAN_PROJECT_LEAD_CHOICE_ID = 'project-lead';
export const URBAN_PROJECT_SAMPLE_ID = 'urban-life-project-trial';

const joinedProduct: EventPredicate = { op: 'hasFlag', flag: 'joined-product' };
const invitedToCallback: EventPredicate = {
  op: 'all',
  nodes: [
    { op: 'npcPresent', npcId: 'npc-mentor' },
    { op: 'npcAffinityGte', npcId: 'npc-mentor', value: 58 },
    { op: 'hasFlag', flag: 'proven-skill' },
    { op: 'stageGte', value: 1 },
  ],
};

/** 只使用已通过项目交接证明在册的产品项目成员；未内推者不会拿到 joined-product。 */
export function projectAdjustmentEvent(): ScenarioEvent {
  const callbackChoice: Choice = {
    id: 'lead-callback',
    label: '承担第一轮回访',
    outcomeText: '你接过回访名单，把第一轮客户反馈逐条排进日程。',
    effect: { stats: { health: -4, spirit: 2 }, setFlags: ['callback-owner'] },
  };
  const publicHandoverChoice: Choice = {
    id: 'public-handover',
    label: '按公开流程接手回访',
    outcomeText: '你在公告栏的公开交接单上写下名字，接下第一轮客户回访。',
    effect: { stats: { health: -3, spirit: 1 }, setFlags: ['callback-owner', 'public-handover'] },
  };
  const scheduleChoice: Choice = {
    id: 'project-schedule',
    label: '接下排期责任',
    outcomeText: '你把回访排期和人员分工逐项排开，项目组按你的表往下走。',
    effect: { stats: { health: -2 }, setFlags: ['callback-owner', 'project-scheduler'] },
  };
  const ticketChoice: Choice = {
    id: 'project-ticket',
    label: '认领个人工单',
    outcomeText: '你认领了回访名单里的个人工单，逐条回拨并记录客户反馈。',
    effect: { stats: { health: -2 }, setFlags: ['callback-owner', 'project-ticket'] },
  };

  const invitationSlot: EventSlot = {
    id: 'project-invitation',
    priority: 20,
    exclusive: true,
    variants: [
      {
        id: 'invited',
        priority: 10,
        condition: invitedToCallback,
        bodyAppend: '周主管请你先带一轮客户回访。',
        extraChoices: [callbackChoice],
      },
      {
        id: 'ordinary',
        priority: 0,
        fallback: true,
        bodyAppend: '没有内部邀请，名单按公开交接流程贴在公告栏上。',
        extraChoices: [publicHandoverChoice],
      },
    ],
  };
  const positionSlot: EventSlot = {
    id: 'project-position',
    priority: 10,
    exclusive: true,
    variants: [
      {
        id: 'manager',
        priority: 10,
        condition: { op: 'stageGte', value: 2 },
        bodyAppend: '作为部门主管，排期责任落到你的桌上。',
        extraChoices: [scheduleChoice],
      },
      {
        id: 'backbone',
        priority: 0,
        condition: { op: 'stageLte', value: 1 },
        bodyAppend: '作为普通骨干，名单上的个人工单先分到你手上。',
        extraChoices: [ticketChoice],
      },
    ],
  };

  return {
    id: URBAN_PROJECT_ADJUSTMENT_ID,
    title: '项目调整',
    weight: 8,
    once: true,
    condition: joinedProduct,
    requirement: { excludedFlags: ['laid-off', 'partner'] },
    narration: '产品组临时调整项目分工。第一轮客户回访、排期和旧工单一起摊在桌上，周主管在名单上圈了几处。',
    choices: [
      {
        // 基线交接没有责任争议旗标；退出只陈述退出，不编造团队争执。
        id: 'project-exit',
        label: '退出这次项目调整',
        outcomeText: '你把名单交回，决定不接这次项目调整，保留现在的岗位与职级。',
        effect: { setFlags: ['project-exited'] },
      },
    ],
    slots: [invitationSlot, positionSlot],
    exitChoiceId: 'project-exit',
  };
}

/** 加班夜的可选独立完成路径：不增加周主管好感，也能拿到成果与专业增长。 */
export function independentCompletionSlot(): EventSlot {
  return {
    id: 'independent-completion',
    priority: 0,
    exclusive: true,
    variants: [
      {
        id: 'solo-completion',
        priority: 0,
        condition: { op: 'notFlag', flag: 'proven-skill' },
        extraChoices: [
          {
            id: 'solo',
            label: '独立完成方案',
            outcomeText: '你戴上耳机，按自己的清单逐页改完，天亮前把方案交了上去。',
            effect: {
              stats: { health: -4, comprehension: 5, mindset: -1 },
              setFlags: ['proven-skill'],
              addMemory: '独自赶完加班夜的方案，没有请周主管把关。',
            },
          },
        ],
      },
    ],
  };
}

/** 回访完成后，既有带队机会增加一条项目路线；原带队与退出路线仍保留。 */
export function projectLeadSlot(): EventSlot {
  return {
    id: 'project-lead-route',
    priority: 0,
    exclusive: true,
    variants: [
      {
        id: 'callback-route',
        priority: 0,
        condition: {
          op: 'all',
          nodes: [
            { op: 'hasFlag', flag: 'callback-owner' },
            { op: 'notFlag', flag: 'project-exited' },
          ],
        },
        bodyAppend: '回访结果在评审里被反复提起，项目组愿意让你带一支小组。',
        extraChoices: [
          {
            id: URBAN_PROJECT_LEAD_CHOICE_ID,
            label: '带着回访成果接手团队',
            outcomeText: '你把回访中整理的客户反馈带进新小组，接下排期与带队责任。',
            effect: {
              stats: { health: -2, spirit: -1, comprehension: 3 },
              setStage: 2,
              setFlags: ['lead', 'project-lead'],
            },
          },
        ],
      },
    ],
  };
}

function requireEvent(world: WorldModule, id: string): ScenarioEvent {
  const event = world.eventPool.find((entry) => entry.id === id);
  if (!event) throw new Error(`都市项目样例缺少事件 ${id}`);
  return event;
}

/** 显式克隆：样例不注册进内置世界表，也不会修改发布卡。 */
const trialWorld: WorldModule = structuredClone(urbanWorld);
trialWorld.id = URBAN_PROJECT_SAMPLE_ID;
trialWorld.name = '都市浮沉·项目调整样例';
trialWorld.eventPool.push(projectAdjustmentEvent());
const leadEvent = requireEvent(trialWorld, 'urban-lead');
leadEvent.slots = [...(leadEvent.slots ?? []), projectLeadSlot()];
const overtimeEvent = requireEvent(trialWorld, 'urban-overtime');
overtimeEvent.slots = [...(overtimeEvent.slots ?? []), independentCompletionSlot()];

export const urbanProjectTrialWorld: WorldModule = trialWorld;

export function createUrbanProjectTrialScenario(): Scenario {
  return compileWorldModule(urbanProjectTrialWorld, { allowInternalEventSchema: true });
}
