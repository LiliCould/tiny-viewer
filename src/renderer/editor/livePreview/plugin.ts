import type { SyntaxNode } from '@lezer/common';
import { ensureSyntaxTree, syntaxTree } from '@codemirror/language';
import { StateEffect, type EditorState, type Extension, type Range } from '@codemirror/state';
import {
  Decoration,
  EditorView,
  ViewPlugin,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import type { ImageResolution } from '../../markdown/images';
import type { MarkdownPluginOptions } from '../../markdown/markdownIt';
import {
  collectCodeRanges,
  collectMathSyntax,
  findTaskCheckbox,
  isSelectionActive,
  overlapsAny,
  type MathSyntax,
  type TaskCheckboxMatch,
} from './extendedMarkdown';
import { mathPreviewExtension } from './mathPreview';
import { BulletWidget, HrWidget, ImageWidget, TaskCheckboxWidget } from './widgets';

export interface LivePreviewOptions {
  onOpenLink(href: string): void;
  resolveImage(src: string): ImageResolution;
  imageFallbackText(): string;
  taskToggleLabel?(): string;
  plugins?: MarkdownPluginOptions;
}

export const refreshLivePreviewEffect = StateEffect.define<null>();

const HEADING_PATTERN = /^(?:ATX|Setext)Heading([1-6])$/u;
const HIDDEN_MARK_TYPES = new Set([
  'HeaderMark',
  'EmphasisMark',
  'CodeMark',
  'CodeInfo',
  'LinkMark',
  'URL',
  'QuoteMark',
  'ListMark',
]);

function findDescendant(node: SyntaxNode | null, name: string): SyntaxNode | null {
  let child: SyntaxNode | null = node?.firstChild ?? null;
  while (child !== null) {
    if (child.type.name === name) {
      return child;
    }
    const nested = findDescendant(child, name);
    if (nested !== null) {
      return nested;
    }
    child = child.nextSibling;
  }
  return null;
}

function addLineDecorations(
  state: EditorState,
  decorations: Range<Decoration>[],
  from: number,
  to: number,
  className: string,
): void {
  const startLine = state.doc.lineAt(from).number;
  const endLine = state.doc.lineAt(Math.max(from, to - 1)).number;
  for (let lineNumber = startLine; lineNumber <= endLine; lineNumber += 1) {
    const line = state.doc.line(lineNumber);
    decorations.push(Decoration.line({ class: className }).range(line.from));
  }
}

function buildDecorations(view: EditorView, options: LivePreviewOptions): DecorationSet {
  const { state } = view;
  const decorations: Range<Decoration>[] = [];
  const visibleRanges =
    view.visibleRanges.length > 0 ? view.visibleRanges : [{ from: 0, to: state.doc.length }];
  const parseTo = visibleRanges[visibleRanges.length - 1]?.to ?? state.doc.length;
  const tree = ensureSyntaxTree(state, parseTo, 1000) ?? syntaxTree(state);
  const codeRanges = collectCodeRanges(tree, parseTo);
  const plugins = {
    taskList: options.plugins?.taskList ?? true,
    math: options.plugins?.math ?? true,
  };

  const visibleLines = new Set<number>();
  for (const visible of visibleRanges) {
    const startLine = state.doc.lineAt(visible.from).number;
    const endPos = Math.min(visible.to, state.doc.length);
    const lineAt = endPos > visible.from ? endPos - 1 : visible.from;
    const endLine = state.doc.lineAt(Math.min(Math.max(0, lineAt), state.doc.length)).number;
    for (let lineNumber = startLine; lineNumber <= endLine; lineNumber += 1) {
      visibleLines.add(lineNumber);
    }
  }

  const taskLines = new Map<number, TaskCheckboxMatch>();
  if (plugins.taskList) {
    for (const lineNumber of [...visibleLines].sort((a, b) => a - b)) {
      const line = state.doc.line(lineNumber);
      if (overlapsAny(codeRanges, line.from, line.to)) {
        continue;
      }
      const match = findTaskCheckbox(state.doc, lineNumber);
      if (match === null) {
        continue;
      }
      taskLines.set(lineNumber, match);
      decorations.push(
        Decoration.replace({
          widget: new TaskCheckboxWidget(
            match.from,
            match.checked,
            options.taskToggleLabel?.() ?? '',
          ),
        }).range(match.from, match.to),
      );
    }
  }

  const mathSyntax: MathSyntax[] = plugins.math ? collectMathSyntax(state.doc, codeRanges) : [];

  for (const visible of visibleRanges) {
    tree.iterate({
      from: visible.from,
      to: visible.to,
      enter(nodeRef): boolean {
        const node = nodeRef.node;
        const name = node.type.name;
        const nodeFrom = node.from;
        const nodeTo = node.to;
        if (mathSyntax.some((syntax) => nodeFrom >= syntax.from && nodeTo <= syntax.to)) {
          return false;
        }

        const headingMatch = HEADING_PATTERN.exec(name);
        if (headingMatch) {
          const level = headingMatch[1] ?? '1';
          const line = state.doc.lineAt(nodeFrom);
          decorations.push(Decoration.line({ class: `tv-heading tv-h${level}` }).range(line.from));
          return true;
        }

        if (name === 'Emphasis') {
          decorations.push(Decoration.mark({ class: 'tv-em' }).range(nodeFrom, nodeTo));
          return true;
        }
        if (name === 'StrongEmphasis') {
          decorations.push(Decoration.mark({ class: 'tv-strong' }).range(nodeFrom, nodeTo));
          return true;
        }
        if (name === 'InlineCode') {
          decorations.push(Decoration.mark({ class: 'tv-inline-code' }).range(nodeFrom, nodeTo));
          return true;
        }
        if (name === 'Link') {
          const urlNode = findDescendant(node, 'URL');
          const href = urlNode === null ? '' : state.doc.sliceString(urlNode.from, urlNode.to);
          decorations.push(
            Decoration.mark({
              class: 'tv-link',
              attributes: href.length > 0 ? { 'data-link-href': href } : {},
            }).range(nodeFrom, nodeTo),
          );
          return true;
        }
        if (name === 'Image') {
          const urlNode = findDescendant(node, 'URL');
          const source = state.doc.sliceString(nodeFrom, nodeTo);
          const src =
            urlNode === null
              ? (/^!\[[^\]]*\]\(([^)]*)\)/u.exec(source)?.[1] ?? '')
              : state.doc.sliceString(urlNode.from, urlNode.to);
          const alt = /^!\[([^\]]*)\]/u.exec(source)?.[1] ?? '';
          const resolution = options.resolveImage(src);
          decorations.push(
            Decoration.replace({
              widget: new ImageWidget(resolution, alt, options.imageFallbackText()),
            }).range(nodeFrom, nodeTo),
          );
          return false;
        }
        if (name === 'Blockquote') {
          addLineDecorations(state, decorations, nodeFrom, nodeTo, 'tv-blockquote');
          return true;
        }
        if (name === 'ListItem') {
          const line = state.doc.lineAt(nodeFrom);
          decorations.push(Decoration.line({ class: 'tv-list-item' }).range(line.from));
          return true;
        }
        if (name === 'FencedCode') {
          addLineDecorations(state, decorations, nodeFrom, nodeTo, 'tv-codeblock');
          return true;
        }
        if (name === 'HorizontalRule') {
          decorations.push(Decoration.replace({ widget: new HrWidget() }).range(nodeFrom, nodeTo));
          return false;
        }

        if (HIDDEN_MARK_TYPES.has(name)) {
          const parent = node.parent;
          if (parent === null) {
            return true;
          }
          const parentName = parent.type.name;
          if (name === 'URL' && parentName !== 'Link') {
            return true;
          }
          if (isSelectionActive(state, parent.from, parent.to)) {
            return true;
          }
          if (name === 'ListMark') {
            const lineNumber = state.doc.lineAt(nodeFrom).number;
            if (taskLines.has(lineNumber)) {
              let hideTo = nodeTo;
              if (hideTo < state.doc.length && state.doc.sliceString(hideTo, hideTo + 1) === ' ') {
                hideTo += 1;
              }
              if (hideTo > nodeFrom) {
                decorations.push(Decoration.replace({}).range(nodeFrom, hideTo));
              }
              return true;
            }
            const grandParentName = parent.parent?.type.name;
            if (grandParentName === 'BulletList') {
              decorations.push(
                Decoration.replace({ widget: new BulletWidget() }).range(nodeFrom, nodeTo),
              );
            }
            return true;
          }
          let hideTo = nodeTo;
          if (name === 'HeaderMark' && hideTo < state.doc.length) {
            if (state.doc.sliceString(hideTo, hideTo + 1) === ' ') {
              hideTo += 1;
            }
          }
          if (hideTo > nodeFrom) {
            decorations.push(Decoration.replace({}).range(nodeFrom, hideTo));
          }
        }
        return true;
      },
    });
  }

  return Decoration.set(decorations, true);
}

export function livePreviewExtension(options: LivePreviewOptions): Extension {
  const plugin = ViewPlugin.fromClass(
    class {
      decorations: DecorationSet;
      tree: unknown;

      constructor(view: EditorView) {
        this.tree = syntaxTree(view.state);
        this.decorations = buildDecorations(view, options);
      }

      update(update: ViewUpdate): void {
        const nextTree = syntaxTree(update.state);
        const treeChanged = nextTree !== this.tree;
        const refreshed = update.transactions.some((transaction) =>
          transaction.effects.some((effect) => effect.is(refreshLivePreviewEffect)),
        );
        if (
          update.docChanged ||
          update.viewportChanged ||
          update.selectionSet ||
          refreshed ||
          treeChanged
        ) {
          this.tree = nextTree;
          this.decorations = buildDecorations(update.view, options);
        }
      }
    },
    { decorations: (instance) => instance.decorations },
  );

  return [
    plugin,
    mathPreviewExtension({ enabled: options.plugins?.math ?? true }),
    EditorView.domEventHandlers({
      mousedown(event) {
        if ((!event.ctrlKey && !event.metaKey) || event.button !== 0) {
          return false;
        }
        const target = event.target instanceof Element ? event.target : null;
        const link = target?.closest('[data-link-href]');
        const href = link?.getAttribute('data-link-href');
        if (!href) {
          return false;
        }
        event.preventDefault();
        options.onOpenLink(href);
        return true;
      },
    }),
  ];
}
