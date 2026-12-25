// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  tablePreviewExtension,
  type TableRange,
} from '../../src/renderer/editor/livePreview/tablePreview';
import {
  editModeExtensions,
  sourceModeExtensions,
} from '../../src/renderer/editor/markdownLanguage';
import { renderTableWidgetHtml } from '../../src/renderer/editor/table/tableHtml';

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

function createEditor(
  doc: string,
  onActivateTable = vi.fn<(range: TableRange) => void>(),
  source = false,
) {
  const parent = document.createElement('div');
  document.body.append(parent);
  parents.push(parent);
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: { anchor: doc.length },
      extensions: source
        ? sourceModeExtensions()
        : [...editModeExtensions(), tablePreviewExtension({ onActivateTable })],
    }),
  });
  views.push(view);
  return { view, onActivateTable };
}

describe('renderTableWidgetHtml', () => {
  it('renders an escaped table with alignment classes and no inline styles', () => {
    const html = renderTableWidgetHtml({
      align: ['default', 'center'],
      header: ['A', '<b>'],
      rows: [['1', '2']],
    });
    expect(html).toContain('<table class="tv-table">');
    expect(html).toContain('&lt;b&gt;');
    expect(html).toContain('tv-align-center');
    expect(html).not.toContain('style=');
  });
});

describe('tablePreviewExtension', () => {
  it('renders GFM tables as a read-only widget in edit mode and reports clicked ranges', () => {
    const tableSource = '| a | b |\n| --- | --- |\n| 1 | 2 |';
    const doc = `before\n\n${tableSource}\n\nafter`;
    const { view, onActivateTable } = createEditor(doc);

    expect(view.dom.querySelector('.tv-table-widget table')).not.toBeNull();
    expect(view.dom.querySelector('.cm-content')?.textContent).not.toContain('|');
    expect(view.dom.querySelector('.cm-content')?.textContent).toContain('before');
    expect(view.dom.querySelector('.cm-content')?.textContent).toContain('after');

    const cell = view.dom.querySelector('.tv-table-widget td');
    expect(cell).not.toBeNull();
    cell?.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(onActivateTable).toHaveBeenCalledTimes(1);
    const range = onActivateTable.mock.calls[0]?.[0];
    expect(range).toBeDefined();
    expect(view.state.doc.sliceString(range!.from, range!.to)).toBe(tableSource);
  });

  it('does not render table widgets in source mode', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |';
    const { view } = createEditor(doc, vi.fn(), true);
    expect(view.dom.querySelector('.tv-table-widget')).toBeNull();
    expect(view.dom.querySelector('.cm-content')?.textContent).toContain('| a | b |');
  });
});
