import { z } from 'zod';

/** Closed error-code union shared by main, preload and renderer. */
export const ERROR_CODES = [
  'UNSUPPORTED_ENCODING',
  'FILE_NOT_FOUND',
  'FILE_DELETED',
  'FILE_CONFLICT',
  'FILE_ALREADY_OPEN',
  'INVALID_PATH',
  'PATH_OUTSIDE_ALLOWED_ROOTS',
  'PERMISSION_DENIED',
  'SAVE_FAILED',
  'READ_FAILED',
  'INVALID_PAYLOAD',
  'PROJECT_NOT_FOUND',
  'WORKSPACE_OPEN_FAILED',
  'RECOVERY_INVALID',
  'UNKNOWN_ERROR',
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export const ErrorCodeSchema = z.enum(ERROR_CODES);

const errorParamValueSchema = z.union([z.string(), z.number()]);

export const ErrorPayloadSchema = z.object({
  code: ErrorCodeSchema,
  params: z.record(z.string(), errorParamValueSchema).optional(),
});

export type ErrorPayload = z.infer<typeof ErrorPayloadSchema>;

export type ErrorParams = Record<string, string | number>;

/**
 * Static ErrorCode -> namespaced i18n key mapping.
 * Explicit entries keep every key statically discoverable (no dynamic key
 * concatenation); tests assert both locales contain each key.
 */
export const ERROR_MESSAGE_KEYS = {
  UNSUPPORTED_ENCODING: 'errors:UNSUPPORTED_ENCODING',
  FILE_NOT_FOUND: 'errors:FILE_NOT_FOUND',
  FILE_DELETED: 'errors:FILE_DELETED',
  FILE_CONFLICT: 'errors:FILE_CONFLICT',
  FILE_ALREADY_OPEN: 'errors:FILE_ALREADY_OPEN',
  INVALID_PATH: 'errors:INVALID_PATH',
  PATH_OUTSIDE_ALLOWED_ROOTS: 'errors:PATH_OUTSIDE_ALLOWED_ROOTS',
  PERMISSION_DENIED: 'errors:PERMISSION_DENIED',
  SAVE_FAILED: 'errors:SAVE_FAILED',
  READ_FAILED: 'errors:READ_FAILED',
  INVALID_PAYLOAD: 'errors:INVALID_PAYLOAD',
  PROJECT_NOT_FOUND: 'errors:PROJECT_NOT_FOUND',
  WORKSPACE_OPEN_FAILED: 'errors:WORKSPACE_OPEN_FAILED',
  RECOVERY_INVALID: 'errors:RECOVERY_INVALID',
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
