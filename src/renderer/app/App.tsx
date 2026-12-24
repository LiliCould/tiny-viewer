import { useEffect, useMemo, useState } from 'react';
import { I18nextProvider, useTranslation } from 'react-i18next';
import { useStore } from 'zustand';
import { COMMANDS, type CommandId } from '../../shared/constants/commands';
import { decodeTinyViewerError } from '../../shared/errors';
import type { ProjectWithExists, Settings } from '../../shared/types';
import { EditorController } from '../editor/EditorController';
import { SourceEditor } from '../editor/SourceEditor';
import { ActionErrorBanner, FatalErrorView } from '../features/errors/AppError';
import { SettingsDialog } from '../features/settings/SettingsDialog';
import { TabBar } from '../features/tabs/TabBar';
import { WelcomePage } from '../features/welcome/WelcomePage';
import { WorkspaceSidebar } from '../features/workspace/WorkspaceSidebar';
import { useTinyViewerApi } from '../hooks/useTinyViewerApi';
import { rendererI18n, resolveLocale } from '../i18n';
import { createAppStore } from '../stores/appStore';
import { createDocumentStore, type DocumentMeta } from '../stores/documentStore';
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

  useEffect(() => {
    void store.getState().initialize();
    return () => store.getState().dispose();
  }, [store]);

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
    // 命令处理器骨架：Task 14 在此注册打开/关闭等具体命令，本任务先接入设置。
    const commandHandlers = new Map<CommandId, () => void>();
    commandHandlers.set(COMMANDS.appSettings, () => setSettingsOpen(true));
    return api.app.onMenuCommand(({ commandId }) => {
      commandHandlers.get(commandId)?.();
    });
  }, [api]);

  function reportError(caught: unknown): void {
    store.getState().setError(decodeTinyViewerError(caught).toPayload());
  }

  async function handleOpenFolder(): Promise<void> {
    store.getState().setError(null);
    try {
      const picked = await api.dialog.openFolder();
      if (picked.canceled) {
        return;
      }
      await api.app.openTarget({ target: { kind: 'folder', path: picked.path } });
    } catch (caught) {
      reportError(caught);
    }
  }

  async function handleOpenFile(): Promise<void> {
    store.getState().setError(null);
    try {
      const picked = await api.dialog.openFile();
      if (picked.canceled) {
        return;
      }
      await api.app.openTarget({ target: { kind: 'file', path: picked.path } });
    } catch (caught) {
      reportError(caught);
    }
  }

  async function handleRemoveProject(project: ProjectWithExists): Promise<void> {
    store.getState().setError(null);
    try {
      // Task 14 补齐待确认项目关闭流程；当前直接走主进程移除/通知逻辑。
      await api.workspace.removeProject({ projectId: project.id });
    } catch (caught) {
      reportError(caught);
    }
  }

  async function handleOpenTreeFile(filePath: string): Promise<void> {
    store.getState().setError(null);
    try {
      // Task 14 接入统一打开流程与文档重置；当前直接请求主进程打开目标文件。
      await api.app.openTarget({ target: { kind: 'file', path: filePath } });
    } catch (caught) {
      reportError(caught);
    }
  }

  async function handleSettingsUpdate(patch: Partial<Settings>): Promise<void> {
    const updated = await api.config.update(patch);
    store.getState().applySettings(updated);
  }

  function handleSelectTab(id: string): void {
    documentStore.getState().activate(id);
  }

  function handleRequestCloseTab(id: string): void {
    // Task 14 将在此接入未保存确认与统一关闭流程；当前先同步清理编辑器与文档元数据。
    controller.destroyDocument(id);
    documentStore.getState().removeDocument(id);
  }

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

  const isWelcome = context.workspacePath === null && context.filePath === null;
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
        onRemoveProject={(project) => {
          void handleRemoveProject(project);
        }}
      />
    );
  const tabBar =
    context.kind === 'workspace' && tabs.length > 0 ? (
      <TabBar
        tabs={tabs}
        activeId={activeId}
        onSelect={handleSelectTab}
        onRequestClose={handleRequestCloseTab}
      />
    ) : undefined;

  return (
    <>
      <AppShell
        sidebar={sidebar}
        topBar={tabBar}
        windowKind={context.kind}
        onDropError={reportError}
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
        ) : isWelcome ? (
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
              void handleRemoveProject(project);
            }}
            onSettings={() => setSettingsOpen(true)}
          />
        ) : null}
      </AppShell>
      {settings ? (
        <SettingsDialog
          open={settingsOpen}
          settings={settings}
          onOpenChange={setSettingsOpen}
          onUpdate={handleSettingsUpdate}
        />
      ) : null}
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
