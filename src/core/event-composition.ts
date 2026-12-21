import { evaluateCondition } from './event-condition.js';
import type {
  Choice, EventPredicate, EventSlot, EventVariant, Scenario, ScenarioEvent, WorldState,
} from './types.js';

/** 情境事实只读值：由具体世界代码整理，通用组合函数不解释其含义。 */
export type SituationFactValue = string | number | boolean | readonly string[];

/** 本次情境中已绑定的人物快照；只读、短暂，不进存档或世界卡。 */
export interface SituationParticipant {
  id: string;
  name: string;
  goal?: string;
  traits: readonly string[];
  memory: readonly string[];
  alive: boolean;
}

/**
 * 一次动态事件的短暂只读情境：原型 ID、已绑定参与者、动机与相关事实。
 * 人物目标与剧情标记由世界代码转换成动机/事实，本模块不认识任何具体人物或标记。
 */
export interface EventSituation {
  archetypeId: string;
  participants: readonly SituationParticipant[];
  motive: string;
  facts: Readonly<Record<string, SituationFactValue>>;
}

/** 选项来源：提供自己的适用条件和具体行动；按声明顺序被组合。 */
export interface ChoiceSource {
  id: string;
  applies(situation: Readonly<EventSituation>): boolean;
  choices(situation: Readonly<EventSituation>): readonly Choice[];
}

/**
 * 汇合基础、动机、经历等选项来源：只采纳适用来源，保持声明顺序。
 * 拒绝空/重复 ID 与空选项，克隆每个选项及其效果，避免来源之间共享可变对象。
 */
export function composeChoices(
  situation: Readonly<EventSituation>,
  sources: readonly ChoiceSource[],
): Choice[] {
  if (!Array.isArray(sources) || sources.length === 0) {
    throw new Error('组合事件至少需要一个选项来源');
  }
  const result: Choice[] = [];
  const choiceIds = new Set<string>();
  const sourceIds = new Set<string>();
  for (const source of sources) {
    const sourceId = typeof source.id === 'string' ? source.id.trim() : '';
    if (!sourceId) throw new Error('选项来源缺少 ID');
    if (sourceIds.has(sourceId)) throw new Error(`选项来源 ID 重复：${sourceId}`);
    sourceIds.add(sourceId);
    if (!source.applies(situation)) continue;
    const generated = source.choices(situation);
    if (!Array.isArray(generated) || generated.length === 0) {
      throw new Error(`选项来源 ${sourceId} 没有可用行动`);
    }
    for (const raw of generated) {
      if (!raw || typeof raw !== 'object') {
        throw new Error(`选项来源 ${sourceId} 给出了无效选项`);
      }
      const choice = structuredClone(raw);
      const id = typeof choice.id === 'string' ? choice.id.trim() : '';
      if (!id) throw new Error(`选项来源 ${sourceId} 的选项缺少 ID`);
      if (choiceIds.has(id)) throw new Error(`选项 ID 重复：${id}`);
      if (typeof choice.label !== 'string' || !choice.label.trim()) {
        throw new Error(`选项 ${id} 缺少行动文本`);
      }
      if (typeof choice.outcomeText !== 'string' || !choice.outcomeText.trim()) {
        throw new Error(`选项 ${id} 缺少结果文本`);
      }
      if (!choice.effect || typeof choice.effect !== 'object') {
        throw new Error(`选项 ${id} 缺少效果对象`);
      }
      choiceIds.add(id);
      result.push(choice);
    }
  }
  if (result.length === 0) throw new Error('组合事件没有可用选项');
  return result;
}

const MAX_EVENT_CHOICES = 12;
const MAX_EVENT_NARRATION = 8000;

interface OrderedSlot {
  slot: EventSlot;
  index: number;
}

interface OrderedVariant {
  variant: EventVariant;
  index: number;
}

interface SelectedVariant {
  slotIndex: number;
  variantIndex: number;
  variant: EventVariant;
}

function orderedSlots(slots: readonly EventSlot[]): OrderedSlot[] {
  return slots
    .map((slot, index) => ({ slot, index }))
    .sort((left, right) => right.slot.priority - left.slot.priority || left.index - right.index);
}

function orderedVariants(variants: readonly EventVariant[]): OrderedVariant[] {
  return variants
    .map((variant, index) => ({ variant, index }))
    .sort((left, right) => right.variant.priority - left.variant.priority || left.index - right.index);
}

function collectDeclaredChoiceIds(event: ScenarioEvent): Set<string> {
  const ids = new Set<string>();
  const add = (rawId: unknown): void => {
    const id = typeof rawId === 'string' ? rawId.trim() : '';
    if (!id) throw new Error('条件选项缺少 ID');
    if (ids.has(id)) throw new Error(`选项 ID 重复：${id}`);
    ids.add(id);
  };
  for (const choice of event.choices) add(choice.id);
  for (const slot of event.slots ?? []) {
    for (const variant of slot.variants) {
      for (const choice of variant.extraChoices ?? []) add(choice.id);
    }
  }
  return ids;
}

function validateHideChoiceIds(event: ScenarioEvent, declared: Set<string>): void {
  for (const slot of event.slots ?? []) {
    for (const variant of slot.variants) {
      for (const rawId of variant.hideChoiceIds ?? []) {
        const id = typeof rawId === 'string' ? rawId.trim() : '';
        if (!declared.has(id)) throw new Error(`隐藏选项 ID 不存在：${id}`);
      }
    }
  }
}

function selectVariants(
  event: ScenarioEvent,
  state: Readonly<WorldState>,
  scenario?: Scenario,
): SelectedVariant[] | null {
  const selected: SelectedVariant[] = [];
  for (const orderedSlot of orderedSlots(event.slots ?? [])) {
    const variants = orderedVariants(orderedSlot.slot.variants);
    const matched: OrderedVariant[] = [];
    for (const entry of variants) {
      if (entry.variant.fallback === true) continue;
      const condition = entry.variant.condition;
      const status = condition === undefined ? 'matched' : evaluateCondition(condition, state, scenario).status;
      if (status === 'invalid') return null;
      if (status === 'matched' && (!orderedSlot.slot.exclusive || matched.length === 0)) matched.push(entry);
    }
    const picked = matched.length > 0
      ? matched
      : variants.filter((entry) => entry.variant.fallback === true).slice(0, 1);
    for (const entry of picked) {
      selected.push({
        slotIndex: orderedSlot.index,
        variantIndex: entry.index,
        variant: entry.variant,
      });
    }
  }
  return selected;
}

// 仅采纳命中分支中的正向人物证据，不从否定、未命中分支或效果目标猜姓名。
function participants(
  condition: EventPredicate | undefined,
  state: Readonly<WorldState>,
  scenario?: Scenario,
): string[] {
  if (!condition || evaluateCondition(condition, state, scenario).status !== 'matched') return [];
  switch (condition.op) {
    case 'all':
    case 'any': return condition.nodes.flatMap(node => participants(node, state, scenario));
    case 'npcPresent':
    case 'npcAffinityGte':
    case 'npcAffinityLte': return [condition.npcId];
    default: return [];
  }
}

function composeNarration(
  event: ScenarioEvent, selected: readonly SelectedVariant[], state: Readonly<WorldState>,
  diagnostics: string[], scenario?: Scenario,
): string | null {
  const overrides = selected.filter(e => e.variant.bodyOverride !== undefined);
  const winner = overrides[0]?.variant;
  for (const entry of overrides.slice(1)) {
    diagnostics.push(`slots[${entry.slotIndex}].variants[${entry.variantIndex}].bodyOverride 被更早命中的正文覆盖`);
  }
  const parts = [{ text: winner?.bodyOverride ?? event.narration, condition: winner?.condition }];
  for (const { variant } of selected) {
    if (variant.bodyAppend !== undefined) parts.push({ text: variant.bodyAppend, condition: variant.condition });
  }
  const lines: string[] = [];
  for (const { text, condition } of parts) {
    if (!text.includes('【姓名】')) {
      lines.push(text);
      continue;
    }
    const local = participants(condition, state, scenario);
    const ids = new Set(local.length ? local : participants(event.condition, state, scenario));
    const name = ids.size === 1 ? state.characters[[...ids][0]]?.name : undefined;
    if (!name?.trim()) {
      diagnostics.push('正文中的【姓名】缺少唯一可参与人物');
      return null;
    }
    lines.push(text.replaceAll('【姓名】', () => name));
  }
  return lines.join('\n');
}

function compositionSources(
  event: ScenarioEvent,
  selected: readonly SelectedVariant[],
  hidden: ReadonlySet<string>,
): ChoiceSource[] {
  const sources: ChoiceSource[] = [];
  const add = (id: string, choices: readonly Choice[]): void => {
    if (choices.length === 0) return;
    sources.push({ id, applies: () => true, choices: () => choices });
  };
  add('base', event.choices.filter((choice) => !hidden.has(choice.id.trim())));
  for (const entry of selected) {
    const extraChoices = entry.variant.extraChoices ?? [];
    if (extraChoices.length === 0) continue;
    add(
      `slot-${entry.slotIndex}-variant-${entry.variantIndex}`,
      extraChoices.filter((choice) => !hidden.has(choice.id.trim())),
    );
  }
  return sources;
}

/**
 * 解析一个已通过 B1 校验的模块化事件：先检查事件条件，再按槽优先级与数组下标
 * 选择变体，合成正文与选项。空集、最终选项超限时仅可退回合法基础退出项；无退出项
 * 则返回 null。输入与状态均不修改，返回值与输入不共享引用，不消耗随机状态。
 */
export function resolveModularEvent(
  event: ScenarioEvent,
  state: Readonly<WorldState>,
  scenario?: Scenario,
): ScenarioEvent | null {
  return inspectModularEvent(event, state, scenario).event;
}

/** 作者预览可读取冲突位置。诊断只属于本次解析，不进入事件、存档或运行日志。 */
export function inspectModularEvent(
  event: ScenarioEvent,
  state: Readonly<WorldState>,
  scenario?: Scenario,
) {
  const diagnostics: string[] = [];
  return { event: assembleEvent(event, state, diagnostics, scenario), diagnostics };
}

function assembleEvent(
  event: ScenarioEvent, state: Readonly<WorldState>, diagnostics: string[], scenario?: Scenario,
): ScenarioEvent | null {
  if (event.condition !== undefined
    && evaluateCondition(event.condition, state, scenario).status !== 'matched') {
    return null;
  }

  const declaredIds = collectDeclaredChoiceIds(event);
  validateHideChoiceIds(event, declaredIds);
  const exitChoice = event.exitChoiceId === undefined
    ? undefined
    : event.choices.find((choice) => choice.id === event.exitChoiceId);
  if (event.exitChoiceId !== undefined && !exitChoice) return null;

  const selected = selectVariants(event, state, scenario);
  if (!selected) return null;
  const narration = composeNarration(event, selected, state, diagnostics, scenario);
  if (narration === null || narration.length > MAX_EVENT_NARRATION) return null;

  const hidden = new Set<string>();
  for (const entry of selected) {
    for (const id of entry.variant.hideChoiceIds ?? []) hidden.add(id.trim());
  }
  if (exitChoice) hidden.delete(exitChoice.id);

  const sources = compositionSources(event, selected, hidden);
  const composed = sources.length > 0
    ? composeChoices(
      {
        archetypeId: event.id,
        participants: [],
        motive: 'modular-event',
        facts: {},
      },
      sources,
    )
    : [];
  if (composed.length === 0 || composed.length > MAX_EVENT_CHOICES) {
    if (!exitChoice) return null;
    const result = structuredClone(event);
    delete result.condition;
    delete result.slots;
    result.narration = narration;
    result.choices = [structuredClone(exitChoice)];
    return result;
  }
  if (exitChoice && !composed.some((choice) => choice.id === exitChoice.id)) return null;

  const result = structuredClone(event);
  delete result.condition;
  delete result.slots;
  result.narration = narration;
  result.choices = composed;
  return result;
}
