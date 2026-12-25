import { FileCode2, Minus, Plus } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CompositionEvent,
  type FocusEvent,
  type KeyboardEvent,
} from 'react';
import { useTranslation } from 'react-i18next';
import type { TableSession } from '../EditorController';
import {
  insertColumn,
  insertRow,
  removeColumn,
  removeRow,
  setCell,
  setColumnAlign,
  type TableAlign,
  type TableModel,
} from './tableModel';
import styles from './TableEditorOverlay.module.css';

export interface TableEditorOverlayProps {
  session: TableSession;
  onModelChange(model: TableModel): void;
  onClose(): void;
  onEditSource(): void;
  registerFlush?(flush: () => void): () => void;
}

const ALIGN_OPTIONS: readonly { value: TableAlign; labelKey: string }[] = [
  { value: 'default', labelKey: 'table.alignDefault' },
  { value: 'left', labelKey: 'table.alignLeft' },
  { value: 'center', labelKey: 'table.alignCenter' },
  { value: 'right', labelKey: 'table.alignRight' },
];

export function TableEditorOverlay({
  session,
  onModelChange,
  onClose,
  onEditSource,
  registerFlush,
}: TableEditorOverlayProps) {
  const { t } = useTranslation();
  const [model, setModel] = useState(session.model);
  const [focusedColumn, setFocusedColumn] = useState(0);
  const modelRef = useRef(session.model);
  const overlayRef = useRef<HTMLDivElement>(null);
  const composingRef = useRef(false);
  const pendingModelRef = useRef<TableModel | null>(null);
  const onModelChangeRef = useRef(onModelChange);
  onModelChangeRef.current = onModelChange;

  modelRef.current = model;

  useEffect(() => {
    modelRef.current = session.model;
    setModel(session.model);
  }, [session.model]);

  const flush = useCallback((): void => {
    const pending = pendingModelRef.current;
    if (pending !== null) {
      pendingModelRef.current = null;
      onModelChangeRef.current(pending);
    }
  }, []);

  useEffect(() => {
    if (!registerFlush) {
      return undefined;
    }
    return registerFlush(flush);
  }, [flush, registerFlush]);

  useLayoutEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) {
      return undefined;
    }
    const host = overlay.parentElement;

    const updatePosition = (): void => {
      const currentOverlay = overlayRef.current;
      if (!currentOverlay) {
        return;
      }
      const widget = host?.querySelector('.tv-table-widget.tv-table-active');
      let top = 0;
      let left = 0;
      let width = 0;
      if (host && widget) {
        const hostRect = host.getBoundingClientRect();
        const widgetRect = widget.getBoundingClientRect();
        top = widgetRect.top - hostRect.top;
        left = widgetRect.left - hostRect.left;
        width = widgetRect.width;
      }
      currentOverlay.style.setProperty('--tv-table-overlay-top', `${String(top)}px`);
      currentOverlay.style.setProperty('--tv-table-overlay-left', `${String(left)}px`);
      currentOverlay.style.setProperty('--tv-table-overlay-width', `${String(width)}px`);
    };

    updatePosition();
    const scroller = host?.querySelector('.cm-scroller');
    scroller?.addEventListener('scroll', updatePosition, { passive: true });
    window.addEventListener('resize', updatePosition);
    const frame =
      typeof window.requestAnimationFrame === 'function'
        ? window.requestAnimationFrame(updatePosition)
        : null;
    return () => {
      scroller?.removeEventListener('scroll', updatePosition);
      window.removeEventListener('resize', updatePosition);
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [model, session.docId, session.range.from, session.range.to]);

  const applyModel = useCallback(
    (next: TableModel): void => {
      modelRef.current = next;
      setModel(next);
      if (composingRef.current) {
        pendingModelRef.current = next;
        return;
      }
      onModelChange(next);
    },
    [onModelChange],
  );

  const updateCell = (rowIndex: number, columnIndex: number, value: string): void => {
    applyModel(setCell(modelRef.current, rowIndex, columnIndex, value));
  };

  const handleCompositionStart = (): void => {
    composingRef.current = true;
  };

  const handleCompositionEnd = (_event: CompositionEvent<HTMLInputElement>): void => {
    composingRef.current = false;
    const pending = pendingModelRef.current;
    if (pending !== null) {
      pendingModelRef.current = null;
      onModelChange(pending);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.key === 'Escape') {
      event.stopPropagation();
      flush();
      onClose();
    }
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>): void => {
    const next = event.relatedTarget;
    if (next instanceof Node && overlayRef.current?.contains(next)) {
      return;
    }
    flush();
    onClose();
  };

  return (
    <div
      ref={overlayRef}
      className={styles.overlay}
      role="group"
      aria-label={t('table.toolbarLabel')}
      onKeyDown={handleKeyDown}
      onBlur={handleBlur}
    >
      <div className={styles.toolbar} role="toolbar" aria-label={t('table.toolbarLabel')}>
        <button
          type="button"
          className={styles['toolbar-button']}
          aria-label={t('table.addRow')}
          title={t('table.addRow')}
          onClick={() => {
            applyModel(insertRow(modelRef.current, modelRef.current.rows.length));
          }}
        >
          <Plus className={styles.icon} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles['toolbar-button']}
          aria-label={t('table.removeRow')}
          title={t('table.removeRow')}
          disabled={model.rows.length <= 1}
          onClick={() => {
            applyModel(removeRow(modelRef.current, modelRef.current.rows.length - 1));
          }}
        >
          <Minus className={styles.icon} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles['toolbar-button']}
          aria-label={t('table.addColumn')}
          title={t('table.addColumn')}
          onClick={() => {
            applyModel(insertColumn(modelRef.current, modelRef.current.header.length));
          }}
        >
          <Plus className={styles.icon} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles['toolbar-button']}
          aria-label={t('table.removeColumn')}
          title={t('table.removeColumn')}
          disabled={model.header.length <= 1}
          onClick={() => {
            applyModel(removeColumn(modelRef.current, modelRef.current.header.length - 1));
          }}
        >
          <Minus className={styles.icon} aria-hidden="true" />
        </button>
        <select
          className={styles['align-select']}
          aria-label={t('table.align')}
          value={model.align[focusedColumn] ?? 'default'}
          onChange={(event: ChangeEvent<HTMLSelectElement>) => {
            applyModel(
              setColumnAlign(modelRef.current, focusedColumn, event.target.value as TableAlign),
            );
          }}
        >
          {ALIGN_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>
              {t(option.labelKey)}
            </option>
          ))}
        </select>
        <button
          type="button"
          className={styles['toolbar-button']}
          aria-label={t('table.editSource')}
          title={t('table.editSource')}
          onClick={() => {
            flush();
            onEditSource();
          }}
        >
          <FileCode2 className={styles.icon} aria-hidden="true" />
        </button>
      </div>
      <div className={styles['table-wrap']}>
        <table className={styles.table}>
          <thead>
            <tr>
              {model.header.map((cell, column) => (
                <th key={column} scope="col">
                  <input
                    className={styles['cell-input']}
                    value={cell}
                    aria-label={t('table.cellLabel', { row: 1, column: column + 1 })}
                    onFocus={() => {
                      setFocusedColumn(column);
                    }}
                    onChange={(event) => {
                      updateCell(0, column, event.target.value);
                    }}
                    onCompositionStart={handleCompositionStart}
                    onCompositionEnd={handleCompositionEnd}
                  />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {model.rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, column) => (
                  <td key={column}>
                    <input
                      className={styles['cell-input']}
                      value={cell}
                      aria-label={t('table.cellLabel', {
                        row: rowIndex + 2,
                        column: column + 1,
                      })}
                      onFocus={() => {
                        setFocusedColumn(column);
                      }}
                      onChange={(event) => {
                        updateCell(rowIndex + 1, column, event.target.value);
                      }}
                      onCompositionStart={handleCompositionStart}
                      onCompositionEnd={handleCompositionEnd}
                    />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
