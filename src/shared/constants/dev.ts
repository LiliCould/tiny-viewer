/**
 * Centralized development-server configuration.
 * Development-only CSP sources are derived from these constants so no
 * literal Vite origins are scattered across the codebase.
 */

/** Renderer dev server URL environment variable injected by electron-vite. */
export const DEV_SERVER_URL_ENV = 'ELECTRON_RENDERER_URL';

/**
 * Development/test-only override for Electron `userData` (used by E2E to isolate
 * recovery drafts, settings and project storage). Packaged builds ignore it unless
 * the directory already exists.
 */
export const USER_DATA_DIR_ENV = 'TINY_VIEWER_USER_DATA_DIR';

/** Local hosts accepted for the Vite dev server and HMR websocket. */
export const VITE_DEV_SERVER_HOSTS = ['localhost', '127.0.0.1'] as const;

/** Port used by electron-vite's renderer dev server. */
export const VITE_DEV_SERVER_PORT = 5173;

/** Allowed HTTP origins for the development renderer. */
export const VITE_DEV_SERVER_ORIGINS = VITE_DEV_SERVER_HOSTS.map(
  (host) => `http://${host}:${VITE_DEV_SERVER_PORT}`,
);

/** Allowed websocket origins for Vite HMR. */
export const VITE_HMR_ORIGINS = VITE_DEV_SERVER_HOSTS.map(
  (host) => `ws://${host}:${VITE_DEV_SERVER_PORT}`,
);
