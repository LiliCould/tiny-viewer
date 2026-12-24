import { mkdir, readdir, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { RECOVERY_SCHEMA_VERSION } from '../../shared/constants/storage';
import { AppError } from '../../shared/errors';
import {
  RecoveryDraftSchema,
  RecoveryIdSchema,
  type RecoveryDraft,
} from '../../shared/schemas/recovery';
import { atomicWriteFile } from '../files/atomic-write';

export interface RecoveryStore {
  list(): Promise<RecoveryDraft[]>;
  load(id: string): Promise<RecoveryDraft | null>;
  write(draft: RecoveryDraft): Promise<void>;
  discard(id: string): Promise<void>;
}

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

function assertValidId(id: string): void {
  const parsed = RecoveryIdSchema.safeParse(id);
  if (!parsed.success) {
    throw new AppError('RECOVERY_INVALID', undefined, parsed.error);
  }
}

function parseDraft(raw: unknown): RecoveryDraft {
  const parsed = RecoveryDraftSchema.safeParse(raw);
  if (!parsed.success) {
    throw parsed.error;
  }
  if (parsed.data.schemaVersion !== RECOVERY_SCHEMA_VERSION) {
    throw new Error(`Unsupported recovery schema version: ${parsed.data.schemaVersion}`);
  }
  return parsed.data;
}

function parseDraftJson(content: string): RecoveryDraft {
  return parseDraft(JSON.parse(content) as unknown);
}

/** 创建崩溃恢复草稿存储；损坏或未知版本的文件会被忽略并记录日志，不阻断启动。 */
export function createRecoveryStore(
  directory: string,
  logError?: (error: unknown) => void,
): RecoveryStore {
  const reportError = (error: unknown): void => {
    if (!logError) {
      return;
    }
    try {
      logError(error);
    } catch {
      // 日志失败不得影响恢复存储与启动流程
    }
  };

  const draftPath = (id: string): string => {
    assertValidId(id);
    return path.join(directory, `${id}.json`);
  };

  return {
    async list() {
      let entries: string[];
      try {
        entries = await readdir(directory);
      } catch (error) {
        if (isNotFoundError(error)) {
          return [];
        }
        reportError(error);
        return [];
      }

      const drafts: RecoveryDraft[] = [];
      for (const entry of entries) {
        if (!entry.endsWith('.json')) {
          continue;
        }
        const id = entry.slice(0, -'.json'.length);
        if (!RecoveryIdSchema.safeParse(id).success) {
          continue;
        }
        try {
          const content = await readFile(path.join(directory, entry), 'utf8');
          drafts.push(parseDraftJson(content));
        } catch (error) {
          reportError(error);
        }
      }

      return drafts.sort((a, b) => a.updatedAt - b.updatedAt);
    },

    async load(id) {
      const target = draftPath(id);
      let content: string;
      try {
        content = await readFile(target, 'utf8');
      } catch (error) {
        if (isNotFoundError(error)) {
          return null;
        }
        reportError(error);
        return null;
      }
      try {
        return parseDraftJson(content);
      } catch (error) {
        reportError(error);
        return null;
      }
    },

    async write(draft) {
      const parsed = RecoveryDraftSchema.safeParse(draft);
      if (!parsed.success) {
        throw new AppError('RECOVERY_INVALID', undefined, parsed.error);
      }
      const target = draftPath(parsed.data.id);
      await mkdir(directory, { recursive: true });
      await atomicWriteFile(target, Buffer.from(JSON.stringify(parsed.data), 'utf8'));
    },

    async discard(id) {
      const target = draftPath(id);
      try {
        await unlink(target);
      } catch (error) {
        if (!isNotFoundError(error)) {
          throw error;
        }
      }
    },
  };
}
