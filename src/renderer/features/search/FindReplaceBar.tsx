import { ChevronDown, ChevronUp, X } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { SearchOptionKey } from './useDocumentSearch';
import styles from './FindReplaceBar.module.css';

export interface FindReplaceBarProps {
  open: boolean;
  replaceMode: boolean;
  query: string;
  replacement: string;
  options: {
    caseSensitive: boolean;
    wholeWord: boolean;
    regex: boolean;
  };
  matchCount: number;
  activeIndex: number;
  error?: 'INVALID_REGEX';
  onChangeQuery(value: string): void;
  onChangeReplacement(value: string): void;
  onToggleOption(option: SearchOptionKey): void;
  onNext(): void;
  onPrevious(): void;
  onReplaceCurrent(): void;
  onReplaceAll(): void;
  onClose(): void;
}

const OPTION_KEYS: readonly {
  key: SearchOptionKey;
  labelKey: string;
  shortKey: string;
}[] = [
  { key: 'caseSensitive', labelKey: 'search.caseSensitive', shortKey: 'search.caseSensitiveShort' },
  { key: 'wholeWord', labelKey: 'search.wholeWord', shortKey: 'search.wholeWordShort' },
  { key: 'regex', labelKey: 'search.regex', shortKey: 'search.regexShort' },
];

export function FindReplaceBar({
  open,
  replaceMode,
  query,
  replacement,
  options,
  matchCount,
  activeIndex,
  error,
  onChangeQuery,
  onChangeReplacement,
  onToggleOption,
  onNext,
  onPrevious,
  onReplaceCurrent,
  onReplaceAll,
  onClose,
}: FindReplaceBarProps) {
  const { t } = useTranslation();
  const queryRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    queryRef.current?.focus();
    queryRef.current?.select();
    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) {
        return;
      }
      event.preventDefault();
      onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, replaceMode, onClose]);

  if (!open) {
    return null;
  }

  const current = matchCount === 0 ? 0 : activeIndex + 1;
  const noMatches = matchCount === 0;

  return (
    <div className={styles.bar} role="search" aria-label={t('search.barLabel')}>
      <div className={styles.row}>
        <div className={styles.field}>
          <input
            ref={queryRef}
            type="text"
            className={styles.input}
            value={query}
            placeholder={t('search.findPlaceholder')}
            aria-label={t('search.findLabel')}
            onChange={(event) => onChangeQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== 'Enter') {
                return;
              }
              event.preventDefault();
              if (event.shiftKey) {
                onPrevious();
              } else {
                onNext();
              }
            }}
          />
          {error === undefined ? (
            <span className={styles.count} aria-live="polite">
              {t('search.matchCount', { current, total: matchCount })}
            </span>
          ) : null}
        </div>
        {OPTION_KEYS.map(({ key, labelKey, shortKey }) => {
          const active = options[key];
          return (
            <button
              key={key}
              type="button"
              className={`${styles.option} ${active ? styles['option-active'] : ''}`}
              title={t(labelKey)}
              aria-label={t(labelKey)}
              aria-pressed={active}
              onClick={() => onToggleOption(key)}
            >
              {t(shortKey)}
            </button>
          );
        })}
        <button
          type="button"
          className={styles.option}
          title={t('search.previous')}
          aria-label={t('search.previous')}
          disabled={noMatches}
          onClick={onPrevious}
        >
          <ChevronUp className={styles.icon} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles.option}
          title={t('search.next')}
          aria-label={t('search.next')}
          disabled={noMatches}
          onClick={onNext}
        >
          <ChevronDown className={styles.icon} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles.option}
          title={t('common.close')}
          aria-label={t('common.close')}
          onClick={onClose}
        >
          <X className={styles.icon} aria-hidden="true" />
        </button>
      </div>

      {replaceMode ? (
        <div className={styles.row}>
          <div className={styles.field}>
            <input
              type="text"
              className={styles.input}
              value={replacement}
              placeholder={t('search.replacePlaceholder')}
              aria-label={t('search.replaceLabel')}
              onChange={(event) => onChangeReplacement(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  onReplaceCurrent();
                }
              }}
            />
          </div>
          <button
            type="button"
            className={styles['replace-button']}
            disabled={noMatches}
            onClick={onReplaceCurrent}
          >
            {t('search.replaceCurrent')}
          </button>
          <button
            type="button"
            className={styles['replace-button']}
            disabled={noMatches}
            onClick={onReplaceAll}
          >
            {t('search.replaceAll')}
          </button>
        </div>
      ) : null}

      {error !== undefined ? (
        <p role="alert" className={styles.error}>
          {t('search.invalidRegex')}
        </p>
      ) : null}
    </div>
  );
}
