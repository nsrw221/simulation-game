import { withUrbanCatalog } from './urban-catalog-v1.js';
import type { Scenario, WorldModule } from '../core/types.js';
import { compileWorldModule } from '../core/world-module.js';
import { createLifeState } from '../core/life-contract.js';
import { urbanLifeOpportunitySpecs } from './urban-life-v1.js';
import { advanceUrbanNpcPlans, ensureUrbanNpcCast } from './urban-npc.js';
import { cultivationScenario } from './cultivation.js';
import { fantasyWorld } from './fantasy.js';
import { urbanWorld } from './urban.js';
import { withStoryEvents } from './story-events.js';
import { withUrbanProjectLive } from './urban-project-live.js';

export interface BuiltinWorldEntry {
  id: string;
  scenario: Scenario;
  card?: WorldModule;
  builtin: true;
}

// 仅注册表内置都市实例安装 createLifeState;同名世界卡编译产物与扩展恢复路径都不具备此能力。
const urbanScenario: Scenario = {
  ...withUrbanCatalog(withUrbanProjectLive(withStoryEvents(compileWorldModule(urbanWorld)))),
  createLifeState,
  lifeOpportunitySpecs: urbanLifeOpportunitySpecs,
  advanceLifeNpcs: (state) => {
    ensureUrbanNpcCast(state);
    advanceUrbanNpcPlans(state);
  },
};
const fantasyScenario = withStoryEvents(compileWorldModule(fantasyWorld));

/** 内置内容注册表：修仙为既有引擎适配基线，另外两个世界完全由世界卡编译接入。 */
export const BUILTIN_WORLDS: readonly BuiltinWorldEntry[] = [
  { id: 'cultivation', scenario: cultivationScenario, builtin: true },
  { id: 'urban-life', scenario: urbanScenario, card: urbanWorld, builtin: true },
  { id: 'fantasy-adventure', scenario: fantasyScenario, card: fantasyWorld, builtin: true },
];

export function getBuiltinWorld(worldId: string): BuiltinWorldEntry | undefined {
  return BUILTIN_WORLDS.find((entry) => entry.id === worldId);
}

export function getBuiltinScenario(worldId: string): Scenario | undefined {
  return getBuiltinWorld(worldId)?.scenario;
}

/**
 * 存档里解析出的内置世界场景也要恢复代码侧钩子。
 * 都市局恢复项目调整与涌现事件开关，西幻局恢复涌现事件开关；其余场景原样返回。
 */
export function withBuiltinScenarioExtensions(scenario: Scenario): Scenario {
  if (scenario.id === 'urban-life') {
    // 快照恢复同样需要机会规格;createLifeState 仍仅限注册表实例。
    return {
      ...withUrbanCatalog(withUrbanProjectLive(withStoryEvents(scenario))),
      lifeOpportunitySpecs: urbanLifeOpportunitySpecs,
      advanceLifeNpcs: (state) => {
        ensureUrbanNpcCast(state);
        advanceUrbanNpcPlans(state);
      },
    };
  }
  if (scenario.id === 'fantasy-adventure') return withStoryEvents(scenario);
  return scenario;
}
