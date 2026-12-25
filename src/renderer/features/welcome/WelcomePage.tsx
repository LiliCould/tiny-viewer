import { FileText, FolderOpen, Settings } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { ProjectWithExists, WindowKind } from '../../../shared/types';
import { ProjectList } from './ProjectList';
import styles from './WelcomePage.module.css';

export interface WelcomePageProps {
  mode: WindowKind;
  projects: ProjectWithExists[];
  onOpenFolder(): void;
  onOpenFile(): void;
  onOpenProject(project: ProjectWithExists): void;
  onRemoveProject(project: ProjectWithExists): void;
  onSettings(): void;
}

/**
 * 欢迎页：多标签工作区窗口展示项目列表与打开文件夹入口；
 * 单文件/单页窗口只展示打开文件与说明，不出现项目列表。
 */
export function WelcomePage({
  mode,
  projects,
  onOpenFolder,
  onOpenFile,
  onOpenProject,
  onRemoveProject,
  onSettings,
}: WelcomePageProps) {
  const { t } = useTranslation();
  const headingId = useId();
  const isWorkspaceMode = mode === 'workspace';

  return (
    <div className={styles['welcome-page']}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h1 className={styles.title}>{t('welcome.title')}</h1>
          <p className={styles.subtitle}>{t('welcome.subtitle')}</p>
        </div>
        <button type="button" className={styles['settings-button']} onClick={onSettings}>
          <Settings className={styles.icon} aria-hidden="true" />
          {t('common.settings')}
        </button>
      </header>

      {isWorkspaceMode ? (
        <div className={styles.content}>
          <div className={styles.actions}>
            <button type="button" className={styles['primary-button']} onClick={onOpenFolder}>
              <FolderOpen className={styles.icon} aria-hidden="true" />
              {t('welcome.openFolder')}
            </button>
            <button type="button" className={styles['secondary-button']} onClick={onOpenFile}>
              <FileText className={styles.icon} aria-hidden="true" />
              {t('welcome.openFile')}
            </button>
          </div>
          <section className={styles.projects} aria-labelledby={headingId}>
            <h2 id={headingId} className={styles['section-title']}>
              {t('projects.title')}
            </h2>
            <ProjectList
              projects={projects}
              onOpenProject={onOpenProject}
              onRemoveProject={onRemoveProject}
            />
          </section>
        </div>
      ) : (
        <div className={styles.content}>
          <p className={styles.hint}>{t('welcome.singlePageHint')}</p>
          <div className={styles.actions}>
            <button type="button" className={styles['primary-button']} onClick={onOpenFile}>
              <FileText className={styles.icon} aria-hidden="true" />
              {t('welcome.openFile')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
