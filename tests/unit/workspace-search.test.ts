import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { searchWorkspace } from '../../src/main/workspace/search';
import { AppError } from '../../src/shared/errors';

const dirs: string[] = [];

function setupWorkspace() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'tv-workspace-search-'));
  dirs.push(root);
  mkdirSync(path.join(root, 'notes'), { recursive: true });
  mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  mkdirSync(path.join(root, '.hidden'), { recursive: true });
  writeFileSync(
    path.join(root, 'notes', 'a.md'),
    '# Alpha\nfind me here\nFIND finding again\n任务管理器\n',
    'utf8',
  );
  writeFileSync(path.join(root, 'notes', 'b.md'), 'nothing relevant\n', 'utf8');
  writeFileSync(path.join(root, 'find-guide.md'), 'plain content\n', 'utf8');
  writeFileSync(path.join(root, 'node_modules', 'skip.md'), 'find me\n', 'utf8');
  writeFileSync(path.join(root, '.hidden', 'skip.md'), 'find me\n', 'utf8');
  writeFileSync(path.join(root, 'binary.md'), Buffer.from([0x66, 0x69, 0x6e, 0x64, 0x00, 0x0a]));
  writeFileSync(path.join(root, 'big.md'), 'find '.repeat(200), 'utf8');
  return root;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('workspace search', () => {
  it('searches markdown file names and contents while skipping ignored, binary and oversized files', async () => {
    const root = setupWorkspace();
    const result = await searchWorkspace({
      root,
      query: 'find',
      maxFileSize: 200,
    });
    const relativePaths = result.files.map((file) => file.relativePath);
    expect(relativePaths).toEqual(['find-guide.md', 'notes/a.md']);
    expect(result.files[0]).toMatchObject({
      nameMatched: true,
      matches: [],
    });
    const notes = result.files[1]!;
    expect(notes.nameMatched).toBe(false);
    expect(notes.matches).toHaveLength(2);
    expect(notes.matches[0]).toMatchObject({
      line: 2,
      column: 1,
      preview: 'find me here',
    });
    expect(notes.matches[0]?.ranges).toEqual([{ start: 0, length: 4 }]);
    expect(notes.matches[1]).toMatchObject({
      line: 3,
      column: 1,
      preview: 'FIND finding again',
    });
    expect(result.totalMatches).toBe(3);
    expect(result.truncated).toBe(false);
    expect(notes.filePath).toBe(path.join(root, 'notes', 'a.md'));
  });

  it('supports case sensitivity, whole words, regex and Chinese text', async () => {
    const root = setupWorkspace();
    const sensitive = await searchWorkspace({
      root,
      query: 'FIND',
      caseSensitive: true,
      maxFileSize: 500,
    });
    expect(sensitive.files.flatMap((file) => file.matches)).toHaveLength(1);

    const wholeWord = await searchWorkspace({
      root,
      query: 'find',
      wholeWord: true,
      maxFileSize: 500,
    });
    const wholeMatches = wholeWord.files.flatMap((file) => file.matches);
    expect(wholeMatches).toHaveLength(2);
    expect(wholeMatches.map((match) => match.line)).toEqual([2, 3]);

    const regex = await searchWorkspace({
      root,
      query: 'find\\s+me',
      regex: true,
      maxFileSize: 500,
    });
    expect(
      regex.files.find((file) => file.relativePath === 'notes/a.md')?.matches[0],
    ).toMatchObject({
      line: 2,
      ranges: [{ start: 0, length: 7 }],
    });

    const chinese = await searchWorkspace({
      root,
      query: '任务',
      maxFileSize: 500,
    });
    expect(chinese.files[0]?.relativePath).toBe('notes/a.md');
    expect(chinese.files[0]?.matches[0]).toMatchObject({ line: 4, column: 1 });
  });

  it('truncates results at maxResults and rejects invalid regex or missing roots', async () => {
    const root = setupWorkspace();
    const limited = await searchWorkspace({
      root,
      query: 'find',
      maxResults: 1,
      maxFileSize: 500,
    });
    expect(limited.truncated).toBe(true);
    expect(limited.totalMatches).toBe(1);

    await expect(searchWorkspace({ root, query: '[', regex: true })).rejects.toMatchObject({
      code: 'INVALID_REGEX',
    });
    await expect(
      searchWorkspace({ root: path.join(root, 'missing'), query: 'x' }),
    ).rejects.toMatchObject({
      code: 'INVALID_PATH',
    });
    expect(new AppError('INVALID_REGEX').code).toBe('INVALID_REGEX');
  });

  it('supports cancelling an in-flight search with an AbortSignal', async () => {
    const root = setupWorkspace();
    const controller = new AbortController();
    controller.abort(new Error('search cancelled'));
    await expect(
      searchWorkspace({
        root,
        query: 'find',
        maxFileSize: 500,
        signal: controller.signal,
      }),
    ).rejects.toThrow('search cancelled');
  });
});
