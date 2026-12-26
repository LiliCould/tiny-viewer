import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import 'katex/dist/katex.min.css';
import { useStore } from 'zustand';
import { PROJECT_URLS, type ProjectUrl } from '../../shared/constants/app';
import { COMMANDS, type CommandId } from '../../shared/constants/commands';
import { DEFAULT_EDITOR_MODE, type EditorMode } from '../../shared/constants/editor';
import { decodeTinyViewerError } from '../../shared/errors';
import { buildThemeCss } from '../../shared/theme';
import {
  DEFAULT_BUILTIN_PLUGIN_STATE,
  type BuiltinPluginId,
  type PluginSourceId,
} from '../../shared/constants/plugin';
import type { PluginState } from '../../shared/schemas/plugin';
import type {
  LanguageSetting,
  OpenChoice,
  ProjectWithExists,
  Settings,
  ThemeDefinition,
  ThemeSetting,
} from '../../shared/types';
import { AboutDialog } from '../features/about/AboutDialog';
import { ModeSwitch } from '../components/ModeSwitch';
import { EditorController } from '../editor/EditorController';
import { SourceEditor } from '../editor/SourceEditor';
import { resolveImageSource } from '../markdown/images';
import { ConflictBanner } from '../features/dialogs/ConflictBanner';
import { ReaderView } from '../features/reader/ReaderView';
import { DialogHost } from '../features/dialogs/DialogHost';
import { MissingDialog } from '../features/dialogs/MissingDialog';
import { useExternalChange } from '../features/dialogs/useExternalChange';
import { useOpenFlow } from '../features/dialogs/useOpenFlow';
import { createUnsavedGuard, createWindowCloseHandler } from '../features/dialogs/useUnsavedGuard';
import {
  closeDocumentInWindow,
  syncWindowDocuments,
  type DocumentActionDeps,
} from '../features/documents/documentActions';
import { resolveConflict } from '../features/documents/resolveConflict';
import {
  saveDocument,
  type SaveDocumentOptions,
  type SaveDocumentResult,
} from '../features/documents/saveDocument';
import { ActionErrorBanner, FatalErrorView } from '../features/errors/AppError';
import { createDocumentLinkHandler } from '../features/links/documentLinks';
import { OutlinePanel } from '../features/outline/OutlinePanel';
import { useDocumentOutline } from '../features/outline/useDocumentOutline';
import { RecoveryDialog } from '../features/recovery/RecoveryDialog';
import { useRecoveryRestore } from '../features/recovery/useRecoveryRestore';
import { ExportDialog } from '../features/export/ExportDialog';
import type { ExportFormat, ExportSaveRequest } from '../features/export/ExportDialog';
import { FindReplaceBar } from '../features/search/FindReplaceBar';
import { SearchPalette, type WorkspaceSearchOpenResult } from '../features/search/SearchPalette';
import { findMatches } from '../features/search/documentSearch';
import { useDocumentSearch } from '../features/search/useDocumentSearch';
import { useDoubleShift } from '../features/search/useDoubleShift';
import { samePath } from '../features/documents/pathUtils';
import type { WorkspaceSearchRequest } from '../../shared/schemas/ipc';
import { SettingsDialog } from '../features/settings/SettingsDialog';
import { TitleBar } from '../features/menu/TitleBar';
import { buildAppMenuModel, type MenuAction } from '../features/menu/menuModel';
import { useMenuKeybindings } from '../features/menu/keybindings';
import { DocumentHeader } from '../features/tabs/DocumentHeader';
import { TabBar } from '../features/tabs/TabBar';
import { WelcomePage } from '../features/welcome/WelcomePage';
import { useRemoveProject } from '../features/workspace/useRemoveProject';
import { useSwitchProject } from '../features/workspace/useSwitchProject';
import { WorkspaceSidebar } from '../features/workspace/WorkspaceSidebar';
import { useAppTheme } from '../hooks/useAppTheme';
import { useDocumentText } from '../hooks/useDocumentText';
import { useDocumentWidth } from '../hooks/useDocumentWidth';
import { useRecoveryDraft } from '../hooks/useRecoveryDraft';
import { useTinyViewerApi } from '../hooks/useTinyViewerApi';
import { rendererI18n, resolveLocale } from '../i18n';
import { extractOutline } from '../markdown/markdownIt';
import { toggleTaskLine } from '../markdown/taskList';
import type { PluginInstallRequest } from '../features/plugins/PluginInstallDialog';
import { loadOfficialPlugins } from '../plugins/host';
import type { OutlineItem } from '../markdown/outline';
import { createAppStore } from '../stores/appStore';
import { createDocumentStore, type DocumentMeta } from '../stores/documentStore';
import { useUiStore } from '../stores/uiStore';
import { AppShell } from './AppShell';
import { ErrorBoundary } from './ErrorBoundary';
import { StatusBar } from './StatusBar';

function AppContent() {
  const api = useTinyViewerApi();
  const [store] = useState(() => createAppStore({ api }));
  const [documentStore] = useState(() => createDocumentStore());
  const [activeCursorLine, setActiveCursorLine] = useState(1);
  const openLinkRef = useRef<(href: string) => Promise<void>>(async () => undefined);
  const [controller] = useState(
    () =>
      new EditorController({
        onDirty: (docId) => {
          documentStore.getState().updateDocument(docId, { dirty: true });
        },
        onOpenLink: (_docId, href) => {
          void openLinkRef.current(href);
        },
        resolveImage: (docId, src) =>
          resolveImageSource(src, documentStore.getState().docs[docId]?.filePath ?? null),
        imageFallbackText: () => rendererI18n.t('reader.imageUnavailable'),
        taskToggleLabel: () => rendererI18n.t('editor.taskToggle'),
        onCursorLineChange: (_docId, line) => {
          setActiveCursorLine(line);
        },
      }),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [exportFormat, setExportFormat] = useState<ExportFormat>('html');
  const [workspaceSearchOpen, setWorkspaceSearchOpen] = useState(false);
  const [pendingSearchResult, setPendingSearchResult] = useState<WorkspaceSearchOpenResult | null>(
    null,
  );
  const [customThemes, setCustomThemes] = useState<ThemeDefinition[]>([]);
  const [pluginVersion, setPluginVersion] = useState(0);
  const [pluginState, setPluginState] = useState<PluginState>({
    schemaVersion: 1,
    builtins: { ...DEFAULT_BUILTIN_PLUGIN_STATE },
    installed: {},
  });
  useEffect(() => {
    controller.setPlugins({
      taskList: pluginState.builtins['task-list'] ?? true,
      footnote: pluginState.builtins.footnote ?? true,
      math: pluginState.builtins.math ?? true,
      inlineHtml: pluginState.builtins['inline-html'] ?? false,
      mermaid: pluginState.installed.mermaid?.enabled ?? false,
    });
  }, [controller, pluginState]);
  const commandDispatchRef = useRef<(commandId: CommandId) => void>(() => undefined);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [aboutVersion, setAboutVersion] = useState<string | null>(null);
  const [missingDialogDocId, setMissingDialogDocId] = useState<string | null>(null);
  const pendingSavesRef = useRef(new Map<string, Promise<SaveDocumentResult>>());
  const { i18n, t } = useTranslation();
  const ready = useStore(store, (state) => state.ready);
  const settings = useStore(store, (state) => state.settings);
  useAppTheme(settings?.theme, customThemes);
  useDocumentWidth(settings?.docWidth);
  useDoubleShift({
    enabled: ready,
    onTrigger: () => {
      setWorkspaceSearchOpen(true);
    },
  });

  useEffect(() => {
    if (!ready) {
      return undefined;
    }
    let cancelled = false;
    void api.plugin
      ?.getState()
      .then((next) => {
        if (!cancelled) {
          setPluginState(next);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api, ready]);

  useEffect(() => {
    if (!ready) {
      return undefined;
    }
    let cancelled = false;
    void api.theme
      .list()
      .then((list) => {
        if (!cancelled) {
          setCustomThemes(list);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api, ready, settings?.theme]);
  const projects = useStore(store, (state) => state.projects);
  const context = useStore(store, (state) => state.context);
  const error = useStore(store, (state) => state.error);
  const docs = useStore(documentStore, (state) => state.docs);
  const tabOrder = useStore(documentStore, (state) => state.tabOrder);
  const activeId = useStore(documentStore, (state) => state.activeId);
  const { text: activeText } = useDocumentText(controller, activeId);
  const outline = useDocumentOutline(activeText);
  const [readerAnchor, setReaderAnchor] = useState<string | null>(null);
  let derivedAnchor: string | null = null;
  for (const item of outline) {
    if (item.line <= activeCursorLine) {
      derivedAnchor = item.anchor;
    }
  }
  const activeMode = activeId === null ? null : (docs[activeId]?.mode ?? null);
  const activeAnchor = activeMode === 'read' ? readerAnchor : derivedAnchor;
  const tabs = useMemo(
    () => tabOrder.map((id) => docs[id]).filter((doc): doc is DocumentMeta => doc !== undefined),
    [docs, tabOrder],
  );

  const handleSearchReplaceText = useCallback(
    (nextText: string): void => {
      const currentId = documentStore.getState().activeId;
      if (currentId === null) {
        return;
      }
      controller.replaceText(currentId, nextText);
    },
    [controller, documentStore],
  );
  const documentSearch = useDocumentSearch({
    docId: activeId,
    text: activeText,
    onReplaceText: handleSearchReplaceText,
  });
  const openDocumentFind = documentSearch.openFind;
  const openDocumentReplace = documentSearch.openReplace;
  const exportPlugins = useMemo(
    () => ({
      taskList: pluginState.builtins['task-list'] ?? true,
      footnote: pluginState.builtins.footnote ?? true,
      math: pluginState.builtins.math ?? true,
      inlineHtml: pluginState.builtins['inline-html'] ?? false,
      mermaid: pluginState.installed.mermaid?.enabled ?? false,
    }),
    [pluginState],
  );
  const resolveExportAsset = useCallback(
    async (url: string): Promise<string | null> => {
      const response = await api.export?.readAsset({ url });
      return response?.dataUrl ?? null;
    },
    [api],
  );
  const handleExportSave = useCallback(
    async (request: ExportSaveRequest): Promise<boolean> => {
      const response = await api.export?.save(request);
      return response !== undefined && !response.canceled;
    },
    [api],
  );
  const searchHighlight = useMemo(
    () =>
      documentSearch.open
        ? {
            query: documentSearch.query,
            options: documentSearch.options,
            activeIndex: documentSearch.activeIndex,
          }
        : undefined,
    [documentSearch.open, documentSearch.query, documentSearch.options, documentSearch.activeIndex],
  );

  useEffect(() => {
    if (activeId === null) {
      return;
    }
    if (!documentSearch.open) {
      controller.setSearchHighlights([], -1);
      return;
    }
    controller.setSearchHighlights(documentSearch.matches, documentSearch.activeIndex);
    if (activeMode !== 'read' && documentSearch.activeMatch !== null) {
      controller.selectRange(
        activeId,
        documentSearch.activeMatch.from,
        documentSearch.activeMatch.to,
      );
    }
  }, [
    activeId,
    activeMode,
    controller,
    documentSearch.open,
    documentSearch.matches,
    documentSearch.activeIndex,
    documentSearch.activeMatch,
  ]);

  const reportError = useCallback(
    (caught: unknown): void => {
      store.getState().setError(decodeTinyViewerError(caught).toPayload());
    },
    [store],
  );

  const actionDeps = useMemo<DocumentActionDeps>(
    () => ({
      api,
      controller,
      documentStore,
      setContext: (nextContext) => {
        store.getState().setContext(nextContext);
      },
      setTitle: (title) => {
        document.title = title;
      },
      setError: (nextError) => {
        store.getState().setError(nextError);
      },
    }),
    [api, controller, documentStore, store],
  );

  useExternalChange({ api, store: documentStore, controller });
  const recoveryDraft = useRecoveryDraft({ api, docs, controller });
  const recoveryRestore = useRecoveryRestore({
    api,
    controller,
    documentStore,
    setContext: (nextContext) => {
      store.getState().setContext(nextContext);
    },
    setTitle: (title) => {
      document.title = title;
    },
    setError: (nextError) => {
      store.getState().setError(nextError);
    },
  });
  const { scanStartup: scanRecoveryOnStartup, openFromMenu: openRecoveryFromMenu } =
    recoveryRestore;

  const requestOverwriteConfirm = useCallback(
    async (filePath: string): Promise<boolean> => {
      const response = await api.dialog.message({
        type: 'warning',
        messageKey: 'conflict.overwriteConfirm',
        params: { path: filePath },
        confirm: true,
      });
      return response.confirmed;
    },
    [api],
  );

  const performSave = useCallback(
    (docId: string, options: SaveDocumentOptions = {}): Promise<SaveDocumentResult> => {
      const pending = pendingSavesRef.current.get(docId);
      if (pending) {
        return pending;
      }
      store.getState().setError(null);
      const task = (async (): Promise<SaveDocumentResult> => {
        try {
          const result = await saveDocument(
            docId,
            {
              api,
              store: documentStore,
              controller,
              requestOverwriteConfirm,
            },
            options,
          );
          if (result.status === 'failed') {
            store.getState().setError(result.error);
          } else if (result.status === 'missing') {
            setMissingDialogDocId(docId);
          } else if (result.status === 'saved') {
            setMissingDialogDocId((current) => (current === docId ? null : current));
            const updated = documentStore.getState().docs[docId];
            if (updated) {
              document.title = updated.title;
            }
            controller.refreshLivePreview(docId);
          }
          return result;
        } finally {
          pendingSavesRef.current.delete(docId);
        }
      })();
      pendingSavesRef.current.set(docId, task);
      return task;
    },
    [api, controller, documentStore, requestOverwriteConfirm, store],
  );

  const handleSaveActive = useCallback(
    (saveAs: boolean): void => {
      const active = documentStore.getState().activeId;
      if (active === null) {
        return;
      }
      void performSave(active, saveAs ? { saveAs: true } : {});
    },
    [documentStore, performSave],
  );

  const handleResolveConflict = useCallback(
    async (docId: string, action: 'load-disk' | 'keep-mine'): Promise<void> => {
      store.getState().setError(null);
      const result = await resolveConflict(docId, action, {
        api,
        store: documentStore,
        controller,
      });
      if (result.status === 'failed') {
        store.getState().setError(result.error);
      }
    },
    [api, controller, documentStore, store],
  );

  const handleMissingRecreate = useCallback(
    async (docId: string): Promise<void> => {
      const result = await performSave(docId, { recreate: true });
      if (result.status !== 'missing') {
        setMissingDialogDocId(null);
      }
    },
    [performSave],
  );

  const handleMissingSaveAs = useCallback(
    async (docId: string): Promise<void> => {
      setMissingDialogDocId(null);
      const result = await performSave(docId, { saveAs: true });
      if (result.status === 'missing') {
        setMissingDialogDocId(docId);
      }
    },
    [performSave],
  );

  const guard = useMemo(
    () =>
      createUnsavedGuard({
        getDirtyDocs: () =>
          Object.values(documentStore.getState().docs)
            .filter((doc) => doc.dirty)
            .map((doc) => ({ id: doc.id, title: doc.title })),
        requestChoice: (doc) =>
          new Promise((resolve) => {
            let settled = false;
            useUiStore.getState().setUnsaved({
              docId: doc.id,
              title: doc.title,
              resolve: (choice) => {
                if (settled) {
                  return;
                }
                settled = true;
                const current = useUiStore.getState().unsaved;
                if (current && current.docId === doc.id) {
                  useUiStore.getState().setUnsaved(null);
                }
                resolve(choice);
              },
            });
          }),
        saveDocument: async (docId) => {
          const result = await performSave(docId);
          return result.status === 'saved';
        },
      }),
    [documentStore, performSave],
  );

  const openFlow = useOpenFlow({
    ...actionDeps,
    api,
    guard,
    getContext: () => store.getState().context,
    untitledTitle: () => i18n.t('window.untitledName'),
    onBeforeOpen: () => {
      setMissingDialogDocId(null);
    },
  });

  const handleCloseRequest = useMemo(() => {
    const closeHandler = createWindowCloseHandler({
      guard: async () => {
        const result = await guard();
        if (result === 'proceed') {
          // 守卫通过后仍为脏的文档即用户选择放弃的文档：清理草稿并阻止关闭前再次写盘。
          recoveryDraft.discardDirty();
        }
        return result;
      },
      confirmCloseWindow: (request) => api.app.confirmCloseWindow(request),
      onError: reportError,
    });
    return closeHandler;
  }, [api, guard, recoveryDraft, reportError]);

  const removeFlow = useRemoveProject({
    api,
    controller,
    documentStore,
    guard,
    getWindowId: () => store.getState().context?.windowId ?? null,
    setProjects: (nextProjects) => {
      store.getState().setProjects(nextProjects);
    },
    setContext: (nextContext) => {
      store.getState().setContext(nextContext);
    },
    setError: (nextError) => {
      store.getState().setError(nextError);
    },
  });
  const switchFlow = useSwitchProject({
    api,
    controller,
    documentStore,
    guard,
    getWindowId: () => store.getState().context?.windowId ?? null,
    setContext: (nextContext) => {
      store.getState().setContext(nextContext);
    },
    setError: (nextError) => {
      store.getState().setError(nextError);
    },
  });
  const { handleNewUntitled } = openFlow;
  const { confirmRemovalById } = removeFlow;
  const handleSwitchProject = switchFlow.switchProject;

  const handleOpenFolder = useCallback(async (): Promise<void> => {
    store.getState().setError(null);
    try {
      const picked = await api.dialog.openFolder();
      if (picked.canceled) {
        return;
      }
      // 先同步本地文档状态，主进程据此判断窗口非空并走统一提示，避免直接替换未保存文档。
      await syncWindowDocuments(actionDeps);
      await api.app.openTarget({ target: { kind: 'folder', path: picked.path } });
    } catch (caught) {
      reportError(caught);
    }
  }, [actionDeps, api, reportError, store]);

  const handleOpenFile = useCallback(async (): Promise<void> => {
    store.getState().setError(null);
    try {
      const picked = await api.dialog.openFile();
      if (picked.canceled) {
        return;
      }
      await syncWindowDocuments(actionDeps);
      await api.app.openTarget({ target: { kind: 'file', path: picked.path } });
    } catch (caught) {
      reportError(caught);
    }
  }, [actionDeps, api, reportError, store]);

  const handleOpenTreeFile = useCallback(
    async (filePath: string): Promise<void> => {
      store.getState().setError(null);
      try {
        await syncWindowDocuments(actionDeps);
        await api.app.openTarget({ target: { kind: 'file', path: filePath } });
      } catch (caught) {
        reportError(caught);
      }
    },
    [actionDeps, api, reportError, store],
  );

  const searchWorkspace = useCallback(
    (request: WorkspaceSearchRequest) => api.workspace.search(request),
    [api],
  );

  const handleOpenWorkspaceSearchResult = useCallback(
    (result: WorkspaceSearchOpenResult): void => {
      setWorkspaceSearchOpen(false);
      setPendingSearchResult(result);
      void handleOpenTreeFile(result.filePath);
    },
    [handleOpenTreeFile],
  );

  useEffect(() => {
    if (pendingSearchResult === null || activeId === null) {
      return;
    }
    const activeDoc = docs[activeId];
    if (!activeDoc?.filePath || !samePath(activeDoc.filePath, pendingSearchResult.filePath)) {
      return;
    }
    const result = pendingSearchResult;
    setPendingSearchResult(null);
    const matches = findMatches(controller.getText(activeId), result.query, result.options).matches;
    let matchIndex = matches.findIndex(
      (match) => match.line === result.line && match.column === result.column,
    );
    if (matchIndex < 0) {
      matchIndex = matches.findIndex((match) => match.line === result.line);
    }
    if (activeDoc.mode === 'read') {
      controller.setScrollAnchor(activeId, Math.max(0, result.line - 1));
      documentSearch.showQuery(result.query, result.options, matchIndex >= 0 ? matchIndex : 0);
      documentStore.getState().updateDocument(activeId, { mode: activeDoc.mode });
      return;
    }
    documentSearch.showQuery(result.query, result.options, matchIndex >= 0 ? matchIndex : 0);
  }, [activeId, controller, documentSearch, documentStore, docs, pendingSearchResult]);

  const handleOpenDroppedPath = useCallback(
    async (droppedPath: string): Promise<void> => {
      store.getState().setError(null);
      await syncWindowDocuments(actionDeps);
      await api.app.openTarget({
        target: { kind: 'folder', path: droppedPath },
        detectKind: true,
      });
    },
    [actionDeps, api, store],
  );

  const handleRequestCloseTab = useCallback(
    async (id: string): Promise<void> => {
      store.getState().setError(null);
      controller.flushDocument(id);
      const result = await guard([id]);
      if (result !== 'proceed') {
        return;
      }
      closeDocumentInWindow(id, actionDeps);
      await syncWindowDocuments(actionDeps).catch(reportError);
    },
    [actionDeps, controller, guard, reportError, store],
  );

  const handleSettingsUpdate = useCallback(
    async (patch: Partial<Settings>): Promise<void> => {
      const updated = await api.config.update(patch);
      store.getState().applySettings(updated);
    },
    [api, store],
  );

  const handleExportTheme = useCallback(async (): Promise<boolean> => {
    const resolvedTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    const css = buildThemeCss(resolvedTheme, (name) =>
      getComputedStyle(document.documentElement).getPropertyValue(name),
    );
    const result = await api.theme.exportCss({
      css,
      suggestedName: 'tiny-viewer-theme.css',
    });
    return !result.canceled;
  }, [api]);

  const handleSelectTab = useCallback(
    (id: string): void => {
      const current = documentStore.getState().activeId;
      if (current !== null) {
        controller.flushDocument(current);
      }
      documentStore.getState().activate(id);
    },
    [controller, documentStore],
  );

  const handleSetMode = useCallback(
    (docId: string, mode: EditorMode): void => {
      const current = documentStore.getState().docs[docId];
      if (!current || current.mode === mode) {
        return;
      }
      controller.flushDocument(docId);
      if (current.mode !== 'read') {
        const line = controller.captureTopSourceLine(docId);
        if (line !== null) {
          controller.setScrollAnchor(docId, line);
        }
      }
      controller.setMode(docId, mode);
      documentStore.getState().updateDocument(docId, { mode });
      if (mode !== 'read') {
        setReaderAnchor(null);
      }
    },
    [controller, documentStore],
  );

  const handleSelectOutline = useCallback(
    (item: OutlineItem): void => {
      if (activeId === null) {
        return;
      }
      const doc = documentStore.getState().docs[activeId];
      if (!doc) {
        return;
      }
      if (doc.mode === 'read') {
        const heading = document.getElementById(item.id);
        if (heading && typeof heading.scrollIntoView === 'function') {
          heading.scrollIntoView({ block: 'start' });
        }
        setReaderAnchor(item.anchor);
        return;
      }
      controller.gotoLine(activeId, item.line);
      setActiveCursorLine(item.line);
    },
    [activeId, controller, documentStore],
  );

  const handleDocumentLink = useMemo(
    () =>
      createDocumentLinkHandler({
        getDocument: () => {
          const id = documentStore.getState().activeId;
          return id === null ? null : (documentStore.getState().docs[id] ?? null);
        },
        getContext: () => store.getState().context,
        openExternal: async (url) => {
          await api.app.openExternal({ url });
        },
        openDocument: async (filePath) => {
          await api.app.openTarget({ target: { kind: 'file', path: filePath } });
        },
        syncWindowDocuments: async () => {
          await syncWindowDocuments(actionDeps);
        },
        navigateAnchor: (anchor) => {
          const id = documentStore.getState().activeId;
          if (id === null) {
            return;
          }
          const meta = documentStore.getState().docs[id];
          if (!meta) {
            return;
          }
          if (meta.mode === 'read') {
            const heading = document.getElementById(anchor);
            if (heading && typeof heading.scrollIntoView === 'function') {
              heading.scrollIntoView({ block: 'start' });
            }
            setReaderAnchor(anchor);
            return;
          }
          const item = extractOutline(controller.getText(id)).find(
            (entry) => entry.anchor === anchor,
          );
          if (item) {
            controller.gotoLine(id, item.line);
            setActiveCursorLine(item.line);
          }
        },
        reportError: (payload) => {
          store.getState().setError(payload);
        },
      }),
    [actionDeps, api, controller, documentStore, store],
  );
  openLinkRef.current = handleDocumentLink;

  useEffect(() => {
    void store.getState().initialize();
    return () => store.getState().dispose();
  }, [store]);

  useEffect(() => {
    if (!ready || context === null) {
      return;
    }
    void scanRecoveryOnStartup();
  }, [context, ready, scanRecoveryOnStartup]);

  useEffect(() => {
    if (missingDialogDocId !== null && docs[missingDialogDocId] === undefined) {
      setMissingDialogDocId(null);
    }
  }, [docs, missingDialogDocId]);

  useEffect(() => {
    if (!ready) {
      return;
    }
    const sync = (): void => {
      if (documentStore.getState().tabOrder.length === 0) {
        // 空状态同步由显式操作路径负责；跳过 reset 中间态，避免瞬时释放主进程预占目标。
        return;
      }
      void syncWindowDocuments(actionDeps).catch(reportError);
    };
    // 仅在真实文档状态变化时同步；挂载期不发送空同步，避免覆盖主进程预占的打开目标。
    const unsubscribe = documentStore.subscribe(sync);
    return () => {
      unsubscribe();
    };
  }, [actionDeps, documentStore, ready, reportError]);

  useEffect(() => {
    if (!settings) {
      return;
    }
    const locale = resolveLocale(settings.language, navigator.language);
    if (i18n.language !== locale) {
      void i18n.changeLanguage(locale);
    }
    document.documentElement.lang = locale;
  }, [i18n, settings]);

  useEffect(() => {
    const commandHandlers = new Map<CommandId, () => void>();
    commandHandlers.set(COMMANDS.fileNew, () => {
      void handleNewUntitled();
    });
    commandHandlers.set(COMMANDS.fileOpen, () => {
      void handleOpenFile();
    });
    commandHandlers.set(COMMANDS.fileOpenFolder, () => {
      void handleOpenFolder();
    });
    commandHandlers.set(COMMANDS.fileSave, () => {
      handleSaveActive(false);
    });
    commandHandlers.set(COMMANDS.fileSaveAs, () => {
      handleSaveActive(true);
    });
    commandHandlers.set(COMMANDS.viewModeRead, () => {
      const active = documentStore.getState().activeId;
      if (active !== null) {
        handleSetMode(active, 'read');
      }
    });
    commandHandlers.set(COMMANDS.viewModeEdit, () => {
      const active = documentStore.getState().activeId;
      if (active !== null) {
        handleSetMode(active, 'edit');
      }
    });
    commandHandlers.set(COMMANDS.viewModeSource, () => {
      const active = documentStore.getState().activeId;
      if (active !== null) {
        handleSetMode(active, 'source');
      }
    });
    commandHandlers.set(COMMANDS.windowNew, () => {
      store.getState().setError(null);
      void api.app.newWindow().catch(reportError);
    });
    commandHandlers.set(COMMANDS.fileClose, () => {
      const currentActiveId = documentStore.getState().activeId;
      if (currentActiveId === null) {
        return;
      }
      void handleRequestCloseTab(currentActiveId);
    });
    commandHandlers.set(COMMANDS.appSettings, () => {
      setSettingsOpen(true);
    });
    commandHandlers.set(COMMANDS.appRecovery, () => {
      void openRecoveryFromMenu();
    });
    commandHandlers.set(COMMANDS.windowClose, () => {
      void api.window.close().catch(reportError);
    });
    commandHandlers.set(COMMANDS.appAbout, () => {
      setAboutOpen(true);
      void api.app
        .getInfo()
        .then((info) => {
          setAboutVersion(info.version);
        })
        .catch(reportError);
    });
    commandHandlers.set(COMMANDS.appOpenRepository, () => {
      void api.app.openExternal({ url: PROJECT_URLS.repository }).catch(reportError);
    });
    const runEditCommand = (
      command: 'undo' | 'redo' | 'cut' | 'copy' | 'paste' | 'selectAll',
    ): void => {
      void api.window.editCommand?.({ command }).catch(reportError);
    };
    commandHandlers.set(COMMANDS.editUndo, () => runEditCommand('undo'));
    commandHandlers.set(COMMANDS.editRedo, () => runEditCommand('redo'));
    commandHandlers.set(COMMANDS.editCut, () => runEditCommand('cut'));
    commandHandlers.set(COMMANDS.editCopy, () => runEditCommand('copy'));
    commandHandlers.set(COMMANDS.editPaste, () => runEditCommand('paste'));
    commandHandlers.set(COMMANDS.editSelectAll, () => runEditCommand('selectAll'));
    commandHandlers.set(COMMANDS.editFind, () => {
      openDocumentFind();
    });
    commandHandlers.set(COMMANDS.editReplace, () => {
      openDocumentReplace();
    });
    commandHandlers.set(COMMANDS.workspaceSearch, () => {
      setWorkspaceSearchOpen(true);
    });
    commandHandlers.set(COMMANDS.fileExportHtml, () => {
      setExportFormat('html');
      setExportOpen(true);
    });
    commandHandlers.set(COMMANDS.fileExportPdf, () => {
      setExportFormat('pdf');
      setExportOpen(true);
    });
    commandDispatchRef.current = (commandId) => {
      commandHandlers.get(commandId)?.();
    };
    return api.app.onMenuCommand(({ commandId }) => {
      commandHandlers.get(commandId)?.();
    });
  }, [
    api,
    documentStore,
    handleOpenFile,
    handleOpenFolder,
    handleNewUntitled,
    handleRequestCloseTab,
    handleSaveActive,
    handleSetMode,
    openRecoveryFromMenu,
    reportError,
    store,
    openDocumentFind,
    openDocumentReplace,
  ]);

  useEffect(
    () =>
      api.window.onCloseRequest(({ windowId }) => {
        void handleCloseRequest(windowId);
      }),
    [api, handleCloseRequest],
  );

  useEffect(
    () =>
      api.workspace.onRemoveRequest(({ projectId, windowId }) => {
        const currentContext = store.getState().context;
        if (!currentContext || currentContext.windowId !== windowId) {
          return;
        }
        const project = store.getState().projects.find((item) => item.id === projectId);
        void confirmRemovalById(projectId, project?.name ?? projectId);
      }),
    [api, confirmRemovalById, store],
  );

  useEffect(() => {
    if (!ready) {
      return undefined;
    }
    let cancelled = false;
    void api.plugin
      ?.getModules()
      .then(async (modules) => {
        if (cancelled) return;
        await loadOfficialPlugins(modules);
        if (!cancelled) setPluginVersion((current) => current + 1);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [api, ready, pluginState]);

  const handleToggleTaskLine = useCallback(
    (line: number): void => {
      const activeIdNow = documentStore.getState().activeId;
      if (activeIdNow === null) {
        return;
      }
      const currentText = controller.getText(activeIdNow);
      const nextText = toggleTaskLine(currentText, line);
      if (nextText !== currentText) {
        controller.replaceText(activeIdNow, nextText);
      }
    },
    [controller, documentStore],
  );

  const executeCommand = useCallback((commandId: CommandId): void => {
    commandDispatchRef.current(commandId);
  }, []);

  const runMenuCommand = useCallback((commandId: CommandId): void => {
    commandDispatchRef.current(commandId);
  }, []);
  useMenuKeybindings(runMenuCommand, ready);

  const refreshCustomThemes = useCallback(async (): Promise<void> => {
    try {
      const list = await api.theme.list();
      setCustomThemes(list);
    } catch (caught) {
      reportError(caught);
    }
  }, [api, reportError]);

  const handleSetBuiltinPlugin = useCallback(
    async (id: BuiltinPluginId, enabled: boolean): Promise<void> => {
      try {
        const next = await api.plugin?.setBuiltinEnabled({ id, enabled });
        if (next) {
          setPluginState(next);
        } else {
          setPluginState((current) => ({
            ...current,
            builtins: { ...current.builtins, [id]: enabled },
          }));
        }
      } catch (caught) {
        reportError(caught);
      }
    },
    [api, reportError],
  );

  const handleInstallOfficialPlugin = useCallback(
    async (request: PluginInstallRequest): Promise<void> => {
      const next = await api.plugin?.install({
        id: request.id,
        sourceId: request.sourceId,
      });
      if (next) {
        setPluginState(next);
      }
      if (request.remember) {
        await api.plugin?.setSource({ sourceId: request.sourceId, remember: true });
        await handleSettingsUpdate({ pluginDownloadSource: request.sourceId });
      }
    },
    [api, handleSettingsUpdate],
  );

  const handleUninstallOfficialPlugin = useCallback(
    async (id: string): Promise<void> => {
      try {
        const next = await api.plugin?.uninstall({ id });
        if (next) setPluginState(next);
      } catch (caught) {
        reportError(caught);
      }
    },
    [api, reportError],
  );

  const handleSetInstalledEnabled = useCallback(
    async (id: string, enabled: boolean): Promise<void> => {
      try {
        const next = await api.plugin?.setInstalledEnabled({ id, enabled });
        if (next) setPluginState(next);
      } catch (caught) {
        reportError(caught);
      }
    },
    [api, reportError],
  );

  const handleSetDownloadSource = useCallback(
    async (sourceId: PluginSourceId): Promise<void> => {
      try {
        await api.plugin?.setSource({ sourceId, remember: true });
        await handleSettingsUpdate({ pluginDownloadSource: sourceId });
      } catch (caught) {
        reportError(caught);
      }
    },
    [api, handleSettingsUpdate, reportError],
  );

  const handleImportTheme = useCallback(async (): Promise<void> => {
    try {
      const result = await api.theme.importCss();
      if (!result.canceled) {
        await refreshCustomThemes();
      }
    } catch (caught) {
      reportError(caught);
    }
  }, [api, refreshCustomThemes, reportError]);

  const handleRemoveTheme = useCallback(
    async (id: string): Promise<void> => {
      try {
        await api.theme.remove({ id });
        await refreshCustomThemes();
      } catch (caught) {
        reportError(caught);
      }
    },
    [api, refreshCustomThemes, reportError],
  );

  const handleMenuAction = useCallback(
    (action: MenuAction): void => {
      if (action.kind === 'separator') {
        return;
      }
      if (action.kind === 'radio' && action.action !== undefined) {
        if (action.action === 'set-theme') {
          void handleSettingsUpdate({ theme: action.value as ThemeSetting });
        } else {
          void handleSettingsUpdate({ language: action.value as LanguageSetting });
        }
        return;
      }
      if (action.command !== undefined) {
        executeCommand(action.command);
      }
    },
    [executeCommand, handleSettingsUpdate],
  );

  const menuModel = useMemo(
    () =>
      settings === null
        ? []
        : buildAppMenuModel({
            settings: {
              theme: settings.theme,
              language: settings.language,
              pageMode: settings.pageMode,
            },
            customThemes,
          }),
    [settings, customThemes],
  );

  if (!ready) {
    return null;
  }

  if (!context) {
    return (
      <AppShell>
        <FatalErrorView
          error={error}
          onRetry={() => {
            void store.getState().initialize();
          }}
        />
      </AppShell>
    );
  }

  const hasDocuments = tabs.length > 0 || activeId !== null;
  const activeDoc = activeId === null ? null : (docs[activeId] ?? null);
  const isReadMode = activeDoc?.mode === 'read';
  const missingDialogDoc = missingDialogDocId === null ? null : (docs[missingDialogDocId] ?? null);
  const workspacePath = context.kind === 'workspace' ? context.workspacePath : null;
  const sidebar =
    workspacePath === null ? undefined : (
      <WorkspaceSidebar
        workspacePath={workspacePath}
        projects={projects}
        activeFilePath={activeDoc?.kind === 'file' ? activeDoc.filePath : null}
        onOpenFile={(filePath) => {
          void handleOpenTreeFile(filePath);
        }}
        onOpenFolder={() => {
          void handleOpenFolder();
        }}
        onRemoveProject={(project: ProjectWithExists) => {
          void removeFlow.removeProject(project);
        }}
        onSwitchProject={handleSwitchProject}
        outline={
          <OutlinePanel
            items={outline}
            activeAnchor={activeAnchor}
            onSelect={handleSelectOutline}
            showTitle={false}
          />
        }
      />
    );
  const tabBar =
    context.kind === 'workspace' && tabs.length > 0 ? (
      <TabBar
        tabs={tabs}
        activeId={activeId}
        onSelect={handleSelectTab}
        onRequestClose={(id) => {
          void handleRequestCloseTab(id);
        }}
        trailing={
          <ModeSwitch
            value={activeDoc?.mode ?? DEFAULT_EDITOR_MODE}
            onChange={(mode) => {
              if (activeId !== null) {
                handleSetMode(activeId, mode);
              }
            }}
          />
        }
      />
    ) : undefined;
  const documentHeader =
    context.kind === 'single-file' && activeDoc ? (
      <DocumentHeader
        title={activeDoc.title}
        mode={activeDoc.mode}
        outlineOpen={outlineOpen}
        onToggleOutline={() => {
          setOutlineOpen((current) => !current);
        }}
        onModeChange={(mode) => {
          if (activeId !== null) {
            handleSetMode(activeId, mode);
          }
        }}
      />
    ) : undefined;
  const topBar = context.kind === 'single-file' ? documentHeader : tabBar;
  const statusBar = activeDoc ? (
    <StatusBar
      encoding={activeDoc.encoding}
      eol={activeDoc.eol}
      dirty={activeDoc.dirty}
      conflict={activeDoc.conflict !== null}
      missing={activeDoc.missing}
    />
  ) : undefined;

  return (
    <>
      <AppShell
        chrome={
          <TitleBar
            t={t}
            menuModel={menuModel}
            windowTitle={activeDoc ? `${activeDoc.title} — ${t('app.name')}` : t('app.name')}
            onAction={handleMenuAction}
            onMinimize={() => {
              void api.window.minimize?.().catch(reportError);
            }}
            onToggleMaximize={() => {
              void api.window.toggleMaximize?.().catch(reportError);
            }}
            onClose={() => {
              executeCommand(COMMANDS.windowClose);
            }}
          />
        }
        sidebar={sidebar}
        topBar={topBar}
        overlay={
          context.kind === 'single-file' && outlineOpen ? (
            <OutlinePanel
              items={outline}
              activeAnchor={activeAnchor}
              onSelect={handleSelectOutline}
              collapsible
            />
          ) : undefined
        }
        statusBar={statusBar}
        windowKind={context.kind}
        onDropError={reportError}
        onOpenDroppedPath={handleOpenDroppedPath}
      >
        {hasDocuments ? (
          <FindReplaceBar
            open={documentSearch.open}
            replaceMode={documentSearch.replaceMode}
            query={documentSearch.query}
            replacement={documentSearch.replacement}
            options={documentSearch.options}
            matchCount={documentSearch.matches.length}
            activeIndex={documentSearch.activeIndex}
            error={documentSearch.error}
            onChangeQuery={documentSearch.setQuery}
            onChangeReplacement={documentSearch.setReplacement}
            onToggleOption={documentSearch.toggleOption}
            onNext={documentSearch.next}
            onPrevious={documentSearch.previous}
            onReplaceCurrent={documentSearch.replaceCurrent}
            onReplaceAll={documentSearch.replaceEvery}
            onClose={documentSearch.close}
          />
        ) : null}
        {error ? (
          <ActionErrorBanner
            error={error}
            onDismiss={() => {
              store.getState().setError(null);
            }}
          />
        ) : null}
        {activeDoc?.conflict ? (
          <ConflictBanner
            title={activeDoc.title}
            onLoadDisk={() => {
              void handleResolveConflict(activeDoc.id, 'load-disk');
            }}
            onKeepMine={() => {
              void handleResolveConflict(activeDoc.id, 'keep-mine');
            }}
          />
        ) : null}
        {hasDocuments ? (
          isReadMode && activeDoc ? (
            <ReaderView
              text={activeText}
              docFilePath={activeDoc.filePath}
              imageFallbackText={t('reader.imageUnavailable')}
              initialSourceLine={controller.getScrollAnchor(activeDoc.id)}
              activeAnchor={activeAnchor}
              onTopLineChange={(line) => {
                controller.setScrollAnchor(activeDoc.id, line);
              }}
              onActiveAnchorChange={setReaderAnchor}
              onLinkClick={(href) => {
                void handleDocumentLink(href);
              }}
              onToggleTaskLine={handleToggleTaskLine}
              search={searchHighlight}
              pluginsVersion={pluginVersion}
              plugins={{
                taskList: pluginState.builtins['task-list'] ?? true,
                footnote: pluginState.builtins.footnote ?? true,
                math: pluginState.builtins.math ?? true,
                inlineHtml: pluginState.builtins['inline-html'] ?? false,
                mermaid: pluginState.installed.mermaid?.enabled ?? false,
              }}
            />
          ) : (
            <SourceEditor
              controller={controller}
              activeId={activeId}
              mode={activeDoc?.mode === 'source' ? 'source' : 'edit'}
              onModeChange={(mode) => {
                if (activeId !== null) {
                  handleSetMode(activeId, mode);
                }
              }}
            />
          )
        ) : (
          <WelcomePage
            mode={context.kind}
            projects={projects}
            onOpenFolder={() => {
              void handleOpenFolder();
            }}
            onOpenFile={() => {
              void handleOpenFile();
            }}
            onOpenProject={(project) => {
              void handleSwitchProject(project);
            }}
            onRemoveProject={(project) => {
              void removeFlow.removeProject(project);
            }}
            onSettings={() => setSettingsOpen(true)}
          />
        )}
      </AppShell>
      <SearchPalette
        open={workspaceSearchOpen}
        workspacePath={context.kind === 'workspace' ? context.workspacePath : null}
        onClose={() => {
          setWorkspaceSearchOpen(false);
        }}
        onOpenResult={handleOpenWorkspaceSearchResult}
        search={searchWorkspace}
      />
      <ExportDialog
        open={exportOpen && activeDoc !== null}
        initialFormat={exportFormat}
        title={activeDoc?.title ?? ''}
        text={activeText}
        filePath={activeDoc?.filePath ?? null}
        customThemes={customThemes}
        plugins={exportPlugins}
        imageFallbackText={t('reader.imageUnavailable')}
        resolveAsset={resolveExportAsset}
        onExport={handleExportSave}
        onClose={() => {
          setExportOpen(false);
        }}
      />
      {settings ? (
        <SettingsDialog
          open={settingsOpen}
          settings={settings}
          onOpenChange={setSettingsOpen}
          onUpdate={handleSettingsUpdate}
          onExportTheme={handleExportTheme}
          customThemes={customThemes}
          onImportTheme={handleImportTheme}
          onRemoveTheme={handleRemoveTheme}
          pluginState={pluginState}
          downloadSource={(settings.pluginDownloadSource ?? 'gh-proxy.com') as PluginSourceId}
          onSetBuiltinPlugin={handleSetBuiltinPlugin}
          onSetDownloadSource={handleSetDownloadSource}
          onInstallOfficialPlugin={handleInstallOfficialPlugin}
          onUninstallOfficialPlugin={handleUninstallOfficialPlugin}
          onSetInstalledEnabled={handleSetInstalledEnabled}
        />
      ) : null}
      <AboutDialog
        open={aboutOpen}
        version={aboutVersion}
        onOpenChange={setAboutOpen}
        onOpenUrl={(url: ProjectUrl) => {
          void api.app.openExternal({ url }).catch(reportError);
        }}
      />
      <RecoveryDialog
        open={recoveryRestore.open}
        items={recoveryRestore.items}
        busyId={recoveryRestore.busyId}
        onRestore={(id) => {
          void recoveryRestore.onRestore(id);
        }}
        onDiscard={(id) => {
          void recoveryRestore.onDiscard(id);
        }}
        onClose={recoveryRestore.onClose}
      />
      {missingDialogDoc ? (
        <MissingDialog
          open
          title={missingDialogDoc.title}
          onRecreate={() => {
            void handleMissingRecreate(missingDialogDoc.id);
          }}
          onSaveAs={() => {
            void handleMissingSaveAs(missingDialogDoc.id);
          }}
          onCancel={() => {
            setMissingDialogDocId(null);
          }}
        />
      ) : null}
      <DialogHost
        onOpenChoice={(choice: OpenChoice) => {
          void openFlow.handleOpenChoice(choice);
        }}
      />
    </>
  );
}

/** 渲染进程根组件：持有 i18n Provider、错误边界与应用内容。 */
export function App() {
  return (
    <I18nextProvider i18n={rendererI18n}>
      <ErrorBoundary>
        <AppContent />
      </ErrorBoundary>
    </I18nextProvider>
  );
}
