import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { EMPTY_SESSION, SessionStateSchema, type SessionState } from '../../shared/schemas/session';

export interface SessionStore {
  load(): SessionState;
  save(state: SessionState): void;
}

export function createSessionStore(options: {
  directory: string;
  onError?: (error: unknown) => void;
}): SessionStore {
  const filePath = path.join(options.directory, 'session.json');
  const report = (error: unknown): void => {
    try {
      options.onError?.(error);
    } catch {
      // ignore
    }
  };
  return {
    load(): SessionState {
      if (!existsSync(filePath)) return EMPTY_SESSION;
      try {
        const parsed = SessionStateSchema.safeParse(JSON.parse(readFileSync(filePath, 'utf8')));
        if (parsed.success) return parsed.data;
        report(parsed.error);
      } catch (error) {
        report(error);
      }
      return EMPTY_SESSION;
    },
    save(state: SessionState): void {
      const parsed = SessionStateSchema.safeParse(state);
      if (!parsed.success) {
        report(parsed.error);
        return;
      }
      try {
        mkdirSync(options.directory, { recursive: true });
        writeFileSync(filePath, `${JSON.stringify(parsed.data, null, 2)}\n`, 'utf8');
      } catch (error) {
        report(error);
      }
    },
  };
}
