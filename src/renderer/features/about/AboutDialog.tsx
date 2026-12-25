import * as Dialog from '@radix-ui/react-dialog';
import { ArrowUpRight, BookOpen, Github, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { PROJECT_URLS, type ProjectUrl } from '../../../shared/constants/app';
import styles from './AboutDialog.module.css';

export interface AboutDialogProps {
  open: boolean;
  version: string | null;
  onOpenChange(open: boolean): void;
  onOpenUrl(url: ProjectUrl): void;
}

const LINKS: readonly { href: ProjectUrl; labelKey: string; Icon: typeof BookOpen }[] = [
  { href: PROJECT_URLS.readme, labelKey: 'about.readme', Icon: BookOpen },
  { href: PROJECT_URLS.repository, labelKey: 'about.repository', Icon: Github },
];

/** 关于对话框：版本信息与可点击的 README / GitHub 仓库链接。 */
export function AboutDialog({ open, version, onOpenChange, onOpenUrl }: AboutDialogProps) {
  const { t } = useTranslation();

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.dialog}>
          <div className={styles.header}>
            <div className={styles.heading}>
              <Dialog.Title className={styles.title}>{t('menu.appAbout')}</Dialog.Title>
              <Dialog.Description className={styles.description}>
                {t('welcome.subtitle')}
              </Dialog.Description>
            </div>
            <button
              type="button"
              className={styles['close-button']}
              aria-label={t('common.close')}
              onClick={() => onOpenChange(false)}
            >
              <X className={styles.icon} aria-hidden="true" />
            </button>
          </div>
          {version === null ? null : (
            <p className={styles.version}>{t('about.version', { version })}</p>
          )}
          <ul className={styles.links}>
            {LINKS.map(({ href, labelKey, Icon }) => (
              <li key={href}>
                <a
                  className={styles.link}
                  href={href}
                  onClick={(event) => {
                    event.preventDefault();
                    onOpenUrl(href);
                  }}
                >
                  <Icon className={styles['link-icon']} aria-hidden="true" />
                  <span className={styles['link-copy']}>
                    <span className={styles['link-label']}>{t(labelKey)}</span>
                    <span className={styles['link-url']}>{href}</span>
                  </span>
                  <ArrowUpRight className={styles['external-icon']} aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
