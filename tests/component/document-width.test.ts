// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_DOCUMENT_WIDTH,
  useDocumentWidth,
} from '../../src/renderer/hooks/useDocumentWidth';

afterEach(() => {
  document.documentElement.removeAttribute('data-doc-width');
});

describe('useDocumentWidth', () => {
  it('defaults to wide and applies the selected document width to the root element', () => {
    expect(DEFAULT_DOCUMENT_WIDTH).toBe('wide');
    const { rerender } = renderHook(
      ({ width }: { width?: 'comfortable' | 'wide' | 'full' }) => useDocumentWidth(width),
      { initialProps: {} },
    );
    expect(document.documentElement.dataset.docWidth).toBe('wide');

    rerender({ width: 'comfortable' });
    expect(document.documentElement.dataset.docWidth).toBe('comfortable');

    rerender({ width: 'full' });
    expect(document.documentElement.dataset.docWidth).toBe('full');
  });
});
