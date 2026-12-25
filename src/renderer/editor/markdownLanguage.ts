import { commonmarkLanguage, markdown } from '@codemirror/lang-markdown';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { languages } from '@codemirror/language-data';
import type { Extension } from '@codemirror/state';
import { lineNumbers } from '@codemirror/view';
import { tags } from '@lezer/highlight';
import { Table } from '@lezer/markdown';

/** Markdown 语法高亮映射到设计令牌类名；颜色定义在 document.css / tokens.css。 */
export const editorHighlightStyle = HighlightStyle.define([
  { tag: tags.keyword, class: 'tv-hl-keyword' },
  { tag: tags.string, class: 'tv-hl-string' },
  { tag: [tags.number, tags.bool], class: 'tv-hl-number' },
  { tag: [tags.comment, tags.meta], class: 'tv-hl-comment' },
  { tag: [tags.typeName, tags.className], class: 'tv-hl-type' },
  { tag: [tags.tagName, tags.attributeName], class: 'tv-hl-tag' },
  { tag: tags.heading, class: 'tv-hl-heading' },
  { tag: tags.strong, class: 'tv-hl-strong' },
  { tag: tags.emphasis, class: 'tv-hl-em' },
  { tag: [tags.link, tags.url], class: 'tv-hl-link' },
  { tag: tags.monospace, class: 'tv-hl-monospace' },
  { tag: tags.quote, class: 'tv-hl-quote' },
]);

/** CommonMark + 仅 GFM 表格；代码块语言按需从 language-data 加载。 */
export function markdownLanguageExtensions(): Extension[] {
  return [
    markdown({
      base: commonmarkLanguage,
      extensions: [Table],
      codeLanguages: languages,
    }),
  ];
}

export function sourceModeExtensions(): Extension[] {
  return [...markdownLanguageExtensions(), lineNumbers(), syntaxHighlighting(editorHighlightStyle)];
}

export function editModeExtensions(): Extension[] {
  return [...markdownLanguageExtensions(), syntaxHighlighting(editorHighlightStyle)];
}
