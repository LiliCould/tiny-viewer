// @vitest-environment jsdom
import { undo } from '@codemirror/commands';
import { ensureSyntaxTree } from '@codemirror/language';
import { EditorState, type Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it } from 'vitest';
import { EditorController } from '../../src/renderer/editor/EditorController';
import {
  editModeExtensions,
  markdownLanguageExtensions,
  sourceModeExtensions,
} from '../../src/renderer/editor/markdownLanguage';

const views: EditorView[] = [];
const parents: HTMLElement[] = [];

afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy();
  }
  for (const parent of parents.splice(0)) {
    parent.remove();
  }
});

function collectNodeNames(doc: string): Set<string> {
  const state = EditorState.create({ doc, extensions: markdownLanguageExtensions() });
  const tree = ensureSyntaxTree(state, state.doc.length, 5000);
  expect(tree).not.toBeNull();
  const names = new Set<string>();
  tree?.iterate({
    enter(node) {
      names.add(node.name);
    },
  });
  return names;
}

function createView(extensions: Extension) {
  const parent = document.createElement('div');
  document.body.append(parent);
  parents.push(parent);
  const view = new EditorView({
    state: EditorState.create({ doc: '# Title\n\nbody', extensions }),
    parent,
  });
  views.push(view);
  return view;
}

describe('markdownLanguageExtensions', () => {
  it('parses CommonMark plus GFM tables only', () => {
    expect(collectNodeNames('| a | b |\n| --- | --- |\n| 1 | 2 |').has('Table')).toBe(true);
    expect(collectNodeNames('~~x~~').has('Strikethrough')).toBe(false);
    expect(collectNodeNames('- [ ] x').has('TaskList')).toBe(false);
    expect(collectNodeNames('# Title\n\n**bold**').has('StrongEmphasis')).toBe(true);
  });
});

describe('editor mode extensions', () => {
  it('shows line numbers in source mode only', () => {
    const sourceView = createView(sourceModeExtensions());
    expect(sourceView.dom.querySelector('.cm-lineNumbers')).not.toBeNull();
    const editView = createView(editModeExtensions());
    expect(editView.dom.querySelector('.cm-lineNumbers')).toBeNull();
  });

  it('reconfigures line numbers on mode switch while preserving selection and undo history', () => {
    const controller = new EditorController();
    const view = new EditorView();
    views.push(view);
    controller.attach(view);
    controller.createDocument('a', '# Title');
    controller.activate('a');

    expect(view.dom.querySelector('.cm-lineNumbers')).toBeNull();
    view.dispatch({ changes: { from: 7, insert: '!' }, userEvent: 'input' });
    view.dispatch({ selection: { anchor: 2 } });

    controller.setMode('a', 'source');
    expect(view.dom.querySelector('.cm-lineNumbers')).not.toBeNull();
    expect(view.state.selection.main.head).toBe(2);
    expect(undo(view)).toBe(true);
    expect(controller.getText('a')).toBe('# Title');

    controller.setMode('a', 'edit');
    expect(view.dom.querySelector('.cm-lineNumbers')).toBeNull();
  });
});
