/** 阅读态 data-source-line 与源码行号之间的纯 DOM 映射辅助。 */

function getSourceLine(element: Element): number | null {
  const raw = element.getAttribute('data-source-line');
  if (raw === null) {
    return null;
  }
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

export function findLineElementAtOrBefore(container: Element, sourceLine: number): Element | null {
  let best: Element | null = null;
  let bestLine = -Infinity;
  for (const element of Array.from(container.querySelectorAll('[data-source-line]'))) {
    const line = getSourceLine(element);
    if (line === null || line > sourceLine) {
      continue;
    }
    if (line >= bestLine) {
      best = element;
      bestLine = line;
    }
  }
  return best;
}

export function resolveTopSourceLine(container: Element, viewportTop: number): number | null {
  let best: number | null = null;
  for (const element of Array.from(container.querySelectorAll('[data-source-line]'))) {
    const line = getSourceLine(element);
    if (line === null) {
      continue;
    }
    if (element.getBoundingClientRect().top <= viewportTop + 1) {
      best = best === null ? line : Math.max(best, line);
    }
  }
  return best;
}

export function sourceLineToCmLine(sourceLine: number, lineCount: number): number {
  const maxLine = Math.max(1, lineCount);
  return Math.min(Math.max(1, Math.floor(sourceLine) + 1), maxLine);
}
