// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { rendererI18n } from '../../src/renderer/i18n';
import type {
  ProjectWithExists,
  Settings,
  TinyViewerApi,
  WindowContext,
} from '../../src/shared/types';

const WELCOME_CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: null,
  filePath: null,
  allowedRoots: [],
};

function createFakeApi(settings: Settings) {
  const api: TinyViewerApi = {
    app: {
      getInfo: vi.fn(async () => ({ name: 'tiny-viewer', version: '0.1.0', isDev: true })),
      openTarget: vi.fn(async () => ({ status: 'opened-current' as const })),
      restoreDraft: vi.fn(async () => ({ status: 'restored' as const })),
      newWindow: vi.fn(async () => WELCOME_CONTEXT),
      confirmCloseWindow: vi.fn(),
      confirmRemoveProject: vi.fn(),
      logWrite: vi.fn(),
      onOpenRequest: vi.fn(() => () => {}),
      onNewUntitled: vi.fn(() => () => {}),
      onMenuCommand: vi.fn(() => () => {}),
    },
    window: {
      getContext: vi.fn(async () => WELCOME_CONTEXT),
      syncDocuments: vi.fn(async () => ({ synced: true })),
      close: vi.fn(),
      onContextChanged: vi.fn(() => () => {}),
      onCloseRequest: vi.fn(() => () => {}),
      onFocusFile: vi.fn(() => () => {}),
      onRestoreDraft: vi.fn(() => () => {}),
    },
    config: {
      get: vi.fn(async () => settings),
      update: vi.fn(async () => settings),
      onChanged: vi.fn(() => () => {}),
    },
    workspace: {
      listProjects: vi.fn(async (): Promise<ProjectWithExists[]> => []),
      addProject: vi.fn(),
      removeProject: vi.fn(async () => ({ status: 'removed' as const })),
      switch: vi.fn(),
      findBinding: vi.fn(async () => ({ windowId: null })),
      getTree: vi.fn(),
      onChanged: vi.fn(() => () => {}),
      onRemoveRequest: vi.fn(() => () => {}),
    },
    file: {
      read: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      checkVersion: vi.fn(),
      onExternalChange: vi.fn(() => () => {}),
    },
    dialog: {
      openFolder: vi.fn(),
      openFile: vi.fn(),
      saveFile: vi.fn(),
      message: vi.fn(),
    },
    recovery: {
      list: vi.fn(async () => []),
      load: vi.fn(),
      discard: vi.fn(),
      writeDraft: vi.fn(),
      clearDraft: vi.fn(),
    },
    getDroppedPath: vi.fn(() => ''),
  };
  return api;
}

function mockMatchMedia(initialMatches: boolean) {
  let matches = initialMatches;
  const listeners = new Set<(event: MediaQueryListEvent) => void>();
  const media = {
    get matches() {
      return matches;
    },
    media: '(prefers-color-scheme: dark)',
    onchange: null,
    addEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.add(listener);
    }),
    removeEventListener: vi.fn((_type: string, listener: (event: MediaQueryListEvent) => void) => {
      listeners.delete(listener);
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  } as unknown as MediaQueryList;
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: vi.fn(() => media),
  });
  return {
    change(next: boolean) {
      matches = next;
      const event = { matches: next, media: media.media } as MediaQueryListEvent;
      listeners.forEach((listener) => listener(event));
    },
  };
}

beforeEach(async () => {
  await rendererI18n.changeLanguage('zh-CN');
  document.documentElement.removeAttribute('data-theme');
  document.documentElement.style.removeProperty('color-scheme');
});

describe('App theme integration', () => {
  it('applies a saved dark theme to the document root', async () => {
    mockMatchMedia(false);
    window.tinyViewer = createFakeApi({
      language: 'zh-CN',
      pageMode: 'multi-tab',
      theme: 'dark',
    });
    render(<App />);

    await vi.waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark');
    });
    expect(document.documentElement.style.colorScheme).toBe('dark');
  });

  it('follows the system theme while the setting is system', async () => {
    const media = mockMatchMedia(false);
    window.tinyViewer = createFakeApi({
      language: 'zh-CN',
      pageMode: 'multi-tab',
      theme: 'system',
    });
    const { unmount } = render(<App />);

    await vi.waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('light');
    });

    act(() => media.change(true));
    expect(document.documentElement.dataset.theme).toBe('dark');

    unmount();
    expect(() => media.change(false)).not.toThrow();
  });
});
