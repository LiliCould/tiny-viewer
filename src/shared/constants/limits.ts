/** Central timing/threshold constants. Runtime code must reference these. */

/** Debounce before writing a crash-recovery draft after edits. */
export const RECOVERY_DEBOUNCE_MS = 1500;

/** Debounce for coalescing workspace/file watcher events. */
export const WATCH_DEBOUNCE_MS = 150;

/** Maximum wait for a new file watcher to become ready before continuing. */
export const WATCH_READY_TIMEOUT_MS = 2000;

/** Minimum interval between renderer log writes forwarded to the main process. */
export const LOG_WRITE_THROTTLE_MS = 100;

/** Maximum number of recovery drafts listed in one response. */
export const RECOVERY_LIST_LIMIT = 100;

/** Maximum accepted size of an exported theme CSS payload. */
export const THEME_CSS_MAX_LENGTH = 65536;

/** Maximum accepted length of an external URL passed through IPC. */
export const EXTERNAL_URL_MAX_LENGTH = 2048;

/** Debounce before extracting document outline after edits. */
export const OUTLINE_DEBOUNCE_MS = 150;
