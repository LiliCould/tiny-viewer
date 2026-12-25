import { List } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { EditorMode } from '../../../shared/constants/editor';
import { ModeSwitch } from '../../components/ModeSwitch';
import styles from './DocumentHeader.module.css';

export interface DocumentHeaderProps {
  title: string;
  mode: EditorMode;
  onModeChange?(mode: EditorMode): void;
  disabledModes?: readonly EditorMode[];
  outlineOpen?: boolean;
  onToggleOutline?(): void;
}

/** Compact top bar for single-file windows (no sidebar or tab bar). */
export function DocumentHeader({
  title,
  mode,
  onModeChange,
  disabledModes,
  outlineOpen = false,
  onToggleOutline,
}: DocumentHeaderProps) {
  const { t } = useTranslation();
  return (
    <header className={styles.header}>
      <span className={styles.title} title={title}>
        {title}
      </span>
      {onToggleOutline ? (
        <button
          type="button"
          className={styles['outline-button']}
          aria-label={t('outline.toggle')}
          aria-expanded={outlineOpen}
          title={t('outline.toggle')}
          onClick={onToggleOutline}
        >
          <List className={styles['outline-icon']} aria-hidden="true" />
        </button>
      ) : null}
      <ModeSwitch value={mode} onChange={onModeChange} disabledModes={disabledModes} />
    </header>
  );
}
