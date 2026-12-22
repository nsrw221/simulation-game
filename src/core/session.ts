import type { ModeDriver } from './driver.js';
import { clearApiHealthScope } from './api-driver.js';
import {
  applyAutoTurn, applyChoice, applyFreeActionResult, attemptBreakthrough, commitGrowthBreakthrough,
  consolidateGrowth, createGame, decideGrowthAutoAction, deleteGame, loadGameResult,
  previewGrowthBreakthrough, saveGame, trainGrowth, type CreateGameOptions,
} from './engine.js';
import {
  isGrowthRulesState, isGrowthTrainingCommandText,
} from './growth-rules.js';
import { adjudicateAction } from './free-action.js';
import { LocalDriver } from './local-driver.js';
import {
  isLifeChoiceId, settleLifeCommand, forcedRestPresentation, REST_CHOICE_ID, REST_EVENT_ID,
} from './life-runtime.js';
import { nextRandom } from './rng.js';
import { snapshotForScenario } from './world-module.js';
import type { KeyValueStorage, StorageReadStatus, StorageWriteResult } from './storage.js';
import type { GrowthBreakthroughPreview } from './growth-rules.js';
import type {
  ActionCheck, ActionRecord, ActionResolution, AutoTurnResult, GameMode, LifeOffer, LifeRules, Scenario, WorldSnapshot, WorldState,
} from './types.js';

export type SessionActivity = 'idle' | 'turn' | 'action' | 'auto';

let nextApiHealthScope = 1;

type ApiNoticeDriver = ModeDriver & {
  setHealthScope?: (scope: string) => void;
  getLastNotice?: () => string;
};

type IntentSourceDriver = ModeDriver & {
  getLastIntentSource?: () => GameMode;
};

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
  loadStatus: StorageReadStatus;
}

export interface GameSessionDeps {
  storage: KeyValueStorage;
  saveKey: string;
  resolveScenario: (worldId: string, snapshot?: WorldSnapshot) => Scenario;
  initialWorldId: string;
  createDriver: (mode: GameMode) => ModeDriver;
  /** 单局状态写入后触发，用于局外奖励等联动；不应在这里修改单局状态。 */
  onStateCommitted?: (state: WorldState | null) => void;
  /** 结局状态写入单局存档前调用；用于先幂等持久化奖励队列，失败则中止本次提交。 */
  onBeforeEndingCommit?: (state: WorldState) => StorageWriteResult;
  /** 人生规则注入:v6 待选追加主动选项,choose/看海统一走 settleLifeCommand 结算。 */
  lifeRules?: LifeRules;
  lifePriority?: (state: Readonly<WorldState>, offers: LifeOffer[]) => LifeOffer[];
}

/**
 * 应用服务层：界面只发命令和读快照，所有混合了异步驱动的状态变化都在这里串行执行。
 * 使用请求代次（epoch）和 AbortController 防止重开/读档后旧响应写回新一局。
 */
export class GameSession {
  private state: WorldState | null;
  private scenario: Scenario;
  private warning: string;
  private apiNotice = '';
  private readonly apiHealthScope = `session-${nextApiHealthScope++}`;
  private loadStatus: StorageReadStatus;
  private activity: SessionActivity = 'idle';
  private epoch = 0;
  private controller: AbortController | undefined;
  private readonly listeners = new Set<(snapshot: SessionSnapshot) => void>();

  constructor(private readonly deps: GameSessionDeps) {
    const restored = loadGameResult(deps.storage, deps.saveKey);
    this.loadStatus = restored.status;
    this.warning = restored.error ?? '';
    if (restored.value) {
      this.scenario = deps.resolveScenario(restored.value.scenarioId, restored.value.worldSnapshot);
      this.state = restored.value.worldSnapshot
        ? restored.value
        : { ...restored.value, worldSnapshot: snapshotForScenario(this.scenario) };
    } else {
      this.scenario = deps.resolveScenario(deps.initialWorldId);
      this.state = null;
    }
  }

  getSnapshot(): SessionSnapshot {
    const warning = [this.warning, this.apiNotice].filter(Boolean).join(' ');
    return {
      state: this.state,
      scenario: this.scenario,
      activity: this.activity,
      busy: this.activity !== 'idle',
      warning,
      loadStatus: this.loadStatus,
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

  private createDriver(mode: GameMode): ModeDriver {
    const driver = this.bindApiDriver(this.deps.createDriver(mode));
    const lifeAware = driver as { setLifeRules?: LocalDriver['setLifeRules'] };
    if (typeof lifeAware.setLifeRules === 'function') lifeAware.setLifeRules(this.deps.lifeRules, this.deps.lifePriority);
    return driver;
  }

  /**
   * 把 UI 直接创建的 API 驱动（如叙事增强）纳入当前会话健康作用域。
   * 设置恢复只清本会话记录，不触碰其他会话。
   */
  bindApiDriver<T extends ModeDriver>(driver: T): T {
    const scoped = driver as ApiNoticeDriver;
    if (typeof scoped.setHealthScope === 'function') scoped.setHealthScope(this.apiHealthScope);
    return driver;
  }

  /** 显式保存设置或连接成功后：清当前会话的 API 健康状态与过期 API 提示。 */
  recoverApiHealth(): void {
    clearApiHealthScope(this.apiHealthScope);
    this.apiNotice = '';
    this.emit();
  }

  /** 将 API 降级/熔断提示带到状态栏；不把它写进剧情正文或时间线。 */
  private noteDriver(driver: ModeDriver): void {
    const source = driver as ApiNoticeDriver;
    if (typeof source.getLastNotice !== 'function') return;
    const notice = source.getLastNotice();
    if (notice) this.apiNotice = notice;
  }

  private intentSourceOf(driver: ModeDriver): GameMode {
    const source = driver as IntentSourceDriver;
    const reported = typeof source.getLastIntentSource === 'function'
      ? source.getLastIntentSource()
      : driver.mode;
    return reported === 'api' || reported === 'local' ? reported : driver.mode;
  }

  private commitState(next: WorldState): SessionResult {
    if (next.life && this.state && next.turn > this.state.turn) {
      this.deps.lifeRules?.afterTurn?.(next);
    }
    if (next.status === 'ended') {
      let prepared: StorageWriteResult;
      try {
        prepared = this.deps.onBeforeEndingCommit?.(next) ?? { ok: true };
      } catch (error) {
        const message = error instanceof Error ? error.message : '结局奖励写入失败，已保留本局状态。';
        this.warning = message;
        this.emit();
        return { ok: false, error: message };
      }
      if (!prepared.ok) {
        const message = prepared.error ?? '结局奖励写入失败，已保留本局状态。';
        this.warning = message;
        this.emit();
        return { ok: false, error: message };
      }
    }
    const saved = saveGame(this.deps.storage, this.deps.saveKey, next);
    if (!saved.ok) {
      const message = saved.error ?? '存档写入失败，请重试。';
      this.warning = message;
      this.emit();
      return { ok: false, error: message };
    }
    this.state = next;
    this.loadStatus = 'ok';
    this.warning = '';
    this.deps.onStateCommitted?.(next);
    this.emit();
    return { ok: true };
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
    this.apiNotice = '';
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
    const driver = this.createDriver(state.mode);
    const { presentation, nextRngState } = await driver.presentTurn(state, this.scenario, { signal });
    if (epoch !== this.epoch) return;
    this.noteDriver(driver);
    const committed = this.commitState({ ...state, rngState: nextRngState, pending: presentation });
    if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
  }

  /** 本回合已经成功写档后，下一回合加载失败不能反报为本次选择/行动失败。 */
  private async requestPresentationAfterCommit(epoch: number, signal: AbortSignal): Promise<void> {
    try {
      await this.requestPresentation(epoch, signal);
    } catch (error) {
      if (epoch !== this.epoch || signal.aborted) throw error;
      const detail = error instanceof Error ? error.message : '请稍后重试。';
      this.warning = `本回合已保存，但下一回合加载失败：${detail}`;
      this.emit();
    }
  }

  async start(
    mode: GameMode,
    autoPlay = false,
    prepare?: (state: WorldState) => WorldState,
    options?: CreateGameOptions,
  ): Promise<SessionResult> {
    if (this.loadStatus === 'corrupted' || this.loadStatus === 'unsupported') {
      return {
        ok: false,
        error: this.loadStatus === 'unsupported'
          ? '存档版本较新或不受支持，已保留原档；请升级后再读取。'
          : '存档损坏，请先重置损坏存档后再开始新游戏。',
      };
    }
    this.cancelCurrent();
    this.apiNotice = '';
    const base = createGame(this.scenario, mode, undefined, options);
    base.autoPlay = autoPlay;
    const prepared = prepare ? prepare(base) : base;
    prepared.autoPlay = autoPlay;
    const committed = this.commitState(prepared);
    if (!committed.ok) return committed;
    if (!autoPlay && prepared.status === 'playing') {
      return this.execute('turn', (epoch, signal) => this.requestPresentationAfterCommit(epoch, signal));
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

  private verifyPending(state: WorldState): void {
    if (!state.life || !state.pending) return;
    const local = new LocalDriver();
    local.setLifeRules(this.deps.lifeRules, this.deps.lifePriority);
    if (!local.matchesPending(state, this.scenario)) {
      throw new Error('待选内容与本局规则不符，已保留原存档。');
    }
  }

  async choose(choiceId: string): Promise<SessionResult> {
    return this.execute('turn', async (epoch, signal) => {
      const state = this.state;
      if (!state || state.status === 'ended') throw new Error('本局已结束。');
      const pending = state.pending;
      if (!pending) throw new Error('当前没有待抉择事件。');
      this.verifyPending(state);
      const selected = pending.choices.find((choice) => choice.id === choiceId);
      if (!selected) throw new Error('该选项不属于当前回合。');
      if (state.life && isLifeChoiceId(selected.id)) {
        if (!this.deps.lifeRules) throw new Error('人生规则未加载，保留当前待选。');
        const settled = settleLifeCommand(state, this.deps.lifeRules, {
          runId: state.runId ?? '', turn: state.turn,
          eventId: pending.eventId ?? '', choiceId: selected.id,
        }, this.scenario);
        if (!settled.ok) throw new Error(settled.reason);
        const committed = this.commitState(settled.state);
        if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
        if (settled.state.status === 'playing') await this.requestPresentationAfterCommit(epoch, signal);
        return;
      }
      const next = applyChoice(state, selected, state.rngState, this.scenario);
      const committed = this.commitState(next);
      if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
      if (next.status === 'playing') await this.requestPresentationAfterCommit(epoch, signal);
    });
  }

  async submitAction(rawText: string): Promise<SessionResult<GrowthBreakthroughPreview | undefined>> {
    const text = rawText.trim();
    if (!text) return { ok: false, error: '请输入行动内容。' };
    if (text.length > 300) return { ok: false, error: '行动内容最多 300 字。' };
    return this.execute('action', async (epoch, signal) => {
      const state = this.state;
      if (!state || state.status === 'ended') throw new Error('本局已结束。');
      if (state.autoPlay) throw new Error('看海模式请先回到手动抉择。');
      this.verifyPending(state);
      if (forcedRestPresentation(state)) throw new Error('精力已耗尽，请先休整。');
      if (isGrowthRulesState(state)) {
        if (/突破/.test(text)) {
          // 自由行动里的突破只到只读预览；不改状态、不消耗随机数。
          return previewGrowthBreakthrough(state, this.scenario);
        }
      }
      const driver = this.createDriver(state.mode);
      const intent = await driver.interpretAction(state, this.scenario, text, { signal });
      if (epoch !== this.epoch) return;
      this.noteDriver(driver);
      const intentSource = this.intentSourceOf(driver);
      if (isGrowthRulesState(state) && isGrowthTrainingCommandText(text)) {
        const trainingIntent = { ...intent, actionType: 'cultivate' as const };
        const check: ActionCheck = {
          stat: 'comprehension',
          chance: 1,
          roll: 1,
          outcome: 'success',
          reasons: ['专修指令：按整周连续推进至下一目标点，不额外掷骰。'],
        };
        const resolution: ActionResolution = {
          intent: trainingIntent,
          allowed: true,
          check,
          effect: {},
          summary: '专修指令生效。',
        };
        const narration = await driver.narrateAction(state, this.scenario, trainingIntent, resolution, { signal });
        if (epoch !== this.epoch) return;
        this.noteDriver(driver);
        const action: ActionRecord = {
          text,
          intent: trainingIntent,
          check,
          source: intentSource,
        };
        const trained = trainGrowth(state, this.scenario, {
          title: narration.title,
          narration: narration.narration,
          action,
        });
        if (!trained.ok) throw new Error(trained.error ?? '无法专修。');
        const committed = this.commitState(trained.state);
        if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
        if (trained.state.status === 'playing') {
          await this.requestPresentationAfterCommit(epoch, signal);
        }
        return undefined;
      }
      const { resolution, nextRngState } = adjudicateAction(state, this.scenario, intent);
      const narration = await driver.narrateAction(state, this.scenario, intent, resolution, { signal });
      if (epoch !== this.epoch) return;
      this.noteDriver(driver);
      const action: ActionRecord = {
        text,
        intent,
        check: resolution.check,
        source: intentSource,
      };
      const result: AutoTurnResult = {
        title: narration.title,
        narration: narration.narration,
        outcome: resolution.summary,
        effect: resolution.effect,
        action,
      };
      const next = applyFreeActionResult(state, result, nextRngState, this.scenario);
      const committed = this.commitState(next);
      if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
      if (next.status === 'playing') await this.requestPresentationAfterCommit(epoch, signal);
      return undefined;
    });
  }

  growthBreakthroughPreview(): GrowthBreakthroughPreview | null {
    const state = this.state;
    if (!state || !isGrowthRulesState(state)) return null;
    try {
      return previewGrowthBreakthrough(state, this.scenario);
    } catch {
      return null;
    }
  }

  async growthTrain(): Promise<SessionResult> {
    return this.execute('action', async (epoch, signal) => {
      const state = this.state;
      if (!state || state.status === 'ended') throw new Error('本局已结束。');
      if (state.autoPlay) throw new Error('看海模式请先回到手动抉择。');
      const trained = trainGrowth(state, this.scenario);
      if (!trained.ok) throw new Error(trained.error ?? '无法专修。');
      const committed = this.commitState(trained.state);
      if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
      if (trained.state.status === 'playing') {
        await this.requestPresentationAfterCommit(epoch, signal);
      }
    });
  }

  async growthConsolidate(): Promise<SessionResult> {
    return this.execute('action', async (epoch, signal) => {
      const state = this.state;
      if (!state || state.status === 'ended') throw new Error('本局已结束。');
      if (state.autoPlay) throw new Error('看海模式请先回到手动抉择。');
      const consolidated = consolidateGrowth(state, this.scenario);
      if (!consolidated.ok) throw new Error(consolidated.error ?? '无法巩固。');
      const committed = this.commitState(consolidated.state);
      if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
      if (consolidated.state.status === 'playing') {
        await this.requestPresentationAfterCommit(epoch, signal);
      }
    });
  }

  async growthConfirmBreakthrough(expected?: { runId?: string; turn?: number }): Promise<SessionResult> {
    return this.execute('action', async (epoch, signal) => {
      const state = this.state;
      if (!state || state.status === 'ended') throw new Error('本局已结束。');
      if (state.autoPlay) throw new Error('看海模式请先回到手动抉择。');
      if (expected?.turn !== undefined && expected.turn !== state.turn) {
        throw new Error('突破预览已过期，请重新预览。');
      }
      if (expected?.runId !== undefined && expected.runId !== state.runId) {
        throw new Error('突破预览已过期，请重新预览。');
      }
      const attempted = commitGrowthBreakthrough(state, this.scenario);
      if (!attempted.ok) throw new Error(attempted.error ?? '无法突破。');
      const committed = this.commitState(attempted.state);
      if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
      if (attempted.state.status === 'playing') {
        await this.requestPresentationAfterCommit(epoch, signal);
      }
    });
  }

  breakthrough(): SessionResult {
    if (this.activity !== 'idle') return { ok: false, error: '正在处理上一回合，请稍候。' };
    const state = this.state;
    if (!state || state.status === 'ended') return { ok: false, error: '本局已结束。' };
    if (isGrowthRulesState(state)) {
      return { ok: false, error: '新规则突破需先查看预览并原子确认。' };
    }
    let result: { state: WorldState; success: boolean };
    try {
      result = attemptBreakthrough(state, this.scenario);
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : '无法突破。' };
    }
    if (result.state === state) return { ok: false, error: '灵力不足，无法突破。' };
    return this.commitState(result.state);
  }

  async stepAuto(): Promise<SessionResult> {
    return this.execute('auto', async (epoch, signal) => {
      const state = this.state;
      if (!state || state.status === 'ended') throw new Error('本局已结束。');
      if (!state.autoPlay) throw new Error('当前不是看海模式。');
      if (isGrowthRulesState(state)) {
        const decision = decideGrowthAutoAction(state, this.scenario);
        if (decision === 'train') {
          const trained = trainGrowth(state, this.scenario);
          if (!trained.ok) throw new Error(trained.error ?? '自动专修失败。');
          const committed = this.commitState(trained.state);
          if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
          return;
        }
        if (decision === 'breakthrough') {
          const attempted = commitGrowthBreakthrough(state, this.scenario);
          if (!attempted.ok) throw new Error(attempted.error ?? '自动突破失败。');
          const committed = this.commitState(attempted.state);
          if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
          return;
        }
      }
      const driver = this.createDriver(state.mode);
      this.verifyPending(state);
      if (state.life && !this.deps.lifeRules) throw new Error('人生规则未加载，无法自动推进。');
      if (state.life && this.deps.lifeRules) {
        // v6 看海与手动同走权威本地待选(含人生主动选项),避免 API 原创绕过;
        // 在隔离副本上挂 presentation 校验,成功仅提交一次,拒绝不耗 RNG。
        const local = new LocalDriver();
        local.setLifeRules(this.deps.lifeRules, this.deps.lifePriority);
        const { presentation, nextRngState } = await local.presentTurn(state, this.scenario, { signal });
        if (epoch !== this.epoch) return;
        const working: WorldState = { ...state, pending: presentation, rngState: nextRngState };
        const executable = presentation.choices.filter((choice) => {
          if (choice.id === REST_CHOICE_ID) return presentation.eventId === REST_EVENT_ID && !!forcedRestPresentation(working);
          if (!isLifeChoiceId(choice.id)) return true;
          return this.deps.lifeRules!.check(working, {
            runId: working.runId ?? '', turn: working.turn,
            eventId: presentation.eventId ?? '', choiceId: choice.id,
          }).ok;
        });
        if (executable.length === 0) throw new Error('当前没有可执行的选项。');
        const { value, nextState } = nextRandom(nextRngState);
        const choice = executable[Math.floor(value * executable.length)];
        if (isLifeChoiceId(choice.id)) {
          const settled = settleLifeCommand(working, this.deps.lifeRules, {
            runId: working.runId ?? '', turn: working.turn,
            eventId: presentation.eventId ?? '', choiceId: choice.id,
          }, this.scenario);
          if (!settled.ok) throw new Error(settled.reason);
          const committed = this.commitState({ ...settled.state, rngState: nextState });
          if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
          return;
        }
        const committed = this.commitState(applyAutoTurn(working, {
          eventId: presentation.eventId,
          title: presentation.title,
          narration: presentation.narration,
          label: choice.label,
          outcome: choice.outcomeText,
          effect: choice.effect,
        }, nextState, this.scenario));
        if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
        return;
      }
      const { result, nextRngState } = await driver.presentAutoTurn(state, this.scenario, { signal });
      if (epoch !== this.epoch) return;
      this.noteDriver(driver);
      const committed = this.commitState(applyAutoTurn(state, result, nextRngState, this.scenario));
      if (!committed.ok) throw new Error(committed.error ?? '存档写入失败，请重试。');
    });
  }

  setPaused(paused: boolean): SessionResult {
    if (this.activity !== 'idle') return { ok: false, error: '正在处理上一回合，请稍候。' };
    const state = this.state;
    if (!state || state.status === 'ended') return { ok: false, error: '本局已结束。' };
    if (!state.autoPlay) return { ok: false, error: '当前不是看海模式。' };
    if (Boolean(state.paused) === paused) return { ok: true };
    return this.commitState({ ...state, paused });
  }

  async setAutoPlay(autoPlay: boolean): Promise<SessionResult> {
    if (this.activity !== 'idle') return { ok: false, error: '正在处理上一回合，请稍候。' };
    const state = this.state;
    if (!state || state.status === 'ended') return { ok: false, error: '本局已结束。' };
    const committed = this.commitState({ ...state, autoPlay, paused: false });
    if (!committed.ok) return committed;
    if (!autoPlay) {
      return this.execute('turn', (epoch, signal) => this.requestPresentationAfterCommit(epoch, signal));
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
    const removed = deleteGame(this.deps.storage, this.deps.saveKey);
    if (!removed.ok) {
      const message = removed.error ?? '存档删除失败';
      this.warning = message;
      this.emit();
      return { ok: false, error: message };
    }
    this.state = null;
    this.apiNotice = '';
    this.loadStatus = 'empty';
    this.warning = '';
    this.deps.onStateCommitted?.(null);
    this.emit();
    return { ok: true };
  }

  dispose(): void {
    this.cancelCurrent();
    clearApiHealthScope(this.apiHealthScope);
    this.listeners.clear();
  }
}
