import type { WindowRegistry } from '../window/registry';
import type { SessionState, SessionWindow } from '../../shared/schemas/session';
import type { SessionStore } from './store';

export interface SessionRecorderOptions {
  store: SessionStore;
  registry: WindowRegistry;
  debounceMs?: number;
}

export function snapshotRegistry(registry: WindowRegistry): SessionState {
  const windows: SessionWindow[] = [];
  for (const record of registry.list()) {
    const active = record.activeFilePath ?? record.filePaths[0] ?? null;
    if (record.workspacePath === null && record.filePaths.length === 0) {
      continue;
    }
    windows.push({
      kind: record.kind,
      workspacePath: record.kind === 'single-file' ? null : record.workspacePath,
      filePaths: [...record.filePaths],
      activeFilePath: active,
    });
  }
  return { schemaVersion: 1, windows };
}

export function createSessionRecorder(options: SessionRecorderOptions): {
  dispose(): void;
  flush(): void;
} {
  const debounceMs = options.debounceMs ?? 300;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const flush = (): void => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    const state = snapshotRegistry(options.registry);
    if (state.windows.length > 0) {
      options.store.save(state);
    } else {
      options.store.save({ schemaVersion: 1, windows: [] });
    }
  };
  const unsubscribe = options.registry.onChange(() => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(flush, debounceMs);
  });
  return {
    dispose(): void {
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
      timer = null;
    },
    flush,
  };
}
