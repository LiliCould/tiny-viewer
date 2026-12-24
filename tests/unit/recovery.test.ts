import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { classifyRecovery } from '../../src/main/recovery/classify';
import { createRecoveryStore } from '../../src/main/recovery/store';
import { RECOVERY_SCHEMA_VERSION } from '../../src/shared/constants/storage';
import { AppError } from '../../src/shared/errors';
import { RecoveryDraftSchema, type RecoveryDraft } from '../../src/shared/schemas/recovery';
import { recoveryWriteDraftRequestSchema } from '../../src/shared/schemas/ipc';

let tempDir: string;
let recoveryDir: string;

beforeEach(async () => {
  tempDir = await mkdtemp(path.join(os.tmpdir(), 'tiny-viewer-recovery-'));
  recoveryDir = path.join(tempDir, 'recovery');
});

afterEach(async () => {
  await rm(tempDir, { recursive: true, force: true });
});

function makeDraft(overrides: Partial<RecoveryDraft> = {}): RecoveryDraft {
  return {
    schemaVersion: RECOVERY_SCHEMA_VERSION,
    id: 'draft-1',
    filePath: 'C:\\notes\\笔记.md',
    title: '笔记',
    text: '# 标题\n\n正文',
    encoding: 'utf8',
    eol: 'lf',
    baselineVersion: 'hash-1',
    updatedAt: 1_700_000_000_000,
    ...overrides,
  };
}

async function expectRecoveryError(action: () => Promise<unknown>): Promise<void> {
  let caught: unknown;
  try {
    await action();
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AppError);
  expect((caught as AppError).code).toBe('RECOVERY_INVALID');
}

describe('createRecoveryStore', () => {
  it('round-trips write, list, load and discard', async () => {
    const store = createRecoveryStore(recoveryDir);
    const draft = makeDraft();

    await store.write(draft);

    await expect(store.load(draft.id)).resolves.toEqual(draft);
    await expect(store.list()).resolves.toEqual([draft]);
    await expect(readFile(path.join(recoveryDir, `${draft.id}.json`), 'utf8')).resolves.toBe(
      JSON.stringify(draft),
    );

    await store.discard(draft.id);

    await expect(store.load(draft.id)).resolves.toBeNull();
    await expect(store.list()).resolves.toEqual([]);
    await expect(readdir(recoveryDir)).resolves.toEqual([]);
  });

  it('overwrites an existing draft atomically and leaves no temporary files', async () => {
    const store = createRecoveryStore(recoveryDir);
    await store.write(makeDraft({ text: 'first', updatedAt: 1 }));
    const updated = makeDraft({ text: 'second', updatedAt: 2 });

    await store.write(updated);

    await expect(store.load(updated.id)).resolves.toEqual(updated);
    await expect(readdir(recoveryDir)).resolves.toEqual([`${updated.id}.json`]);
  });

  it('lists drafts sorted by updatedAt ascending', async () => {
    const store = createRecoveryStore(recoveryDir);
    const newest = makeDraft({ id: 'newest', updatedAt: 300 });
    const oldest = makeDraft({ id: 'oldest', updatedAt: 100 });
    const middle = makeDraft({ id: 'middle', updatedAt: 200 });

    await store.write(newest);
    await store.write(oldest);
    await store.write(middle);

    await expect(store.list()).resolves.toEqual([oldest, middle, newest]);
  });

  it('returns an empty list and null load when storage does not exist', async () => {
    const store = createRecoveryStore(path.join(tempDir, 'missing'));

    await expect(store.list()).resolves.toEqual([]);
    await expect(store.load('draft-1')).resolves.toBeNull();
    await expect(store.discard('draft-1')).resolves.toBeUndefined();
  });

  it('ignores corrupt JSON, missing fields and unknown schemaVersion while logging errors', async () => {
    const logError = vi.fn();
    const store = createRecoveryStore(recoveryDir, logError);
    await store.write(makeDraft({ id: 'valid', updatedAt: 1 }));
    await writeFile(path.join(recoveryDir, 'corrupt.json'), '{ not json', 'utf8');
    await writeFile(
      path.join(recoveryDir, 'missing-fields.json'),
      JSON.stringify({ schemaVersion: RECOVERY_SCHEMA_VERSION, id: 'missing-fields' }),
      'utf8',
    );
    const unknownVersion = {
      ...makeDraft({ id: 'unknown-version', updatedAt: 2 }),
      schemaVersion: RECOVERY_SCHEMA_VERSION + 1,
    };
    await writeFile(
      path.join(recoveryDir, 'unknown-version.json'),
      JSON.stringify(unknownVersion),
      'utf8',
    );
    await writeFile(path.join(recoveryDir, 'notes.txt'), 'ignored', 'utf8');

    const listed = await store.list();

    expect(listed.map((draft) => draft.id)).toEqual(['valid']);
    expect(logError).toHaveBeenCalledTimes(3);
    await expect(store.load('corrupt')).resolves.toBeNull();
    await expect(store.load('missing-fields')).resolves.toBeNull();
    await expect(store.load('unknown-version')).resolves.toBeNull();
    expect(logError).toHaveBeenCalledTimes(6);
  });

  it('keeps working when logError itself throws', async () => {
    const store = createRecoveryStore(recoveryDir, () => {
      throw new Error('logger failed');
    });
    await store.write(makeDraft({ id: 'valid', updatedAt: 1 }));
    await writeFile(path.join(recoveryDir, 'broken.json'), 'oops', 'utf8');

    await expect(store.list()).resolves.toHaveLength(1);
  });

  it('rejects path traversal ids for write, load and discard', async () => {
    const store = createRecoveryStore(recoveryDir);

    await expectRecoveryError(() => store.write(makeDraft({ id: '../x' })));
    await expectRecoveryError(() => store.load('../x'));
    await expectRecoveryError(() => store.discard('../x'));

    await expect(readdir(tempDir)).resolves.toEqual([]);
  });

  it('rejects ids with separators or blank values', async () => {
    const store = createRecoveryStore(recoveryDir);

    for (const id of ['', 'a/b', 'a\\b', '..', '.hidden', 'a..b', 'has space']) {
      await expectRecoveryError(() => store.load(id));
    }
    await expect(readdir(tempDir)).resolves.toEqual([]);
  });

  it('rejects a mismatched schemaVersion in the schema, store write and IPC request schema', async () => {
    const store = createRecoveryStore(recoveryDir);
    const mismatched = { ...makeDraft(), schemaVersion: RECOVERY_SCHEMA_VERSION + 1 };

    expect(RecoveryDraftSchema.safeParse(mismatched).success).toBe(false);
    expect(recoveryWriteDraftRequestSchema.safeParse(mismatched).success).toBe(false);
    expect(recoveryWriteDraftRequestSchema.safeParse(makeDraft()).success).toBe(true);

    await expectRecoveryError(() => store.write(mismatched as RecoveryDraft));

    await expect(readdir(recoveryDir)).rejects.toMatchObject({ code: 'ENOENT' });
    await expect(store.list()).resolves.toEqual([]);
  });

  it('accepts UUID draft ids', async () => {
    const store = createRecoveryStore(recoveryDir);
    const draft = makeDraft({ id: '0f8fad5b-d9cb-469f-a165-70867728950e' });

    await store.write(draft);

    await expect(store.load(draft.id)).resolves.toEqual(draft);
  });
});

describe('classifyRecovery', () => {
  const diskExisting = { exists: true as const, version: 'hash-1', mtimeMs: 10 };

  it('classifies unsaved drafts without a filePath even if disk is missing', () => {
    expect(classifyRecovery({ filePath: null, baselineVersion: null }, { exists: false })).toBe(
      'unsaved',
    );
    expect(classifyRecovery({ filePath: null, baselineVersion: 'hash-1' }, diskExisting)).toBe(
      'unsaved',
    );
  });

  it('classifies missing files when the disk file no longer exists', () => {
    expect(
      classifyRecovery(
        { filePath: 'C:\\notes\\a.md', baselineVersion: 'hash-1' },
        { exists: false },
      ),
    ).toBe('missing');
    expect(
      classifyRecovery({ filePath: 'C:\\notes\\a.md', baselineVersion: null }, { exists: false }),
    ).toBe('missing');
  });

  it('classifies normal-dirty when the baseline matches the disk version', () => {
    expect(
      classifyRecovery({ filePath: 'C:\\notes\\a.md', baselineVersion: 'hash-1' }, diskExisting),
    ).toBe('normal-dirty');
  });

  it('classifies conflict when the disk version differs from baseline', () => {
    expect(
      classifyRecovery({ filePath: 'C:\\notes\\a.md', baselineVersion: 'hash-old' }, diskExisting),
    ).toBe('conflict');
  });

  it('classifies drafts with a null baselineVersion as conflict when the file exists', () => {
    expect(
      classifyRecovery({ filePath: 'C:\\notes\\a.md', baselineVersion: null }, diskExisting),
    ).toBe('conflict');
  });
});
