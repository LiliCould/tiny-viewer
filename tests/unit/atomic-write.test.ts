import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { atomicWriteFile } from '../../src/main/files/atomic-write';
import { AppError } from '../../src/shared/errors';

let tempDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'tiny-viewer-atomic-'));
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

describe('atomicWriteFile', () => {
  it('creates a new file and leaves no temporary files behind', async () => {
    const filePath = path.join(tempDir, '新建 笔记.md');

    await atomicWriteFile(filePath, Buffer.from('hello 世界', 'utf8'));

    await expect(readFile(filePath, 'utf8')).resolves.toBe('hello 世界');
    await expect(readdir(tempDir)).resolves.toEqual(['新建 笔记.md']);
  });

  it('overwrites an existing file with the new content', async () => {
    const filePath = path.join(tempDir, 'note.md');
    await writeFile(filePath, 'old content', 'utf8');

    await atomicWriteFile(filePath, Buffer.from('new content', 'utf8'));

    await expect(readFile(filePath, 'utf8')).resolves.toBe('new content');
    await expect(readdir(tempDir)).resolves.toEqual(['note.md']);
  });

  it('cleans up the temporary file and preserves the old file when rename fails', async () => {
    const filePath = path.join(tempDir, 'note.md');
    await writeFile(filePath, 'old content', 'utf8');

    let caught: unknown;
    try {
      await atomicWriteFile(filePath, Buffer.from('new content', 'utf8'), {
        rename: async () => {
          throw new Error('rename denied');
        },
      });
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe('SAVE_FAILED');
    expect((caught as AppError).params).toEqual({ path: filePath });
    expect((caught as AppError).cause).toBeInstanceOf(Error);
    await expect(readFile(filePath, 'utf8')).resolves.toBe('old content');
    await expect(readdir(tempDir)).resolves.toEqual(['note.md']);
  });

  it('cleans up the temporary file when the target path is a directory', async () => {
    const filePath = path.join(tempDir, 'occupied.md');
    await import('node:fs/promises').then(({ mkdir }) => mkdir(filePath));

    let caught: unknown;
    try {
      await atomicWriteFile(filePath, Buffer.from('new content', 'utf8'));
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe('SAVE_FAILED');
    expect((caught as AppError).params).toEqual({ path: filePath });
    await expect(readdir(tempDir)).resolves.toEqual(['occupied.md']);
  });

  it('wraps open failures as SAVE_FAILED', async () => {
    const filePath = path.join(tempDir, 'missing-dir', 'note.md');

    let caught: unknown;
    try {
      await atomicWriteFile(filePath, Buffer.from('content', 'utf8'));
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(AppError);
    expect((caught as AppError).code).toBe('SAVE_FAILED');
    expect((caught as AppError).params).toEqual({ path: filePath });
  });

  it('closes before renaming and syncs the temporary file', async () => {
    const calls: string[] = [];
    const filePath = path.join(tempDir, 'note.md');

    await atomicWriteFile(filePath, Buffer.from('content', 'utf8'), {
      rename: async (oldPath, newPath) => {
        expect(oldPath).toMatch(/\.note\.md\.[0-9a-f-]+\.tmp$/i);
        expect(newPath).toBe(filePath);
        calls.push('rename');
        const { rename } = await import('node:fs/promises');
        await rename(oldPath, newPath);
      },
    });

    expect(calls).toEqual(['rename']);
    await expect(readFile(filePath, 'utf8')).resolves.toBe('content');
  });
});
