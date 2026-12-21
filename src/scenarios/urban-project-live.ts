import { resolveModularEvent } from '../core/event-composition.js';
import type { Scenario, WorldState } from '../core/types.js';
import {
  URBAN_PROJECT_ADJUSTMENT_ID,
  independentCompletionSlot,
  projectAdjustmentEvent,
  projectLeadSlot,
} from './urban-project-trial.js';

/** 代码侧新局标记；不进入世界卡、世界快照或任何卡 JSON。 */
export const URBAN_PROJECT_LIVE_FLAG = 'urban-project-live';

// 关闭项目时动态池为空，通用静态池检查无法发现这些专属标记。
const projectFlags = new Set([
  URBAN_PROJECT_LIVE_FLAG, 'callback-owner', 'public-handover',
  'project-scheduler', 'project-ticket', 'project-exited', 'project-lead',
]);

const liveScenarios = new WeakSet<Scenario>();
const liveHooks = new WeakSet<Function>();

/**
 * 给内置都市场景叠加已审样例的代码侧行为：
 * - 仅当状态带有显式新局标记时，才把项目调整事件加入候选池；
 * - 仅当标记存在时，才给既有加班夜/带队事件补上独立完成与项目带队选项；
 * - 事件池、世界卡和快照保持原样，存档不写入任何模块定义。
 */
export function withUrbanProjectLive(scenario: Scenario): Scenario {
  if (scenario.id !== 'urban-life' || liveScenarios.has(scenario)
    || (scenario.buildDynamicEvents !== undefined && liveHooks.has(scenario.buildDynamicEvents))) {
    return scenario;
  }
  const previousBuild = scenario.buildDynamicEvents;
  const previousResolve = scenario.resolveDynamicEvent;
  const previousEnable = scenario.enableUrbanProjectLive;
  const live: Scenario = {
    ...scenario,
    canAcceptApiEffect(state, effect) {
      if ((effect.setFlag && projectFlags.has(effect.setFlag))
        || effect.setFlags?.some(flag => projectFlags.has(flag))) return false;
      return scenario.canAcceptApiEffect?.(state, effect) ?? true;
    },
    buildDynamicEvents(state) {
      const events = previousBuild ? previousBuild.call(scenario, state) : [];
      if (!state.flags.includes(URBAN_PROJECT_LIVE_FLAG)
        || events.some((event) => event.id === URBAN_PROJECT_ADJUSTMENT_ID)) {
        return events;
      }
      return [...events, projectAdjustmentEvent()];
    },
    resolveDynamicEvent(state, event, rngState) {
      if (state.flags.includes(URBAN_PROJECT_LIVE_FLAG)) {
        const modified = event.id === 'urban-overtime'
          ? { ...event, slots: [...(event.slots ?? []), independentCompletionSlot()] }
          : event.id === 'urban-lead'
            ? { ...event, slots: [...(event.slots ?? []), projectLeadSlot()] }
            : undefined;
        if (modified) {
          const resolved = resolveModularEvent(modified, state);
          if (resolved) {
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
        }
      }
      return previousResolve ? previousResolve.call(scenario, state, event, rngState) : undefined;
    },
    enableUrbanProjectLive(state: WorldState) {
      const next = previousEnable ? previousEnable.call(scenario, state) : state;
      if (next.flags.includes(URBAN_PROJECT_LIVE_FLAG)) return next;
      return { ...next, flags: [...next.flags, URBAN_PROJECT_LIVE_FLAG] };
    },
  };
  liveHooks.add(live.buildDynamicEvents!);
  liveScenarios.add(live);
  return live;
}
