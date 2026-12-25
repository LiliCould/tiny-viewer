import { describe, expect, it } from 'vitest';
import {
  displayWidth,
  formatTableBlock,
  insertColumn,
  insertRow,
  parseTableBlock,
  removeColumn,
  removeRow,
  serializeTableBlock,
  setCell,
  setColumnAlign,
  type TableModel,
} from '../../src/renderer/editor/table/tableModel';

describe('parseTableBlock', () => {
  it('parses GFM alignment and cells', () => {
    const model = parseTableBlock(
      '| Left | Center | Right | Default |\n| :--- | :---: | ---: | --- |\n| 1 | 2 | 3 | 4 |',
    );
    expect(model).toEqual({
      align: ['left', 'center', 'right', 'default'],
      header: ['Left', 'Center', 'Right', 'Default'],
      rows: [['1', '2', '3', '4']],
    });
  });

  it('returns null for non-tables and mismatched header/delimiter columns', () => {
    expect(parseTableBlock('not a table')).toBeNull();
    expect(parseTableBlock('| a | b |\n| --- |')).toBeNull();
    expect(parseTableBlock('| a | b |\n| --- | xx |')).toBeNull();
    expect(parseTableBlock('| a | b |')).toBeNull();
  });

  it('handles escaped pipes, inline code pipes, empty cells and excess cells', () => {
    const source =
      String.raw`| a \| b | ` +
      '`c\\|d`' +
      String.raw` |  |
| --- | --- | --- |
| x | y |
| 1 | 2 | 3 | 4 | 5 |`;
    const model = parseTableBlock(source);
    expect(model).toEqual({
      align: ['default', 'default', 'default'],
      header: ['a | b', '`c|d`', ''],
      rows: [
        ['x', 'y', ''],
        ['1', '2', '3'],
      ],
    });
  });
});

describe('serializeTableBlock and formatTableBlock', () => {
  it('aligns columns by display width and marker forms', () => {
    const model: TableModel = {
      align: ['left', 'center'],
      header: ['名称', 'x'],
      rows: [['中文1', 'a']],
    };
    expect(serializeTableBlock(model)).toBe(
      '| 名称  | x     |\n| :---- | :---: |\n| 中文1 | a     |',
    );
    expect(formatTableBlock('|a|b|\n|-|-|\n|1|2|')).toBe(
      '| a   | b   |\n| --- | --- |\n| 1   | 2   |',
    );
    expect(formatTableBlock('plain text')).toBe('plain text');
  });

  it('round-trips escaped pipes and preserves cell content', () => {
    const source =
      String.raw`| a \| b | ` +
      '`c\\|d`' +
      String.raw` |
| :--- | ---: |
| 1 | 2 |`;
    const model = parseTableBlock(source);
    expect(model).not.toBeNull();
    const formatted = formatTableBlock(source);
    expect(formatted).toContain(String.raw`a \| b`);
    expect(formatted).toContain('`c\\|d`');
    expect(parseTableBlock(formatted)).toEqual(model);
  });
});

describe('displayWidth', () => {
  it('counts ascii as one and East Asian wide characters as two', () => {
    expect(displayWidth('')).toBe(0);
    expect(displayWidth('abc')).toBe(3);
    expect(displayWidth('中')).toBe(2);
    expect(displayWidth('a中b')).toBe(4);
  });
});

describe('table model operations', () => {
  const base: TableModel = {
    align: ['default', 'right'],
    header: ['A', 'B'],
    rows: [['1', '2']],
  };

  it('updates cells and columns without mutating the input', () => {
    const headerUpdated = setCell(base, 0, 1, 'H');
    expect(headerUpdated.header).toEqual(['A', 'H']);
    expect(base.header).toEqual(['A', 'B']);

    const cellUpdated = setCell(base, 1, 0, 'v');
    expect(cellUpdated.rows).toEqual([['v', '2']]);
    expect(base.rows).toEqual([['1', '2']]);

    expect(setColumnAlign(base, 1, 'center').align).toEqual(['default', 'center']);
    expect(setColumnAlign(base, 5, 'center')).toBe(base);
  });

  it('inserts and removes rows and columns while keeping at least one of each', () => {
    expect(insertRow(base, 1).rows).toEqual([
      ['1', '2'],
      ['', ''],
    ]);
    expect(insertRow(base, 9).rows).toEqual([
      ['1', '2'],
      ['', ''],
    ]);
    const twoRows: TableModel = {
      ...base,
      rows: [
        ['1', '2'],
        ['3', '4'],
      ],
    };
    expect(removeRow(twoRows, 0).rows).toEqual([['3', '4']]);
    expect(removeRow(base, 0)).toBe(base);
    expect(removeRow(base, 3)).toBe(base);

    const inserted = insertColumn(base, 1, 'center');
    expect(inserted.align).toEqual(['default', 'center', 'right']);
    expect(inserted.header).toEqual(['A', '', 'B']);
    expect(inserted.rows).toEqual([['1', '', '2']]);

    expect(removeColumn(base, 0)).toEqual({
      align: ['right'],
      header: ['B'],
      rows: [['2']],
    });
    expect(removeColumn(base, 8)).toBe(base);
    const singleColumn: TableModel = {
      align: ['default'],
      header: ['A'],
      rows: [['1']],
    };
    expect(removeColumn(singleColumn, 0)).toBe(singleColumn);
  });
});
