export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const STORAGE_FORMAT = 'simulation-game/envelope';
export const STORAGE_ENVELOPE_VERSION = 1;

interface StorageEnvelope<T> {
  format: typeof STORAGE_FORMAT;
  envelopeVersion: number;
  savedAt: string;
  payload: T;
}

export interface StorageWriteResult {
  ok: boolean;
  error?: string;
}

export interface StorageReadResult<T> {
  value: T | null;
  source: 'empty' | 'primary' | 'backup' | 'legacy';
  recovered: boolean;
  error?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 统一持久化边界：版本信封 + 写入前备份 + 主副本恢复。
 * localStorage 单次 setItem 是原子的，但不能防止旧数据被坏数据覆盖，因此保留上一版。
 */
export class VersionedStorage<T> {
  readonly backupKey: string;

  constructor(
    private readonly storage: KeyValueStorage,
    readonly key: string,
    private readonly decode: (raw: unknown) => T | null,
  ) {
    this.backupKey = `${key}:backup`;
  }

  load(): StorageReadResult<T> {
    let primaryRaw: string | null = null;
    let primaryError: unknown;
    try {
      primaryRaw = this.storage.getItem(this.key);
    } catch (error) {
      primaryError = error;
    }

    if (primaryRaw) {
      const value = this.decodeText(primaryRaw);
      if (value) {
        return {
          value,
          source: this.isEnvelopeText(primaryRaw) ? 'primary' : 'legacy',
          recovered: false,
        };
      }
    }

    try {
      const backupRaw = this.storage.getItem(this.backupKey);
      if (backupRaw) {
        const value = this.decodeText(backupRaw);
        if (value) {
          return {
            value,
            source: 'backup',
            recovered: true,
            error: '主存档不可用，已恢复上一版备份。',
          };
        }
      }
    } catch (error) {
      return { value: null, source: 'empty', recovered: false, error: this.errorMessage(error) };
    }

    if (primaryError) {
      return { value: null, source: 'empty', recovered: false, error: this.errorMessage(primaryError) };
    }
    return { value: null, source: 'empty', recovered: false };
  }

  save(value: T): StorageWriteResult {
    let serialized: string;
    try {
      const envelope: StorageEnvelope<T> = {
        format: STORAGE_FORMAT,
        envelopeVersion: STORAGE_ENVELOPE_VERSION,
        savedAt: new Date().toISOString(),
        payload: value,
      };
      serialized = JSON.stringify(envelope);
    } catch (error) {
      return { ok: false, error: `存档序列化失败：${this.errorMessage(error)}` };
    }

    try {
      const previous = this.storage.getItem(this.key);
      if (previous) {
        // 备份失败时不覆盖主存档，宁可报告失败也不冒丢档风险。
        this.storage.setItem(this.backupKey, previous);
      }
      this.storage.setItem(this.key, serialized);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: `存档写入失败：${this.errorMessage(error)}` };
    }
  }

  clear(): StorageWriteResult {
    try {
      this.storage.removeItem(this.key);
      this.storage.removeItem(this.backupKey);
      return { ok: true };
    } catch (error) {
      return { ok: false, error: `存档删除失败：${this.errorMessage(error)}` };
    }
  }

  private decodeText(raw: string): T | null {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && parsed.format === STORAGE_FORMAT) {
        if (parsed.envelopeVersion !== STORAGE_ENVELOPE_VERSION) return null;
        return this.decode(parsed.payload);
      }
      // 兼容未包信封的旧存档。
      return this.decode(parsed);
    } catch {
      return null;
    }
  }

  private isEnvelopeText(raw: string): boolean {
    try {
      const parsed: unknown = JSON.parse(raw);
      return isRecord(parsed) && parsed.format === STORAGE_FORMAT;
    } catch {
      return false;
    }
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : '存储不可用';
  }
}
