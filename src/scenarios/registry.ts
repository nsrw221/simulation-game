import type { Scenario, WorldModule } from '../core/types.js';
import { compileWorldModule } from '../core/world-module.js';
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

const urbanScenario = withUrbanProjectLive(withStoryEvents(compileWorldModule(urbanWorld)));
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
  if (scenario.id === 'urban-life') return withUrbanProjectLive(withStoryEvents(scenario));
  if (scenario.id === 'fantasy-adventure') return withStoryEvents(scenario);
  return scenario;
}
