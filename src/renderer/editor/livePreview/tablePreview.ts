import type { SyntaxNode } from '@lezer/common';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import { Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view';
import { renderTableWidgetHtml } from '../table/tableHtml';
import { parseTableBlock, serializeTableBlock, type TableModel } from '../table/tableModel';

export interface TableRange {
  from: number;
  to: number;
}

export const setActiveTableEffect = StateEffect.define<TableRange | null>();

export interface TablePreviewOptions {
  onActivateTable(range: TableRange): void;
}

class TableWidget extends WidgetType {
  constructor(
    readonly model: TableModel,
    readonly range: TableRange,
    readonly active: boolean,
    readonly onActivateTable: (range: TableRange) => void,
  ) {
    super();
  }

  eq(other: TableWidget): boolean {
    return (
      other.range.from === this.range.from &&
      other.range.to === this.range.to &&
      other.active === this.active &&
      serializeTableBlock(other.model) === serializeTableBlock(this.model)
    );
  }

  toDOM(): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = this.active ? 'tv-table-widget tv-table-active' : 'tv-table-widget';
    wrapper.contentEditable = 'false';
    wrapper.innerHTML = renderTableWidgetHtml(this.model);
    wrapper.addEventListener('mousedown', (event) => {
      const target = event.target instanceof Element ? event.target : null;
      if (!target?.closest('td, th')) {
        return;
      }
      event.preventDefault();
      this.onActivateTable(this.range);
    });
    return wrapper;
  }

  ignoreEvent(): boolean {
    return true;
  }
}

function buildTableDecorations(
  state: EditorState,
  options: TablePreviewOptions,
  activeRange: TableRange | null,
): DecorationSet {
  const decorations: Range<Decoration>[] = [];
  const tree = ensureSyntaxTree(state, state.doc.length, 1000) ?? syntaxTree(state);
  const activeFrom = activeRange?.from ?? -1;
  const activeTo = activeRange?.to ?? -1;

  tree.iterate({
    enter(nodeRef): boolean {
      const node: SyntaxNode = nodeRef.node;
      if (node.type.name !== 'Table') {
        return true;
      }
      const range: TableRange = { from: node.from, to: node.to };
      const model = parseTableBlock(state.doc.sliceString(node.from, node.to));
      if (model === null) {
        return false;
      }
      const active = range.from === activeFrom && range.to === activeTo;
      decorations.push(
        Decoration.replace({
          widget: new TableWidget(model, range, active, options.onActivateTable),
          block: true,
        }).range(node.from, node.to),
      );
      return false;
    },
  });

  return Decoration.set(decorations, true);
}

interface TablePreviewState {
  active: TableRange | null;
  decorations: DecorationSet;
}

export function tablePreviewExtension(options: TablePreviewOptions): Extension {
  const field = StateField.define<TablePreviewState>({
    create(state) {
      return {
        active: null,
        decorations: buildTableDecorations(state, options, null),
      };
    },
    update(value, transaction) {
      let active = value.active;
      let activeChanged = false;
      for (const effect of transaction.effects) {
        if (effect.is(setActiveTableEffect)) {
          active = effect.value;
          activeChanged = true;
        }
      }
      if (!transaction.docChanged && !activeChanged) {
        return value;
      }
      return {
        active,
        decorations: buildTableDecorations(transaction.state, options, active),
      };
    },
  });

  return [field, EditorView.decorations.from(field, (value) => value.decorations)];
}
