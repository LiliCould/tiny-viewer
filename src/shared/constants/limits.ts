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

/** Maximum number of result entries returned by a workspace search. */
export const WORKSPACE_SEARCH_MAX_RESULTS = 200;

/** Maximum Markdown file size scanned by workspace search (bytes). */
export const WORKSPACE_SEARCH_MAX_FILE_SIZE = 1024 * 1024;

/** Maximum preview length for a matching line in workspace search. */
export const WORKSPACE_SEARCH_MAX_PREVIEW_LENGTH = 200;

/** Debounce before querying workspace search for the current query. */
export const WORKSPACE_SEARCH_DEBOUNCE_MS = 220;

/** Maximum interval between two standalone Shift presses for double-Shift search. */
export const DOUBLE_SHIFT_THRESHOLD_MS = 420;

/** Maximum inline data URL length embedded into exported HTML per local image. */
export const EXPORT_IMAGE_MAX_DATA_URL_LENGTH = 8 * 1024 * 1024;

/** Maximum accepted HTML payload length for export save requests. */
export const EXPORT_HTML_MAX_LENGTH = 32 * 1024 * 1024;

/** Maximum local image bytes embedded as data URL during export. */
export const EXPORT_ASSET_MAX_BYTES = 5 * 1024 * 1024;

/** Maximum time allowed for hidden-window PDF generation. */
export const EXPORT_PDF_TIMEOUT_MS = 15_000;
