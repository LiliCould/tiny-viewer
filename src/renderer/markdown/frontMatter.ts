import { parse as parseYaml } from 'yaml';

export interface FrontMatterResult {
  body: string;
  meta?: Record<string, unknown>;
  error?: string;
  /** Number of source lines consumed by the front matter block. */
  lineCount: number;
}

const FRONT_MATTER_PATTERN = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/u;

export function parseFrontMatter(source: string): FrontMatterResult {
  const bom = source.startsWith('\uFEFF') ? 1 : 0;
  const text = bom === 1 ? source.slice(1) : source;
  const match = FRONT_MATTER_PATTERN.exec(text);
  if (!match) {
    return { body: source, lineCount: 0 };
  }
  const block = match[0];
  const yaml = match[1] ?? '';
  const lineCount = block.split(/\r?\n/u).length - (block.endsWith('\n') ? 1 : 0);
  const body = text.slice(block.length);
  try {
    const parsed: unknown = parseYaml(yaml);
    if (parsed === null || parsed === undefined) {
      return { body, meta: {}, lineCount };
    }
    if (typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { body, error: 'INVALID_FRONT_MATTER', lineCount };
    }
    return { body, meta: parsed as Record<string, unknown>, lineCount };
  } catch {
    return { body, error: 'INVALID_FRONT_MATTER', lineCount };
  }
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function renderValue(value: unknown): string {
  if (Array.isArray(value)) {
    return value
      .map((entry) => `<span class="tv-meta-chip">${escapeHtml(String(entry))}</span>`)
      .join('');
  }
  if (value !== null && typeof value === 'object') {
    return `<code>${escapeHtml(JSON.stringify(value))}</code>`;
  }
  return escapeHtml(String(value));
}

export function renderFrontMatterHtml(
  result: FrontMatterResult,
  labels: { infoLabel(count: number): string; errorLabel: string },
): string {
  if (result.meta === undefined && result.error === undefined) {
    return '';
  }
  if (result.error !== undefined || result.meta === undefined) {
    return `<div class="tv-doc-meta-error" role="note">${escapeHtml(labels.errorLabel)}</div>`;
  }
  const entries = Object.entries(result.meta);
  const rows = entries
    .map(
      ([key, value]) =>
        `<div class="tv-meta-key">${escapeHtml(key)}</div><div class="tv-meta-value">${renderValue(value)}</div>`,
    )
    .join('');
  return `<details class="tv-doc-meta" open><summary><span class="tv-meta-icon" aria-hidden="true">▤</span><span>${escapeHtml(labels.infoLabel(entries.length))}</span><span class="tv-meta-chevron" aria-hidden="true">⌄</span></summary><div class="tv-meta-grid">${rows}</div></details>`;
}
