import type { Choice } from './types.js';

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
