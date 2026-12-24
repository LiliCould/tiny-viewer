import { describe, expect, it } from 'vitest';
import {
  decideOpen,
  parentFolder,
  pickInitialWindowKind,
  resolvePromptChoice,
  type CoordinatorDecision,
  type CoordinatorInput,
  type WindowSnapshot,
} from '../../src/main/open/coordinator';
import type { OpenChoice, PageMode, WindowKind } from '../../src/shared/types';

function workspaceWindow(
  id: string,
  workspacePath: string | null,
  filePaths: string[] = [],
): WindowSnapshot {
  return { id, kind: 'workspace', workspacePath, filePaths };
}

function singleFileWindow(id: string, filePaths: string[] = []): WindowSnapshot {
  return { id, kind: 'single-file', workspacePath: null, filePaths };
}

function input(overrides: Partial<CoordinatorInput> = {}): CoordinatorInput {
  return {
    windows: [],
    focusedWindowId: null,
    pageMode: 'multi-tab',
    target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
    ...overrides,
  };
}

describe('decideOpen', () => {
  describe('rule 1: folder target is rejected in single-page mode', () => {
    const cases: Array<{ name: string; windows: WindowSnapshot[] }> = [
      { name: 'no windows open', windows: [] },
      {
        name: 'a workspace window already binds the folder',
        windows: [workspaceWindow('w1', 'C:\\Notes\\Project')],
      },
      {
        name: 'a single-file window is focused',
        windows: [singleFileWindow('w1', ['C:\\Notes\\a.md'])],
      },
    ];

    it.each(cases)('rejects folder-requires-multi-tab when $name', ({ windows }) => {
      const decision = decideOpen(
        input({
          windows,
          focusedWindowId: windows[0]?.id ?? null,
          pageMode: 'single-page',
          target: { kind: 'folder', path: 'C:\\Notes\\Project' },
        }),
      );

      expect(decision).toEqual({ action: 'reject', reason: 'folder-requires-multi-tab' });
    });
  });

  describe('rule 2: folder already bound by a workspace window', () => {
    it('focuses the existing workspace window ignoring case and separators', () => {
      const decision = decideOpen(
        input({
          windows: [
            singleFileWindow('w0', ['C:\\Notes\\a.md']),
            workspaceWindow('w1', 'C:\\Notes\\Project', ['C:\\Notes\\Project\\a.md']),
            workspaceWindow('w2', 'C:\\Notes\\Other'),
          ],
          focusedWindowId: 'w2',
          target: { kind: 'folder', path: 'c:/notes/project/' },
        }),
      );

      expect(decision).toEqual({ action: 'focus-existing', windowId: 'w1' });
    });

    it('prefers focusing an existing bound workspace over opening in an empty focused window', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('bound', 'C:\\Notes\\Project'),
            workspaceWindow('welcome', null),
          ],
          focusedWindowId: 'welcome',
          target: { kind: 'folder', path: 'C:\\NOTES\\PROJECT' },
        }),
      );

      expect(decision).toEqual({ action: 'focus-existing', windowId: 'bound' });
    });

    it('ignores single-file windows when looking for a bound workspace', () => {
      const decision = decideOpen(
        input({
          windows: [singleFileWindow('single', ['C:\\Notes\\Project\\a.md'])],
          focusedWindowId: 'single',
          target: { kind: 'folder', path: 'C:\\Notes\\Project' },
        }),
      );

      expect(decision).toEqual({ action: 'prompt' });
    });
  });

  describe('rule 3: file already opened by any window', () => {
    it('focuses the owning workspace window and returns the stored file path', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('w1', 'C:\\Notes\\Project', [
              'C:\\Notes\\Project\\README.md',
              'C:\\Notes\\Project\\a.md',
            ]),
            workspaceWindow('w2', 'C:\\Notes\\Other'),
          ],
          focusedWindowId: 'w2',
          target: { kind: 'file', path: 'c:/notes/project/A.MD' },
        }),
      );

      expect(decision).toEqual({
        action: 'focus-existing',
        windowId: 'w1',
        filePath: 'C:\\Notes\\Project\\a.md',
      });
    });

    it('focuses the owning single-file window even when a workspace window is focused', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('w1', 'C:\\Notes\\Project'),
            singleFileWindow('w2', ['C:\\Notes\\draft.md']),
          ],
          focusedWindowId: 'w1',
          target: { kind: 'file', path: 'c:\\notes\\DRAFT.MD' },
        }),
      );

      expect(decision).toEqual({
        action: 'focus-existing',
        windowId: 'w2',
        filePath: 'C:\\Notes\\draft.md',
      });
    });

    it('takes precedence over opening in an empty focused welcome window', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('existing', 'C:\\Notes\\Project', ['C:\\Notes\\Project\\a.md']),
            workspaceWindow('welcome', null),
          ],
          focusedWindowId: 'welcome',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      );

      expect(decision).toEqual({
        action: 'focus-existing',
        windowId: 'existing',
        filePath: 'C:\\Notes\\Project\\a.md',
      });
    });

    it('focuses an already opened file even under single-page mode when it lives in an old workspace window', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('old', 'C:\\Notes\\Project', ['C:\\Notes\\Project\\a.md']),
            singleFileWindow('current', []),
          ],
          focusedWindowId: 'current',
          pageMode: 'single-page',
          target: { kind: 'file', path: 'C:\\NOTES\\PROJECT\\A.MD' },
        }),
      );

      expect(decision).toEqual({
        action: 'focus-existing',
        windowId: 'old',
        filePath: 'C:\\Notes\\Project\\a.md',
      });
    });
  });

  describe('rule 4: multi-tab file whose parent folder is bound', () => {
    it('opens directly in the workspace window that binds the parent folder', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('project', 'C:\\Notes\\Project', ['C:\\Notes\\Project\\README.md']),
            workspaceWindow('other', 'C:\\Notes\\Other'),
          ],
          focusedWindowId: 'other',
          pageMode: 'multi-tab',
          target: { kind: 'file', path: 'c:/notes/project/a.md' },
        }),
      );

      expect(decision).toEqual({ action: 'open-direct', windowId: 'project' });
    });

    it('opens directly even when the workspace window has background tabs', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('project', 'C:\\Notes\\Project', [
              'C:\\Notes\\Project\\a.md',
              'C:\\Notes\\Project\\b.md',
            ]),
          ],
          focusedWindowId: 'project',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\c.md' },
        }),
      );

      expect(decision).toEqual({ action: 'open-direct', windowId: 'project' });
    });

    it('opens nested files inside a bound workspace directly in that workspace window', () => {
      const decision = decideOpen(
        input({
          windows: [workspaceWindow('project', 'C:\\Notes\\Project', ['C:\\Notes\\Project\\a.md'])],
          focusedWindowId: 'project',
          pageMode: 'multi-tab',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\sub\\nested.md' },
        }),
      );

      expect(decision).toEqual({ action: 'open-direct', windowId: 'project' });
    });

    it('opens a nested file directly in the most specific nested workspace binding', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('outer', 'C:\\Notes', ['C:\\Notes\\a.md']),
            workspaceWindow('inner', 'C:\\Notes\\Project', ['C:\\Notes\\Project\\a.md']),
          ],
          focusedWindowId: 'outer',
          pageMode: 'multi-tab',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\sub\\nested.md' },
        }),
      );

      expect(decision).toEqual({ action: 'open-direct', windowId: 'inner' });
    });

    it('does not match a sibling folder sharing a name prefix', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('project', 'C:\\Notes\\Project', ['C:\\Notes\\Project\\a.md']),
            workspaceWindow('other', 'C:\\Notes\\Other', ['C:\\Notes\\Other\\b.md']),
          ],
          focusedWindowId: 'other',
          pageMode: 'multi-tab',
          target: { kind: 'file', path: 'C:\\Notes\\Project2\\a.md' },
        }),
      );

      expect(decision).toEqual({ action: 'prompt' });
    });

    it('does not apply in single-page mode', () => {
      const decision = decideOpen(
        input({
          windows: [
            workspaceWindow('old', 'C:\\Notes\\Project', ['C:\\Notes\\Project\\README.md']),
            singleFileWindow('current', ['C:\\Notes\\current.md']),
          ],
          focusedWindowId: 'current',
          pageMode: 'single-page',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      );

      expect(decision).toEqual({ action: 'prompt' });
    });
  });

  describe('rule 5: no focused window', () => {
    it.each<PageMode>(['multi-tab', 'single-page'])(
      'creates a window for a new file when focusedWindowId is null in %s mode',
      (pageMode) => {
        const decision = decideOpen(
          input({
            windows: [],
            focusedWindowId: null,
            pageMode,
            target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
          }),
        );

        expect(decision).toEqual({ action: 'create-window' });
      },
    );

    it('creates a window for a new folder in multi-tab mode', () => {
      const decision = decideOpen(
        input({
          windows: [],
          focusedWindowId: null,
          target: { kind: 'folder', path: 'C:\\Notes\\Project' },
        }),
      );

      expect(decision).toEqual({ action: 'create-window' });
    });

    it('creates a window when the focused window id does not exist', () => {
      const decision = decideOpen(
        input({
          windows: [workspaceWindow('w1', null)],
          focusedWindowId: 'missing',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      );

      expect(decision).toEqual({ action: 'create-window' });
    });
  });

  describe('rule 6: focused empty window of the target type opens directly', () => {
    it('opens a folder directly in an empty welcome workspace window', () => {
      const decision = decideOpen(
        input({
          windows: [workspaceWindow('welcome', null)],
          focusedWindowId: 'welcome',
          pageMode: 'multi-tab',
          target: { kind: 'folder', path: 'C:\\Notes\\Project' },
        }),
      );

      expect(decision).toEqual({ action: 'open-direct', windowId: 'welcome' });
    });

    it('opens a file directly in an empty welcome workspace window in multi-tab mode', () => {
      const decision = decideOpen(
        input({
          windows: [workspaceWindow('welcome', null)],
          focusedWindowId: 'welcome',
          pageMode: 'multi-tab',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      );

      expect(decision).toEqual({ action: 'open-direct', windowId: 'welcome' });
    });

    it('opens a file directly in an empty single-file window in single-page mode', () => {
      const decision = decideOpen(
        input({
          windows: [singleFileWindow('single', [])],
          focusedWindowId: 'single',
          pageMode: 'single-page',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      );

      expect(decision).toEqual({ action: 'open-direct', windowId: 'single' });
    });
  });

  describe('rule 7: changing focused window content or type prompts', () => {
    const promptCases: Array<{
      name: string;
      input: CoordinatorInput;
      expected?: CoordinatorDecision;
    }> = [
      {
        name: 'multi-tab focused workspace is bound to another workspace when opening a folder',
        input: input({
          windows: [workspaceWindow('w1', 'C:\\Notes\\Other', ['C:\\Notes\\Other\\a.md'])],
          focusedWindowId: 'w1',
          pageMode: 'multi-tab',
          target: { kind: 'folder', path: 'C:\\Notes\\Project' },
        }),
      },
      {
        name: 'multi-tab focused workspace is bound to another workspace when opening a file',
        input: input({
          windows: [workspaceWindow('w1', 'C:\\Notes\\Other')],
          focusedWindowId: 'w1',
          pageMode: 'multi-tab',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      },
      {
        name: 'multi-tab focused welcome window already has open files',
        input: input({
          windows: [workspaceWindow('w1', null, ['C:\\Notes\\a.md'])],
          focusedWindowId: 'w1',
          pageMode: 'multi-tab',
          target: { kind: 'folder', path: 'C:\\Notes\\Project' },
        }),
      },
      {
        name: 'multi-tab focused window is a legacy empty single-file window (type mismatch)',
        input: input({
          windows: [singleFileWindow('w1', [])],
          focusedWindowId: 'w1',
          pageMode: 'multi-tab',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      },
      {
        name: 'multi-tab focused window is a legacy single-file window when opening a folder',
        input: input({
          windows: [singleFileWindow('w1', ['C:\\Notes\\a.md'])],
          focusedWindowId: 'w1',
          pageMode: 'multi-tab',
          target: { kind: 'folder', path: 'C:\\Notes\\Project' },
        }),
      },
      {
        name: 'single-page focused single-file window already holds a file',
        input: input({
          windows: [singleFileWindow('w1', ['C:\\Notes\\a.md'])],
          focusedWindowId: 'w1',
          pageMode: 'single-page',
          target: { kind: 'file', path: 'C:\\Notes\\b.md' },
        }),
      },
      {
        name: 'single-page focused legacy workspace window is a type mismatch',
        input: input({
          windows: [workspaceWindow('old', null)],
          focusedWindowId: 'old',
          pageMode: 'single-page',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      },
      {
        name: 'single-page focused legacy workspace window with content is a type mismatch',
        input: input({
          windows: [workspaceWindow('old', 'C:\\Notes\\Old', ['C:\\Notes\\Old\\a.md'])],
          focusedWindowId: 'old',
          pageMode: 'single-page',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      },
    ];

    it.each(promptCases)('prompts when $name', ({ input: caseInput, expected }) => {
      expect(decideOpen(caseInput)).toEqual(expected ?? { action: 'prompt' });
    });
  });

  describe('renderer-local untitled documents make windows non-empty', () => {
    it('prompts for a folder opened from a welcome workspace with local documents', () => {
      const windows: WindowSnapshot[] = [
        { ...workspaceWindow('welcome', null), hasLocalDocuments: true },
      ];
      const decision = decideOpen(
        input({
          windows,
          focusedWindowId: 'welcome',
          target: { kind: 'folder', path: 'C:\\Notes\\Project' },
        }),
      );

      expect(decision).toEqual({ action: 'prompt' });
    });

    it('prompts for a file opened in a single-page window with local documents', () => {
      const windows: WindowSnapshot[] = [
        { ...singleFileWindow('single', []), hasLocalDocuments: true },
      ];
      const decision = decideOpen(
        input({
          windows,
          focusedWindowId: 'single',
          pageMode: 'single-page',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      );

      expect(decision).toEqual({ action: 'prompt' });
    });

    it('still opens directly when local documents are absent', () => {
      const windows: WindowSnapshot[] = [
        { ...singleFileWindow('single', []), hasLocalDocuments: false },
      ];
      const decision = decideOpen(
        input({
          windows,
          focusedWindowId: 'single',
          pageMode: 'single-page',
          target: { kind: 'file', path: 'C:\\Notes\\Project\\a.md' },
        }),
      );

      expect(decision).toEqual({ action: 'open-direct', windowId: 'single' });
    });
  });

  it('is deterministic and does not mutate the input snapshots', () => {
    const windows = [
      workspaceWindow('project', 'C:\\Notes\\Project', ['C:\\Notes\\Project\\a.md']),
    ];
    const before = JSON.parse(JSON.stringify(windows)) as WindowSnapshot[];
    const caseInput = input({
      windows,
      focusedWindowId: 'project',
      target: { kind: 'file', path: 'C:\\Notes\\Project\\b.md' },
    });

    const first = decideOpen(caseInput);
    const second = decideOpen(caseInput);

    expect(first).toEqual(second);
    expect(windows).toEqual(before);
  });
});

describe('resolvePromptChoice', () => {
  const cases: Array<[OpenChoice, ReturnType<typeof resolvePromptChoice>]> = [
    ['current-window', 'confirm-then-open-current'],
    ['new-window', 'open-new-window'],
    ['cancel', 'cancel'],
  ];

  it.each(cases)('maps %s to %s', (choice, expected) => {
    expect(resolvePromptChoice(choice)).toBe(expected);
  });
});

describe('pickInitialWindowKind', () => {
  const cases: Array<[PageMode, WindowKind]> = [
    ['multi-tab', 'workspace'],
    ['single-page', 'single-file'],
  ];

  it.each(cases)('maps %s to %s', (pageMode, expected) => {
    expect(pickInitialWindowKind(pageMode)).toBe(expected);
  });
});

describe('parentFolder', () => {
  it('returns the containing folder for Windows-style paths', () => {
    expect(parentFolder('C:\\Notes\\Project\\a.md')).toBe('C:\\Notes\\Project');
    expect(parentFolder('C:/Notes/Project/中文 空格.md')).toBe('C:\\Notes\\Project');
    expect(parentFolder('C:\\Notes\\Project\\sub\\nested.md')).toBe('C:\\Notes\\Project\\sub');
  });

  it('returns the drive root for a file at the root', () => {
    expect(parentFolder('C:\\a.md')).toBe('C:\\');
  });
});
