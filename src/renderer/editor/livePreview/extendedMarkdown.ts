import type { EditorState, Text } from '@codemirror/state';
import type { Tree } from '@lezer/common';

export interface TextRange {
  from: number;
  to: number;
}

export interface TaskCheckboxMatch extends TextRange {
  lineNumber: number;
  checked: boolean;
}

export type MathSyntaxKind = 'inline' | 'block';

export interface MathSyntax extends TextRange {
  kind: MathSyntaxKind;
  content: string;
}

const TASK_LINE_PATTERN = /^(\s*(?:[-*+]|\d+\.)\s+)\[([ xX])\]/u;

const CODE_NODE_NAMES = new Set(['FencedCode', 'CodeBlock', 'InlineCode']);

/** 判断两个半开区间是否相交。 */
export function rangesOverlap(a: TextRange, b: TextRange): boolean {
  return a.from < b.to && a.to > b.from;
}

/** 光标或选区是否落在指定范围内。 */
export function isSelectionActive(state: EditorState, from: number, to: number): boolean {
  const selection = state.selection.main;
  if (selection.empty) {
    return from <= selection.head && selection.head < to;
  }
  return selection.from <= to && selection.to >= from;
}

/** 判断区间是否与任一屏蔽区间相交。 */
export function overlapsAny(ranges: readonly TextRange[], from: number, to: number): boolean {
  return ranges.some((range) => range.from < to && range.to > from);
}

/** 从 Lezer 语法树收集需要屏蔽的代码节点范围。 */
export function collectCodeRanges(tree: Tree, parseTo: number): TextRange[] {
  const ranges: TextRange[] = [];
  tree.iterate({
    from: 0,
    to: parseTo,
    enter(nodeRef) {
      if (CODE_NODE_NAMES.has(nodeRef.type.name)) {
        ranges.push({ from: nodeRef.from, to: nodeRef.to });
        return false;
      }
      return true;
    },
  });
  return ranges;
}

/** 识别任务列表行并把 `[ ]` / `[x]` 标记映射到源文档范围。 */
export function findTaskCheckbox(doc: Text, lineNumber: number): TaskCheckboxMatch | null {
  const line = doc.line(lineNumber);
  const match = TASK_LINE_PATTERN.exec(line.text);
  if (!match) {
    return null;
  }
  const prefix = match[1] ?? '';
  const mark = match[2] ?? ' ';
  const from = line.from + prefix.length;
  return {
    from,
    to: from + 3,
    lineNumber,
    checked: mark.toLowerCase() === 'x',
  };
}

function scanInlineMath(
  lineText: string,
  baseFrom: number,
  blocked: readonly TextRange[],
  ranges: MathSyntax[],
): void {
  let index = 0;
  while (index < lineText.length) {
    const char = lineText[index];
    if (char === '\\') {
      index += 2;
      continue;
    }
    if (char !== '$' || lineText[index + 1] === '$') {
      index += 1;
      continue;
    }
    let end = index + 1;
    while (end < lineText.length) {
      if (lineText[end] === '\\') {
        end += 2;
        continue;
      }
      if (lineText[end] === '$') {
        if (lineText[end + 1] === '$') {
          end += 2;
          continue;
        }
        break;
      }
      end += 1;
    }
    if (end > index + 1 && end < lineText.length && lineText[end] === '$') {
      const from = baseFrom + index;
      const to = baseFrom + end + 1;
      if (!overlapsAny(blocked, from, to)) {
        ranges.push({
          kind: 'inline',
          from,
          to,
          content: lineText.slice(index + 1, end),
        });
        index = end + 1;
        continue;
      }
    }
    index += 1;
  }
}

/** 扫描块级 `$$ ... $$` 与行内 `$ ... $` 公式范围，跳过代码节点。 */
export function collectMathSyntax(doc: Text, blocked: readonly TextRange[]): MathSyntax[] {
  const ranges: MathSyntax[] = [];
  const mathLines = new Set<number>();

  for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber += 1) {
    const line = doc.line(lineNumber);
    if (overlapsAny(blocked, line.from, line.to)) {
      continue;
    }
    const trimmed = line.text.trim();
    if (!trimmed.startsWith('$$')) {
      continue;
    }
    if (trimmed.length > 4 && trimmed.endsWith('$$')) {
      const leading = line.text.length - line.text.trimStart().length;
      ranges.push({
        kind: 'block',
        from: line.from + leading,
        to: line.from + leading + trimmed.length,
        content: trimmed.slice(2, -2),
      });
      mathLines.add(lineNumber);
      continue;
    }
    const contentLines: string[] = [];
    const firstLineContent = trimmed.slice(2);
    if (firstLineContent.length > 0) {
      contentLines.push(firstLineContent);
    }
    let closingLine: number | null = null;
    for (let nextLine = lineNumber + 1; nextLine <= doc.lines; nextLine += 1) {
      const candidate = doc.line(nextLine);
      if (overlapsAny(blocked, candidate.from, candidate.to)) {
        break;
      }
      const candidateTrimmed = candidate.text.trim();
      if (candidateTrimmed.endsWith('$$')) {
        const before = candidateTrimmed.slice(0, -2);
        if (before.length > 0) {
          contentLines.push(before);
        }
        closingLine = nextLine;
        break;
      }
      contentLines.push(candidate.text);
    }
    if (closingLine !== null) {
      const lastLine = doc.line(closingLine);
      ranges.push({
        kind: 'block',
        from: line.from,
        to: lastLine.to,
        content: contentLines.join('\n'),
      });
      for (let marked = lineNumber; marked <= closingLine; marked += 1) {
        mathLines.add(marked);
      }
      lineNumber = closingLine;
    }
  }

  for (let lineNumber = 1; lineNumber <= doc.lines; lineNumber += 1) {
    if (mathLines.has(lineNumber)) {
      continue;
    }
    const line = doc.line(lineNumber);
    if (overlapsAny(blocked, line.from, line.to)) {
      continue;
    }
    scanInlineMath(line.text, line.from, blocked, ranges);
  }
  return ranges;
}
