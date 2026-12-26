import {
  StateEffect,
  StateField,
  type EditorState,
  type Extension,
  type Range,
} from '@codemirror/state';
import { Decoration, EditorView, type DecorationSet } from '@codemirror/view';
import type { SearchMatch } from '../features/search/documentSearch';

export interface SearchHighlightPayload {
  matches: readonly SearchMatch[];
  activeIndex: number;
}

export const setSearchHighlightsEffect = StateEffect.define<SearchHighlightPayload>();

interface SearchHighlightState extends SearchHighlightPayload {
  decorations: DecorationSet;
}

function buildDecorations(state: EditorState, payload: SearchHighlightPayload): DecorationSet {
  const length = state.doc.length;
  const decorations: Range<Decoration>[] = [];
  payload.matches.forEach((match, index) => {
    if (match.to <= match.from) {
      return;
    }
    const from = Math.max(0, Math.min(match.from, length));
    const to = Math.max(from, Math.min(match.to, length));
    if (to <= from) {
      return;
    }
    const className =
      index === payload.activeIndex ? 'tv-search-match tv-search-match-active' : 'tv-search-match';
    decorations.push(Decoration.mark({ class: className }).range(from, to));
  });
  return Decoration.set(decorations, true);
}

const searchHighlightField = StateField.define<SearchHighlightState>({
  create() {
    return {
      matches: [],
      activeIndex: -1,
      decorations: Decoration.none,
    };
  },
  update(value, transaction) {
    let payload: SearchHighlightPayload = {
      matches: value.matches,
      activeIndex: value.activeIndex,
    };
    let changed = false;
    for (const effect of transaction.effects) {
      if (effect.is(setSearchHighlightsEffect)) {
        payload = effect.value;
        changed = true;
      }
    }
    if (!changed && !transaction.docChanged) {
      return value;
    }
    return {
      matches: payload.matches,
      activeIndex: payload.activeIndex,
      decorations: buildDecorations(transaction.state, payload),
    };
  },
});

export const searchHighlightExtension: Extension = [
  searchHighlightField,
  EditorView.decorations.from(searchHighlightField, (value) => value.decorations),
];
