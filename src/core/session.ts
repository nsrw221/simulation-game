import type { ModeDriver } from './driver.js';
import {
  applyAutoTurn, applyChoice, applyFreeActionResult, attemptBreakthrough, createGame, deleteGame,
  loadGameResult, saveGame,
} from './engine.js';
import { adjudicateAction } from './free-action.js';
import type { KeyValueStorage } from './storage.js';
import type { ActionRecord, AutoTurnResult, GameMode, Scenario, WorldState } from './types.js';

export type SessionActivity = 'idle' | 'turn' | 'action' | 'auto';

export interface SessionResult<T = void> {
  ok: boolean;
  error?: string;
  value?: T;
}

export interface SessionSnapshot {
  state: WorldState | null;
  scenario: Scenario;
  activity: SessionActivity;
  busy: boolean;
  warning: string;
}

export interface GameSessionDeps {
  storage: KeyValueStorage;
  saveKey: string;
  resolveScenario: (worldId: string) => Scenario;
  initialWorldId: string;
  createDriver: (mode: GameMode) => ModeDriver;
  /** 单局状态写入后触发，用于局外奖励等联动；不应在这里修改单局状态。 */
  onStateCommitted?: (state: WorldState | null) => void;
}

/**
 * 应用服务层：界面只发命令和读快照，所有混合了异步驱动的状态变化都在这里串行执行。
 * 使用请求代次（epoch）和 AbortController 防止重开/读档后旧响应写回新一局。
 */
export class GameSession {
  private state: WorldState | null;
  private scenario: Scenario;
  private warning: string;
  private activity: SessionActivity = 'idle';
  private epoch = 0;
  private controller: AbortController | undefined;
  private readonly listeners = new Set<(snapshot: SessionSnapshot) => void>();

  constructor(private readonly deps: GameSessionDeps) {
    const restored = loadGameResult(deps.storage, deps.saveKey);
    this.state = restored.value;
    this.warning = restored.error ?? '';
    this.scenario = restored.value
      ? deps.resolveScenario(restored.value.scenarioId)
      : deps.resolveScenario(deps.initialWorldId);
  }

  getSnapshot(): SessionSnapshot {
    return {
      state: this.state,
      scenario: this.scenario,
      activity: this.activity,
      busy: this.activity !== 'idle',
      warning: this.warning,
    };
  }

  subscribe(listener: (snapshot: SessionSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getState(): WorldState | null {
    return this.state;
  }

  getScenario(): Scenario {
    return this.scenario;
  }

  private emit(): void {
    const snapshot = this.getSnapshot();
    for (const listener of [...this.listeners]) listener(snapshot);
  }

  private commitState(next: WorldState): void {
    this.state = next;
    const saved = saveGame(this.deps.storage, this.deps.saveKey, next);
    this.warning = saved.ok ? '' : (saved.error ?? '存档写入失败');
    this.deps.onStateCommitted?.(next);
    this.emit();
  }

  private cancelCurrent(): void {
    this.epoch++;
    this.controller?.abort();
    this.controller = undefined;
    this.activity = 'idle';
  }

  private async execute<T>(
    activity: SessionActivity,
    task: (epoch: number, signal: AbortSignal) => Promise<T> | T,
  ): Promise<SessionResult<T>> {
    if (this.activity !== 'idle') {
      return { ok: false, error: '正在处理上一回合，请稍候。' };
    }
    const epoch = ++this.epoch;
    const controller = new AbortController();
    this.controller = controller;
    this.activity = activity;
    this.emit();
    try {
      const value = await task(epoch, controller.signal);
      if (epoch !== this.epoch) return { ok: false, error: '操作已取消。' };
      return { ok: true, value };
    } catch (error) {
      if (epoch !== this.epoch || controller.signal.aborted) return { ok: false, error: '操作已取消。' };
      const message = error instanceof Error ? error.message : '操作失败，请重试。';
      this.warning = message;
      this.emit();
      return { ok: false, error: message };
    } finally {
      if (epoch === this.epoch) {
        this.activity = 'idle';
        this.controller = undefined;
        this.emit();
      }
    }
  }

  private async requestPresentation(epoch: number, signal: AbortSignal): Promise<void> {
    if (!this.state || this.state.status === 'ended' || this.state.pending) return;
    const state = this.state;
    const driver = this.deps.createDriver(state.mode);
    const { presentation, nextRngState } = await driver.presentTurn(state, this.scenario, { signal });
    if (epoch !== this.epoch) return;
    this.commitState({ ...state, rngState: nextRngState, pending: presentation });
  }

  async start(
    mode: GameMode,
    autoPlay = false,
    prepare?: (state: WorldState) => WorldState,
  ): Promise<SessionResult> {
    this.cancelCurrent();
    const base = createGame(this.scenario, mode);
    base.autoPlay = autoPlay;
    const prepared = prepare ? prepare(base) : base;
    prepared.autoPlay = autoPlay;
    this.commitState(prepared);
    if (!autoPlay && prepared.status === 'playing') {
      return this.execute('turn', (epoch, signal) => this.requestPresentation(epoch, signal));
    }
    return { ok: true };
  }

  /** 读档后如缺少当前回合事件，补抽一次；其余情况无操作。 */
  async resume(): Promise<SessionResult> {
    const state = this.state;
    if (this.activity !== 'idle' || !state || state.status !== 'playing' || state.autoPlay || state.pending) {
      return { ok: true };
    }
    return this.execute('turn', (epoch, signal) => this.requestPresentation(epoch, signal));
  }

  async choose(choiceId: string): Promise<SessionResult> {
    return this.execute('turn', async (epoch, signal) => {
      const state = this.state;
      if (!state || state.status === 'ended') throw new Error('本局已结束。');
      const pending = state.pending;
      if (!pending) throw new Error('当前没有待抉择事件。');
      const selected = pending.choices.find((choice) => choice.id === choiceId);
      if (!selected) throw new Error('该选项不属于当前回合。');
      const next = applyChoice(state, selected, state.rngState, this.scenario);
      this.commitState(next);
      if (next.status === 'playing') await this.requestPresentation(epoch, signal);
    });
  }

  async submitAction(rawText: string): Promise<SessionResult> {
    const text = rawText.trim();
    if (!text) return { ok: false, error: '请输入行动内容。' };
    if (text.length > 300) return { ok: false, error: '行动内容最多 300 字。' };
    return this.execute('action', async (epoch, signal) => {
      const state = this.state;
      if (!state || state.status === 'ended') throw new Error('本局已结束。');
      if (state.autoPlay) throw new Error('看海模式请先回到手动抉择。');
      const driver = this.deps.createDriver(state.mode);
      const intent = await driver.interpretAction(state, this.scenario, text, { signal });
      if (epoch !== this.epoch) return;
      const { resolution, nextRngState } = adjudicateAction(state, this.scenario, intent);
      const narration = await driver.narrateAction(state, this.scenario, intent, resolution, { signal });
      if (epoch !== this.epoch) return;
      const action: ActionRecord = {
        text,
        intent,
        check: resolution.check,
        source: driver.mode,
      };
      const result: AutoTurnResult = {
        title: narration.title,
        narration: narration.narration,
        outcome: resolution.summary,
        effect: resolution.effect,
        action,
      };
      const next = applyFreeActionResult(state, result, nextRngState, this.scenario);
      this.commitState(next);
      if (next.status === 'playing') await this.requestPresentation(epoch, signal);
    });
  }

  breakthrough(): SessionResult {
    if (this.activity !== 'idle') return { ok: false, error: '正在处理上一回合，请稍候。' };
    const state = this.state;
    if (!state || state.status === 'ended') return { ok: false, error: '本局已结束。' };
    let result: { state: WorldState; success: boolean };
    try {
      result = attemptBreakthrough(state, this.scenario);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '无法突破。' };
    }
    if (result.state === state) return { ok: false, error: '灵力不足，无法突破。' };
    this.commitState(result.state);
    return { ok: true };
  }

  async stepAuto(): Promise<SessionResult> {
    return this.execute('auto', async (epoch, signal) => {
      const state = this.state;
      if (!state || state.status === 'ended') throw new Error('本局已结束。');
      if (!state.autoPlay) throw new Error('当前不是看海模式。');
      const driver = this.deps.createDriver(state.mode);
      const { result, nextRngState } = await driver.presentAutoTurn(state, this.scenario, { signal });
      if (epoch !== this.epoch) return;
      this.commitState(applyAutoTurn(state, result, nextRngState, this.scenario));
    });
  }

  setPaused(paused: boolean): SessionResult {
    if (this.activity !== 'idle') return { ok: false, error: '正在处理上一回合，请稍候。' };
    const state = this.state;
    if (!state || state.status === 'ended') return { ok: false, error: '本局已结束。' };
    if (!state.autoPlay) return { ok: false, error: '当前不是看海模式。' };
    if (Boolean(state.paused) === paused) return { ok: true };
    this.commitState({ ...state, paused });
    return { ok: true };
  }

  async setAutoPlay(autoPlay: boolean): Promise<SessionResult> {
    if (this.activity !== 'idle') return { ok: false, error: '正在处理上一回合，请稍候。' };
    const state = this.state;
    if (!state || state.status === 'ended') return { ok: false, error: '本局已结束。' };
    this.commitState({ ...state, autoPlay, paused: false });
    if (!autoPlay) {
      return this.execute('turn', (epoch, signal) => this.requestPresentation(epoch, signal));
    }
    return { ok: true };
  }

  setWorld(worldId: string): SessionResult {
    if (this.activity !== 'idle') return { ok: false, error: '正在处理上一回合，请稍候。' };
    if (this.state) return { ok: false, error: '进行中的对局不能切换世界。' };
    this.scenario = this.deps.resolveScenario(worldId);
    this.emit();
    return { ok: true };
  }

  restart(): SessionResult {
    this.cancelCurrent();
    this.state = null;
    this.warning = '';
    const removed = deleteGame(this.deps.storage, this.deps.saveKey);
    this.deps.onStateCommitted?.(null);
    this.emit();
    return removed.ok ? { ok: true } : { ok: false, error: removed.error };
  }

  dispose(): void {
    this.cancelCurrent();
    this.listeners.clear();
  }
}
