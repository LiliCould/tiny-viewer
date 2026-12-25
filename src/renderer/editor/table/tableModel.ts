export type TableAlign = 'default' | 'left' | 'center' | 'right';

export interface TableModel {
  align: TableAlign[];
  header: string[];
  rows: string[][];
}

const ALIGN_MIN_WIDTH: Record<TableAlign, number> = {
  default: 3,
  left: 4,
  center: 5,
  right: 4,
};

function parseRow(line: string): string[] | null {
  let trimmed = line.trim();
  if (!trimmed.includes('|')) {
    return null;
  }
  if (trimmed.startsWith('|')) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith('|')) {
    let slashCount = 0;
    for (let index = trimmed.length - 2; index >= 0 && trimmed[index] === '\\'; index -= 1) {
      slashCount += 1;
    }
    if (slashCount % 2 === 0) {
      trimmed = trimmed.slice(0, -1);
    }
  }

  const cells: string[] = [];
  let current = '';
  let inCode = false;
  let codeTicks = 0;
  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed[index] ?? '';
    if (char === '\\' && trimmed[index + 1] === '|') {
      current += '|';
      index += 1;
      continue;
    }
    if (char === '`') {
      let run = 1;
      while (trimmed[index + run] === '`') {
        run += 1;
      }
      current += '`'.repeat(run);
      if (!inCode) {
        inCode = true;
        codeTicks = run;
      } else if (run === codeTicks) {
        inCode = false;
        codeTicks = 0;
      }
      index += run - 1;
      continue;
    }
    if (char === '|' && !inCode) {
      cells.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function parseDelimiterRow(line: string): TableAlign[] | null {
  const cells = parseRow(line);
  if (cells === null) {
    return null;
  }
  const align: TableAlign[] = [];
  for (const rawCell of cells) {
    const cell = rawCell.trim();
    if (!/^:?-+:?$/u.test(cell)) {
      return null;
    }
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) {
      align.push('center');
    } else if (left) {
      align.push('left');
    } else if (right) {
      align.push('right');
    } else {
      align.push('default');
    }
  }
  return align;
}

export function parseTableBlock(source: string): TableModel | null {
  const lines = source.replace(/\r\n?/gu, '\n').split('\n');
  while (lines.length > 0 && (lines[lines.length - 1] ?? '').trim().length === 0) {
    lines.pop();
  }
  if (lines.length < 2) {
    return null;
  }
  const header = parseRow(lines[0] ?? '');
  const align = parseDelimiterRow(lines[1] ?? '');
  if (header === null || align === null || header.length !== align.length) {
    return null;
  }

  const rows: string[][] = [];
  for (const line of lines.slice(2)) {
    if (line.trim().length === 0) {
      continue;
    }
    const cells = parseRow(line);
    if (cells === null) {
      return null;
    }
    const normalized = Array.from({ length: header.length }, (_, index) => cells[index] ?? '');
    rows.push(normalized);
  }
  return {
    align: [...align],
    header: [...header],
    rows,
  };
}

export function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    const codePoint = char.codePointAt(0) ?? 0;
    if (/\p{M}/u.test(char)) {
      continue;
    }
    const isWide =
      (codePoint >= 0x1100 && codePoint <= 0x115f) ||
      (codePoint >= 0x2e80 && codePoint <= 0xa4cf) ||
      (codePoint >= 0xac00 && codePoint <= 0xd7a3) ||
      (codePoint >= 0xf900 && codePoint <= 0xfaff) ||
      (codePoint >= 0xfe10 && codePoint <= 0xfe19) ||
      (codePoint >= 0xfe30 && codePoint <= 0xfe6f) ||
      (codePoint >= 0xff00 && codePoint <= 0xff60) ||
      (codePoint >= 0xffe0 && codePoint <= 0xffe6) ||
      (codePoint >= 0x1f300 && codePoint <= 0x1f64f) ||
      (codePoint >= 0x1f900 && codePoint <= 0x1f9ff) ||
      (codePoint >= 0x20000 && codePoint <= 0x3fffd);
    width += isWide ? 2 : 1;
  }
  return width;
}

function escapeCell(value: string): string {
  return value.replace(/\|/gu, '\\|');
}

function padCell(value: string, width: number): string {
  const padding = Math.max(0, width - displayWidth(value));
  return `${value}${' '.repeat(padding)}`;
}

function delimiterMarker(align: TableAlign, width: number): string {
  switch (align) {
    case 'left':
      return `:${'-'.repeat(Math.max(1, width - 1))}`;
    case 'right':
      return `${'-'.repeat(Math.max(1, width - 1))}:`;
    case 'center':
      return `:${'-'.repeat(Math.max(1, width - 2))}:`;
    default:
      return '-'.repeat(Math.max(1, width));
  }
}

export function serializeTableBlock(model: TableModel): string {
  const columnCount = model.header.length;
  const widths = Array.from({ length: columnCount }, (_, column) => {
    const align = model.align[column] ?? 'default';
    let width = ALIGN_MIN_WIDTH[align];
    width = Math.max(width, displayWidth(model.header[column] ?? ''));
    for (const row of model.rows) {
      width = Math.max(width, displayWidth(row[column] ?? ''));
    }
    return width;
  });

  const formatRow = (cells: readonly string[]): string =>
    `| ${cells
      .map((cell, column) => padCell(escapeCell(cell), widths[column] ?? 0))
      .join(' | ')} |`;

  const delimiter = `| ${widths
    .map((width, column) => delimiterMarker(model.align[column] ?? 'default', width))
    .join(' | ')} |`;

  return [formatRow(model.header), delimiter, ...model.rows.map((row) => formatRow(row))].join(
    '\n',
  );
}

export function formatTableBlock(source: string): string {
  const model = parseTableBlock(source);
  return model === null ? source : serializeTableBlock(model);
}

export function setCell(
  model: TableModel,
  rowIndex: number,
  columnIndex: number,
  value: string,
): TableModel {
  const columnCount = model.header.length;
  if (columnIndex < 0 || columnIndex >= columnCount) {
    return model;
  }
  if (rowIndex === 0) {
    const header = [...model.header];
    header[columnIndex] = value;
    return { ...model, align: [...model.align], header, rows: model.rows.map((row) => [...row]) };
  }
  const bodyIndex = rowIndex - 1;
  if (bodyIndex < 0 || bodyIndex >= model.rows.length) {
    return model;
  }
  const rows = model.rows.map((row, index) => {
    if (index !== bodyIndex) {
      return [...row];
    }
    const nextRow = [...row];
    nextRow[columnIndex] = value;
    return nextRow;
  });
  return { ...model, align: [...model.align], header: [...model.header], rows };
}

export function insertRow(model: TableModel, index: number): TableModel {
  const clamped = Math.max(0, Math.min(model.rows.length, index));
  const emptyRow = Array.from({ length: model.header.length }, () => '');
  const rows = model.rows.map((row) => [...row]);
  rows.splice(clamped, 0, emptyRow);
  return { ...model, align: [...model.align], header: [...model.header], rows };
}

export function removeRow(model: TableModel, index: number): TableModel {
  if (model.rows.length <= 1 || index < 0 || index >= model.rows.length) {
    return model;
  }
  const rows = model.rows.map((row) => [...row]);
  rows.splice(index, 1);
  return { ...model, align: [...model.align], header: [...model.header], rows };
}

export function insertColumn(
  model: TableModel,
  index: number,
  align: TableAlign = 'default',
): TableModel {
  const clamped = Math.max(0, Math.min(model.header.length, index));
  const header = [...model.header];
  header.splice(clamped, 0, '');
  const nextAlign = [...model.align];
  nextAlign.splice(clamped, 0, align);
  const rows = model.rows.map((row) => {
    const nextRow = [...row];
    nextRow.splice(clamped, 0, '');
    return nextRow;
  });
  return { align: nextAlign, header, rows };
}

export function removeColumn(model: TableModel, index: number): TableModel {
  if (model.header.length <= 1 || index < 0 || index >= model.header.length) {
    return model;
  }
  const header = [...model.header];
  header.splice(index, 1);
  const align = [...model.align];
  align.splice(index, 1);
  const rows = model.rows.map((row) => {
    const nextRow = [...row];
    nextRow.splice(index, 1);
    return nextRow;
  });
  return { align, header, rows };
}

export function setColumnAlign(model: TableModel, index: number, align: TableAlign): TableModel {
  if (index < 0 || index >= model.align.length) {
    return model;
  }
  const nextAlign = [...model.align];
  nextAlign[index] = align;
  return {
    ...model,
    align: nextAlign,
    header: [...model.header],
    rows: model.rows.map((row) => [...row]),
  };
}
