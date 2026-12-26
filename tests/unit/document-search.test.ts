import { describe, expect, it } from 'vitest';
import {
  findMatches,
  replaceAll,
  replaceMatchAt,
} from '../../src/renderer/features/search/documentSearch';

describe('document search', () => {
  it('matches case-sensitively and whole words with 1-based line and column positions', () => {
    const text = 'Task task TASK\ntask-force tasks';
    expect(findMatches(text, 'task', {}).matches.map((match) => match.line)).toEqual([
      1, 1, 1, 2, 2,
    ]);
    const sensitive = findMatches(text, 'task', { caseSensitive: true });
    expect(sensitive.matches.map((match) => [match.line, match.column])).toEqual([
      [1, 6],
      [2, 1],
      [2, 12],
    ]);

    const wholeWord = findMatches(text, 'task', { caseSensitive: true, wholeWord: true });
    expect(wholeWord.matches.map((match) => [match.from, match.to])).toEqual([
      [5, 9],
      [15, 19],
    ]);

    const chinese = findMatches('任务管理器 任务', '任务', { wholeWord: true });
    expect(chinese.matches).toHaveLength(1);
    expect(chinese.matches[0]).toMatchObject({ from: 6, to: 8, line: 1, column: 7 });
  });

  it('supports regular expressions and reports invalid patterns without throwing', () => {
    const regex = findMatches('a1 b22 c333', '\\d+', { regex: true });
    expect(regex.matches.map((match) => match.to - match.from)).toEqual([1, 2, 3]);

    const invalid = findMatches('abc', '[', { regex: true });
    expect(invalid.matches).toEqual([]);
    expect(invalid.error).toBe('INVALID_REGEX');

    const grouped = findMatches('a1 b2', '(\\w)(\\d)', { regex: true });
    expect(grouped.matches[0]?.groups).toEqual(['a', '1']);
    expect(grouped.matches[1]?.groups).toEqual(['b', '2']);
  });

  it('replaces all matches with literal or regex-group replacements', () => {
    const literal = replaceAll('a $b a', 'a', '$1', {});
    expect(literal).toEqual({ text: '$1 $b $1', count: 2 });

    const regex = replaceAll('a1 b2', '(\\w)(\\d)', '$2$1', { regex: true });
    expect(regex).toEqual({ text: '1a 2b', count: 2 });

    const invalid = replaceAll('abc', '[', 'x', { regex: true });
    expect(invalid.count).toBe(0);
    expect(invalid.error).toBe('INVALID_REGEX');
  });

  it('replaces one match at its source range and keeps regex groups', () => {
    const text = 'one two one';
    const matches = findMatches(text, 'one', {}).matches;
    expect(replaceMatchAt(text, matches[1]!, 'ONE', {})).toBe('one two ONE');

    const regexMatches = findMatches('a1 b2', '(\\w)(\\d)', { regex: true }).matches;
    expect(replaceMatchAt('a1 b2', regexMatches[0]!, '$2$1', { regex: true })).toBe('1a b2');
  });
});
