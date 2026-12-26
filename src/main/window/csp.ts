import { VITE_DEV_SERVER_ORIGINS, VITE_HMR_ORIGINS } from '../../shared/constants/dev';
import { ASSET_PROTOCOL } from '../../shared/constants/markdown';
import { PLUGIN_ASSET_PROTOCOL } from '../../shared/constants/plugin';

/** Header name written on application page responses. */
export const CSP_HEADER_NAME = 'Content-Security-Policy';

const SELF = "'self'";
const ASSET_SOURCE = `${ASSET_PROTOCOL}:`;
const PLUGIN_SOURCE = `${PLUGIN_ASSET_PROTOCOL}:`;

const PRODUCTION_DIRECTIVES = [
  `default-src ${SELF}`,
  `script-src ${SELF} ${PLUGIN_SOURCE}`,
  "object-src 'none'",
  "base-uri 'none'",
  `frame-src 'none'`,
  `connect-src ${SELF}`,
  `style-src ${SELF} 'unsafe-inline'`,
  `img-src ${SELF} ${ASSET_SOURCE} data: https:`,
];

function joinSources(...groups: ReadonlyArray<readonly string[]>): string {
  const unique: string[] = [];
  for (const group of groups) {
    for (const source of group) {
      if (!unique.includes(source)) {
        unique.push(source);
      }
    }
  }
  return unique.join(' ');
}

/**
 * Build the Content-Security-Policy header value.
 * Production is strict: scripts only from 'self' and no 'unsafe-eval'.
 * Development additionally allows the centralized local Vite dev server and
 * HMR websocket origins (never 'unsafe-eval').
 */
export function buildContentSecurityPolicy(isDev: boolean): string {
  if (!isDev) {
    return PRODUCTION_DIRECTIVES.join('; ');
  }

  const devSources = [...VITE_DEV_SERVER_ORIGINS];
  const hmrSources = [...VITE_HMR_ORIGINS];

  return [
    `default-src ${joinSources([SELF], devSources)}`,
    `script-src ${joinSources([SELF], [PLUGIN_SOURCE], devSources, ["'unsafe-inline'"])}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-src 'none'",
    `connect-src ${joinSources([SELF], devSources, hmrSources)}`,
    `style-src ${joinSources([SELF], ["'unsafe-inline'"], devSources)}`,
    `img-src ${joinSources([SELF], [ASSET_SOURCE, 'data:', 'https:'], devSources)}`,
  ].join('; ');
}

export interface HeadersReceivedDetailsLike {
  responseHeaders?: Record<string, string[]>;
}

export interface HeadersReceivedResponseLike {
  responseHeaders: Record<string, string[]>;
}

export interface CspWebRequestLike {
  onHeadersReceived(
    filter: { urls: string[] },
    listener: (
      details: HeadersReceivedDetailsLike,
      callback: (response: HeadersReceivedResponseLike) => void,
    ) => void,
  ): void;
}

export interface CspSessionLike {
  webRequest: CspWebRequestLike;
}

/** Return a copy of response headers with the CSP header applied. */
export function withCspHeader(
  responseHeaders: Record<string, string[]> | undefined,
  policy: string,
): Record<string, string[]> {
  const next: Record<string, string[]> = {};
  for (const [key, value] of Object.entries(responseHeaders ?? {})) {
    if (key.toLowerCase() === CSP_HEADER_NAME.toLowerCase()) {
      continue;
    }
    next[key] = value;
  }
  next[CSP_HEADER_NAME] = [policy];
  return next;
}

/**
 * Attach the CSP header to every response of the given session.
 * The caller is responsible for calling this only once per session.
 */
export function installContentSecurityPolicy(session: CspSessionLike, isDev: boolean): void {
  const policy = buildContentSecurityPolicy(isDev);
  session.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    callback({ responseHeaders: withCspHeader(details.responseHeaders, policy) });
  });
}
