/** Persisted electron-store keys. Never inline these strings at call sites. */
export const STORAGE_KEYS = {
  settings: 'settings',
  projects: 'projects',
  windowState: 'windowState',
} as const;

/** electron-store file names (without extension), one store per persisted domain. */
export const STORAGE_FILE_NAMES = {
  settings: 'settings',
  projects: 'projects',
  windowState: 'window-state',
} as const;

/** Version written into crash-recovery draft files. */
export const RECOVERY_SCHEMA_VERSION = 1;

/** Directory (under Electron userData) that stores recovery drafts. */
export const RECOVERY_DIRECTORY_NAME = 'recovery';
