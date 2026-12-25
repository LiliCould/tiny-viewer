import { AlertTriangle, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { ProjectWithExists } from '../../../shared/types';
import styles from './WelcomePage.module.css';

export interface ProjectListProps {
  projects: ProjectWithExists[];
  onOpenProject(project: ProjectWithExists): void;
  onRemoveProject(project: ProjectWithExists): void;
}

/** 欢迎页最近项目列表；点击项目行打开项目，不存在路径以文字 + 图标提示，移除按钮显眼且可访问。 */
export function ProjectList({ projects, onOpenProject, onRemoveProject }: ProjectListProps) {
  const { t } = useTranslation();

  if (projects.length === 0) {
    return <p className={styles.empty}>{t('projects.empty')}</p>;
  }

  return (
    <ul className={styles.list}>
      {projects.map((project) => (
        <li key={project.id} className={styles.item}>
          <button
            type="button"
            className={styles['project-open']}
            title={project.path}
            onClick={() => onOpenProject(project)}
          >
            <span className={styles['project-info']}>
              <span className={styles['project-name']}>{project.name}</span>
              <span className={styles['project-path']}>{project.path}</span>
              {project.exists ? null : (
                <span className={styles.missing}>
                  <AlertTriangle className={styles.icon} aria-hidden="true" />
                  {t('projects.missing')}
                </span>
              )}
            </span>
          </button>
          <button
            type="button"
            className={styles['remove-button']}
            onClick={() => onRemoveProject(project)}
          >
            <Trash2 className={styles.icon} aria-hidden="true" />
            {t('projects.remove')}
          </button>
        </li>
      ))}
    </ul>
  );
}
