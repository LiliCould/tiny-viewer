import hljs from 'highlight.js';
import MarkdownIt, { type MarkdownIt as MarkdownItInstance } from 'markdown-it';
import {
  MARKDOWN_IT_OPTIONS,
  SOURCE_LINE_ATTRIBUTE,
  SOURCE_LINE_BLOCK_TOKENS,
} from '../../shared/constants/markdown';

export interface MarkdownRenderOptions {
  docFilePath?: string | null;
  imageFallbackText?: string;
}

const SOURCE_LINE_TOKEN_TYPES: ReadonlySet<string> = new Set(SOURCE_LINE_BLOCK_TOKENS);

function highlightCode(
  escapeHtml: (value: string) => string,
  code: string,
  language: string,
): string {
  const languageName = language.trim().toLowerCase();
  if (languageName.length > 0 && hljs.getLanguage(languageName)) {
    return hljs.highlight(code, { language: languageName, ignoreIllegals: true }).value;
  }
  return escapeHtml(code);
}

export function createMarkdownIt(): MarkdownItInstance {
  const md = new MarkdownIt({ ...MARKDOWN_IT_OPTIONS });
  md.options.highlight = (code, language) => highlightCode(md.utils.escapeHtml, code, language);

  // markdown-it 默认 preset 启用删除线；迭代一仅允许 CommonMark + GFM 表格。
  md.disable('strikethrough');

  md.renderer.rules.fence = (tokens, idx) => {
    const token = tokens[idx];
    if (!token) {
      return '';
    }
    const info = token.info ? md.utils.unescapeAll(token.info).trim() : '';
    const language = info.length > 0 ? (info.split(/\s+/u)[0] ?? '') : '';
    const escapedLanguage = md.utils.escapeHtml(language);
    const highlighted = highlightCode(md.utils.escapeHtml, token.content, language);
    const sourceLine =
      token.map === null ? '' : ` ${SOURCE_LINE_ATTRIBUTE}="${String(token.map[0])}"`;
    const languageClass = language.length > 0 ? ` language-${escapedLanguage}` : '';
    return `<pre class="tv-document-code"${sourceLine}><code class="hljs${languageClass}">${highlighted}</code></pre>\n`;
  };

  md.renderer.rules.code_block = (tokens, idx) => {
    const token = tokens[idx];
    if (!token) {
      return '';
    }
    const sourceLine =
      token.map === null ? '' : ` ${SOURCE_LINE_ATTRIBUTE}="${String(token.map[0])}"`;
    return `<pre class="tv-document-code"${sourceLine}><code class="hljs">${md.utils.escapeHtml(token.content)}</code></pre>\n`;
  };

  return md;
}

export function renderMarkdown(source: string, _options: MarkdownRenderOptions = {}): string {
  const md = createMarkdownIt();
  const env: Record<string, unknown> = {};
  const tokens = md.parse(source, env);

  for (const token of tokens) {
    if (token.map !== null && SOURCE_LINE_TOKEN_TYPES.has(token.type)) {
      token.attrSet(SOURCE_LINE_ATTRIBUTE, String(token.map[0]));
    }
  }

  return md.renderer.render(tokens, md.options, env);
}
