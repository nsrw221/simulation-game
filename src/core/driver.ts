import type {
  ActionIntent,
  ActionResolution,
  AutoTurnResult,
  GameMode,
  Scenario,
  TurnPresentation,
  WorldState,
} from './types.js';

export interface DriverOptions {
  signal?: AbortSignal;
}

export interface ActionNarration {
  title: string;
  narration: string;
}

/** 模式驱动接口：本地随机与 API 驱动实现同一契约，引擎无需感知差异 */
export interface ModeDriver {
  readonly mode: GameMode;
  presentTurn(
    state: WorldState,
    scenario: Scenario,
    options?: DriverOptions,
  ): Promise<{ presentation: TurnPresentation; nextRngState: number }>;
  presentAutoTurn(
    state: WorldState,
    scenario: Scenario,
    options?: DriverOptions,
  ): Promise<{ result: AutoTurnResult; nextRngState: number }>;
  /** 把自由输入解析为意图；不允许决定结果或数值。 */
  interpretAction(
    state: WorldState,
    scenario: Scenario,
    text: string,
    options?: DriverOptions,
  ): Promise<ActionIntent>;
  /** 根据规则层已经算出的结果写叙述；不允许改写结果。 */
  narrateAction(
    state: WorldState,
    scenario: Scenario,
    intent: ActionIntent,
    resolution: ActionResolution,
    options?: DriverOptions,
  ): Promise<ActionNarration>;
}
