import { existsSync } from 'node:fs';
import type { SessionState } from '../../shared/schemas/session';
import type { SessionStore } from './store';

export interface RestoreSessionDeps {
  store: SessionStore;
  createWindow(window: {
    kind: 'workspace' | 'single-file';
    workspacePath: string | null;
    filePath: string | null;
  }): void;
  openFile(filePath: string): Promise<void> | void;
  restoreEnabled?: boolean;
}

export async function restoreSessionWindows(
  deps: RestoreSessionDeps,
): Promise<{ restored: number; skipped: string[] }> {
  if (deps.restoreEnabled === false) {
    return { restored: 0, skipped: [] };
  }
  const session: SessionState = deps.store.load();
  let restored = 0;
  const skipped: string[] = [];
  for (const window of session.windows) {
    const files = window.filePaths.filter((filePath) => {
      if (existsSync(filePath)) return true;
      skipped.push(filePath);
      return false;
    });
    if (window.workspacePath === null && files.length === 0) {
      continue;
    }
    const active = files.includes(window.activeFilePath ?? '')
      ? (window.activeFilePath ?? files[0] ?? null)
      : (files[0] ?? null);
    deps.createWindow({
      kind: window.kind,
      workspacePath: window.kind === 'workspace' ? window.workspacePath : null,
      filePath: active,
    });
    for (const filePath of files) {
      if (window.kind === 'single-file' && filePath !== active) continue;
      try {
        await deps.openFile(filePath);
      } catch {
        skipped.push(filePath);
      }
    }
    restored += 1;
  }
  return { restored, skipped };
}
