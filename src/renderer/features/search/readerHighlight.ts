import { findMatches, type SearchOptions } from './documentSearch';

const MARK_SELECTOR = 'mark.tv-search-match';

/** 清除阅读态 DOM 中的临时高亮标记并合并被拆分的文本节点。 */
export function clearReaderHighlights(container: HTMLElement): void {
  const marks = Array.from(container.querySelectorAll(MARK_SELECTOR));
  for (const mark of marks) {
    const parent = mark.parentNode;
    if (!parent) {
      continue;
    }
    parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark);
  }
  if (marks.length > 0) {
    container.normalize();
  }
}

/** 在阅读态 DOM 文本节点内按同一查找选项包裹 `<mark>` 高亮。 */
export function applyReaderHighlights(
  container: HTMLElement,
  query: string,
  options: SearchOptions,
  activeIndex: number,
): void {
  clearReaderHighlights(container);
  if (query.length === 0) {
    return;
  }

  const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
  const textNodes: Text[] = [];
  let current = walker.nextNode();
  while (current !== null) {
    if (
      current.nodeType === Node.TEXT_NODE &&
      (current.nodeValue?.length ?? 0) > 0 &&
      current.parentElement?.closest('mark.tv-search-match') === null
    ) {
      textNodes.push(current as Text);
    }
    current = walker.nextNode();
  }

  let matchIndex = 0;
  let activeMark: HTMLElement | null = null;
  for (const textNode of textNodes) {
    const value = textNode.nodeValue ?? '';
    const result = findMatches(value, query, options);
    if (result.matches.length === 0) {
      continue;
    }
    const fragment = document.createDocumentFragment();
    let cursor = 0;
    for (const match of result.matches) {
      if (match.from > cursor) {
        fragment.append(document.createTextNode(value.slice(cursor, match.from)));
      }
      const mark = document.createElement('mark');
      mark.className =
        matchIndex === activeIndex ? 'tv-search-match tv-search-match-active' : 'tv-search-match';
      mark.textContent = value.slice(match.from, match.to);
      if (matchIndex === activeIndex) {
        activeMark = mark;
      }
      fragment.append(mark);
      cursor = match.to;
      matchIndex += 1;
    }
    if (cursor < value.length) {
      fragment.append(document.createTextNode(value.slice(cursor)));
    }
    textNode.parentNode?.replaceChild(fragment, textNode);
  }

  if (activeMark && typeof activeMark.scrollIntoView === 'function') {
    activeMark.scrollIntoView({ block: 'center' });
  }
}
