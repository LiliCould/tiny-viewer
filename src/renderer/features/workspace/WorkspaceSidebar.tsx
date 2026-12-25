import * as Tabs from '@radix-ui/react-tabs';
import { AlertTriangle, ChevronDown, ChevronUp, FolderOpen, RotateCw, Trash2 } from 'lucide-react';
import { useEffect, useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  decodeTinyViewerError,
  ERROR_MESSAGE_KEYS,
  type ErrorPayload,
} from '../../../shared/errors';
import type { ProjectWithExists } from '../../../shared/types';
import { useTinyViewerApi } from '../../hooks/useTinyViewerApi';
import { FileTree } from './FileTree';
import { normalizePathForCompare } from './pathCompare';
import { useWorkspaceTree } from './useWorkspaceTree';
import styles from './WorkspaceSidebar.module.css';

export interface WorkspaceSidebarProps {
  workspacePath: string;
  projects: ProjectWithExists[];
  activeFilePath?: string | null;
  onOpenFile(filePath: string): void;
  onOpenFolder(): void;
  onRemoveProject(project: ProjectWithExists): void;
  /** 由应用层接入未保存守护与文档重置后再切换工作区。 */
  onSwitchProject?(project: ProjectWithExists): void | Promise<void>;
  /** 可折叠大纲区域，由应用层注入已接线数据的 OutlinePanel。 */
  outline?: ReactNode;
}

/** 工作区侧栏：顶部项目切换/列表与移除入口，下方虚拟化 Markdown 文件树。 */
export function WorkspaceSidebar({
  workspacePath,
  projects,
  activeFilePath = null,
  onOpenFile,
  onOpenFolder,
  onRemoveProject,
  onSwitchProject,
  outline,
}: WorkspaceSidebarProps) {
  const { t } = useTranslation();
  const api = useTinyViewerApi();
  const { tree, loading, error: treeError, refresh } = useWorkspaceTree(workspacePath, api);
  const [switchError, setSwitchError] = useState<ErrorPayload | null>(null);
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [sidebarTab, setSidebarTab] = useState<'files' | 'outline'>('files');
  const projectsListId = useId();

  useEffect(() => {
    setSwitchError(null);
    setProjectsOpen(false);
    setSidebarTab('files');
  }, [workspacePath]);

  const localizeError = (payload: ErrorPayload): string =>
    payload.params === undefined
      ? t(ERROR_MESSAGE_KEYS[payload.code])
      : t(ERROR_MESSAGE_KEYS[payload.code], payload.params);

  const currentProject = projects.find(
    (project) => normalizePathForCompare(project.path) === normalizePathForCompare(workspacePath),
  );
  const workspaceTitle = currentProject?.name ?? workspacePath;

  async function handleSwitchProject(project: ProjectWithExists): Promise<void> {
    if (normalizePathForCompare(project.path) === normalizePathForCompare(workspacePath)) {
      return;
    }
    setSwitchError(null);
    try {
      if (onSwitchProject) {
        await onSwitchProject(project);
        return;
      }
      await api.workspace.switch({ workspacePath: project.path });
    } catch (caught) {
      setSwitchError(decodeTinyViewerError(caught).toPayload());
    }
  }

  return (
    <aside className={styles.sidebar} aria-label={t('workspace.sidebarLabel')}>
      <header className={styles.header}>
        <button
          type="button"
          className={styles['project-switch']}
          aria-expanded={projectsOpen}
          aria-controls={projectsListId}
          title={workspacePath}
          onClick={() => {
            setProjectsOpen((previous) => !previous);
          }}
        >
          <span className={styles['workspace-title']}>{workspaceTitle}</span>
          {projectsOpen ? (
            <ChevronUp className={styles.icon} aria-hidden="true" />
          ) : (
            <ChevronDown className={styles.icon} aria-hidden="true" />
          )}
        </button>
        <button
          type="button"
          className={styles['open-folder-button']}
          aria-label={t('workspace.openFolder')}
          title={t('workspace.openFolder')}
          onClick={onOpenFolder}
        >
          <FolderOpen className={styles.icon} aria-hidden="true" />
        </button>
      </header>

      {projectsOpen ? (
        <section
          id={projectsListId}
          className={styles.projects}
          aria-label={t('workspace.projects')}
        >
          <ul className={styles['project-list']}>
            {projects.map((project) => {
              const isCurrent =
                normalizePathForCompare(project.path) === normalizePathForCompare(workspacePath);
              return (
                <li key={project.id} className={styles['project-item']}>
                  <button
                    type="button"
                    className={styles['project-button']}
                    aria-current={isCurrent ? 'true' : undefined}
                    title={project.path}
                    onClick={() => {
                      void handleSwitchProject(project);
                    }}
                  >
                    <span className={styles['project-name']}>{project.name}</span>
                    <span className={styles['project-path']}>{project.path}</span>
                    {project.exists ? null : (
                      <span className={styles.missing}>
                        <AlertTriangle className={styles['missing-icon']} aria-hidden="true" />
                        {t('projects.missing')}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    className={styles['remove-button']}
                    aria-label={t('workspace.removeProject', { name: project.name })}
                    onClick={() => {
                      onRemoveProject(project);
                    }}
                  >
                    <Trash2 className={styles.icon} aria-hidden="true" />
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {switchError ? (
        <p className={styles['error-inline']} role="alert">
          {localizeError(switchError)}
        </p>
      ) : null}

      <Tabs.Root
        value={sidebarTab}
        onValueChange={(value) => {
          setSidebarTab(value === 'outline' ? 'outline' : 'files');
        }}
        className={styles['sidebar-tabs']}
      >
        <Tabs.List className={styles['tab-list']} aria-label={t('workspace.tabsLabel')}>
          <Tabs.Trigger value="files" className={styles.tab}>
            {t('workspace.filesTab')}
          </Tabs.Trigger>
          <Tabs.Trigger value="outline" className={styles.tab}>
            {t('outline.title')}
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="files" className={styles['tab-panel']}>
          <section className={styles.tree} aria-busy={loading}>
            {loading && tree.length === 0 ? (
              <p className={styles.status} role="status">
                {t('workspace.loadingTree')}
              </p>
            ) : null}

            {treeError ? (
              <div className={styles.error} role="alert">
                <AlertTriangle className={styles.icon} aria-hidden="true" />
                <p className={styles['error-message']}>{localizeError(treeError)}</p>
                <button
                  type="button"
                  className={styles['retry-button']}
                  onClick={() => {
                    void refresh();
                  }}
                >
                  <RotateCw className={styles.icon} aria-hidden="true" />
                  {t('common.retry')}
                </button>
              </div>
            ) : null}

            {!loading && !treeError && tree.length === 0 ? (
              <p className={styles.status}>{t('workspace.emptyTree')}</p>
            ) : null}

            {tree.length > 0 ? (
              <FileTree
                key={workspacePath}
                nodes={tree}
                activeFilePath={activeFilePath}
                onOpenFile={onOpenFile}
              />
            ) : null}
          </section>
        </Tabs.Content>
        <Tabs.Content value="outline" className={styles['tab-panel']}>
          {outline ?? <p className={styles.status}>{t('outline.empty')}</p>}
        </Tabs.Content>
      </Tabs.Root>
    </aside>
  );
}
