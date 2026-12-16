import { VersionedStorage, type KeyValueStorage, type StorageReadStatus, type StorageWriteResult } from './storage.js';
import { BUILTIN_WORLD_IDS, importWorldJson, type WorldModule } from './world-module.js';

export const CUSTOM_WORLDS_KEY = 'simulation-game:worlds:v1';
const MAX_CUSTOM_WORLDS = 50;

export interface CustomWorldLoadResult {
  worlds: WorldModule[];
  errors: string[];
  status: StorageReadStatus;
  recovered: boolean;
  warning?: string;
  error?: string;
}

function worldListStore(storage: KeyValueStorage, key: string): VersionedStorage<unknown[]> {
  return new VersionedStorage<unknown[]>(storage, key, (raw) => Array.isArray(raw) ? raw : null);
}

/**
 * 读取自定义世界列表：底层使用版本信封/备份；单个坏卡隔离为 errors，不污染
 * 其余正常卡片。旧版裸数组通过 VersionedStorage 的 legacy 读取路径平滑迁移。
 */
export function loadCustomWorldList(
  storage: KeyValueStorage,
  key = CUSTOM_WORLDS_KEY,
): CustomWorldLoadResult {
  const read = worldListStore(storage, key).load();
  if (read.status !== 'ok' || !read.value) {
    return {
      worlds: [],
      errors: read.error ? [read.error] : [],
      status: read.status,
      recovered: read.recovered,
      ...(read.error ? { error: read.error } : {}),
    };
  }
  const worlds: WorldModule[] = [];
  const candidates: WorldModule[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  read.value.forEach((raw, index) => {
    try {
      const mod = importWorldJson(raw);
      if ((BUILTIN_WORLD_IDS as readonly string[]).includes(mod.id)) {
        errors.push(`第 ${index + 1} 个自定义世界使用了内置世界 ID：${mod.id}`);
        return;
      }
      if (seen.has(mod.id)) {
        errors.push(`第 ${index + 1} 个自定义世界 ID 重复：${mod.id}`);
        return;
      }
      seen.add(mod.id);
      candidates.push(mod);
    } catch (error) {
      errors.push(`第 ${index + 1} 个自定义世界无效：${error instanceof Error ? error.message : '格式错误'}`);
    }
  });
  let accepted = candidates;
  let changed = true;
  while (changed) {
    changed = false;
    const available = new Set<string>([...BUILTIN_WORLD_IDS, ...accepted.map((mod) => mod.id)]);
    accepted = accepted.filter((mod) => {
      const missing = (mod.dependencies ?? []).filter((dependency) => !available.has(dependency));
      if (missing.length === 0) return true;
      errors.push(`世界 ${mod.id} 缺少依赖：${missing.join('、')}`);
      changed = true;
      return false;
    });
  }
  worlds.push(...accepted);
  return {
    worlds,
    errors,
    status: 'ok',
    recovered: read.recovered,
    ...(read.error ? { warning: read.error } : {}),
  };
}

/** 保存自定义世界：先逐张验证/规范化，再通过带备份的版本信封整体写入。 */
export function saveCustomWorldList(
  storage: KeyValueStorage,
  worlds: readonly WorldModule[],
  key = CUSTOM_WORLDS_KEY,
): StorageWriteResult {
  if (worlds.length > MAX_CUSTOM_WORLDS) {
    return { ok: false, error: `自定义世界最多保存 ${MAX_CUSTOM_WORLDS} 个。` };
  }
  const canonical: WorldModule[] = [];
  const seen = new Set<string>();
  for (let index = 0; index < worlds.length; index++) {
    let mod: WorldModule;
    try {
      mod = importWorldJson(worlds[index]);
    } catch (error) {
      return {
        ok: false,
        error: `第 ${index + 1} 个世界校验失败：${error instanceof Error ? error.message : '格式错误'}`,
      };
    }
    if ((BUILTIN_WORLD_IDS as readonly string[]).includes(mod.id)) {
      return { ok: false, error: `世界 ID 与内置世界冲突：${mod.id}` };
    }
    if (seen.has(mod.id)) return { ok: false, error: `世界 ID 重复：${mod.id}` };
    seen.add(mod.id);
    canonical.push(mod);
  }
  const available = new Set<string>([...BUILTIN_WORLD_IDS, ...canonical.map((mod) => mod.id)]);
  for (const mod of canonical) {
    const missing = (mod.dependencies ?? []).filter((dependency) => !available.has(dependency));
    if (missing.length > 0) {
      return { ok: false, error: `世界 ${mod.id} 缺少依赖：${missing.join('、')}` };
    }
  }
  const writer = new VersionedStorage<WorldModule[]>(storage, key, (raw) => Array.isArray(raw) ? raw as WorldModule[] : null);
  return writer.save(canonical);
}

/** 仅用于用户明确重置损坏的自定义世界存储。 */
export function clearCustomWorldList(storage: KeyValueStorage, key = CUSTOM_WORLDS_KEY): StorageWriteResult {
  return worldListStore(storage, key).clear();
}
