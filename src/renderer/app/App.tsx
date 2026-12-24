import { useCallback, useEffect, useMemo, useState } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { useStore } from 'zustand';
import { COMMANDS, type CommandId } from '../../shared/constants/commands';
import { decodeTinyViewerError } from '../../shared/errors';
import type { OpenChoice, ProjectWithExists, Settings } from '../../shared/types';
import { EditorController } from '../editor/EditorController';
import { SourceEditor } from '../editor/SourceEditor';
import { DialogHost } from '../features/dialogs/DialogHost';
import { useOpenFlow } from '../features/dialogs/useOpenFlow';
import { createUnsavedGuard, createWindowCloseHandler } from '../features/dialogs/useUnsavedGuard';
import {
  closeDocumentInWindow,
  resetWindowDocuments,
  saveDocumentInWindow,
  syncWindowDocuments,
  type DocumentActionDeps,
} from '../features/documents/documentActions';
import { ActionErrorBanner, FatalErrorView } from '../features/errors/AppError';
import { SettingsDialog } from '../features/settings/SettingsDialog';
import { TabBar } from '../features/tabs/TabBar';
import { WelcomePage } from '../features/welcome/WelcomePage';
import { useRemoveProject } from '../features/workspace/useRemoveProject';
import { WorkspaceSidebar } from '../features/workspace/WorkspaceSidebar';
import { useTinyViewerApi } from '../hooks/useTinyViewerApi';
import { rendererI18n, resolveLocale } from '../i18n';
import { createAppStore } from '../stores/appStore';
import { createDocumentStore, type DocumentMeta } from '../stores/documentStore';
import { useUiStore } from '../stores/uiStore';
import { AppShell } from './AppShell';
import { ErrorBoundary } from './ErrorBoundary';

function AppContent() {
  const api = useTinyViewerApi();
  const [store] = useState(() => createAppStore({ api }));
  const [documentStore] = useState(() => createDocumentStore());
  const [controller] = useState(
    () =>
      new EditorController({
        onDirty: (docId) => {
          documentStore.getState().updateDocument(docId, { dirty: true });
        },
      }),
  );
  const [settingsOpen, setSettingsOpen] = useState(false);
  const { i18n } = useTranslation();
  const ready = useStore(store, (state) => state.ready);
  const settings = useStore(store, (state) => state.settings);
  const projects = useStore(store, (state) => state.projects);
  const context = useStore(store, (state) => state.context);
  const error = useStore(store, (state) => state.error);
  const docs = useStore(documentStore, (state) => state.docs);
  const tabOrder = useStore(documentStore, (state) => state.tabOrder);
  const activeId = useStore(documentStore, (state) => state.activeId);
  const tabs = useMemo(
    () => tabOrder.map((id) => docs[id]).filter((doc): doc is DocumentMeta => doc !== undefined),
    [docs, tabOrder],
  );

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
        saveDocument: (docId) => saveDocumentInWindow(docId, actionDeps),
      }),
    [documentStore, actionDeps],
  );

  const openFlow = useOpenFlow({
    ...actionDeps,
    api,
    guard,
    getContext: () => store.getState().context,
    untitledTitle: () => i18n.t('window.untitledName'),
  });

  const handleCloseRequest = useMemo(
    () =>
      createWindowCloseHandler({
        guard,
        confirmCloseWindow: (request) => api.app.confirmCloseWindow(request),
        onError: reportError,
      }),
    [api, guard, reportError],
  );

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
  const { handleNewUntitled } = openFlow;
  const { confirmRemovalById } = removeFlow;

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

  const handleOpenDroppedFolder = useCallback(
    async (folderPath: string): Promise<void> => {
      store.getState().setError(null);
      await syncWindowDocuments(actionDeps);
      await api.app.openTarget({ target: { kind: 'folder', path: folderPath } });
    },
    [actionDeps, api, store],
  );

  const handleRequestCloseTab = useCallback(
    async (id: string): Promise<void> => {
      store.getState().setError(null);
      const result = await guard([id]);
      if (result !== 'proceed') {
        return;
      }
      closeDocumentInWindow(id, actionDeps);
      await syncWindowDocuments(actionDeps).catch(() => undefined);
    },
    [actionDeps, guard, store],
  );

  const handleSwitchProject = useCallback(
    async (project: ProjectWithExists): Promise<void> => {
      store.getState().setError(null);
      const result = await guard();
      if (result !== 'proceed') {
        return;
      }
      await api.workspace.switch({ workspacePath: project.path });
      resetWindowDocuments(controller, documentStore);
      await syncWindowDocuments(actionDeps).catch(() => undefined);
      try {
        const nextContext = await api.window.getContext();
        store.getState().setContext(nextContext);
      } catch (caught) {
        reportError(caught);
      }
    },
    [actionDeps, api, controller, documentStore, guard, reportError, store],
  );

  const handleSettingsUpdate = useCallback(
    async (patch: Partial<Settings>): Promise<void> => {
      const updated = await api.config.update(patch);
      store.getState().applySettings(updated);
    },
    [api, store],
  );

  const handleSelectTab = useCallback(
    (id: string): void => {
      documentStore.getState().activate(id);
    },
    [documentStore],
  );

  useEffect(() => {
    void store.getState().initialize();
    return () => store.getState().dispose();
  }, [store]);

  useEffect(() => {
    const sync = (): void => {
      void syncWindowDocuments(actionDeps).catch(() => undefined);
    };
    const unsubscribe = documentStore.subscribe(sync);
    sync();
    return () => {
      unsubscribe();
    };
  }, [actionDeps, documentStore]);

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
    commandHandlers.set(COMMANDS.windowClose, () => {
      void api.window.close().catch(reportError);
    });
    // 恢复草稿入口占位到 Task 16；其余未实现命令暂不处理。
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
    reportError,
    store,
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
  const workspacePath = context.kind === 'workspace' ? context.workspacePath : null;
  const sidebar =
    workspacePath === null ? undefined : (
      <WorkspaceSidebar
        workspacePath={workspacePath}
        projects={projects}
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
      />
    ) : undefined;

  return (
    <>
      <AppShell
        sidebar={sidebar}
        topBar={tabBar}
        windowKind={context.kind}
        onDropError={reportError}
        onOpenDroppedFolder={handleOpenDroppedFolder}
      >
        {error ? (
          <ActionErrorBanner
            error={error}
            onDismiss={() => {
              store.getState().setError(null);
            }}
          />
        ) : null}
        {hasDocuments ? (
          <SourceEditor controller={controller} activeId={activeId} />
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
            onRemoveProject={(project) => {
              void removeFlow.removeProject(project);
            }}
            onSettings={() => setSettingsOpen(true)}
          />
        )}
      </AppShell>
      {settings ? (
        <SettingsDialog
          open={settingsOpen}
          settings={settings}
          onOpenChange={setSettingsOpen}
          onUpdate={handleSettingsUpdate}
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
