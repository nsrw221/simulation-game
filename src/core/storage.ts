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

export type StorageWriteResult =
  | { ok: true; error?: undefined }
  | { ok: false; error: string };

export type StorageReadStatus = 'ok' | 'empty' | 'corrupted' | 'unsupported';

export interface StorageReadResult<T> {
  status: StorageReadStatus;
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
    /** 可选：识别“版本较新/不受支持但不应覆盖”的载荷。 */
    private readonly isUnsupported?: (raw: unknown) => boolean,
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

    if (primaryRaw !== null) {
      const value = this.decodeText(primaryRaw);
      if (value !== null) {
        return {
          status: 'ok',
          value,
          source: this.isEnvelopeText(primaryRaw) ? 'primary' : 'legacy',
          recovered: false,
        };
      }
      if (this.isUnsupportedText(primaryRaw)) {
        return this.unsupportedResult();
      }
    }

    let backupRaw: string | null = null;
    let backupError: unknown;
    try {
      backupRaw = this.storage.getItem(this.backupKey);
    } catch (error) {
      backupError = error;
    }
    if (backupRaw !== null) {
      const value = this.decodeText(backupRaw);
      if (value !== null) {
        return {
          status: 'ok',
          value,
          source: 'backup',
          recovered: true,
          error: '主存档不可用，已恢复上一版备份。',
        };
      }
      if (this.isUnsupportedText(backupRaw)) {
        return this.unsupportedResult();
      }
    }

    const issues: string[] = [];
    if (primaryError) issues.push(`主存档读取失败：${this.errorMessage(primaryError)}`);
    else if (primaryRaw !== null) issues.push('主存档损坏');
    if (backupError) issues.push(`备份读取失败：${this.errorMessage(backupError)}`);
    else if (backupRaw !== null) issues.push('备份也损坏');
    if (issues.length > 0) {
      return {
        status: 'corrupted',
        value: null,
        source: 'empty',
        recovered: false,
        error: `存档损坏且没有可用备份：${issues.join('；')}。请重置损坏存档或导入可用存档。`,
      };
    }
    return { status: 'empty', value: null, source: 'empty', recovered: false };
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
      const current = this.storage.getItem(this.key);
      if (current !== null && this.isUnsupportedText(current)) {
        return { ok: false, error: '存档版本较新或不受支持，已保留原档并禁止覆盖。' };
      }
      const currentBackup = this.storage.getItem(this.backupKey);
      if (currentBackup !== null && this.isUnsupportedText(currentBackup)) {
        return { ok: false, error: '备份存档版本较新或不受支持，已保留原档并禁止覆盖。' };
      }
      const previous = this.storage.getItem(this.key);
      if (previous !== null && this.decodeText(previous) !== null) {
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

  private isUnsupportedText(raw: string): boolean {
    if (!this.isUnsupported) return false;
    const payload = this.payloadFromText(raw);
    if (payload === undefined) return false;
    try {
      return this.isUnsupported(payload);
    } catch {
      return false;
    }
  }

  private payloadFromText(raw: string): unknown | undefined {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (isRecord(parsed) && parsed.format === STORAGE_FORMAT) {
        if (parsed.envelopeVersion !== STORAGE_ENVELOPE_VERSION) return undefined;
        return parsed.payload;
      }
      return parsed;
    } catch {
      return undefined;
    }
  }

  private unsupportedResult(): StorageReadResult<T> {
    return {
      status: 'unsupported',
      value: null,
      source: 'empty',
      recovered: false,
      error: '存档版本较新或不受支持，已保留原档并禁止覆盖。',
    };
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
