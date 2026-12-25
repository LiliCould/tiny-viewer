// @vitest-environment jsdom
import { undo } from '@codemirror/commands';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorController } from '../../src/renderer/editor/EditorController';

const views: EditorView[] = [];

afterEach(() => {
  for (const view of views) {
    view.destroy();
  }
  views.length = 0;
});

function createAttachedController(onDirty = vi.fn<(docId: string) => void>()) {
  const controller = new EditorController({ onDirty });
  const view = new EditorView();
  views.push(view);
  controller.attach(view);
  return { controller, view, onDirty };
}

describe('EditorController', () => {
  it('creates documents without marking them dirty or notifying changes', () => {
    const { controller, view, onDirty } = createAttachedController();

    controller.createDocument('a', 'alpha');
    controller.createDocument('b', 'beta');
    controller.activate('a');

    expect(controller.hasDocument('a')).toBe(true);
    expect(controller.hasDocument('b')).toBe(true);
    expect(controller.getText('a')).toBe('alpha');
    expect(controller.getText('b')).toBe('beta');
    expect(view.state.doc.toString()).toBe('alpha');
    expect(onDirty).not.toHaveBeenCalled();
  });

  it('keeps text, selection and undo stacks independent across tabs', () => {
    const { controller, view, onDirty } = createAttachedController();
    controller.createDocument('a', 'alpha');
    controller.createDocument('b', 'beta');
    controller.activate('a');

    view.dispatch({ changes: { from: 5, insert: ' one' }, userEvent: 'input' });
    expect(controller.getText('a')).toBe('alpha one');
    expect(onDirty).toHaveBeenLastCalledWith('a');

    controller.activate('b');
    view.dispatch({ changes: { from: 4, insert: ' two' }, userEvent: 'input' });
    expect(controller.getText('b')).toBe('beta two');
    expect(controller.getText('a')).toBe('alpha one');
    expect(onDirty).toHaveBeenLastCalledWith('b');

    controller.activate('a');
    expect(view.state.doc.toString()).toBe('alpha one');
    view.dispatch({ selection: { anchor: 2 } });
    controller.activate('b');
    expect(view.state.doc.toString()).toBe('beta two');
    view.dispatch({ selection: { anchor: 4 } });

    controller.activate('a');
    expect(view.state.selection.main.head).toBe(2);
    expect(undo(view)).toBe(true);
    expect(controller.getText('a')).toBe('alpha');
    expect(controller.getText('b')).toBe('beta two');

    controller.activate('b');
    expect(view.state.selection.main.head).toBe(4);
    expect(undo(view)).toBe(true);
    expect(controller.getText('b')).toBe('beta');
    expect(controller.getText('a')).toBe('alpha');
  });

  it('preserves selection when activating the already active document again', () => {
    const { controller, view } = createAttachedController();
    controller.createDocument('a', 'alpha');
    controller.activate('a');
    view.dispatch({ selection: { anchor: 3 } });

    controller.activate('a');

    expect(view.state.selection.main.head).toBe(3);
    controller.activate('a');
    expect(view.state.selection.main.head).toBe(3);
  });

  it('replaces text without polluting other documents and only marks dirty when requested', () => {
    const { controller, view, onDirty } = createAttachedController();
    controller.createDocument('a', 'alpha');
    controller.createDocument('b', 'beta');
    controller.activate('a');
    onDirty.mockClear();

    controller.replaceText('b', 'replaced');
    expect(controller.getText('b')).toBe('replaced');
    expect(controller.getText('a')).toBe('alpha');
    expect(onDirty).toHaveBeenCalledTimes(1);
    expect(onDirty).toHaveBeenCalledWith('b');

    controller.replaceText('a', 'silent', { suppressDirty: true });
    expect(controller.getText('a')).toBe('silent');
    expect(view.state.doc.toString()).toBe('silent');
    expect(onDirty).toHaveBeenCalledTimes(1);

    controller.replaceText('a', 'loud');
    expect(controller.getText('a')).toBe('loud');
    expect(view.state.doc.toString()).toBe('loud');
    expect(onDirty).toHaveBeenCalledTimes(2);
    expect(onDirty).toHaveBeenLastCalledWith('a');
  });

  it('resetText replaces content silently with a fresh state and clears undo history', () => {
    const { controller, view, onDirty } = createAttachedController();
    controller.createDocument('a', 'alpha');
    controller.activate('a');
    view.dispatch({ changes: { from: 5, insert: ' edit' }, userEvent: 'input' });
    onDirty.mockClear();

    controller.resetText('a', 'disk content');

    expect(controller.getText('a')).toBe('disk content');
    expect(view.state.doc.toString()).toBe('disk content');
    expect(onDirty).not.toHaveBeenCalled();
    expect(undo(view)).toBe(false);
    expect(controller.getText('a')).toBe('disk content');
  });

  it('destroys a document so it can no longer be read and activates remaining tabs', () => {
    const { controller, view } = createAttachedController();
    controller.createDocument('a', 'alpha');
    controller.createDocument('b', 'beta');
    controller.activate('a');

    controller.destroyDocument('a');
    expect(controller.hasDocument('a')).toBe(false);
    expect(() => controller.getText('a')).toThrow();
    expect(controller.getText('b')).toBe('beta');

    controller.activate('b');
    expect(view.state.doc.toString()).toBe('beta');
  });

  it('loads the already active document when attached later and focuses the view', () => {
    const controller = new EditorController();
    controller.createDocument('a', 'alpha');
    controller.activate('a');

    const view = new EditorView();
    views.push(view);
    controller.attach(view);
    expect(view.state.doc.toString()).toBe('alpha');

    const focusSpy = vi.spyOn(view, 'focus');
    controller.focus();
    expect(focusSpy).toHaveBeenCalledTimes(1);
  });

  it('tracks per-document modes and switches edit/source without rebuilding state or losing undo', () => {
    const { controller, view } = createAttachedController();
    controller.createDocument('a', 'alpha');
    controller.createDocument('b', 'beta');
    controller.activate('a');

    expect(controller.getMode('a')).toBe('edit');
    view.dispatch({ changes: { from: 5, insert: ' one' }, userEvent: 'input' });
    view.dispatch({ selection: { anchor: 2 } });

    controller.setMode('a', 'source');
    expect(controller.getMode('a')).toBe('source');
    expect(view.state.selection.main.head).toBe(2);
    expect(undo(view)).toBe(true);
    expect(controller.getText('a')).toBe('alpha');

    controller.setMode('b', 'read');
    controller.activate('b');
    expect(controller.getMode('b')).toBe('read');
    expect(controller.getText('b')).toBe('beta');

    controller.activate('a');
    expect(controller.getMode('a')).toBe('source');
    expect(view.state.doc.toString()).toBe('alpha');
  });

  it('restores the source-line scroll anchor after switching between edit and source', () => {
    const { controller, view } = createAttachedController();
    controller.createDocument('a', 'one\ntwo\nthree');
    controller.activate('a');
    controller.setScrollAnchor('a', 1);
    view.dispatch({ selection: { anchor: 6 } });

    controller.setMode('a', 'source');
    const dispatchSpy = vi.spyOn(view, 'dispatch');
    controller.restoreScrollAnchor('a');
    expect(dispatchSpy).toHaveBeenCalledTimes(1);
    expect(view.state.selection.main.head).toBe(6);

    dispatchSpy.mockClear();
    controller.restoreScrollAnchor('a');
    expect(dispatchSpy).not.toHaveBeenCalled();
  });

  it('preserves undo history across read-mode detach and reattach', () => {
    const controller = new EditorController();
    const firstView = new EditorView();
    controller.attach(firstView);
    controller.createDocument('a', 'alpha');
    controller.activate('a');
    firstView.dispatch({ changes: { from: 5, insert: ' one' }, userEvent: 'input' });

    controller.setMode('a', 'read');
    controller.detach(firstView);
    firstView.destroy();

    controller.setMode('a', 'edit');
    const secondView = new EditorView();
    views.push(secondView);
    controller.attach(secondView);

    expect(secondView.state.doc.toString()).toBe('alpha one');
    expect(undo(secondView)).toBe(true);
    expect(controller.getText('a')).toBe('alpha');
  });

  it('notifies document change subscribers for edits, replaceText and resetText', () => {
    const { controller, view } = createAttachedController();
    const listener = vi.fn();
    controller.subscribeDocumentChanges(listener);
    controller.createDocument('a', 'alpha');
    controller.createDocument('b', 'beta');
    controller.activate('a');
    listener.mockClear();

    view.dispatch({ changes: { from: 5, insert: ' one' }, userEvent: 'input' });
    expect(listener).toHaveBeenLastCalledWith('a');

    controller.replaceText('b', 'replaced', { suppressDirty: true });
    expect(listener).toHaveBeenLastCalledWith('b');

    controller.resetText('a', 'disk');
    expect(listener).toHaveBeenLastCalledWith('a');
  });
});
