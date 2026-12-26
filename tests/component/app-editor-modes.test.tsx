// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../../src/renderer/app/App';
import { rendererI18n } from '../../src/renderer/i18n';
import { useUiStore } from '../../src/renderer/stores/uiStore';
import type { Settings, TinyViewerApi, WindowContext } from '../../src/shared/types';

const CONTEXT: WindowContext = {
  windowId: 'window-1',
  kind: 'workspace',
  workspacePath: null,
  filePath: null,
  allowedRoots: [],
};
const SETTINGS: Settings = { language: 'zh-CN', pageMode: 'multi-tab', theme: 'system' };

function createApi() {
  const menuListeners = new Set<(event: { commandId: string }) => void>();
  const api: TinyViewerApi = {
    app: {
      getInfo: vi.fn(async () => ({ name: 'tiny-viewer', version: '0.1.0', isDev: true })),
      openTarget: vi.fn(async () => ({ status: 'opened-current' as const })),
      restoreDraft: vi.fn(async () => ({ status: 'restored' as const })),
      newWindow: vi.fn(async () => CONTEXT),
      confirmCloseWindow: vi.fn(async () => ({ closed: true })),
      confirmRemoveProject: vi.fn(async () => ({ removed: true })),
      openExternal: vi.fn(async () => ({ opened: true as const })),
      logWrite: vi.fn(async () => ({ logged: true as const })),
      onOpenRequest: vi.fn(() => () => undefined),
      onNewUntitled: vi.fn(() => () => undefined),
      onMenuCommand: (listener) => {
        menuListeners.add(listener as (event: { commandId: string }) => void);
        return () => menuListeners.delete(listener as (event: { commandId: string }) => void);
      },
    },
    window: {
      getContext: vi.fn(async () => CONTEXT),
      syncDocuments: vi.fn(async () => ({ synced: true as const })),
      close: vi.fn(async () => ({ status: 'closing' as const })),
      onContextChanged: vi.fn(() => () => undefined),
      onCloseRequest: vi.fn(() => () => undefined),
      onFocusFile: vi.fn(() => () => undefined),
      onRestoreDraft: vi.fn(() => () => undefined),
    },
    config: {
      get: vi.fn(async () => SETTINGS),
      update: vi.fn(async () => SETTINGS),
      onChanged: vi.fn(() => () => undefined),
    },
    workspace: {
      listProjects: vi.fn(async () => []),
      addProject: vi.fn(async () => {
        throw new Error('unused');
      }),
      removeProject: vi.fn(async () => ({ status: 'removed' as const })),
      switch: vi.fn(),
      findBinding: vi.fn(async () => ({ windowId: null })),
      getTree: vi.fn(async () => []),
      search: vi.fn(async () => ({ files: [], totalMatches: 0, truncated: false })),
      onChanged: vi.fn(() => () => undefined),
      onRemoveRequest: vi.fn(() => () => undefined),
    },
    file: {
      read: vi.fn(),
      save: vi.fn(),
      saveAs: vi.fn(),
      checkVersion: vi.fn(),
      onExternalChange: vi.fn(() => () => undefined),
    },
    dialog: {
      openFolder: vi.fn(async () => ({ canceled: true as const })),
      openFile: vi.fn(async () => ({ canceled: true as const })),
      saveFile: vi.fn(async () => ({ canceled: true as const })),
      message: vi.fn(async () => ({ confirmed: false })),
    },
    recovery: {
      list: vi.fn(async () => []),
      load: vi.fn(),
      discard: vi.fn(),
      writeDraft: vi.fn(),
      clearDraft: vi.fn(),
    },
    theme: {
      exportCss: vi.fn(async () => ({ canceled: true as const })),
      list: vi.fn(async () => []),
      importCss: vi.fn(async () => ({ canceled: true as const })),
      remove: vi.fn(async () => ({ removed: true as const })),
    },
    getDroppedPath: vi.fn(() => ''),
  };
  return {
    api,
    menuCount() {
      return menuListeners.size;
    },
    emitMenu(commandId: string) {
      for (const listener of [...menuListeners]) {
        listener({ commandId });
      }
    },
  };
}

beforeEach(async () => {
  if (typeof Range !== 'undefined' && typeof Range.prototype.getClientRects !== 'function') {
    Object.defineProperty(Range.prototype, 'getClientRects', {
      configurable: true,
      value: () => [],
    });
  }
  useUiStore.getState().reset();
  await rendererI18n.changeLanguage('zh-CN');
});

describe('App three-state switching', () => {
  it('switches between read and edit/source views and keeps controller content', async () => {
    const user = userEvent.setup();
    const fake = createApi();
    window.tinyViewer = fake.api;
    render(<App />);
    await waitFor(() => {
      expect(fake.menuCount()).toBe(1);
    });

    fake.emitMenu('file:new');
    await screen.findByRole('tab', { name: /未命名文档/ });
    expect(document.querySelector('.cm-editor')).not.toBeNull();

    const group = screen.getByRole('radiogroup', { name: rendererI18n.t('editor.modeLegend') });
    await user.click(within(group).getByRole('radio', { name: rendererI18n.t('editor.modeRead') }));
    await waitFor(() => {
      expect(screen.getByRole('region', { name: rendererI18n.t('reader.label') })).toBeVisible();
    });
    expect(document.querySelector('.cm-editor')).toBeNull();

    fake.emitMenu('view:mode-source');
    await waitFor(() => {
      expect(document.querySelector('.cm-editor')).not.toBeNull();
    });
    await waitFor(() => {
      expect(document.activeElement).toHaveClass('cm-content');
    });
    expect(screen.queryByRole('region', { name: rendererI18n.t('reader.label') })).toBeNull();
  });
});
