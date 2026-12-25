import clsx from 'clsx';
import { BookOpen, FileCode2, PenLine } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import styles from './ModeSwitch.module.css';

export type EditorMode = 'read' | 'live' | 'source';

export interface ModeSwitchProps {
  value: EditorMode;
  onChange?(mode: EditorMode): void;
  disabledModes?: readonly EditorMode[];
  className?: string;
}

const MODE_ORDER: readonly EditorMode[] = ['source', 'live', 'read'];

const MODE_LABEL_KEYS = {
  source: 'editor.modeSource',
  live: 'editor.modeLive',
  read: 'editor.modeRead',
} as const;

const MODE_ICONS = {
  source: FileCode2,
  live: PenLine,
  read: BookOpen,
} as const;

/** Three-state editor mode switch; disabled modes stay visible for layout stability. */
export function ModeSwitch({ value, onChange, disabledModes = [], className }: ModeSwitchProps) {
  const { t } = useTranslation();

  return (
    <div
      className={clsx(styles.control, className)}
      role="radiogroup"
      aria-label={t('editor.modeLegend')}
    >
      {MODE_ORDER.map((mode) => {
        const disabled = disabledModes.includes(mode);
        const Icon = MODE_ICONS[mode];
        const label = t(MODE_LABEL_KEYS[mode]);
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-label={label}
            aria-checked={value === mode}
            disabled={disabled}
            title={disabled ? t('editor.modeUnavailable') : label}
            className={clsx(
              styles.option,
              value === mode && styles['option-active'],
              disabled && styles['option-disabled'],
            )}
            onClick={() => {
              if (!disabled) {
                onChange?.(mode);
              }
            }}
          >
            <Icon className={styles.icon} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}
