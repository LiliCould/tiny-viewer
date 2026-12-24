import { describe, expect, it } from 'vitest';
import { AppError } from '../../src/shared/errors';
import { WindowRegistry } from '../../src/main/window/registry';
import type { WindowRecord } from '../../src/shared/types';

function workspaceRecord(overrides: Partial<WindowRecord> = {}): WindowRecord {
  return {
    id: 'window-workspace',
    kind: 'workspace',
    workspacePath: 'C:\\Notes\\Project',
    filePaths: ['C:\\Notes\\Project\\README.md'],
    allowedRoots: ['C:\\Notes\\Project'],
    ...overrides,
  };
}

function singleFileRecord(overrides: Partial<WindowRecord> = {}): WindowRecord {
  return {
    id: 'window-single',
    kind: 'single-file',
    workspacePath: null,
    filePaths: ['C:\\Notes\\draft.md'],
    allowedRoots: ['C:\\Notes'],
    ...overrides,
  };
}

describe('WindowRegistry', () => {
  it('registers workspace and single-file windows and returns defensive copies', () => {
    const registry = new WindowRegistry();
    const workspace = workspaceRecord();
    const single = singleFileRecord();

    registry.add(workspace);
    registry.add(single);

    expect(registry.list()).toEqual([workspace, single]);
    expect(registry.get('window-workspace')).toEqual(workspace);
    expect(registry.get('window-single')).toEqual(single);

    const fetched = registry.get('window-workspace');
    expect(fetched).not.toBe(workspace);
    fetched?.filePaths.push('C:\\Notes\\Project\\other.md');
    expect(registry.get('window-workspace')?.filePaths).toEqual(['C:\\Notes\\Project\\README.md']);
  });

  it('allows a welcome-page workspace window with no workspace and no files', () => {
    const registry = new WindowRegistry();
    const welcome: WindowRecord = {
      id: 'window-welcome',
      kind: 'workspace',
      workspacePath: null,
      filePaths: [],
      allowedRoots: [],
    };

    expect(registry.add(welcome)).toEqual(welcome);
    expect(registry.get('window-welcome')).toEqual(welcome);
    expect(registry.findByWorkspace('C:\\Notes')).toBeUndefined();
  });

  it('rejects a duplicate window id', () => {
    const registry = new WindowRegistry();
    registry.add(workspaceRecord());

    expect(() => registry.add(workspaceRecord({ workspacePath: 'C:\\Other' }))).toThrowError(
      AppError,
    );
    try {
      registry.add(workspaceRecord());
    } catch (error) {
      expect(error).toBeInstanceOf(AppError);
      expect((error as AppError).code).toBe('INVALID_PAYLOAD');
    }
    expect(registry.list()).toHaveLength(1);
  });

  it('rejects invalid single-file and workspace records with INVALID_PAYLOAD', () => {
    const registry = new WindowRegistry();

    expect(() =>
      registry.add(
        singleFileRecord({
          workspacePath: 'C:\\Notes',
          filePaths: ['C:\\Notes\\a.md'],
        }),
      ),
    ).toThrowError(AppError);

    expect(() =>
      registry.add(
        singleFileRecord({
          filePaths: ['C:\\Notes\\a.md', 'C:\\Notes\\b.md'],
        }),
      ),
    ).toThrowError(AppError);

    expect(() =>
      registry.add(
        workspaceRecord({
          workspacePath: '   ',
        }),
      ),
    ).toThrowError(AppError);

    expect(() =>
      registry.add(
        workspaceRecord({
          id: '',
        }),
      ),
    ).toThrowError(AppError);

    try {
      registry.add(singleFileRecord({ filePaths: ['a.md', 'b.md'] }));
    } catch (error) {
      expect((error as AppError).code).toBe('INVALID_PAYLOAD');
    }
    expect(registry.list()).toEqual([]);
  });

  it('finds workspace windows ignoring Windows case and slash differences', () => {
    const registry = new WindowRegistry();
    registry.add(workspaceRecord());

    expect(registry.findByWorkspace('c:/notes/project/')?.id).toBe('window-workspace');
    expect(registry.findByWorkspace('C:\\NOTES\\PROJECT')?.id).toBe('window-workspace');
    expect(registry.findByWorkspace('C:\\Notes\\Other')).toBeUndefined();
  });

  it('finds file windows ignoring Windows case and slash differences', () => {
    const registry = new WindowRegistry();
    registry.add(workspaceRecord());
    registry.add(singleFileRecord());

    expect(registry.findByFile('c:/notes/project/readme.MD')?.id).toBe('window-workspace');
    expect(registry.findByFile('C:\\notes\\DRAFT.md')?.id).toBe('window-single');
    expect(registry.findByFile('C:\\Notes\\missing.md')).toBeUndefined();
  });

  it('updates records and validates the merged result', () => {
    const registry = new WindowRegistry();
    registry.add(singleFileRecord());

    const updated = registry.update('window-single', {
      filePaths: ['C:\\Notes\\renamed.md'],
      allowedRoots: ['C:\\Notes'],
    });
    expect(updated.filePaths).toEqual(['C:\\Notes\\renamed.md']);

    expect(() =>
      registry.update('window-single', {
        workspacePath: 'C:\\Notes',
      }),
    ).toThrowError(AppError);
    expect(registry.get('window-single')?.workspacePath).toBeNull();

    expect(() =>
      registry.update('window-single', {
        filePaths: ['a.md', 'b.md'],
      }),
    ).toThrowError(AppError);
    expect(registry.get('window-single')?.filePaths).toEqual(['C:\\Notes\\renamed.md']);

    expect(() => registry.update('missing', { filePaths: [] })).toThrowError(AppError);
  });

  it('removes windows, clears focus, and updates allAllowedRoots', () => {
    const registry = new WindowRegistry();
    registry.add(
      workspaceRecord({
        allowedRoots: ['C:\\Notes\\Project', 'C:\\Shared'],
      }),
    );
    registry.add(
      singleFileRecord({
        allowedRoots: ['c:/notes/project/', 'C:\\Notes'],
      }),
    );
    registry.setFocused('window-workspace');

    expect(registry.allAllowedRoots().map((root) => root.toLowerCase())).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/notes[\\/]project$/),
        'c:\\shared',
        expect.stringMatching(/notes$/),
      ]),
    );
    expect(registry.allAllowedRoots()).toHaveLength(3);

    registry.remove('window-workspace');
    expect(registry.get('window-workspace')).toBeUndefined();
    expect(registry.findByWorkspace('c:/notes/project')).toBeUndefined();
    expect(registry.findByFile('c:/notes/project/readme.md')).toBeUndefined();
    expect(registry.focusedId).toBeNull();
    const remainingRoots = registry.allAllowedRoots().map((root) => root.toLowerCase());
    expect(remainingRoots).toEqual(
      expect.arrayContaining([
        expect.stringMatching(/notes[\\/]project$/),
        expect.stringMatching(/notes$/),
      ]),
    );
    expect(remainingRoots).not.toContain('c:\\shared');
    expect(remainingRoots).toHaveLength(2);

    registry.remove('window-single');
    expect(registry.list()).toEqual([]);
    expect(registry.allAllowedRoots()).toEqual([]);
  });

  it('tracks the focused window id through setter and method', () => {
    const registry = new WindowRegistry();
    registry.add(workspaceRecord());
    registry.add(singleFileRecord());

    expect(registry.focusedId).toBeNull();
    registry.focusedId = 'window-workspace';
    expect(registry.focusedId).toBe('window-workspace');
    registry.setFocused('window-single');
    expect(registry.focusedId).toBe('window-single');
    registry.focusedId = null;
    expect(registry.focusedId).toBeNull();

    expect(() => registry.setFocused('missing')).toThrowError(AppError);
  });
});
