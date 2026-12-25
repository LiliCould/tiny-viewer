// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useDocumentOutline } from '../../src/renderer/features/outline/useDocumentOutline';
import { OUTLINE_DEBOUNCE_MS } from '../../src/shared/constants/limits';

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('useDocumentOutline', () => {
  it('computes initially and debounces updates', () => {
    const { result, rerender } = renderHook(({ text }) => useDocumentOutline(text), {
      initialProps: { text: '# One' },
    });
    expect(result.current.map((item) => item.text)).toEqual(['One']);

    rerender({ text: '# Two' });
    expect(result.current.map((item) => item.text)).toEqual(['One']);
    act(() => {
      vi.advanceTimersByTime(OUTLINE_DEBOUNCE_MS);
    });
    expect(result.current.map((item) => item.text)).toEqual(['Two']);
  });

  it('returns an empty outline for empty text', () => {
    const { result } = renderHook(() => useDocumentOutline(''));
    expect(result.current).toEqual([]);
  });
});
