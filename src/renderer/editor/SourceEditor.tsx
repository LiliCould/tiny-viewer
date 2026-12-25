import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import clsx from 'clsx';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EditorMode } from '../../shared/constants/editor';
import type { EditorController, TableSession } from './EditorController';
import { TableEditorOverlay } from './table/TableEditorOverlay';
import styles from './SourceEditor.module.css';

export interface SourceEditorProps {
  controller: EditorController;
  activeId: string | null;
  mode?: Exclude<EditorMode, 'read'>;
  onModeChange?(mode: EditorMode): void;
}

/**
 * 源码/即时渲染编辑器宿主：挂载时创建单个 EditorView 并注册到 controller，
 * activeId 变化时切换 EditorState；无活动文档时不渲染编辑器。
 */
export function SourceEditor({
  controller,
  activeId,
  mode = 'edit',
  onModeChange,
}: SourceEditorProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const hasActiveId = activeId !== null;
  const hasDocument = activeId !== null && controller.hasDocument(activeId);
  const [tableSession, setTableSession] = useState<TableSession | null>(() =>
    controller.getTableSession(),
  );

  useEffect(() => {
    setTableSession(controller.getTableSession());
    return controller.subscribeTableSession((session) => {
      setTableSession(session);
    });
  }, [controller]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !hasActiveId) {
      return undefined;
    }
    const view = new EditorView({
      state: EditorState.create({ doc: '' }),
      parent: container,
    });
    viewRef.current = view;
    view.contentDOM.setAttribute('aria-label', t('editor.label'));
    view.contentDOM.setAttribute('aria-multiline', 'true');
    controller.attach(view);
    return () => {
      viewRef.current = null;
      controller.detach(view);
      view.destroy();
    };
  }, [controller, hasActiveId, t]);

  useEffect(() => {
    viewRef.current?.contentDOM.setAttribute('aria-label', t('editor.label'));
  }, [t]);

  useEffect(() => {
    if (activeId === null || !hasDocument) {
      return;
    }
    controller.activate(activeId);
  }, [controller, activeId, hasDocument]);

  useEffect(() => {
    if (activeId === null || !hasDocument) {
      return;
    }
    controller.restoreScrollAnchor(activeId);
  }, [controller, activeId, hasDocument, mode]);

  useEffect(() => {
    if (activeId === null || !hasDocument) {
      return;
    }
    controller.focus();
  }, [controller, activeId, hasDocument, mode]);

  if (!hasActiveId) {
    return null;
  }

  const showOverlay = mode === 'edit' && tableSession !== null && tableSession.docId === activeId;

  return (
    <div
      className={clsx(
        styles.editor,
        'tv-editor-root',
        mode === 'edit' ? 'tv-document tv-editor-live' : 'tv-editor-source',
      )}
      data-editor-mode={mode}
      role="region"
      aria-label={t('editor.label')}
    >
      <div ref={containerRef} className={styles.mount} />
      {showOverlay && tableSession ? (
        <TableEditorOverlay
          session={tableSession}
          onModelChange={(model) => {
            controller.updateTableSessionModel(model);
          }}
          onClose={() => {
            controller.closeTableEditor();
          }}
          onEditSource={() => {
            if (controller.formatActiveTableAndFocusSource()) {
              onModeChange?.('source');
            }
          }}
          registerFlush={(flush) => controller.registerTableFlush(tableSession.docId, flush)}
        />
      ) : null}
    </div>
  );
}
