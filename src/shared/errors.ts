import { z } from 'zod';
import {
  ERROR_CODES,
  type ErrorCode,
  type ErrorParams,
  type ErrorPayload,
} from './constants/errors';
import { decodeErrorPayload } from './ipc-error';

export { ERROR_CODES };
export type { ErrorCode, ErrorParams, ErrorPayload };

export const ErrorCodeSchema = z.enum(ERROR_CODES);

const errorParamValueSchema = z.union([z.string(), z.number()]);

export const ErrorPayloadSchema = z.object({
  code: ErrorCodeSchema,
  params: z.record(z.string(), errorParamValueSchema).optional(),
});

/**
 * Static ErrorCode -> namespaced i18n key mapping.
 * Explicit entries keep every key statically discoverable (no dynamic key
 * concatenation); tests assert both locales contain each key.
 */
export const ERROR_MESSAGE_KEYS = {
  UNSUPPORTED_ENCODING: 'errors:UNSUPPORTED_ENCODING',
  FILE_NOT_FOUND: 'errors:FILE_NOT_FOUND',
  FILE_DELETED: 'errors:FILE_DELETED',
  FILE_ALREADY_OPEN: 'errors:FILE_ALREADY_OPEN',
  FILE_CONFLICT: 'errors:FILE_CONFLICT',
  INVALID_PATH: 'errors:INVALID_PATH',
  LINK_UNSUPPORTED: 'errors:LINK_UNSUPPORTED',
  PATH_OUTSIDE_ALLOWED_ROOTS: 'errors:PATH_OUTSIDE_ALLOWED_ROOTS',
  PERMISSION_DENIED: 'errors:PERMISSION_DENIED',
  SAVE_FAILED: 'errors:SAVE_FAILED',
  READ_FAILED: 'errors:READ_FAILED',
  INVALID_PAYLOAD: 'errors:INVALID_PAYLOAD',
  INVALID_REGEX: 'errors:INVALID_REGEX',
  PROJECT_NOT_FOUND: 'errors:PROJECT_NOT_FOUND',
  WORKSPACE_OPEN_FAILED: 'errors:WORKSPACE_OPEN_FAILED',
  RECOVERY_INVALID: 'errors:RECOVERY_INVALID',
  INVALID_THEME_CSS: 'errors:INVALID_THEME_CSS',
  THEME_NOT_FOUND: 'errors:THEME_NOT_FOUND',
  PLUGIN_DOWNLOAD_FAILED: 'errors:PLUGIN_DOWNLOAD_FAILED',
  PLUGIN_INSTALL_FAILED: 'errors:PLUGIN_INSTALL_FAILED',
  PLUGIN_CATALOG_INVALID: 'errors:PLUGIN_CATALOG_INVALID',
  PLUGIN_INCOMPATIBLE: 'errors:PLUGIN_INCOMPATIBLE',
  EXPORT_FAILED: 'errors:EXPORT_FAILED',
  UNKNOWN_ERROR: 'errors:UNKNOWN_ERROR',
} as const satisfies Record<ErrorCode, string>;

export type ErrorMessageKey = (typeof ERROR_MESSAGE_KEYS)[ErrorCode];

/**
 * Typed application error. Only `{ code, params }` crosses process boundaries;
 * the technical message/cause stays local for logging.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly params?: ErrorParams;

  constructor(code: ErrorCode, params?: ErrorParams, cause?: unknown) {
    super(code, cause === undefined ? undefined : { cause });
    this.name = 'AppError';
    this.code = code;
    this.params = params;
  }

  toPayload(): ErrorPayload {
    return this.params === undefined
      ? { code: this.code }
      : { code: this.code, params: this.params };
  }
}

/**
 * Decode an error thrown across contextBridge into a structured AppError.
 * Bridge-copied errors are plain Error values whose message embeds the JSON
 * payload; anything unrecognized maps to UNKNOWN_ERROR with the cause kept.
 */
export function decodeTinyViewerError(error: unknown): AppError {
  if (error instanceof AppError) {
    return error;
  }
  if (error instanceof Error) {
    const payload = decodeErrorPayload(error.message);
    if (payload) {
      return new AppError(payload.code, payload.params, error);
    }
  }
  return new AppError('UNKNOWN_ERROR', undefined, error);
}
