import { EXPORT_IMAGE_MAX_DATA_URL_LENGTH } from '../../../shared/constants/limits';
import { renderDocument, type MarkdownPluginOptions } from '../../markdown/markdownIt';
import documentCss from '../../styles/document.css?raw';
import exportCss from './export.css?raw';

export interface BuildExportHtmlOptions {
  text: string;
  filePath: string | null;
  title: string;
  tokens: Readonly<Record<string, string>>;
  plugins?: MarkdownPluginOptions;
  docInfoLabel?: (count: number) => string;
  docInfoErrorLabel?: string;
  imageFallbackText?: string;
  resolveAsset?: (url: string) => Promise<string | null>;
}

export interface ExportDocumentParts {
  html: string;
  bodyHtml: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function unescapeAttribute(value: string): string {
  return value
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function buildTokenCss(tokens: Readonly<Record<string, string>>): string {
  const lines = [':root {'];
  for (const [name, rawValue] of Object.entries(tokens)) {
    if (!/^--tv-[a-z0-9-]+$/u.test(name)) {
      continue;
    }
    const value = rawValue.trim();
    if (value.length === 0 || /[<>{};]/u.test(value)) {
      continue;
    }
    lines.push(`  ${name}: ${value};`);
  }
  lines.push('}', '');
  return lines.join('\n');
}

async function resolveLocalAssets(html: string, options: BuildExportHtmlOptions): Promise<string> {
  const assetPattern = /<img\b[^>]*\bsrc="(tv-asset:[^"]*)"[^>]*>/gu;
  const matches = [...html.matchAll(assetPattern)];
  if (matches.length === 0) {
    return html;
  }
  let output = html;
  const fallbackText = escapeHtml(options.imageFallbackText ?? '');
  for (const match of matches) {
    const tag = match[0];
    const escapedUrl = match[1] ?? '';
    const url = unescapeAttribute(escapedUrl);
    let replacement = `<span class="tv-image-fallback">${fallbackText}</span>`;
    if (options.resolveAsset) {
      try {
        const dataUrl = await options.resolveAsset(url);
        if (
          typeof dataUrl === 'string' &&
          dataUrl.startsWith('data:image/') &&
          dataUrl.length <= EXPORT_IMAGE_MAX_DATA_URL_LENGTH
        ) {
          replacement = tag.replace(`src="${escapedUrl}"`, `src="${escapeHtml(dataUrl)}"`);
        }
      } catch {
        // 单张本地图片读取失败时降级为占位文本，不阻塞整份导出。
      }
    }
    output = output.replace(tag, replacement);
  }
  return output;
}

/** 生成完整导出 HTML 与可嵌入的应用内预览 body。 */
export async function buildExportDocumentParts(
  options: BuildExportHtmlOptions,
): Promise<ExportDocumentParts> {
  const { html } = renderDocument(options.text, {
    docFilePath: options.filePath,
    imageFallbackText: options.imageFallbackText ?? '',
    ...(options.plugins === undefined ? {} : { plugins: options.plugins }),
    ...(options.docInfoLabel === undefined ? {} : { docInfoLabel: options.docInfoLabel }),
    ...(options.docInfoErrorLabel === undefined
      ? {}
      : { docInfoErrorLabel: options.docInfoErrorLabel }),
  });
  const bodyHtml = await resolveLocalAssets(html, options);
  const title = options.title.trim().length > 0 ? options.title : 'tiny-viewer';
  const css = [
    buildTokenCss(options.tokens),
    documentCss,
    exportCss,
    '@page { size: A4; margin: 16mm; }',
    '@media print { body { padding: 0 !important; } }',
  ].join('\n');
  const htmlDocument = [
    '<!doctype html>',
    '<html lang="zh-CN">',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${escapeHtml(title)}</title>`,
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: https:; style-src \'unsafe-inline\'; font-src data:;">',
    `<style>${css}</style>`,
    '</head>',
    `<body><main class="tv-document tv-export">${bodyHtml}</main></body>`,
    '</html>',
  ].join('\n');
  return { html: htmlDocument, bodyHtml };
}

/** 生成自包含、无脚本的导出 HTML 文档。 */
export async function buildExportHtml(options: BuildExportHtmlOptions): Promise<string> {
  return (await buildExportDocumentParts(options)).html;
}
