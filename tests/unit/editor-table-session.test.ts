// @vitest-environment jsdom
import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorController } from '../../src/renderer/editor/EditorController';
import { setCell } from '../../src/renderer/editor/table/tableModel';
import { saveDocument } from '../../src/renderer/features/documents/saveDocument';
import { createDocumentStore } from '../../src/renderer/stores/documentStore';

const views: EditorView[] = [];

afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy();
  }
});

function createController(doc = 'before\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\nafter') {
  const controller = new EditorController();
  const view = new EditorView();
  views.push(view);
  controller.attach(view);
  controller.createDocument('a', doc);
  controller.activate('a');
  const from = doc.indexOf('| a');
  const to = doc.lastIndexOf('| 2 |') + '| 2 |'.length;
  return { controller, view, doc, from, to };
}

describe('EditorController table sessions', () => {
  it('replaces only the active table block and keeps undo history', () => {
    const { controller, view, from, to } = createController();
    controller.openTableEditor({ from, to });
    const session = controller.getTableSession();
    expect(session?.model.header).toEqual(['a', 'b']);

    controller.updateTableSessionModel(setCell(session!.model, 1, 0, '9'));
    const text = controller.getText('a');
    expect(text).toContain('before\n\n');
    expect(text).toContain('\n\nafter');
    expect(text).toContain('| 9   | 2   |');
    expect(controller.getTableSession()?.range.to).toBeGreaterThan(from);

    expect(undo(view)).toBe(true);
    expect(controller.getText('a')).toContain('| 1 | 2 |');
  });

  it('formats the active table and moves the cursor to source mode start', () => {
    const doc = '|a|b|\n|-|-|\n|1|2|';
    const { controller, view } = createController(doc);
    controller.openTableEditor({ from: 0, to: doc.length });
    const focusSpy = vi.spyOn(view, 'focus');
    expect(controller.formatActiveTableAndFocusSource()).toBe(true);
    expect(controller.getTableSession()).toBeNull();
    expect(controller.getText('a')).toBe('| a   | b   |\n| --- | --- |\n| 1   | 2   |');
    expect(view.state.selection.main.head).toBe(0);
    expect(focusSpy).toHaveBeenCalled();
  });

  it('flushes before reset, destroy, mode switch and tab activation', () => {
    const { controller, from, to } = createController();
    controller.createDocument('b', 'other');
    controller.activate('a');
    const flush = vi.fn();
    const unregister = controller.registerTableFlush('a', flush);
    controller.openTableEditor({ from, to });
    controller.setMode('a', 'source');
    expect(flush).toHaveBeenCalledTimes(1);
    expect(controller.getTableSession()).toBeNull();

    controller.setMode('a', 'edit');
    controller.openTableEditor({ from, to });
    controller.activate('b');
    expect(flush).toHaveBeenCalledTimes(3);
    expect(controller.getTableSession()).toBeNull();

    controller.activate('a');
    controller.flushDocument('a');
    expect(flush).toHaveBeenCalledTimes(4);
    unregister();
    controller.flushAll();
    expect(flush).toHaveBeenCalledTimes(4);

    const destroyFlush = vi.fn();
    controller.registerTableFlush('a', destroyFlush);
    controller.openTableEditor({ from, to });
    controller.destroyDocument('a');
    expect(destroyFlush).toHaveBeenCalledTimes(1);
    expect(controller.getTableSession()).toBeNull();
  });

  it('notifies session subscribers and flushes through saveDocument', async () => {
    const { controller, from, to } = createController();
    const listener = vi.fn();
    controller.subscribeTableSession(listener);
    controller.openTableEditor({ from, to });
    expect(listener).toHaveBeenLastCalledWith(expect.objectContaining({ docId: 'a' }));
    controller.closeTableEditor();
    expect(listener).toHaveBeenLastCalledWith(null);

    const order: string[] = [];
    const store = createDocumentStore();
    store.getState().addDocument({
      id: 'doc-1',
      kind: 'file',
      filePath: 'C:\\Notes\\a.md',
      title: 'a.md',
      dirty: true,
      baselineVersion: 'v1',
      encoding: 'utf8',
      eol: 'lf',
      mode: 'edit',
      conflict: null,
      missing: false,
    });
    const result = await saveDocument('doc-1', {
      api: {
        file: {
          save: vi.fn(async () => {
            order.push('save');
            return { status: 'saved' as const, version: 'v2', mtimeMs: 2 };
          }),
          saveAs: vi.fn(),
        },
        dialog: { saveFile: vi.fn() },
      } as never,
      store,
      controller: {
        flushDocument: vi.fn(() => order.push('flush')),
        getText: vi.fn(() => {
          order.push('get');
          return 'text';
        }),
      },
      requestOverwriteConfirm: vi.fn(async () => true),
    });
    expect(result.status).toBe('saved');
    expect(order).toEqual(['flush', 'get', 'save']);
  });
});
