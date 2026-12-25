import type { TableAlign, TableModel } from './tableModel';

function escapeHtml(value: string): string {
  return value
    .replace(/&/gu, '&amp;')
    .replace(/</gu, '&lt;')
    .replace(/>/gu, '&gt;')
    .replace(/"/gu, '&quot;')
    .replace(/'/gu, '&#39;');
}

function alignClass(align: TableAlign): string {
  return align === 'default' ? '' : ` class="tv-align-${align}"`;
}

function renderCells(
  cells: readonly string[],
  aligns: readonly TableAlign[],
  tag: 'th' | 'td',
): string {
  return cells
    .map(
      (cell, column) =>
        `<${tag}${alignClass(aligns[column] ?? 'default')}>${escapeHtml(cell)}</${tag}>`,
    )
    .join('');
}

/** 生成只读表格 widget HTML；所有单元格内容必须经 HTML 转义，不输出内联样式。 */
export function renderTableWidgetHtml(model: TableModel): string {
  const header = renderCells(model.header, model.align, 'th');
  const body = model.rows.map((row) => `<tr>${renderCells(row, model.align, 'td')}</tr>`).join('');
  return `<table class="tv-table"><thead><tr>${header}</tr></thead><tbody>${body}</tbody></table>`;
}
