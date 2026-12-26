export interface SearchOptions {
  caseSensitive?: boolean;
  wholeWord?: boolean;
  regex?: boolean;
}

export interface SearchMatch {
  from: number;
  to: number;
  line: number;
  column: number;
  groups?: string[];
  namedGroups?: Record<string, string | undefined>;
}

export interface FindMatchesResult {
  matches: SearchMatch[];
  error?: 'INVALID_REGEX';
}

export interface ReplaceAllResult {
  text: string;
  count: number;
  error?: 'INVALID_REGEX';
}

const WORD_BOUNDARY_PREFIX = '(?<![\\p{L}\\p{N}_])';
const WORD_BOUNDARY_SUFFIX = '(?![\\p{L}\\p{N}_])';

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

function compileSearch(
  query: string,
  options: SearchOptions,
): { regexp: RegExp | null; error?: 'INVALID_REGEX' } {
  if (query.length === 0) {
    return { regexp: null };
  }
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
    return { regexp: new RegExp(source, flags.join('')) };
  } catch {
    return { regexp: null, error: 'INVALID_REGEX' };
  }
}

function computeLineStarts(text: string): number[] {
  const starts = [0];
  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') {
      starts.push(index + 1);
    }
  }
  return starts;
}

function lineIndexAt(lineStarts: readonly number[], offset: number): number {
  let low = 0;
  let high = lineStarts.length - 1;
  while (low <= high) {
    const middle = Math.floor((low + high) / 2);
    const start = lineStarts[middle] ?? 0;
    const next = lineStarts[middle + 1] ?? Number.POSITIVE_INFINITY;
    if (offset < start) {
      high = middle - 1;
    } else if (offset >= next) {
      low = middle + 1;
    } else {
      return middle;
    }
  }
  return Math.max(0, lineStarts.length - 1);
}

/** 在文档文本中查找全部匹配项，位置同时提供源码偏移与 1 基行列号。 */
export function findMatches(
  text: string,
  query: string,
  options: SearchOptions = {},
): FindMatchesResult {
  const compiled = compileSearch(query, options);
  if (compiled.error !== undefined) {
    return { matches: [], error: compiled.error };
  }
  if (compiled.regexp === null) {
    return { matches: [] };
  }
  const regexp = compiled.regexp;
  const lineStarts = computeLineStarts(text);
  const matches: SearchMatch[] = [];
  regexp.lastIndex = 0;
  let result: RegExpExecArray | null = regexp.exec(text);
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
    const from = result.index;
    const to = from + result[0].length;
    const lineIndex = lineIndexAt(lineStarts, from);
    matches.push({
      from,
      to,
      line: lineIndex + 1,
      column: from - (lineStarts[lineIndex] ?? 0) + 1,
      groups: result.slice(1),
      ...(result.groups === undefined ? {} : { namedGroups: result.groups }),
    });
    result = regexp.exec(text);
  }
  return { matches };
}

function expandReplacement(text: string, match: SearchMatch, replacement: string): string {
  return replacement.replace(
    /\$(\$|&|<([^>]+)>|(\d{1,2}))/gu,
    (
      token: string,
      kind: string,
      groupName: string | undefined,
      groupIndex: string | undefined,
    ) => {
      if (kind === '$') {
        return '$';
      }
      if (kind === '&') {
        return text.slice(match.from, match.to);
      }
      if (groupName !== undefined) {
        return match.namedGroups?.[groupName] ?? '';
      }
      if (groupIndex !== undefined) {
        return match.groups?.[Number.parseInt(groupIndex, 10) - 1] ?? '';
      }
      return token;
    },
  );
}

/** 替换全部匹配项；正则模式下支持 `$1` / `$&` 等常见替换引用。 */
export function replaceAll(
  text: string,
  query: string,
  replacement: string,
  options: SearchOptions = {},
): ReplaceAllResult {
  const result = findMatches(text, query, options);
  if (result.error !== undefined) {
    return { text, count: 0, error: result.error };
  }
  if (result.matches.length === 0) {
    return { text, count: 0 };
  }
  let output = '';
  let cursor = 0;
  for (const match of result.matches) {
    output += text.slice(cursor, match.from);
    output += options.regex === true ? expandReplacement(text, match, replacement) : replacement;
    cursor = match.to;
  }
  output += text.slice(cursor);
  return { text: output, count: result.matches.length };
}

/** 替换单个匹配范围，保留其余文本不变。 */
export function replaceMatchAt(
  text: string,
  match: SearchMatch,
  replacement: string,
  options: SearchOptions = {},
): string {
  if (match.from < 0 || match.to > text.length || match.from > match.to) {
    return text;
  }
  const inserted =
    options.regex === true ? expandReplacement(text, match, replacement) : replacement;
  return `${text.slice(0, match.from)}${inserted}${text.slice(match.to)}`;
}
