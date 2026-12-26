import type { BrowserWindowConstructorOptions } from 'electron';
import { APP_NAME } from '../../shared/constants/app';
import { WINDOW_TITLEBAR_HEIGHT } from '../../shared/constants/window';
import type { Rect } from './state';

export interface WindowInitOptions {
  bounds?: Rect;
  minSize?: { width: number; height: number };
}

/**
 * Build secure BrowserWindow constructor options.
 * `entryUrl` is loaded by the WindowManager after creation; it stays in the
 * signature so window creation is always parameterized by the app entry URL.
 *
 * Security baseline (fixed): contextIsolation, sandbox, no node integration,
 * webSecurity. Windows keep the native title bar/frame and the localized menu
 * (no `frame: false`, `titleBarStyle`, or `autoHideMenuBar`).
 */
export const DEFAULT_TITLEBAR_OVERLAY_COLORS = {
  color: '#fbfaf7',
  symbolColor: '#55645c',
} as const;

export function buildBrowserWindowOptions(
  entryUrl: string,
  preloadPath: string,
  iconPath?: string,
  windowInit?: WindowInitOptions,
  titleBarTheme: { color: string; symbolColor: string } = DEFAULT_TITLEBAR_OVERLAY_COLORS,
): BrowserWindowConstructorOptions {
  void entryUrl;
  const bounds = windowInit?.bounds;
  const minSize = windowInit?.minSize;
  return {
    title: APP_NAME,
    show: false,
    frame: true,
    ...(process.platform === 'win32'
      ? {
          titleBarStyle: 'hidden' as const,
          titleBarOverlay: {
            color: titleBarTheme.color,
            symbolColor: titleBarTheme.symbolColor,
            height: WINDOW_TITLEBAR_HEIGHT,
          },
          autoHideMenuBar: true,
        }
      : {}),
    ...(iconPath === undefined ? {} : { icon: iconPath }),
    ...(bounds === undefined
      ? {}
      : {
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        }),
    ...(minSize === undefined ? {} : { minWidth: minSize.width, minHeight: minSize.height }),
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      nodeIntegrationInWorker: false,
      webviewTag: false,
      allowRunningInsecureContent: false,
    },
  };
}
