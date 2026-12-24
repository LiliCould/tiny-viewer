import {
  ERROR_CODES,
  type ErrorCode,
  type ErrorParams,
  type ErrorPayload,
} from './constants/errors';

/**
 * Marker embedded in Error.message so structured error payloads survive the
 * contextBridge error copy (Electron only preserves message/stack, not custom
 * prototypes or properties). Kept free of zod/Electron imports.
 */
export const IPC_ERROR_MESSAGE_PREFIX = 'TINY_VIEWER_IPC_ERROR:';

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === 'string' && (ERROR_CODES as readonly string[]).includes(value);
}

export function parseErrorPayload(value: unknown): ErrorPayload | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (!isErrorCode(record['code'])) {
    return null;
  }
  const params = record['params'];
  if (params === undefined) {
    return { code: record['code'] };
  }
  if (typeof params !== 'object' || params === null || Array.isArray(params)) {
    return null;
  }
  const validatedParams: ErrorParams = {};
  for (const [key, paramValue] of Object.entries(params as Record<string, unknown>)) {
    if (typeof paramValue !== 'string' && typeof paramValue !== 'number') {
      return null;
    }
    validatedParams[key] = paramValue;
  }
  return { code: record['code'], params: validatedParams };
}

export function encodeErrorPayload(payload: ErrorPayload): string {
  const body: ErrorPayload =
    payload.params === undefined
      ? { code: payload.code }
      : { code: payload.code, params: payload.params };
  return `${IPC_ERROR_MESSAGE_PREFIX}${JSON.stringify(body)}`;
}

export function decodeErrorPayload(message: string): ErrorPayload | null {
  const markerIndex = message.indexOf(IPC_ERROR_MESSAGE_PREFIX);
  if (markerIndex === -1) {
    return null;
  }
  const serialized = message.slice(markerIndex + IPC_ERROR_MESSAGE_PREFIX.length);
  try {
    return parseErrorPayload(JSON.parse(serialized) as unknown);
  } catch {
    return null;
  }
}

/**
 * Build a plain Error whose message carries the structured payload.
 * Electron's contextBridge copies the message to the renderer realm.
 */
export function createBridgeError(payload: ErrorPayload): Error {
  return new Error(encodeErrorPayload(payload));
}
