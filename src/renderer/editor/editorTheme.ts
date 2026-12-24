import { defaultKeymap, history } from '@codemirror/commands';
import type { Extension } from '@codemirror/state';
import {
  drawSelection,
  dropCursor,
  EditorView,
  highlightSpecialChars,
  keymap,
} from '@codemirror/view';

/** 源码模式基础主题：全部视觉值引用 --tv-* 设计令牌，不在这里写裸样式值。 */
export const editorTheme = EditorView.theme({
  '&': {
    height: 'var(--tv-size-full)',
    backgroundColor: 'var(--tv-color-bg)',
    color: 'var(--tv-color-text)',
  },
  '.cm-scroller': {
    overflow: 'auto',
    fontFamily: 'var(--tv-font-mono)',
    fontSize: 'var(--tv-font-size-md)',
    lineHeight: 'var(--tv-line-height-code)',
  },
  '.cm-content': {
    padding: 'var(--tv-spacing-10) var(--tv-spacing-0) var(--tv-spacing-12)',
    caretColor: 'var(--tv-color-text)',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--tv-color-text)',
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--tv-color-accent-subtle)',
  },
});

/** Plan 1 源码模式共享扩展；Plan 2 再接入 Markdown 语言与 live preview 装饰。 */
export const sourceEditorBaseExtensions: readonly Extension[] = [
  history(),
  drawSelection(),
  dropCursor(),
  EditorView.lineWrapping,
  highlightSpecialChars(),
  keymap.of(defaultKeymap),
  editorTheme,
];
