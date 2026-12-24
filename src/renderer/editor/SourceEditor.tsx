import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { EditorController } from './EditorController';
import styles from './SourceEditor.module.css';

export interface SourceEditorProps {
  controller: EditorController;
  activeId: string | null;
}

/**
 * 源码模式编辑器宿主：挂载时创建单个 EditorView 并注册到 controller，
 * activeId 变化时切换 EditorState；无活动文档时不渲染编辑器。
 */
export function SourceEditor({ controller, activeId }: SourceEditorProps) {
  const { t } = useTranslation();
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const hasActiveId = activeId !== null;
  const hasDocument = activeId !== null && controller.hasDocument(activeId);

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
    controller.attach(view);
    return () => {
      viewRef.current = null;
      controller.detach(view);
      view.destroy();
    };
  }, [controller, hasActiveId]);

  useEffect(() => {
    if (activeId === null || !hasDocument) {
      return;
    }
    controller.activate(activeId);
  }, [controller, activeId, hasDocument]);

  if (!hasActiveId) {
    return null;
  }

  return (
    <div
      ref={containerRef}
      className={styles.editor}
      role="region"
      aria-label={t('editor.label')}
    />
  );
}
