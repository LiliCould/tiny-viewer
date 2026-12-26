// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { rendererI18n } from '../../src/renderer/i18n';
import type { ThemeExportCssRequest } from '../../src/shared/schemas/ipc';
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
  const exportCss = vi.fn(async (_request: ThemeExportCssRequest) => ({
    canceled: false as const,
    path: 'C:\\theme.css',
  }));
  const api: TinyViewerApi = {
    app: {
      getInfo: vi.fn(async () => ({ name: 'tiny-viewer', version: '0.1.0', isDev: true })),
      openTarget: vi.fn(async () => ({ status: 'opened-current' as const })),
      restoreDraft: vi.fn(async () => ({ status: 'restored' as const })),
      newWindow: vi.fn(async () => WELCOME_CONTEXT),
      confirmCloseWindow: vi.fn(),
      confirmRemoveProject: vi.fn(),
      logWrite: vi.fn(),
      openExternal: vi.fn(async () => ({ opened: true as const })),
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
      search: vi.fn(),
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
    theme: {
      exportCss,
      list: vi.fn(async () => []),
      importCss: vi.fn(async () => ({ canceled: true as const })),
      remove: vi.fn(async () => ({ removed: true as const })),
    },
    getDroppedPath: vi.fn(() => ''),
  };
  return { api, exportCss };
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
  document.documentElement.removeAttribute('data-doc-width');
  document.documentElement.style.removeProperty('color-scheme');
});

describe('App theme integration', () => {
  it('applies a saved dark theme to the document root', async () => {
    mockMatchMedia(false);
    window.tinyViewer = createFakeApi({
      language: 'zh-CN',
      pageMode: 'multi-tab',
      theme: 'dark',
    }).api;
    render(<App />);

    await vi.waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark');
    });
    expect(document.documentElement.style.colorScheme).toBe('dark');
    expect(document.documentElement.dataset.docWidth).toBe('wide');
  });

  it('follows the system theme while the setting is system', async () => {
    const media = mockMatchMedia(false);
    window.tinyViewer = createFakeApi({
      language: 'zh-CN',
      pageMode: 'multi-tab',
      theme: 'system',
    }).api;
    const { unmount } = render(<App />);

    await vi.waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('light');
    });

    act(() => media.change(true));
    expect(document.documentElement.dataset.theme).toBe('dark');

    unmount();
    expect(() => media.change(false)).not.toThrow();
    expect(document.documentElement.dataset.theme).toBe('dark');
  });

  it('exports the current theme CSS through the preload API', async () => {
    mockMatchMedia(false);
    const user = userEvent.setup();
    const fake = createFakeApi({
      language: 'zh-CN',
      pageMode: 'multi-tab',
      theme: 'dark',
    });
    const style = {
      getPropertyValue: (name: string) =>
        name === '--tv-color-bg' ? '#171C19' : name === '--tv-color-accent' ? '#6FAF9B' : '',
    } as CSSStyleDeclaration;
    const styleSpy = vi.spyOn(window, 'getComputedStyle').mockReturnValue(style);
    window.tinyViewer = fake.api;
    render(<App />);

    await vi.waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe('dark');
    });

    await user.click(
      await screen.findByRole('button', { name: rendererI18n.t('common.settings') }),
    );
    await user.click(
      await screen.findByRole('button', { name: rendererI18n.t('settings.exportThemeCss') }),
    );

    await vi.waitFor(() => {
      expect(fake.exportCss).toHaveBeenCalledWith({
        css: expect.stringContaining('--tv-color-bg: #171C19;'),
        suggestedName: 'tiny-viewer-theme.css',
      });
    });
    expect(fake.exportCss.mock.calls[0]?.[0].css).toContain('/* tiny-viewer theme: dark */');
    styleSpy.mockRestore();
  });
});
