import { z } from 'zod';
import { AppError } from '../../shared/errors';
import { WindowKindSchema } from '../../shared/schemas/documents';
import type { WindowRecord } from '../../shared/types';
import { normalizePath, pathKey } from '../platform/path';

export type { WindowRecord } from '../../shared/types';

const nonBlankString = z
  .string()
  .min(1)
  .refine((value) => value.trim().length > 0, { message: 'Must not be blank' });

/**
 * Runtime invariants for registry records:
 * - workspace windows may have a null workspacePath (welcome page) and any
 *   number of opened tab files, ordered with the active file first. Window
 *   managers keep this list in sync through updateContext/setOpenFiles/
 *   addOpenFile/removeOpenFile for the OpenCoordinator;
 * - single-file windows never bind a workspace and hold at most one file.
 */
export const WindowRecordSchema = z
  .object({
    id: nonBlankString,
    kind: WindowKindSchema,
    workspacePath: nonBlankString.nullable(),
    filePaths: z.array(nonBlankString),
    allowedRoots: z.array(nonBlankString),
    hasLocalDocuments: z.boolean().optional(),
    activeFilePath: nonBlankString.nullable().optional(),
  })
  .superRefine((value, ctx) => {
    if (value.kind === 'single-file') {
      if (value.workspacePath !== null) {
        ctx.addIssue({
          code: 'custom',
          path: ['workspacePath'],
          message: 'workspacePath must be null for single-file windows',
        });
      }
      if (value.filePaths.length > 1) {
        ctx.addIssue({
          code: 'custom',
          path: ['filePaths'],
          message: 'single-file windows can hold at most one file',
        });
      }
    }
  });

function parseRecord(candidate: unknown): WindowRecord {
  const parsed = WindowRecordSchema.safeParse(candidate);
  if (!parsed.success) {
    throw new AppError('INVALID_PAYLOAD', undefined, parsed.error);
  }
  return {
    id: parsed.data.id,
    kind: parsed.data.kind,
    workspacePath: parsed.data.workspacePath,
    filePaths: [...parsed.data.filePaths],
    allowedRoots: [...parsed.data.allowedRoots],
    ...(parsed.data.hasLocalDocuments === undefined
      ? {}
      : { hasLocalDocuments: parsed.data.hasLocalDocuments }),
    ...(parsed.data.activeFilePath === undefined
      ? {}
      : { activeFilePath: parsed.data.activeFilePath }),
  };
}

function cloneRecord(record: WindowRecord): WindowRecord {
  return {
    id: record.id,
    kind: record.kind,
    workspacePath: record.workspacePath,
    filePaths: [...record.filePaths],
    allowedRoots: [...record.allowedRoots],
    ...(record.hasLocalDocuments === undefined
      ? {}
      : { hasLocalDocuments: record.hasLocalDocuments }),
    ...(record.activeFilePath === undefined ? {} : { activeFilePath: record.activeFilePath }),
  };
}

/**
 * Registry of open windows and their bindings (workspace, file tabs, allowed
 * resource roots). OpenCoordinator queries it to decide focus/create/prompt.
 */
export class WindowRegistry {
  private readonly records = new Map<string, WindowRecord>();
  private readonly listeners = new Set<() => void>();
  private focused: string | null = null;

  private notify(): void {
    for (const listener of [...this.listeners]) {
      try {
        listener();
      } catch {
        // 监听器错误不得破坏窗口注册表
      }
    }
  }

  onChange(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  add(record: WindowRecord): WindowRecord {
    const validated = parseRecord(record);
    if (this.records.has(validated.id)) {
      throw new AppError('INVALID_PAYLOAD');
    }
    this.records.set(validated.id, validated);
    this.notify();
    return cloneRecord(validated);
  }

  update(id: string, patch: Partial<Omit<WindowRecord, 'id'>>): WindowRecord {
    const existing = this.records.get(id);
    if (!existing) {
      throw new AppError('INVALID_PAYLOAD');
    }
    const merged: unknown = {
      ...existing,
      ...patch,
      id: existing.id,
    };
    const validated = parseRecord(merged);
    this.records.set(id, validated);
    this.notify();
    return cloneRecord(validated);
  }

  remove(id: string): void {
    if (!this.records.delete(id)) {
      return;
    }
    if (this.focused === id) {
      this.focused = null;
    }
    this.notify();
  }

  get(id: string): WindowRecord | undefined {
    const found = this.records.get(id);
    return found ? cloneRecord(found) : undefined;
  }

  list(): WindowRecord[] {
    return [...this.records.values()].map(cloneRecord);
  }

  get focusedId(): string | null {
    return this.focused;
  }

  set focusedId(id: string | null) {
    if (id === null) {
      this.focused = null;
      return;
    }
    if (!this.records.has(id)) {
      throw new AppError('INVALID_PAYLOAD');
    }
    this.focused = id;
  }

  /** Method form of the focusedId setter. */
  setFocused(id: string | null): void {
    this.focusedId = id;
  }

  findByWorkspace(folderPath: string): WindowRecord | undefined {
    if (folderPath.trim().length === 0) {
      return undefined;
    }
    const key = pathKey(folderPath);
    for (const record of this.records.values()) {
      if (
        record.kind === 'workspace' &&
        record.workspacePath !== null &&
        pathKey(record.workspacePath) === key
      ) {
        return cloneRecord(record);
      }
    }
    return undefined;
  }

  findByFile(filePath: string): WindowRecord | undefined {
    if (filePath.trim().length === 0) {
      return undefined;
    }
    const key = pathKey(filePath);
    for (const record of this.records.values()) {
      if (record.filePaths.some((candidate) => pathKey(candidate) === key)) {
        return cloneRecord(record);
      }
    }
    return undefined;
  }

  /** Deduplicated union of every window's allowed roots (case-folded on Windows). */
  allAllowedRoots(): string[] {
    const seen = new Set<string>();
    const roots: string[] = [];
    for (const record of this.records.values()) {
      for (const root of record.allowedRoots) {
        const key = pathKey(root);
        if (seen.has(key)) {
          continue;
        }
        seen.add(key);
        roots.push(normalizePath(root));
      }
    }
    return roots;
  }
}

export function createWindowRegistry(): WindowRegistry {
  return new WindowRegistry();
}
