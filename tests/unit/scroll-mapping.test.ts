// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  findLineElementAtOrBefore,
  resolveTopSourceLine,
  sourceLineToCmLine,
} from '../../src/renderer/markdown/scrollMapping';

describe('scroll mapping helpers', () => {
  it('finds the nearest block at or before a source line', () => {
    const container = document.createElement('div');
    for (const line of [0, 2, 4]) {
      const block = document.createElement('p');
      block.setAttribute('data-source-line', String(line));
      container.append(block);
    }
    expect(findLineElementAtOrBefore(container, 3)?.getAttribute('data-source-line')).toBe('2');
    expect(findLineElementAtOrBefore(container, 0)?.getAttribute('data-source-line')).toBe('0');
    expect(findLineElementAtOrBefore(container, -1)).toBeNull();
  });

  it('resolves the top source line from element positions', () => {
    const container = document.createElement('div');
    const tops = [0, 20, 40];
    [0, 2, 4].forEach((line, index) => {
      const block = document.createElement('p');
      block.setAttribute('data-source-line', String(line));
      block.getBoundingClientRect = () =>
        ({
          top: tops[index] ?? 0,
          bottom: 0,
          left: 0,
          right: 0,
          width: 0,
          height: 0,
          x: 0,
          y: 0,
          toJSON: () => ({}),
        }) as DOMRect;
      container.append(block);
    });
    expect(resolveTopSourceLine(container, 30)).toBe(2);
    expect(resolveTopSourceLine(container, -10)).toBeNull();
  });

  it('converts and clamps 0-based source lines to CM6 1-based lines', () => {
    expect(sourceLineToCmLine(0, 5)).toBe(1);
    expect(sourceLineToCmLine(2, 5)).toBe(3);
    expect(sourceLineToCmLine(99, 5)).toBe(5);
    expect(sourceLineToCmLine(-4, 5)).toBe(1);
  });
});
