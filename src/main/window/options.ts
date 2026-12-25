import type { BrowserWindowConstructorOptions } from 'electron';
import { APP_NAME } from '../../shared/constants/app';

/**
 * Build secure BrowserWindow constructor options.
 * `entryUrl` is loaded by the WindowManager after creation; it stays in the
 * signature so window creation is always parameterized by the app entry URL.
 *
 * Security baseline (fixed): contextIsolation, sandbox, no node integration,
 * webSecurity. Windows keep the native title bar/frame and the localized menu
 * (no `frame: false`, `titleBarStyle`, or `autoHideMenuBar`).
 */
export function buildBrowserWindowOptions(
  entryUrl: string,
  preloadPath: string,
  iconPath?: string,
): BrowserWindowConstructorOptions {
  void entryUrl;
  return {
    title: APP_NAME,
    show: false,
    frame: true,
    ...(iconPath === undefined ? {} : { icon: iconPath }),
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
