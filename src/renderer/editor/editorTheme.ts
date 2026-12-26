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
    outline: 'none',
  },
  '&.cm-focused': {
    outline: 'none',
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
    outline: 'none',
  },
  '.cm-content:focus, .cm-content:focus-visible': {
    outline: 'none',
  },
  '.cm-cursor, .cm-dropCursor': {
    borderLeftColor: 'var(--tv-color-text)',
  },
  '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection': {
    backgroundColor: 'var(--tv-color-accent-subtle)',
  },
  '.cm-gutters': {
    backgroundColor: 'var(--tv-color-bg)',
    color: 'var(--tv-color-text-muted)',
    borderRight: 'var(--tv-border-width) solid var(--tv-color-border)',
  },
  '.cm-lineNumbers .cm-gutterElement': {
    minWidth: 'var(--tv-size-control-height)',
    padding: 'var(--tv-spacing-0) var(--tv-spacing-2) var(--tv-spacing-0) var(--tv-spacing-1)',
    color: 'var(--tv-color-text-muted)',
  },
  '.cm-activeLine': {
    backgroundColor: 'var(--tv-color-bg-subtle)',
  },
  '.cm-activeLineGutter': {
    backgroundColor: 'var(--tv-color-bg-subtle)',
    color: 'var(--tv-color-text)',
  },
});

/** 源码模式共享扩展；后续阶段再接入 Markdown 语言与即时渲染装饰。 */
export const sourceEditorBaseExtensions: readonly Extension[] = [
  history(),
  drawSelection(),
  dropCursor(),
  EditorView.lineWrapping,
  highlightSpecialChars(),
  keymap.of(defaultKeymap),
  editorTheme,
];
