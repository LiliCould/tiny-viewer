import * as Dialog from '@radix-ui/react-dialog';
import { FileText, Search as SearchIcon, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { WORKSPACE_SEARCH_DEBOUNCE_MS } from '../../../shared/constants/limits';
import {
  decodeTinyViewerError,
  ERROR_MESSAGE_KEYS,
  type ErrorPayload,
} from '../../../shared/errors';
import type { WorkspaceSearchRequest } from '../../../shared/schemas/ipc';
import type {
  WorkspaceSearchFileResult,
  WorkspaceSearchMatch,
  WorkspaceSearchResponse,
} from '../../../shared/schemas/workspaceSearch';
import type { SearchOptions } from './documentSearch';
import styles from './SearchPalette.module.css';

export interface WorkspaceSearchOpenResult {
  filePath: string;
  line: number;
  column: number;
  query: string;
  options: SearchOptions;
}

export interface SearchPaletteProps {
  open: boolean;
  workspacePath: string | null;
  onClose(): void;
  onOpenResult(result: WorkspaceSearchOpenResult): void;
  search(request: WorkspaceSearchRequest): Promise<WorkspaceSearchResponse>;
  debounceMs?: number;
}

interface MatchOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

const DEFAULT_OPTIONS: MatchOptions = {
  caseSensitive: false,
  wholeWord: false,
  regex: false,
};

const OPTION_KEYS: readonly { key: keyof MatchOptions; labelKey: string }[] = [
  { key: 'caseSensitive', labelKey: 'search.caseSensitive' },
  { key: 'wholeWord', labelKey: 'search.wholeWord' },
  { key: 'regex', labelKey: 'search.regex' },
];

function HighlightedPreview({ match }: { match: WorkspaceSearchMatch }) {
  const parts = useMemo(() => {
    const output: Array<{ text: string; highlighted: boolean }> = [];
    let cursor = 0;
    for (const range of match.ranges) {
      const start = Math.max(cursor, Math.min(range.start, match.preview.length));
      const end = Math.max(start, Math.min(range.start + range.length, match.preview.length));
      if (start > cursor) {
        output.push({ text: match.preview.slice(cursor, start), highlighted: false });
      }
      if (end > start) {
        output.push({ text: match.preview.slice(start, end), highlighted: true });
      }
      cursor = end;
    }
    if (cursor < match.preview.length) {
      output.push({ text: match.preview.slice(cursor), highlighted: false });
    }
    return output;
  }, [match]);

  return (
    <>
      {parts.map((part, index) =>
        part.highlighted ? (
          <mark key={index} className={styles.mark}>
            {part.text}
          </mark>
        ) : (
          <span key={index}>{part.text}</span>
        ),
      )}
    </>
  );
}

function fileMatches(file: WorkspaceSearchFileResult): WorkspaceSearchMatch[] {
  return file.matches;
}

export function SearchPalette({
  open,
  workspacePath,
  onClose,
  onOpenResult,
  search,
  debounceMs = WORKSPACE_SEARCH_DEBOUNCE_MS,
}: SearchPaletteProps) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  const requestGenerationRef = useRef(0);
  const [query, setQuery] = useState('');
  const [options, setOptions] = useState<MatchOptions>(DEFAULT_OPTIONS);
  const [results, setResults] = useState<WorkspaceSearchResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ErrorPayload | null>(null);

  useEffect(() => {
    if (!open) {
      requestGenerationRef.current += 1;
      setQuery('');
      setOptions(DEFAULT_OPTIONS);
      setResults(null);
      setLoading(false);
      setError(null);
      return;
    }
    inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open || workspacePath === null || query.length === 0) {
      setResults(null);
      setLoading(false);
      setError(null);
      return undefined;
    }
    const generation = (requestGenerationRef.current += 1);
    setLoading(true);
    setError(null);
    const timer = window.setTimeout(() => {
      void search({
        workspacePath,
        query,
        caseSensitive: options.caseSensitive,
        wholeWord: options.wholeWord,
        regex: options.regex,
      })
        .then((response) => {
          if (requestGenerationRef.current !== generation) {
            return;
          }
          setResults(response);
          setLoading(false);
        })
        .catch((caught: unknown) => {
          if (requestGenerationRef.current !== generation) {
            return;
          }
          setResults(null);
          setError(decodeTinyViewerError(caught).toPayload());
          setLoading(false);
        });
    }, debounceMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [open, workspacePath, query, options, search, debounceMs]);

  const errorMessage = error
    ? error.params === undefined
      ? t(ERROR_MESSAGE_KEYS[error.code])
      : t(ERROR_MESSAGE_KEYS[error.code], error.params)
    : null;

  function openMatch(file: WorkspaceSearchFileResult, match: WorkspaceSearchMatch): void {
    onOpenResult({
      filePath: file.filePath,
      line: match.line,
      column: match.column,
      query,
      options,
    });
  }

  function openFirstResult(): void {
    if (results === null) {
      return;
    }
    for (const file of results.files) {
      const first = fileMatches(file)[0];
      if (first) {
        openMatch(file, first);
        return;
      }
      if (file.nameMatched) {
        onOpenResult({
          filePath: file.filePath,
          line: 1,
          column: 1,
          query,
          options,
        });
        return;
      }
    }
  }

  const showNoWorkspace = workspacePath === null;
  const showEmptyPrompt = !showNoWorkspace && query.length === 0;
  const showNoResults =
    !showNoWorkspace &&
    query.length > 0 &&
    !loading &&
    results !== null &&
    results.totalMatches === 0;

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.palette}>
          <Dialog.Title className={styles['visually-hidden']}>
            {t('search.paletteLabel')}
          </Dialog.Title>
          <Dialog.Description className={styles['visually-hidden']}>
            {t('search.paletteDescription')}
          </Dialog.Description>
          <div className={styles['input-row']}>
            <SearchIcon className={styles['input-icon']} aria-hidden="true" />
            <input
              ref={inputRef}
              type="text"
              className={styles.input}
              value={query}
              placeholder={t('search.palettePlaceholder')}
              aria-label={t('search.paletteLabel')}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  openFirstResult();
                }
              }}
            />
            <button
              type="button"
              className={styles['close-button']}
              aria-label={t('common.close')}
              onClick={onClose}
            >
              <X className={styles['close-icon']} aria-hidden="true" />
            </button>
          </div>

          <div className={styles.options} role="group" aria-label={t('search.paletteOptionsLabel')}>
            <span className={styles['options-label']}>{t('search.paletteOptionsLabel')}</span>
            {OPTION_KEYS.map(({ key, labelKey }) => (
              <button
                key={key}
                type="button"
                className={`${styles.chip} ${options[key] ? styles['chip-active'] : ''}`}
                aria-pressed={options[key]}
                onClick={() => setOptions((current) => ({ ...current, [key]: !current[key] }))}
              >
                {t(labelKey)}
              </button>
            ))}
            <span className={`${styles.chip} ${styles['chip-active']}`}>
              {t('search.onlyMarkdown')}
            </span>
          </div>

          <div className={styles.results}>
            {showNoWorkspace ? (
              <p className={styles.empty}>{t('search.noWorkspace')}</p>
            ) : showEmptyPrompt ? (
              <p className={styles.empty}>{t('search.emptyPrompt')}</p>
            ) : errorMessage !== null ? (
              <p role="alert" className={styles.error}>
                {errorMessage}
              </p>
            ) : loading ? (
              <p className={styles.empty}>{t('search.searching')}</p>
            ) : showNoResults ? (
              <p className={styles.empty}>{t('search.noResults')}</p>
            ) : results !== null ? (
              results.files.map((file) => (
                <section key={file.filePath} className={styles.group}>
                  {file.nameMatched ? (
                    <button
                      type="button"
                      className={`${styles['file-row']} ${styles['file-row-button']}`}
                      onClick={() => {
                        onOpenResult({
                          filePath: file.filePath,
                          line: 1,
                          column: 1,
                          query,
                          options,
                        });
                      }}
                    >
                      <FileText className={styles['file-icon']} aria-hidden="true" />
                      <span className={styles['file-path']}>{file.relativePath}</span>
                      <span className={styles.badge}>{t('search.fileMatch')}</span>
                    </button>
                  ) : (
                    <div className={styles['file-row']}>
                      <FileText className={styles['file-icon']} aria-hidden="true" />
                      <span className={styles['file-path']}>{file.relativePath}</span>
                    </div>
                  )}
                  {file.matches.map((match, index) => (
                    <button
                      key={`${String(match.line)}-${String(index)}`}
                      type="button"
                      className={styles['line-row']}
                      aria-label={`${file.relativePath} ${t('search.lineLabel', { line: match.line })}`}
                      onClick={() => openMatch(file, match)}
                    >
                      <span className={styles['line-number']}>{match.line}</span>
                      <span className={styles.preview}>
                        <HighlightedPreview match={match} />
                      </span>
                    </button>
                  ))}
                </section>
              ))
            ) : null}
          </div>

          <div className={styles.footer}>
            <span>
              {results !== null
                ? results.truncated
                  ? t('search.truncated', { count: results.totalMatches })
                  : t('search.resultCount', { count: results.totalMatches })
                : workspacePath !== null
                  ? t('search.workspaceFooter', { path: workspacePath })
                  : t('search.workspaceLabel')}
            </span>
            <span>{t('search.openHint')}</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
