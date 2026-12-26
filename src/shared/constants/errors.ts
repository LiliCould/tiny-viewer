/**
 * Pure error-code constants and payload types.
 * Kept free of zod/Electron imports so the sandboxed preload bundle only needs
 * the lightweight `electron` runtime module.
 */
export const ERROR_CODES = [
  'UNSUPPORTED_ENCODING',
  'FILE_NOT_FOUND',
  'FILE_DELETED',
  'FILE_CONFLICT',
  'FILE_ALREADY_OPEN',
  'INVALID_PATH',
  'LINK_UNSUPPORTED',
  'PATH_OUTSIDE_ALLOWED_ROOTS',
  'PERMISSION_DENIED',
  'SAVE_FAILED',
  'READ_FAILED',
  'INVALID_PAYLOAD',
  'INVALID_REGEX',
  'PROJECT_NOT_FOUND',
  'WORKSPACE_OPEN_FAILED',
  'RECOVERY_INVALID',
  'INVALID_THEME_CSS',
  'THEME_NOT_FOUND',
  'PLUGIN_DOWNLOAD_FAILED',
  'PLUGIN_INSTALL_FAILED',
  'PLUGIN_CATALOG_INVALID',
  'PLUGIN_INCOMPATIBLE',
  'EXPORT_FAILED',
  'UNKNOWN_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];
export type ErrorParams = Record<string, string | number>;

export interface ErrorPayload {
  code: ErrorCode;
  params?: ErrorParams;
}
