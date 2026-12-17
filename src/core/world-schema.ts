import type { StatKey } from './types.js';
import { WORLD_CARD_FORMAT, WORLD_SCHEMA_VERSION } from './types.js';

export const MAX_WORLD_CARD_CHARS = 512 * 1024;
const STAT_KEYS = ['health', 'spirit', 'comprehension', 'mindset'] as const;
const RANK_STYLES = ['ancient', 'cultivation', 'fantasy', 'modern'] as const;

const TOP_LEVEL_KEYS = new Set([
  'format', 'schemaVersion', 'contentVersion', 'id', 'name', 'description', 'author', 'background',
  'realms', 'socialRanks', 'attributes', 'playerName', 'initialAge', 'initialLifespan', 'initialStats',
  'traits', 'lorebook', 'eventPool', 'rankStyle', 'worldRules', 'hiddenBranches', 'startingFlags',
  'allowBreakthrough', 'lifespanLabel', 'npcs', 'dependencies',
]);

interface ValidationContext {
  stages: number;
  attributeKeys: Set<StatKey>;
  traits: Set<string>;
  npcIds: Set<string>;
  /** 属性变化下限：外部世界卡固定 -20，内置内容单独容纳既有的 -25 反噬。 */
  minEffectStat: number;
  /** 内置内容快照不冻结 traits/npcs，只校验引用格式而不检查注册表引用。 */
  checkTraitRefs: boolean;
  checkNpcRefs: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isSafeId(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value)
    && !(value in Object.prototype) && value !== 'prototype';
}

function isStatKey(value: unknown): value is StatKey {
  return STAT_KEYS.includes(value as StatKey);
}

function checkKeys(value: Record<string, unknown>, allowed: readonly string[], path: string, errors: string[]): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) errors.push(`${path} 包含不支持的字段：${key}`);
  }
}

function checkString(value: unknown, path: string, errors: string[], min = 0, max = 1000): value is string {
  if (typeof value !== 'string') { errors.push(`${path} 必须是字符串`); return false; }
  const length = value.trim().length;
  if (length < min) { errors.push(`${path} 不能为空或过短`); return false; }
  if (value.length > max) { errors.push(`${path} 超过长度限制 ${max}`); return false; }
  return true;
}

function checkStringArray(value: unknown, path: string, errors: string[], min = 0, max = 200): value is string[] {
  if (!Array.isArray(value)) { errors.push(`${path} 必须是数组`); return false; }
  if (value.length < min || value.length > max) { errors.push(`${path} 数量必须在 ${min}–${max} 之间`); return false; }
  let ok = true;
  value.forEach((item, index) => {
    if (!checkString(item, `${path}[${index}]`, errors, 1, 200)) ok = false;
  });
  return ok;
}

function checkInteger(value: unknown, path: string, errors: string[], min: number, max: number): value is number {
  if (!Number.isInteger(value) || (value as number) < min || (value as number) > max) {
    errors.push(`${path} 必须是 ${min}–${max} 的整数`);
    return false;
  }
  return true;
}

function checkNumber(value: unknown, path: string, errors: string[], min: number, max: number): value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    errors.push(`${path} 必须是 ${min}–${max} 的数字`);
    return false;
  }
  return true;
}

function validateRequirement(
  raw: unknown, ctx: ValidationContext, path: string, errors: string[],
): void {
  if (!isRecord(raw)) { errors.push(`${path} 必须是对象`); return; }
  checkKeys(raw, ['minRealm', 'maxRealm', 'minAge', 'maxAge', 'dead', 'stats', 'society', 'requiredFlags', 'excludedFlags', 'requiredTraits'], path, errors);
  if (raw.minRealm !== undefined && ctx.stages > 0) checkInteger(raw.minRealm, `${path}.minRealm`, errors, 0, ctx.stages - 1);
  if (raw.maxRealm !== undefined && ctx.stages > 0) checkInteger(raw.maxRealm, `${path}.maxRealm`, errors, 0, ctx.stages - 1);
  if (raw.minAge !== undefined) checkInteger(raw.minAge, `${path}.minAge`, errors, 0, 100000);
  if (raw.maxAge !== undefined) checkInteger(raw.maxAge, `${path}.maxAge`, errors, 0, 100000);
  if (raw.dead !== undefined && typeof raw.dead !== 'boolean') errors.push(`${path}.dead 必须是布尔值`);
  if (raw.stats !== undefined) {
    if (!isRecord(raw.stats)) errors.push(`${path}.stats 必须是对象`);
    else {
      for (const [key, value] of Object.entries(raw.stats)) {
        if (!isStatKey(key) || !ctx.attributeKeys.has(key)) {
          errors.push(`${path}.stats 引用未定义属性：${key}`);
          continue;
        }
        checkNumber(value, `${path}.stats.${key}`, errors, 0, 100);
      }
    }
  }
  if (raw.society !== undefined) {
    if (!isRecord(raw.society)) errors.push(`${path}.society 必须是对象`);
    else {
      checkKeys(raw.society, ['stability', 'prosperity'], `${path}.society`, errors);
      for (const [key, value] of Object.entries(raw.society)) {
        if (key === 'stability' || key === 'prosperity') checkNumber(value, `${path}.society.${key}`, errors, 0, 100);
      }
    }
  }
  for (const key of ['requiredFlags', 'excludedFlags'] as const) {
    if (raw[key] !== undefined) checkStringArray(raw[key], `${path}.${key}`, errors, 0, 20);
  }
  if (raw.requiredTraits !== undefined && checkStringArray(raw.requiredTraits, `${path}.requiredTraits`, errors, 0, 20)) {
    if (ctx.checkTraitRefs) {
      for (const trait of raw.requiredTraits) {
        if (!ctx.traits.has(trait)) errors.push(`${path}.requiredTraits 引用不存在标签：${trait}`);
      }
    }
  }
}

function validateEffect(
  raw: unknown, ctx: ValidationContext, path: string, errors: string[],
): void {
  if (!isRecord(raw)) { errors.push(`${path} 必须是对象`); return; }
  checkKeys(raw, ['stats', 'lifespan', 'addMemory', 'setFlag', 'setFlags', 'society', 'npcEffects', 'setStage'], path, errors);
  if (raw.stats !== undefined) {
    if (!isRecord(raw.stats)) errors.push(`${path}.stats 必须是对象`);
    else {
      for (const [key, value] of Object.entries(raw.stats)) {
        if (!isStatKey(key) || !ctx.attributeKeys.has(key)) {
          errors.push(`${path}.stats 引用未定义属性：${key}`);
          continue;
        }
        checkNumber(value, `${path}.stats.${key}`, errors, ctx.minEffectStat, 20);
      }
    }
  }
  if (raw.lifespan !== undefined) checkNumber(raw.lifespan, `${path}.lifespan`, errors, -10, 20);
  if (raw.addMemory !== undefined) checkString(raw.addMemory, `${path}.addMemory`, errors, 0, 120);
  if (raw.setFlag !== undefined) checkString(raw.setFlag, `${path}.setFlag`, errors, 1, 40);
  if (raw.setFlags !== undefined) checkStringArray(raw.setFlags, `${path}.setFlags`, errors, 0, 8);
  if (raw.society !== undefined) {
    if (!isRecord(raw.society)) errors.push(`${path}.society 必须是对象`);
    else {
      checkKeys(raw.society, ['stability', 'prosperity'], `${path}.society`, errors);
      for (const [key, value] of Object.entries(raw.society)) {
        if (key === 'stability' || key === 'prosperity') checkNumber(value, `${path}.society.${key}`, errors, -20, 20);
      }
    }
  }
  if (raw.setStage !== undefined && ctx.stages > 0) {
    checkInteger(raw.setStage, `${path}.setStage`, errors, 0, ctx.stages - 1);
  }
  if (raw.npcEffects !== undefined) {
    if (!Array.isArray(raw.npcEffects) || raw.npcEffects.length > 6) {
      errors.push(`${path}.npcEffects 必须是最多 6 项的数组`);
    } else {
      raw.npcEffects.forEach((item, index) => {
        const itemPath = `${path}.npcEffects[${index}]`;
        if (!isRecord(item)) { errors.push(`${itemPath} 必须是对象`); return; }
        checkKeys(item, ['npcId', 'affinity', 'memory', 'lastAction'], itemPath, errors);
        if (!isSafeId(item.npcId)) errors.push(`${itemPath}.npcId 无效`);
        else if (ctx.checkNpcRefs && !ctx.npcIds.has(item.npcId)) errors.push(`${itemPath}.npcId 引用不存在 NPC：${item.npcId}`);
        if (item.affinity !== undefined) checkNumber(item.affinity, `${itemPath}.affinity`, errors, -20, 20);
        if (item.memory !== undefined) checkString(item.memory, `${itemPath}.memory`, errors, 0, 120);
        if (item.lastAction !== undefined) checkString(item.lastAction, `${itemPath}.lastAction`, errors, 0, 120);
      });
    }
  }
}

function validateChoiceList(
  raw: unknown, eventPath: string, ctx: ValidationContext, errors: string[],
): void {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > 12) {
    errors.push(`${eventPath}.choices 需要 1–12 个选项`);
    return;
  }
  const ids = new Set<string>();
  raw.forEach((choice, index) => {
    const path = `${eventPath}.choices[${index}]`;
    if (!isRecord(choice)) { errors.push(`${path} 必须是对象`); return; }
    checkKeys(choice, ['id', 'label', 'outcomeText', 'effect'], path, errors);
    if (!isSafeId(choice.id)) errors.push(`${path}.id 无效`);
    else if (ids.has(choice.id)) errors.push(`${eventPath} 存在重复选项 ID：${choice.id}`);
    else ids.add(choice.id);
    checkString(choice.label, `${path}.label`, errors, 1, 300);
    checkString(choice.outcomeText, `${path}.outcomeText`, errors, 1, 2000);
    if (choice.effect !== undefined) validateEffect(choice.effect, ctx, `${path}.effect`, errors);
  });
}

function validateEvents(raw: unknown, ctx: ValidationContext, errors: string[]): void {
  if (!Array.isArray(raw) || raw.length > 250) {
    errors.push('eventPool 必须是最多 250 个事件的数组');
    return;
  }
  const ids = new Set<string>();
  raw.forEach((event, index) => {
    const path = `eventPool[${index}]`;
    if (!isRecord(event)) { errors.push(`${path} 必须是对象`); return; }
    checkKeys(event, ['id', 'title', 'narration', 'weight', 'minRealm', 'requiredFlag', 'excludedFlag', 'once', 'requirement', 'choices'], path, errors);
    if (!isSafeId(event.id)) errors.push(`${event.id === undefined ? path : path + '.id'} 无效`);
    else if (ids.has(event.id)) errors.push(`事件 ID 重复：${event.id}`);
    else ids.add(event.id);
    checkString(event.title, `${path}.title`, errors, 1, 120);
    checkString(event.narration, `${path}.narration`, errors, 1, 8000);
    if (event.weight !== undefined) checkNumber(event.weight, `${path}.weight`, errors, 0.01, 10000);
    if (event.minRealm !== undefined && ctx.stages > 0) checkInteger(event.minRealm, `${path}.minRealm`, errors, 0, ctx.stages - 1);
    if (event.requiredFlag !== undefined) checkString(event.requiredFlag, `${path}.requiredFlag`, errors, 1, 40);
    if (event.excludedFlag !== undefined) checkString(event.excludedFlag, `${path}.excludedFlag`, errors, 1, 40);
    if (event.once !== undefined && typeof event.once !== 'boolean') errors.push(`${path}.once 必须是布尔值`);
    if (event.requirement !== undefined) validateRequirement(event.requirement, ctx, `${path}.requirement`, errors);
    validateChoiceList(event.choices, path, ctx, errors);
  });
}

function validateLore(raw: unknown, errors: string[]): void {
  if (!Array.isArray(raw) || raw.length > 1000) {
    errors.push('lorebook 必须是最多 1000 条目的数组');
    return;
  }
  const ids = new Set<string>();
  raw.forEach((entry, index) => {
    const path = `lorebook[${index}]`;
    if (!isRecord(entry)) { errors.push(`${path} 必须是对象`); return; }
    checkKeys(entry, ['id', 'comment', 'keys', 'content', 'constant', 'enabled', 'order', 'probability', 'group'], path, errors);
    if (!isSafeId(entry.id)) errors.push(`${path}.id 无效`);
    else if (ids.has(entry.id)) errors.push(`世界书 ID 重复：${entry.id}`);
    else ids.add(entry.id);
    if (entry.comment !== undefined) checkString(entry.comment, `${path}.comment`, errors, 0, 200);
    if (entry.keys !== undefined) checkStringArray(entry.keys, `${path}.keys`, errors, 0, 64);
    if (!checkString(entry.content, `${path}.content`, errors, 1, 16000)) return;
    if (entry.constant !== undefined && typeof entry.constant !== 'boolean') errors.push(`${path}.constant 必须是布尔值`);
    if (entry.enabled !== undefined && typeof entry.enabled !== 'boolean') errors.push(`${path}.enabled 必须是布尔值`);
    if (entry.order !== undefined) checkInteger(entry.order, `${path}.order`, errors, -100000, 100000);
    if (entry.probability !== undefined) checkNumber(entry.probability, `${path}.probability`, errors, 0, 100);
    if (entry.group !== undefined) checkString(entry.group, `${path}.group`, errors, 0, 200);
  });
}

function validateWorldRules(raw: unknown, ctx: ValidationContext, errors: string[]): void {
  if (!isRecord(raw)) { errors.push('worldRules 必须是对象'); return; }
  checkKeys(raw, ['taboo', 'constraints'], 'worldRules', errors);
  if (raw.taboo !== undefined) checkStringArray(raw.taboo, 'worldRules.taboo', errors, 0, 30);
  if (raw.constraints !== undefined) {
    if (!Array.isArray(raw.constraints) || raw.constraints.length > 40) {
      errors.push('worldRules.constraints 必须是最多 40 项数组');
    } else {
      const ids = new Set<string>();
      raw.constraints.forEach((constraint, index) => {
        const path = `worldRules.constraints[${index}]`;
        if (!isRecord(constraint)) { errors.push(`${path} 必须是对象`); return; }
        checkKeys(constraint, ['id', 'description', 'message', 'forbiddenFlags', 'forbiddenKeywords', 'unless', 'penalty'], path, errors);
        if (!isSafeId(constraint.id)) errors.push(`${path}.id 无效`);
        else if (ids.has(constraint.id)) errors.push(`铁律 ID 重复：${constraint.id}`);
        else ids.add(constraint.id);
        checkString(constraint.description, `${path}.description`, errors, 1, 200);
        checkString(constraint.message, `${path}.message`, errors, 1, 300);
        if (constraint.forbiddenFlags !== undefined) checkStringArray(constraint.forbiddenFlags, `${path}.forbiddenFlags`, errors, 0, 20);
        if (constraint.forbiddenKeywords !== undefined) checkStringArray(constraint.forbiddenKeywords, `${path}.forbiddenKeywords`, errors, 0, 20);
        if (constraint.unless !== undefined) validateRequirement(constraint.unless, ctx, `${path}.unless`, errors);
        if (constraint.penalty !== undefined) validateEffect(constraint.penalty, ctx, `${path}.penalty`, errors);
      });
    }
  }
}

function validateHiddenBranches(raw: unknown, ctx: ValidationContext, errors: string[]): void {
  if (!Array.isArray(raw) || raw.length > 60) {
    errors.push('hiddenBranches 必须是最多 60 项数组');
    return;
  }
  const ids = new Set<string>();
  raw.forEach((branch, index) => {
    const path = `hiddenBranches[${index}]`;
    if (!isRecord(branch)) { errors.push(`${path} 必须是对象`); return; }
    checkKeys(branch, ['id', 'title', 'narration', 'requirement', 'reward', 'rankBonus', 'secretTitle', 'ending'], path, errors);
    if (!isSafeId(branch.id)) errors.push(`${path}.id 无效`);
    else if (ids.has(branch.id)) errors.push(`隐藏分支 ID 重复：${branch.id}`);
    else ids.add(branch.id);
    checkString(branch.title, `${path}.title`, errors, 1, 120);
    checkString(branch.narration, `${path}.narration`, errors, 1, 800);
    if (branch.requirement === undefined) errors.push(`${path}.requirement 必填`);
    else validateRequirement(branch.requirement, ctx, `${path}.requirement`, errors);
    if (branch.reward !== undefined) validateEffect(branch.reward, ctx, `${path}.reward`, errors);
    if (branch.rankBonus !== undefined) checkNumber(branch.rankBonus, `${path}.rankBonus`, errors, 0, 500);
    if (branch.secretTitle !== undefined) checkString(branch.secretTitle, `${path}.secretTitle`, errors, 1, 120);
    if (branch.ending !== undefined && branch.ending !== 'immediate') errors.push(`${path}.ending 枚举不合法`);
  });
}

function validateAttributes(raw: unknown, errors: string[]): Set<StatKey> {
  const keys = new Set<StatKey>();
  if (!Array.isArray(raw) || raw.length < 3 || raw.length > 4) {
    errors.push('attributes 必须是 3–4 项属性定义数组');
    return keys;
  }
  raw.forEach((item, index) => {
    const path = `attributes[${index}]`;
    if (!isRecord(item)) { errors.push(`${path} 必须是对象`); return; }
    checkKeys(item, ['key', 'label', 'description'], path, errors);
    if (!isStatKey(item.key)) errors.push(`${path}.key 必须是 health/spirit/comprehension/mindset 之一`);
    else if (keys.has(item.key)) errors.push(`属性 key 重复：${item.key}`);
    else keys.add(item.key);
    checkString(item.label, `${path}.label`, errors, 1, 40);
    if (item.description !== undefined) checkString(item.description, `${path}.description`, errors, 0, 160);
  });
  return keys;
}

function validateNpcs(raw: unknown, errors: string[]): Set<string> {
  const ids = new Set<string>();
  if (!Array.isArray(raw) || raw.length > 20) {
    errors.push('npcs 必须是最多 20 项数组');
    return ids;
  }
  raw.forEach((npc, index) => {
    const path = `npcs[${index}]`;
    if (!isRecord(npc)) { errors.push(`${path} 必须是对象`); return; }
    checkKeys(npc, ['id', 'name', 'age', 'goal', 'affinity', 'traits', 'lastAction'], path, errors);
    if (!isSafeId(npc.id) || npc.id === 'player') errors.push(`${path}.id 无效或与玩家 ID 冲突`);
    else if (ids.has(npc.id)) errors.push(`NPC ID 重复：${npc.id}`);
    else ids.add(npc.id);
    checkString(npc.name, `${path}.name`, errors, 1, 100);
    checkInteger(npc.age, `${path}.age`, errors, 0, 100000);
    checkString(npc.goal, `${path}.goal`, errors, 1, 300);
    if (npc.affinity !== undefined) checkNumber(npc.affinity, `${path}.affinity`, errors, 0, 100);
    if (npc.traits !== undefined) checkStringArray(npc.traits, `${path}.traits`, errors, 0, 20);
    if (npc.lastAction !== undefined) checkString(npc.lastAction, `${path}.lastAction`, errors, 0, 300);
  });
  return ids;
}

/** 严格校验 schema v2 世界卡；返回所有可读错误，调用方不得在 errors 非空时注册卡片。 */
export function validateWorldCardV2(raw: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(raw)) return ['世界卡根节点必须是对象'];
  for (const key of Object.keys(raw)) {
    if (!TOP_LEVEL_KEYS.has(key)) errors.push(`世界卡包含不支持的字段：${key}`);
  }
  if (raw.schemaVersion !== WORLD_SCHEMA_VERSION) errors.push(`schemaVersion 不受支持：${String(raw.schemaVersion)}`);
  if (raw.format !== undefined && raw.format !== WORLD_CARD_FORMAT) errors.push('format 枚举不合法');
  if (!Number.isInteger(raw.contentVersion) || (raw.contentVersion as number) < 1 || (raw.contentVersion as number) > 1000000000) {
    errors.push('contentVersion 必须是 1–1000000000 的整数');
  }
  if (!isSafeId(raw.id)) errors.push('id 无效');
  checkString(raw.name, 'name', errors, 1, 100);
  checkString(raw.description, 'description', errors, 0, 500);
  if (raw.author !== undefined) checkString(raw.author, 'author', errors, 0, 100);
  checkString(raw.background, 'background', errors, 1, 8000);
  if (raw.rankStyle !== undefined && !RANK_STYLES.includes(raw.rankStyle as (typeof RANK_STYLES)[number])) {
    errors.push('rankStyle 枚举不合法');
  }
  if (raw.allowBreakthrough !== undefined && typeof raw.allowBreakthrough !== 'boolean') {
    errors.push('allowBreakthrough 必须是布尔值');
  }
  if (raw.lifespanLabel !== undefined) checkString(raw.lifespanLabel, 'lifespanLabel', errors, 1, 20);
  if (raw.dependencies !== undefined) {
    if (!Array.isArray(raw.dependencies) || raw.dependencies.length > 10) {
      errors.push('dependencies 必须是最多 10 个世界 ID 的数组');
    } else {
      const seen = new Set<string>();
      raw.dependencies.forEach((dependency, index) => {
        if (!isSafeId(dependency)) errors.push(`dependencies[${index}] 不是有效的世界 ID`);
        else if (dependency === raw.id) errors.push(`dependencies[${index}] 不能依赖自身`);
        else if (seen.has(dependency)) errors.push(`dependencies 重复：${dependency}`);
        else seen.add(dependency);
      });
    }
  }

  let realms: string[] = [];
  if (!Array.isArray(raw.realms) || raw.realms.length < 2 || raw.realms.length > 12) {
    errors.push('realms 成长阶段必须是 2–12 个字符串');
  } else {
    realms = raw.realms as string[];
    realms.forEach((realm, index) => {
      if (typeof realm !== 'string' || !realm.trim() || realm.length > 60) errors.push(`realms[${index}] 无效`);
    });
  }
  if (raw.socialRanks !== undefined) checkStringArray(raw.socialRanks, 'socialRanks', errors, 2, 12);
  checkString(raw.playerName, 'playerName', errors, 1, 80);
  checkInteger(raw.initialAge, 'initialAge', errors, 0, 100000);
  checkInteger(raw.initialLifespan, 'initialLifespan', errors, 1, 1000000);
  if (typeof raw.initialAge === 'number' && typeof raw.initialLifespan === 'number'
    && raw.initialLifespan <= raw.initialAge) {
    errors.push('initialLifespan 必须大于 initialAge');
  }

  const attributeKeys = validateAttributes(raw.attributes, errors);
  let traits: string[] = [];
  if (!Array.isArray(raw.traits) || raw.traits.length > 20) {
    errors.push('traits 必须是最多 20 项数组');
  } else if (checkStringArray(raw.traits, 'traits', errors, 0, 20)) {
    traits = raw.traits;
  }
  if (raw.startingFlags !== undefined) {
    if (!Array.isArray(raw.startingFlags) || raw.startingFlags.length > 50) {
      errors.push('startingFlags 必须是最多 50 项数组');
    } else {
      raw.startingFlags.forEach((flag, index) => {
        if (!isSafeId(flag)) errors.push(`startingFlags[${index}] 无效`);
      });
    }
  }
  const npcIds = raw.npcs === undefined ? new Set<string>() : validateNpcs(raw.npcs, errors);

  if (raw.initialStats !== undefined) {
    if (!isRecord(raw.initialStats)) errors.push('initialStats 必须是对象');
    else {
      checkKeys(raw.initialStats, STAT_KEYS, 'initialStats', errors);
      for (const [key, value] of Object.entries(raw.initialStats)) {
        if (!isStatKey(key) || !attributeKeys.has(key)) errors.push(`initialStats 引用未定义属性：${key}`);
        else checkNumber(value, `initialStats.${key}`, errors, 0, 100);
      }
      for (const key of attributeKeys) {
        if (raw.initialStats[key] === undefined) errors.push(`initialStats 缺少属性 ${key}`);
      }
    }
  } else {
    errors.push('initialStats 必填');
  }

  const ctx: ValidationContext = {
    stages: realms.length,
    attributeKeys,
    traits: new Set(traits),
    npcIds,
    minEffectStat: -20,
    checkTraitRefs: true,
    checkNpcRefs: true,
  };
  validateLore(raw.lorebook, errors);
  validateEvents(raw.eventPool, ctx, errors);
  if (raw.worldRules !== undefined) validateWorldRules(raw.worldRules, ctx, errors);
  if (raw.hiddenBranches !== undefined) validateHiddenBranches(raw.hiddenBranches, ctx, errors);
  return errors;
}

const BUILTIN_CONTENT_KEYS = [
  'title', 'description', 'realms', 'eventPool', 'worldRules', 'hiddenBranches', 'rankStyle', 'autoBreakthrough',
] as const;

/** 校验内置世界冻结的纯数据内容；复用世界卡校验器，仅内置内容允许既有的 -25 反噬。 */
export function validateBuiltinWorldContent(raw: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(raw)) return ['内置世界内容快照必须是对象'];
  checkKeys(raw, BUILTIN_CONTENT_KEYS, 'content', errors);
  checkString(raw.title, 'content.title', errors, 1, 120);
  checkString(raw.description, 'content.description', errors, 0, 500);
  let stages = 0;
  if (!Array.isArray(raw.realms) || raw.realms.length < 2 || raw.realms.length > 12) {
    errors.push('content.realms 成长阶段必须是 2–12 个字符串');
  } else {
    stages = raw.realms.length;
    raw.realms.forEach((realm, index) => {
      if (typeof realm !== 'string' || !realm.trim() || realm.length > 60) {
        errors.push(`content.realms[${index}] 无效`);
      }
    });
  }
  if (raw.rankStyle !== undefined && !RANK_STYLES.includes(raw.rankStyle as (typeof RANK_STYLES)[number])) {
    errors.push('content.rankStyle 枚举不合法');
  }
  if (raw.autoBreakthrough !== undefined && typeof raw.autoBreakthrough !== 'boolean') {
    errors.push('content.autoBreakthrough 必须是布尔值');
  }
  if (raw.eventPool === undefined) errors.push('content.eventPool 必填');
  const ctx: ValidationContext = {
    stages,
    attributeKeys: new Set<StatKey>(STAT_KEYS),
    traits: new Set<string>(),
    npcIds: new Set<string>(),
    minEffectStat: -25,
    checkTraitRefs: false,
    checkNpcRefs: false,
  };
  if (raw.eventPool !== undefined) validateEvents(raw.eventPool, ctx, errors);
  if (raw.worldRules !== undefined) validateWorldRules(raw.worldRules, ctx, errors);
  if (raw.hiddenBranches !== undefined) validateHiddenBranches(raw.hiddenBranches, ctx, errors);
  return errors;
}
