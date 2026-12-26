import DOMPurify from 'dompurify';
import hljs from 'highlight.js';
import katex from 'katex';
import MarkdownIt, { type MarkdownIt as MarkdownItInstance } from 'markdown-it';
import footnote from 'markdown-it-footnote';
import {
  MARKDOWN_IT_OPTIONS,
  SOURCE_LINE_ATTRIBUTE,
  SOURCE_LINE_BLOCK_TOKENS,
} from '../../shared/constants/markdown';
import { parseFrontMatter, renderFrontMatterHtml } from './frontMatter';
import { resolveImageSource } from './images';
import { buildOutline, type OutlineItem } from './outline';

export interface MarkdownPluginOptions {
  taskList?: boolean;
  footnote?: boolean;
  math?: boolean;
  inlineHtml?: boolean;
  mermaid?: boolean;
}

export interface MarkdownRenderOptions {
  docFilePath?: string | null;
  imageFallbackText?: string;
  plugins?: MarkdownPluginOptions;
  docInfoLabel?: (count: number) => string;
  docInfoErrorLabel?: string;
}

export interface RenderDocumentResult {
  html: string;
  outline: OutlineItem[];
  meta?: Record<string, unknown>;
  metaError?: string;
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

function addMathPlugin(md: MarkdownItInstance): void {
  md.inline.ruler.after('escape', 'tv_math_inline', (state, silent) => {
    const start = state.pos;
    if (state.src.charCodeAt(start) !== 0x24) return false;
    if (state.src.charCodeAt(start + 1) === 0x24) return false;
    const end = state.src.indexOf('$', start + 1);
    if (end === -1 || end === start + 1) return false;
    if (!silent) {
      const token = state.push('tv_math_inline', '', 0);
      token.content = state.src.slice(start + 1, end);
      token.markup = '$';
    }
    state.pos = end + 1;
    return true;
  });
  md.renderer.rules.tv_math_inline = (tokens, idx) => {
    const token = tokens[idx];
    if (!token) return '';
    try {
      return katex.renderToString(token.content, { throwOnError: false, displayMode: false });
    } catch {
      return md.utils.escapeHtml(token.content);
    }
  };
  md.block.ruler.after('blockquote', 'tv_math_block', (state, startLine, endLine, silent) => {
    const start = state.bMarks[startLine]! + state.tShift[startLine]!;
    const max = state.eMarks[startLine]!;
    const line = state.src.slice(start, max).trim();
    if (!line.startsWith('$$')) return false;
    if (line.length > 4 && line.endsWith('$$')) {
      if (silent) return true;
      state.line = startLine + 1;
      const token = state.push('tv_math_block', '', 0);
      token.content = line.slice(2, -2);
      token.map = [startLine, state.line];
      return true;
    }
    const contentLines: string[] = line.length > 2 ? [line.slice(2)] : [];
    let nextLine = startLine + 1;
    while (nextLine < endLine) {
      const pos = state.bMarks[nextLine]! + state.tShift[nextLine]!;
      const endPos = state.eMarks[nextLine]!;
      const text = state.src.slice(pos, endPos).trim();
      if (text.endsWith('$$')) {
        const before = text.slice(0, -2);
        if (before.length > 0) contentLines.push(before);
        if (silent) return true;
        state.line = nextLine + 1;
        const token = state.push('tv_math_block', '', 0);
        token.content = contentLines.join('\n');
        token.map = [startLine, state.line];
        return true;
      }
      contentLines.push(state.src.slice(pos, endPos));
      nextLine += 1;
    }
    return false;
  });
  md.renderer.rules.tv_math_block = (tokens, idx, _options, env) => {
    const token = tokens[idx];
    if (!token) return '';
    const lineAttr = token.map
      ? ` ${SOURCE_LINE_ATTRIBUTE}="${String(Number((env as { lineOffset?: number }).lineOffset ?? 0) + token.map[0])}"`
      : '';
    try {
      return `<div class="tv-math-block"${lineAttr}>${katex.renderToString(token.content, {
        throwOnError: false,
        displayMode: true,
      })}</div>\n`;
    } catch {
      return `<pre class="tv-math-block"${lineAttr}>${md.utils.escapeHtml(token.content)}</pre>\n`;
    }
  };
}

function addTaskListPlugin(md: MarkdownItInstance): void {
  md.core.ruler.after('inline', 'tv_task_list', (state) => {
    const tokens = state.tokens;
    for (let index = 0; index < tokens.length; index += 1) {
      const inline = tokens[index];
      if (!inline || inline.type !== 'inline') continue;
      const paragraph = tokens[index - 1];
      const item = tokens[index - 2];
      if (paragraph?.type !== 'paragraph_open' || item?.type !== 'list_item_open') continue;
      const match = /^\[([ xX])\]\s+/u.exec(inline.content);
      if (!match) continue;
      const checked = match[1]?.toLowerCase() === 'x';
      const line = item.map?.[0] ?? 0;
      item.attrJoin('class', 'tv-task-item');
      item.attrSet('data-task-line', String(line));
      inline.content = inline.content.replace(/^\[([ xX])\]\s+/u, '');
      const children = inline.children ?? [];
      const first = children[0];
      if (first && first.type === 'text') {
        first.content = first.content.replace(/^\[([ xX])\]\s+/u, '');
      }
      const html = new state.Token('html_inline', '', 0);
      html.content = `<input type="checkbox" class="tv-task-checkbox" data-task-line="${String(line)}"${checked ? ' checked' : ''} /> `;
      children.unshift(html);
      inline.children = children;
    }
  });
}

export function createMarkdownIt(plugins: MarkdownPluginOptions = {}): MarkdownItInstance {
  const md = new MarkdownIt({
    ...MARKDOWN_IT_OPTIONS,
    html: plugins.inlineHtml === true,
  });
  md.options.highlight = (code, language) => highlightCode(md.utils.escapeHtml, code, language);
  md.disable('strikethrough');
  if (plugins.taskList === true) addTaskListPlugin(md);
  if (plugins.footnote === true) md.use(footnote);
  if (plugins.math === true) addMathPlugin(md);

  for (const ruleName of ['th_open', 'td_open'] as const) {
    md.renderer.rules[ruleName] = (tokens, idx, options, _env, self) => {
      const token = tokens[idx];
      if (!token) return '';
      const style = token.attrGet('style');
      if (style !== null && style !== undefined) {
        const match = /text-align:\s*(left|center|right)/u.exec(String(style));
        if (match?.[1]) {
          token.attrSet('class', `tv-align-${match[1]}`);
        }
        token.attrs = token.attrs?.filter(([name]) => name !== 'style') ?? null;
      }
      return self.renderToken(tokens, idx, options);
    };
  }

  md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
    const token = tokens[idx];
    if (token) token.attrSet('class', 'tv-link');
    return self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.image = (tokens, idx, _options, env) => {
    const token = tokens[idx];
    if (!token) return '';
    const escape = md.utils.escapeHtml;
    const renderEnv = env ?? {};
    const src = String(token.attrGet('src') ?? '');
    const alt = escape(token.content);
    const rawTitle = token.attrGet('title');
    const title = rawTitle === null || rawTitle === undefined ? '' : String(rawTitle);
    const fallbackText = escape(
      typeof renderEnv.imageFallbackText === 'string' ? renderEnv.imageFallbackText : '',
    );
    const docFilePath = typeof renderEnv.docFilePath === 'string' ? renderEnv.docFilePath : null;
    const resolution = resolveImageSource(src, docFilePath);
    if (resolution.kind === 'blocked') {
      return `<span class="tv-image-frame tv-image-blocked"><span class="tv-image-fallback">${fallbackText}</span></span>`;
    }
    const titleAttr = title ? ` title="${escape(title)}"` : '';
    const referrerAttr = resolution.kind === 'remote' ? ' referrerpolicy="no-referrer"' : '';
    return `<span class="tv-image-frame"><img class="tv-image" src="${escape(resolution.url)}" alt="${alt}" loading="lazy"${referrerAttr}${titleAttr}><span class="tv-image-fallback" hidden>${fallbackText}</span></span>`;
  };

  md.renderer.rules.fence = (tokens, idx, _options, env) => {
    const token = tokens[idx];
    if (!token) return '';
    const info = token.info ? md.utils.unescapeAll(token.info).trim() : '';
    const language = info.length > 0 ? (info.split(/\s+/u)[0] ?? '') : '';
    const escapedLanguage = md.utils.escapeHtml(language);
    const sourceLine = token.map
      ? ` ${SOURCE_LINE_ATTRIBUTE}="${String(Number((env as { lineOffset?: number }).lineOffset ?? 0) + token.map[0])}"`
      : '';
    if (language.trim().toLowerCase() === 'mermaid' && plugins.mermaid === true) {
      return `<div class="tv-mermaid" data-mermaid-source="${md.utils.escapeHtml(token.content)}"${sourceLine}></div>\n`;
    }
    const highlighted = highlightCode(md.utils.escapeHtml, token.content, language);
    const languageClass = language.length > 0 ? ` language-${escapedLanguage}` : '';
    return `<pre class="tv-document-code"${sourceLine}><code class="hljs${languageClass}">${highlighted}</code></pre>\n`;
  };

  md.renderer.rules.code_block = (tokens, idx) => {
    const token = tokens[idx];
    if (!token) return '';
    const sourceLine = token.map ? ` ${SOURCE_LINE_ATTRIBUTE}="${String(token.map[0])}"` : '';
    return `<pre class="tv-document-code"${sourceLine}><code class="hljs">${md.utils.escapeHtml(token.content)}</code></pre>\n`;
  };

  return md;
}

export function renderDocument(
  source: string,
  options: MarkdownRenderOptions = {},
): RenderDocumentResult {
  const frontMatter = parseFrontMatter(source);
  const plugins: MarkdownPluginOptions = {
    taskList: options.plugins?.taskList ?? true,
    footnote: options.plugins?.footnote ?? true,
    math: options.plugins?.math ?? true,
    inlineHtml: options.plugins?.inlineHtml ?? false,
    mermaid: options.plugins?.mermaid ?? false,
  };
  const md = createMarkdownIt(plugins);
  const env: Record<string, unknown> = {
    docFilePath: options.docFilePath ?? null,
    imageFallbackText: options.imageFallbackText ?? '',
    lineOffset: frontMatter.lineCount,
  };
  const tokens = md.parse(frontMatter.body, env);
  const outline = buildOutline(tokens);
  for (const item of outline) item.line += frontMatter.lineCount;

  let headingIndex = 0;
  for (const token of tokens) {
    if (token.map !== null && SOURCE_LINE_TOKEN_TYPES.has(token.type)) {
      token.attrSet(SOURCE_LINE_ATTRIBUTE, String(frontMatter.lineCount + token.map[0]));
    }
    if (token.map !== null && token.type === 'list_item_open') {
      const taskLine = token.attrGet('data-task-line');
      if (taskLine !== null)
        token.attrSet('data-task-line', String(frontMatter.lineCount + Number(taskLine)));
    }
    if (token.type === 'heading_open') {
      const item = outline[headingIndex];
      if (item) token.attrSet('id', item.id);
      headingIndex += 1;
    }
  }

  const metaHtml = renderFrontMatterHtml(frontMatter, {
    infoLabel: options.docInfoLabel ?? ((count) => `Document info · ${String(count)}`),
    errorLabel: options.docInfoErrorLabel ?? '',
  });
  const rawHtml = metaHtml + md.renderer.render(tokens, md.options, env);
  const html =
    plugins.inlineHtml === true && typeof window !== 'undefined'
      ? DOMPurify.sanitize(rawHtml, {
          ADD_ATTR: [
            'data-source-line',
            'data-task-line',
            'data-link-href',
            'referrerpolicy',
            'loading',
          ],
          FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form', 'style', 'link', 'meta'],
        })
      : rawHtml;
  return {
    html,
    outline,
    ...(frontMatter.meta === undefined ? {} : { meta: frontMatter.meta }),
    ...(frontMatter.error === undefined ? {} : { metaError: frontMatter.error }),
  };
}

export function renderMarkdown(source: string, options: MarkdownRenderOptions = {}): string {
  return renderDocument(source, options).html;
}

export function extractOutline(source: string): OutlineItem[] {
  const frontMatter = parseFrontMatter(source);
  const md = createMarkdownIt({});
  const tokens = md.parse(frontMatter.body, {});
  return buildOutline(tokens).map((item) => ({ ...item, line: item.line + frontMatter.lineCount }));
}
