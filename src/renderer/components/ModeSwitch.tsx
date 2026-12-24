import clsx from 'clsx';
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
        return (
          <button
            key={mode}
            type="button"
            role="radio"
            aria-checked={value === mode}
            disabled={disabled}
            title={disabled ? t('editor.modeUnavailable') : undefined}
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
            {t(MODE_LABEL_KEYS[mode])}
          </button>
        );
      })}
    </div>
  );
}
