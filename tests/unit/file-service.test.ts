import { mkdtemp, readFile, readdir, rm, stat, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { encodeText } from '../../src/main/files/encoding';
import { createFileService } from '../../src/main/files/service';
import { hashContent } from '../../src/main/files/version';
import { AppError } from '../../src/shared/errors';

let tempDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'tiny-viewer-files-'));
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

async function expectAppError(
  action: () => Promise<unknown>,
  code: string,
  filePath: string,
): Promise<void> {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  expect((caught as AppError).code).toBe(code);
  expect((caught as AppError).params).toEqual({ path: filePath });
}

describe('createFileService read and checkVersion', () => {
  it('reads a UTF-8 file with encoding, eol, version and mtime', async () => {
    const filePath = path.join(tempDir, '笔记 文件.md');
    const bytes = Buffer.from('# 标题\r\n\r\n正文\r\n', 'utf8');
    await writeFile(filePath, bytes);
    const stats = await stat(filePath);
    const service = createFileService();

    const result = await service.read(filePath);

    expect(result).toEqual({
      filePath,
      text: '# 标题\r\n\r\n正文\r\n',
      encoding: 'utf8',
      eol: 'crlf',
      version: hashContent(bytes),
      mtimeMs: stats.mtimeMs,
    });
  });

  it('reads UTF-16 BOM files and reports the detected encoding', async () => {
    const filePath = path.join(tempDir, 'utf16be.md');
    const bytes = encodeText('hello\nworld', { encoding: 'utf16be', eol: 'lf' });
    await writeFile(filePath, bytes);
    const service = createFileService();

    const result = await service.read(filePath);

    expect(result.encoding).toBe('utf16be');
    expect(result.eol).toBe('lf');
    expect(result.text).toBe('hello\nworld');
    expect(result.version).toBe(hashContent(bytes));
  });

  it('throws FILE_NOT_FOUND with the path when reading a missing file', async () => {
    const filePath = path.join(tempDir, 'missing.md');
    const service = createFileService();

    await expectAppError(() => service.read(filePath), 'FILE_NOT_FOUND', filePath);
  });

  it('maps invalid file bytes to UNSUPPORTED_ENCODING with the path', async () => {
    const filePath = path.join(tempDir, 'broken.md');
    await writeFile(filePath, Uint8Array.from([0x61, 0xc3, 0x28]));
    const service = createFileService();

    await expectAppError(() => service.read(filePath), 'UNSUPPORTED_ENCODING', filePath);
  });

  it('checks the current version of existing and missing files', async () => {
    const filePath = path.join(tempDir, 'version.md');
    const service = createFileService();

    await expect(service.checkVersion(filePath)).resolves.toEqual({ exists: false });

    const bytes = Buffer.from('v1', 'utf8');
    await writeFile(filePath, bytes);
    const stats = await stat(filePath);
    await expect(service.checkVersion(filePath)).resolves.toEqual({
      exists: true,
      version: hashContent(bytes),
      mtimeMs: stats.mtimeMs,
    });

    const changed = Buffer.from('v2 external', 'utf8');
    await writeFile(filePath, changed);
    const checked = await service.checkVersion(filePath);
    expect(checked.exists).toBe(true);
    if (checked.exists) {
      expect(checked.version).toBe(hashContent(changed));
    }
  });
});

describe('createFileService save state machine', () => {
  it('saves when the baseline version matches disk and returns the new version', async () => {
    const filePath = path.join(tempDir, 'note.md');
    await writeFile(filePath, '# old\n', 'utf8');
    const service = createFileService();
    const opened = await service.read(filePath);

    const outcome = await service.save({
      filePath,
      text: '# new\n',
      encoding: opened.encoding,
      eol: opened.eol,
      baseline: { exists: true, version: opened.version },
    });

    expect(outcome.status).toBe('saved');
    if (outcome.status === 'saved') {
      const expectedBytes = Buffer.from('# new\n', 'utf8');
      expect(outcome.version).toBe(hashContent(expectedBytes));
      const stats = await stat(filePath);
      expect(outcome.mtimeMs).toBe(stats.mtimeMs);
      await expect(readFile(filePath, 'utf8')).resolves.toBe('# new\n');
      await expect(service.checkVersion(filePath)).resolves.toEqual({
        exists: true,
        version: outcome.version,
        mtimeMs: stats.mtimeMs,
      });
    }
    await expect(readdir(tempDir)).resolves.toEqual(['note.md']);
  });

  it('creates a new file when the baseline does not exist', async () => {
    const filePath = path.join(tempDir, 'created.md');
    const service = createFileService();

    const outcome = await service.save({
      filePath,
      text: 'hello\r\nworld',
      encoding: 'utf8',
      eol: 'crlf',
      baseline: { exists: false },
    });

    expect(outcome.status).toBe('saved');
    await expect(readFile(filePath, 'utf8')).resolves.toBe('hello\r\nworld');
    await expect(readdir(tempDir)).resolves.toEqual(['created.md']);
  });

  it('honors encoding and eol when writing', async () => {
    const filePath = path.join(tempDir, 'utf16.md');
    await writeFile(filePath, 'old', 'utf8');
    const service = createFileService();
    const opened = await service.read(filePath);

    const outcome = await service.save({
      filePath,
      text: 'line1\nline2',
      encoding: 'utf16le',
      eol: 'crlf',
      baseline: { exists: true, version: opened.version },
    });

    expect(outcome.status).toBe('saved');
    const bytes = await readFile(filePath);
    expect(bytes.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xfe]));
    const reread = await service.read(filePath);
    expect(reread.encoding).toBe('utf16le');
    expect(reread.eol).toBe('crlf');
    expect(reread.text).toBe('line1\r\nline2');
  });

  it('returns conflict without writing when disk changed externally after baseline', async () => {
    const filePath = path.join(tempDir, 'conflict.md');
    await writeFile(filePath, 'base', 'utf8');
    const service = createFileService();
    const opened = await service.read(filePath);
    const externalBytes = Buffer.from('external edit', 'utf8');
    await writeFile(filePath, externalBytes);
    const externalStats = await stat(filePath);

    const outcome = await service.save({
      filePath,
      text: 'local edit',
      encoding: opened.encoding,
      eol: opened.eol,
      baseline: { exists: true, version: opened.version },
    });

    expect(outcome).toEqual({
      status: 'conflict',
      currentVersion: hashContent(externalBytes),
      currentMtimeMs: externalStats.mtimeMs,
    });
    await expect(readFile(filePath, 'utf8')).resolves.toBe('external edit');
    await expect(readdir(tempDir)).resolves.toEqual(['conflict.md']);
  });

  it('overwrites an external change only when overwrite is true', async () => {
    const filePath = path.join(tempDir, 'overwrite.md');
    await writeFile(filePath, 'base', 'utf8');
    const service = createFileService();
    const opened = await service.read(filePath);
    await writeFile(filePath, 'external edit', 'utf8');

    const outcome = await service.save({
      filePath,
      text: 'local edit',
      encoding: opened.encoding,
      eol: opened.eol,
      baseline: { exists: true, version: opened.version },
      overwrite: true,
    });

    expect(outcome.status).toBe('saved');
    await expect(readFile(filePath, 'utf8')).resolves.toBe('local edit');
  });

  it('returns missing without recreating when the file was deleted externally', async () => {
    const filePath = path.join(tempDir, 'deleted.md');
    await writeFile(filePath, 'base', 'utf8');
    const service = createFileService();
    const opened = await service.read(filePath);
    await unlink(filePath);

    const outcome = await service.save({
      filePath,
      text: 'local edit',
      encoding: opened.encoding,
      eol: opened.eol,
      baseline: { exists: true, version: opened.version },
    });

    expect(outcome).toEqual({ status: 'missing' });
    await expect(service.checkVersion(filePath)).resolves.toEqual({ exists: false });
    await expect(readdir(tempDir)).resolves.toEqual([]);
  });

  it('recreates a deleted file only when recreate is true', async () => {
    const filePath = path.join(tempDir, 'recreated.md');
    await writeFile(filePath, 'base', 'utf8');
    const service = createFileService();
    const opened = await service.read(filePath);
    await unlink(filePath);

    const outcome = await service.save({
      filePath,
      text: 'recreated content',
      encoding: opened.encoding,
      eol: opened.eol,
      baseline: { exists: true, version: opened.version },
      recreate: true,
    });

    expect(outcome.status).toBe('saved');
    await expect(readFile(filePath, 'utf8')).resolves.toBe('recreated content');
  });

  it('returns conflict when creating onto an already existing path without overwrite', async () => {
    const filePath = path.join(tempDir, 'exists.md');
    const existingBytes = Buffer.from('already here', 'utf8');
    await writeFile(filePath, existingBytes);
    const stats = await stat(filePath);
    const service = createFileService();

    const outcome = await service.save({
      filePath,
      text: 'new doc',
      encoding: 'utf8',
      eol: 'lf',
      baseline: { exists: false },
    });

    expect(outcome).toEqual({
      status: 'conflict',
      currentVersion: hashContent(existingBytes),
      currentMtimeMs: stats.mtimeMs,
    });
    await expect(readFile(filePath, 'utf8')).resolves.toBe('already here');
    await expect(readdir(tempDir)).resolves.toEqual(['exists.md']);
  });

  it('overwrites an existing path with baseline.exists false only when overwrite is true', async () => {
    const filePath = path.join(tempDir, 'exists-overwrite.md');
    await writeFile(filePath, 'already here', 'utf8');
    const service = createFileService();

    const outcome = await service.save({
      filePath,
      text: 'replacement',
      encoding: 'utf8',
      eol: 'lf',
      baseline: { exists: false },
      overwrite: true,
    });

    expect(outcome.status).toBe('saved');
    await expect(readFile(filePath, 'utf8')).resolves.toBe('replacement');
  });

  it('maps write failures to SAVE_FAILED with the path', async () => {
    const filePath = path.join(tempDir, 'missing-dir', 'note.md');
    const service = createFileService();

    await expectAppError(
      () =>
        service.save({
          filePath,
          text: 'content',
          encoding: 'utf8',
          eol: 'lf',
          baseline: { exists: false },
        }),
      'SAVE_FAILED',
      filePath,
    );
  });
});
