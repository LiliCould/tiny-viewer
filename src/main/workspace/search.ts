import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  WORKSPACE_SEARCH_MAX_FILE_SIZE,
  WORKSPACE_SEARCH_MAX_PREVIEW_LENGTH,
  WORKSPACE_SEARCH_MAX_RESULTS,
} from '../../shared/constants/limits';
import { AppError } from '../../shared/errors';
import type {
  WorkspaceSearchFileResult,
  WorkspaceSearchMatch,
  WorkspaceSearchRange,
  WorkspaceSearchResponse,
} from '../../shared/schemas/workspaceSearch';
import { normalizePath } from '../platform/path';
import { isIgnoredWorkspaceDirectory, isMarkdownFileName } from './scanner';

export interface WorkspaceSearchOptions {
  root: string;
  query: string;
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
  maxResults?: number;
  maxFileSize?: number;
  signal?: AbortSignal;
}

interface LineRange {
  start: number;
  end: number;
}

const ELLIPSIS = '\u2026';
const WORD_BOUNDARY_PREFIX = '(?<![\\p{L}\\p{N}_])';
const WORD_BOUNDARY_SUFFIX = '(?![\\p{L}\\p{N}_])';

function throwIfAborted(signal: AbortSignal | undefined): void {
  if (!signal?.aborted) {
    return;
  }
  throw signal.reason instanceof Error ? signal.reason : new Error('Aborted');
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function compileQuery(query: string, options: WorkspaceSearchOptions): RegExp {
  const flags = ['g'];
  if (options.caseSensitive !== true) {
    flags.push('i');
  }
  let source = options.regex === true ? query : escapeRegExp(query);
  if (options.wholeWord === true) {
    source = `${WORD_BOUNDARY_PREFIX}(?:${source})${WORD_BOUNDARY_SUFFIX}`;
    flags.push('u');
  }
  try {
    return new RegExp(source, flags.join(''));
  } catch {
    throw new AppError('INVALID_REGEX');
  }
}

function findRanges(regexp: RegExp, text: string): LineRange[] {
  const ranges: LineRange[] = [];
  regexp.lastIndex = 0;
  let result = regexp.exec(text);
  while (result !== null) {
    if (result[0].length === 0) {
      if (regexp.lastIndex <= result.index) {
        regexp.lastIndex = result.index + 1;
      }
      if (regexp.lastIndex > text.length) {
        break;
      }
      result = regexp.exec(text);
      continue;
    }
    ranges.push({ start: result.index, end: result.index + result[0].length });
    result = regexp.exec(text);
  }
  return ranges;
}

function buildPreview(
  line: string,
  ranges: readonly LineRange[],
  maxLength: number,
): { preview: string; ranges: WorkspaceSearchRange[] } {
  const first = ranges[0];
  let windowStart = 0;
  let windowEnd = line.length;
  if (line.length > maxLength && first !== undefined) {
    windowStart = Math.max(0, first.start - Math.floor(maxLength / 3));
    windowEnd = Math.min(line.length, windowStart + maxLength);
    if (windowEnd === line.length) {
      windowStart = Math.max(0, windowEnd - maxLength);
    }
  }
  const prefix = windowStart > 0 ? ELLIPSIS : '';
  const suffix = windowEnd < line.length ? ELLIPSIS : '';
  const preview = `${prefix}${line.slice(windowStart, windowEnd)}${suffix}`;
  const offsets: WorkspaceSearchRange[] = [];
  for (const range of ranges) {
    const start = Math.max(range.start, windowStart);
    const end = Math.min(range.end, windowEnd);
    if (end <= start) {
      continue;
    }
    offsets.push({
      start: start - windowStart + prefix.length,
      length: end - start,
    });
  }
  return { preview, ranges: offsets };
}

function compareNames(a: string, b: string): number {
  const lowerA = a.toLowerCase();
  const lowerB = b.toLowerCase();
  if (lowerA < lowerB) return -1;
  if (lowerA > lowerB) return 1;
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

async function collectMarkdownFiles(root: string, signal?: AbortSignal): Promise<string[]> {
  const files: string[] = [];
  const walk = async (directory: string): Promise<void> => {
    throwIfAborted(signal);
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((left, right) => compareNames(left.name, right.name));
    for (const entry of entries) {
      throwIfAborted(signal);
      if (entry.isSymbolicLink()) {
        continue;
      }
      const entryPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        if (isIgnoredWorkspaceDirectory(entry.name)) {
          continue;
        }
        await walk(entryPath);
      } else if (entry.isFile() && isMarkdownFileName(entry.name)) {
        files.push(entryPath);
      }
    }
  };
  await walk(root);
  return files;
}

function isBinary(buffer: Buffer): boolean {
  const sampleLength = Math.min(buffer.length, 8192);
  for (let index = 0; index < sampleLength; index += 1) {
    if (buffer[index] === 0) {
      return true;
    }
  }
  return false;
}

/** 在当前工作区 Markdown 文件名与内容中搜索，结果按文件分组并限制上限。 */
export async function searchWorkspace(
  options: WorkspaceSearchOptions,
): Promise<WorkspaceSearchResponse> {
  const root = normalizePath(options.root);
  try {
    const stats = await stat(root);
    if (!stats.isDirectory()) {
      throw new AppError('INVALID_PATH', { path: options.root });
    }
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError('INVALID_PATH', { path: options.root });
  }
  const query = options.query;
  if (query.length === 0) {
    return { files: [], totalMatches: 0, truncated: false };
  }
  const regexp = compileQuery(query, options);
  const maxResults = Math.max(1, options.maxResults ?? WORKSPACE_SEARCH_MAX_RESULTS);
  const maxFileSize = options.maxFileSize ?? WORKSPACE_SEARCH_MAX_FILE_SIZE;
  const maxPreviewLength = WORKSPACE_SEARCH_MAX_PREVIEW_LENGTH;

  const files = await collectMarkdownFiles(root, options.signal);
  const results: WorkspaceSearchFileResult[] = [];
  let totalMatches = 0;
  let truncated = false;

  outer: for (const filePath of files) {
    throwIfAborted(options.signal);
    let stats;
    try {
      stats = await stat(filePath);
    } catch {
      continue;
    }
    if (!stats.isFile() || stats.size > maxFileSize) {
      continue;
    }
    let buffer: Buffer;
    try {
      buffer = await readFile(filePath);
    } catch {
      continue;
    }
    if (isBinary(buffer)) {
      continue;
    }
    const text = new TextDecoder('utf-8', { fatal: false }).decode(buffer).replace(/^\uFEFF/u, '');
    const fileName = path.basename(filePath);
    const nameMatched = findRanges(regexp, fileName).length > 0;
    const matches: WorkspaceSearchMatch[] = [];
    const lines = text.split(/\r\n|\n|\r/u);
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      throwIfAborted(options.signal);
      const line = lines[lineIndex] ?? '';
      const lineRanges = findRanges(regexp, line);
      if (lineRanges.length === 0) {
        continue;
      }
      if (totalMatches >= maxResults) {
        truncated = true;
        break outer;
      }
      const { preview, ranges } = buildPreview(line, lineRanges, maxPreviewLength);
      matches.push({
        line: lineIndex + 1,
        column: (lineRanges[0]?.start ?? 0) + 1,
        preview,
        ranges,
      });
      totalMatches += 1;
    }
    if (nameMatched) {
      if (totalMatches >= maxResults) {
        truncated = true;
        break;
      }
      totalMatches += 1;
    }
    if (nameMatched || matches.length > 0) {
      results.push({
        filePath,
        relativePath: path.relative(root, filePath).split(path.sep).join('/'),
        nameMatched,
        matches,
      });
    }
  }

  return { files: results, totalMatches, truncated };
}
