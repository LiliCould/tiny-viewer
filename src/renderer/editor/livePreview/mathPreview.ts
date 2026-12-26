import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { StateField, type EditorState, type Extension, type Range } from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import { collectCodeRanges, collectMathSyntax, isSelectionActive } from './extendedMarkdown';
import { MathWidget } from './widgets';

export interface MathPreviewOptions {
  enabled: boolean;
}

function buildMathDecorations(state: EditorState, enabled: boolean): DecorationSet {
  if (!enabled) {
    return Decoration.none;
  }
  const tree = ensureSyntaxTree(state, state.doc.length, 1000) ?? syntaxTree(state);
  const codeRanges = collectCodeRanges(tree, state.doc.length);
  const syntaxes = collectMathSyntax(state.doc, codeRanges);
  const decorations: Range<Decoration>[] = [];
  for (const syntax of syntaxes) {
    if (isSelectionActive(state, syntax.from, syntax.to)) {
      continue;
    }
    const widget = new MathWidget(syntax.content, syntax.kind === 'block');
    const spec = syntax.kind === 'block' ? { widget, block: true } : { widget };
    decorations.push(Decoration.replace(spec).range(syntax.from, syntax.to));
  }
  return Decoration.set(decorations, true);
}

/** 数学公式需要块级替换装饰，按 CM6 约束使用 StateField 而非 ViewPlugin。 */
export function mathPreviewExtension(options: MathPreviewOptions): Extension {
  const field = StateField.define<DecorationSet>({
    create(state) {
      return buildMathDecorations(state, options.enabled);
    },
    update(value, transaction) {
      if (
        !transaction.docChanged &&
        transaction.startState.selection.eq(transaction.state.selection)
      ) {
        return value;
      }
      return buildMathDecorations(transaction.state, options.enabled);
    },
  });
  return [field, EditorView.decorations.from(field)];
}
