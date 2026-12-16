import type {
  AutoTurnResult,
  GameMode,
  Scenario,
  TurnPresentation,
  WorldState,
} from './types.js';

/** 模式驱动接口：本地随机与 API 驱动实现同一契约，引擎无需感知差异 */
export interface ModeDriver {
  readonly mode: GameMode;
  presentTurn(
    state: WorldState,
    scenario: Scenario,
  ): Promise<{ presentation: TurnPresentation; nextRngState: number }>;
  presentAutoTurn(
    state: WorldState,
    scenario: Scenario,
  ): Promise<{ result: AutoTurnResult; nextRngState: number }>;
}
