import hljs from 'highlight.js';
import MarkdownIt, { type MarkdownIt as MarkdownItInstance } from 'markdown-it';
import {
  MARKDOWN_IT_OPTIONS,
  SOURCE_LINE_ATTRIBUTE,
  SOURCE_LINE_BLOCK_TOKENS,
} from '../../shared/constants/markdown';
import { buildOutline, type OutlineItem } from './outline';
import { resolveImageSource } from './images';

export interface MarkdownRenderOptions {
  docFilePath?: string | null;
  imageFallbackText?: string;
}

export interface RenderDocumentResult {
  html: string;
  outline: OutlineItem[];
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

  for (const ruleName of ['th_open', 'td_open'] as const) {
    md.renderer.rules[ruleName] = (tokens, idx, options, _env, self) => {
      const token = tokens[idx];
      if (!token) {
        return '';
      }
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
    if (token) {
      token.attrSet('class', 'tv-link');
    }
    return self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.image = (tokens, idx, _options, env) => {
    const token = tokens[idx];
    if (!token) {
      return '';
    }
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

export function renderDocument(
  source: string,
  options: MarkdownRenderOptions = {},
): RenderDocumentResult {
  const md = createMarkdownIt();
  const env: Record<string, unknown> = {
    docFilePath: options.docFilePath ?? null,
    imageFallbackText: options.imageFallbackText ?? '',
  };
  const tokens = md.parse(source, env);
  const outline = buildOutline(tokens);

  let headingIndex = 0;
  for (const token of tokens) {
    if (token.map !== null && SOURCE_LINE_TOKEN_TYPES.has(token.type)) {
      token.attrSet(SOURCE_LINE_ATTRIBUTE, String(token.map[0]));
    }
    if (token.type === 'heading_open') {
      const item = outline[headingIndex];
      if (item) {
        token.attrSet('id', item.id);
      }
      headingIndex += 1;
    }
  }

  return {
    html: md.renderer.render(tokens, md.options, env),
    outline,
  };
}

export function renderMarkdown(source: string, options: MarkdownRenderOptions = {}): string {
  return renderDocument(source, options).html;
}

export function extractOutline(source: string): OutlineItem[] {
  const md = createMarkdownIt();
  const tokens = md.parse(source, {});
  return buildOutline(tokens);
}
