import * as Dialog from '@radix-ui/react-dialog';
import { Download, X } from 'lucide-react';
import { useEffect, useId, useMemo, useState, type CSSProperties } from 'react';
import { useTranslation } from 'react-i18next';
import {
  decodeTinyViewerError,
  ERROR_MESSAGE_KEYS,
  type ErrorPayload,
} from '../../../shared/errors';
import type { ThemeDefinition } from '../../../shared/types';
import type { MarkdownPluginOptions } from '../../markdown/markdownIt';
import { buildExportDocumentParts, type ExportDocumentParts } from './exportHtml';
import { listExportThemes, resolveExportThemeTokens } from './exportTheme';
import styles from './ExportDialog.module.css';

export type ExportFormat = 'html' | 'pdf';

const FORMAT_HTML: ExportFormat = 'html';
const FORMAT_PDF: ExportFormat = 'pdf';
const EXPORT_FORMATS: readonly ExportFormat[] = [FORMAT_HTML, FORMAT_PDF];

export interface ExportSaveRequest {
  format: ExportFormat;
  html: string;
  suggestedName: string;
}

export interface ExportDialogProps {
  open: boolean;
  initialFormat?: ExportFormat;
  title: string;
  text: string;
  filePath: string | null;
  customThemes?: readonly ThemeDefinition[];
  plugins?: MarkdownPluginOptions;
  imageFallbackText?: string;
  resolveAsset?: (url: string) => Promise<string | null>;
  resolveThemeTokens?: (
    themeId: string,
    customThemes: readonly ThemeDefinition[],
  ) => Record<string, string>;
  onExport(request: ExportSaveRequest): Promise<boolean>;
  onClose(): void;
}

function safeFileName(title: string, fallback: string): string {
  const cleaned = title
    .trim()
    .replace(/[<>:"/\\|?*\u0000-\u001f]/gu, '_')
    .replace(/[. ]+$/gu, '');
  return cleaned.length > 0 ? cleaned : fallback;
}

export function ExportDialog({
  open,
  initialFormat = 'html',
  title,
  text,
  filePath,
  customThemes = [],
  plugins,
  imageFallbackText,
  resolveAsset,
  resolveThemeTokens = resolveExportThemeTokens,
  onExport,
  onClose,
}: ExportDialogProps) {
  const { t } = useTranslation();
  const themeGroupName = useId();
  const [format, setFormat] = useState<ExportFormat>(initialFormat);
  const [themeId, setThemeId] = useState('light');
  const [parts, setParts] = useState<ExportDocumentParts | null>(null);
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [building, setBuilding] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<ErrorPayload | null>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    setFormat(initialFormat);
    const currentTheme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
    setThemeId(currentTheme);
    setError(null);
    setExporting(false);
  }, [open, initialFormat]);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    let cancelled = false;
    setBuilding(true);
    setError(null);
    const builtTokens = resolveThemeTokens(themeId, customThemes);
    void buildExportDocumentParts({
      text,
      filePath,
      title,
      tokens: builtTokens,
      ...(plugins === undefined ? {} : { plugins }),
      ...(imageFallbackText === undefined ? {} : { imageFallbackText }),
      ...(resolveAsset === undefined ? {} : { resolveAsset }),
      docInfoLabel: (count) => t('reader.docInfo', { count }),
      docInfoErrorLabel: t('reader.docInfoError'),
    })
      .then((nextParts) => {
        if (cancelled) {
          return;
        }
        setTokens(builtTokens);
        setParts(nextParts);
        setBuilding(false);
      })
      .catch((caught: unknown) => {
        if (cancelled) {
          return;
        }
        setParts(null);
        setError(decodeTinyViewerError(caught).toPayload());
        setBuilding(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    open,
    text,
    filePath,
    title,
    themeId,
    customThemes,
    plugins,
    imageFallbackText,
    resolveAsset,
    resolveThemeTokens,
    t,
  ]);

  const themes = useMemo(() => listExportThemes(customThemes), [customThemes]);
  const selectedThemeName = themeId;
  const sheetStyle = useMemo(
    () =>
      ({
        ...tokens,
        '--tv-doc-max-width': 'var(--tv-size-full)',
      }) as CSSProperties,
    [tokens],
  );

  const errorMessage = error
    ? error.params === undefined
      ? t(ERROR_MESSAGE_KEYS[error.code])
      : t(ERROR_MESSAGE_KEYS[error.code], error.params)
    : null;

  async function handleExport(): Promise<void> {
    if (parts === null || building || exporting) {
      return;
    }
    setExporting(true);
    setError(null);
    try {
      const saved = await onExport({
        format,
        html: parts.html,
        suggestedName: `${safeFileName(title, t('app.name'))}.${format}`,
      });
      if (saved) {
        onClose();
      }
    } catch (caught) {
      setError(decodeTinyViewerError(caught).toPayload());
    } finally {
      setExporting(false);
    }
  }

  const exportLabel = exporting
    ? t('export.exporting')
    : format === 'pdf'
      ? t('export.exportPdf')
      : t('export.exportHtml');

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen && !exporting) {
          onClose();
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className={styles.overlay} />
        <Dialog.Content className={styles.dialog}>
          <div className={styles.header}>
            <div className={styles.heading}>
              <Dialog.Title className={styles.title}>{t('export.dialogTitle')}</Dialog.Title>
              <Dialog.Description className={styles.description}>
                {t('export.dialogDescription')}
              </Dialog.Description>
            </div>
            <button
              type="button"
              className={styles['close-button']}
              aria-label={t('common.close')}
              disabled={exporting}
              onClick={onClose}
            >
              <X className={styles.icon} aria-hidden="true" />
            </button>
          </div>

          <div className={styles.layout}>
            <aside className={styles.options}>
              <div className={styles.field}>
                <span className={styles['field-label']}>{t('export.formatLabel')}</span>
                <div
                  className={styles['format-group']}
                  role="group"
                  aria-label={t('export.formatLabel')}
                >
                  {EXPORT_FORMATS.map((value) => (
                    <button
                      key={value}
                      type="button"
                      className={`${styles['format-button']} ${
                        format === value ? styles['format-active'] : ''
                      }`}
                      aria-pressed={format === value}
                      onClick={() => setFormat(value)}
                    >
                      {value === FORMAT_PDF ? t('export.formatPdf') : t('export.formatHtml')}
                    </button>
                  ))}
                </div>
              </div>

              <fieldset className={styles.field}>
                <legend className={styles['field-label']}>{t('export.themeLabel')}</legend>
                <div className={styles['theme-list']}>
                  {themes.map((theme) => {
                    const label =
                      theme.labelKey !== undefined ? t(theme.labelKey) : (theme.name ?? theme.id);
                    return (
                      <label key={theme.id} className={styles['theme-option']}>
                        <input
                          type="radio"
                          className={styles['radio-input']}
                          name={themeGroupName}
                          value={theme.id}
                          checked={themeId === theme.id}
                          onChange={() => setThemeId(theme.id)}
                        />
                        <span>{label}</span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className={styles.info}>
                {format === FORMAT_PDF ? t('export.pdfHint') : t('export.htmlHint')}
              </div>

              {errorMessage !== null ? (
                <p role="alert" className={styles.error}>
                  {errorMessage}
                </p>
              ) : null}

              <button
                type="button"
                className={styles['primary-button']}
                disabled={building || exporting || parts === null}
                onClick={() => {
                  void handleExport();
                }}
              >
                <Download className={styles.icon} aria-hidden="true" />
                {exportLabel}
              </button>
            </aside>

            <section className={styles['preview-wrap']}>
              <div className={styles['preview-head']}>
                <span>
                  {t('export.previewFormat', {
                    format:
                      format === FORMAT_PDF ? t('export.previewPdf') : t('export.previewHtml'),
                  })}
                </span>
                <span>{t('export.themeName', { name: selectedThemeName })}</span>
              </div>
              <div className={styles['preview-scroll']}>
                <div
                  className={`${styles.sheet} ${format === FORMAT_PDF ? styles['sheet-pdf'] : ''}`}
                  data-preview-format={format}
                  data-preview-theme={themeId}
                  data-a4-page={format === FORMAT_PDF ? 'true' : undefined}
                  aria-label={t('export.previewAria')}
                  style={sheetStyle}
                >
                  {building && parts === null ? (
                    <p className={styles['preview-placeholder']}>{t('export.exporting')}</p>
                  ) : (
                    <div
                      className="tv-document preview-document"
                      dangerouslySetInnerHTML={{ __html: parts?.bodyHtml ?? '' }}
                    />
                  )}
                </div>
              </div>
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
