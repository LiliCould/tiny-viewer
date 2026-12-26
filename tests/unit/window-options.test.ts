import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy } from '../../src/main/window/csp';
import { buildBrowserWindowOptions } from '../../src/main/window/options';
import { APP_NAME } from '../../src/shared/constants/app';
import { VITE_DEV_SERVER_ORIGINS, VITE_HMR_ORIGINS } from '../../src/shared/constants/dev';

function parsePolicy(policy: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const directive of policy.split(';')) {
    const trimmed = directive.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const [name, ...sources] = trimmed.split(/\s+/);
    map.set(name, sources);
  }
  return map;
}

describe('buildBrowserWindowOptions', () => {
  it('applies the fixed security baseline and native window chrome', () => {
    const preloadPath = 'C:\\app\\out\\preload\\index.cjs';
    const options = buildBrowserWindowOptions(
      'file:///C:/app/out/renderer/index.html',
      preloadPath,
    );

    expect(options.webPreferences).toMatchObject({
      preload: preloadPath,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    });
    expect(options.webPreferences?.nodeIntegrationInWorker).toBe(false);
    expect(options.webPreferences?.webviewTag).toBe(false);
    expect(options.webPreferences?.allowRunningInsecureContent).toBe(false);

    expect(options.title).toBe(APP_NAME);
    expect(options.show).toBe(false);
    expect(options.frame).not.toBe(false);
    if (process.platform === 'win32') {
      expect(options.titleBarStyle).toBe('hidden');
      expect(options.titleBarOverlay).toMatchObject({
        color: '#fbfaf7',
        symbolColor: '#55645c',
        height: 40,
      });
      expect(options.autoHideMenuBar).toBe(true);
    }
    expect(options.icon).toBeUndefined();
  });

  it('accepts titlebar overlay colors from the active theme', () => {
    const options = buildBrowserWindowOptions(
      'file:///C:/app/out/renderer/index.html',
      'C:\app\out\preload\index.cjs',
      undefined,
      undefined,
      { color: '#171c19', symbolColor: '#b3c0b9' },
    );
    if (process.platform === 'win32') {
      expect(options.titleBarOverlay).toMatchObject({
        color: '#171c19',
        symbolColor: '#b3c0b9',
        height: 40,
      });
    }
  });

  it('uses the resolved app icon when one is available', () => {
    const options = buildBrowserWindowOptions(
      'file:///C:/app/out/renderer/index.html',
      'C:\\app\\out\\preload\\index.cjs',
      'C:\\app\\build\\icon.png',
    );

    expect(options.icon).toBe('C:\\app\\build\\icon.png');
  });
});

describe('buildContentSecurityPolicy', () => {
  it('builds a strict production policy', () => {
    const policy = buildContentSecurityPolicy(false);
    const directives = parsePolicy(policy);

    expect(directives.get('default-src')).toEqual(["'self'"]);
    expect(directives.get('script-src')).toEqual(["'self'"]);
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(directives.get('base-uri')).toEqual(["'none'"]);
    expect(directives.get('frame-src')).toEqual(["'none'"]);
    expect(directives.get('connect-src')).toEqual(["'self'"]);
    expect(directives.get('style-src')).toEqual(["'self'", "'unsafe-inline'"]);
    expect(directives.get('img-src')).toEqual(["'self'", 'tv-asset:', 'data:', 'https:']);

    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toContain('unsafe-eval');
    const scriptSources = directives.get('script-src') ?? [];
    expect(scriptSources).toEqual(["'self'"]);
    for (const source of scriptSources) {
      expect(["'self'"]).toContain(source);
    }
  });

  it('rejects any unknown external script source in production', () => {
    const policy = buildContentSecurityPolicy(false);
    const directives = parsePolicy(policy);
    const scriptSources = directives.get('script-src') ?? [];

    expect(scriptSources).not.toContain('https:');
    expect(scriptSources).not.toContain('http:');
    expect(scriptSources).not.toContain('*');
    expect(scriptSources.some((source) => /^https?:\/\//.test(source))).toBe(false);
    for (const origin of [...VITE_DEV_SERVER_ORIGINS, ...VITE_HMR_ORIGINS]) {
      expect(policy).not.toContain(origin);
    }
  });

  it('allows centralized Vite dev server and HMR sources only in development', () => {
    const policy = buildContentSecurityPolicy(true);
    const directives = parsePolicy(policy);
    const scriptSources = directives.get('script-src') ?? [];
    const connectSources = directives.get('connect-src') ?? [];

    expect(policy).not.toContain("'unsafe-eval'");
    expect(VITE_DEV_SERVER_ORIGINS.length).toBeGreaterThan(0);
    expect(VITE_HMR_ORIGINS.length).toBeGreaterThan(0);
    for (const origin of VITE_DEV_SERVER_ORIGINS) {
      expect(scriptSources).toContain(origin);
    }
    for (const origin of VITE_HMR_ORIGINS) {
      expect(connectSources).toContain(origin);
    }
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(directives.get('frame-src')).toEqual(["'none'"]);
    expect(policy).not.toContain('https://evil.example');
  });
});
