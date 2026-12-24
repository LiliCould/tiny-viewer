import { useTranslation } from 'react-i18next';
import type { Eol, TextEncoding } from '../../shared/types';
import styles from './StatusBar.module.css';

export interface StatusBarProps {
  encoding: TextEncoding;
  eol: Eol;
  dirty: boolean;
  conflict: boolean;
  missing: boolean;
}

const ENCODING_LABELS: Record<TextEncoding, string> = {
  utf8: 'UTF-8',
  'utf8-bom': 'UTF-8 BOM',
  utf16le: 'UTF-16 LE',
  utf16be: 'UTF-16 BE',
};

const EOL_LABELS: Record<Eol, string> = {
  lf: 'LF',
  crlf: 'CRLF',
  cr: 'CR',
};

/** Bottom status bar: encoding/EOL, save/conflict/missing state, and format label. */
export function StatusBar({ encoding, eol, dirty, conflict, missing }: StatusBarProps) {
  const { t } = useTranslation();
  const stateLabel = conflict
    ? t('status.conflict')
    : missing
      ? t('status.missing')
      : dirty
        ? t('status.unsaved')
        : t('status.saved');
  const metaLabel = `${ENCODING_LABELS[encoding]} · ${EOL_LABELS[eol]}`;

  return (
    <div className={styles.statusbar}>
      <span>{metaLabel}</span>
      <span>{stateLabel}</span>
      <span className={styles.right}>{t('status.markdown')}</span>
    </div>
  );
}
