// @vitest-environment jsdom
import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDoubleShift } from '../../src/renderer/features/search/useDoubleShift';

function pressShift(type: 'keydown' | 'keyup', init: KeyboardEventInit = {}) {
  window.dispatchEvent(new KeyboardEvent(type, { key: 'Shift', ...init }));
}

function doubleShift(init: KeyboardEventInit = {}) {
  pressShift('keydown', init);
  pressShift('keyup', init);
  pressShift('keydown', init);
  pressShift('keyup', init);
}

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

describe('useDoubleShift', () => {
  it('triggers on two independent Shift presses within the threshold', () => {
    vi.useFakeTimers();
    const onTrigger = vi.fn();
    renderHook(() => useDoubleShift({ onTrigger }));
    pressShift('keydown');
    pressShift('keyup');
    vi.advanceTimersByTime(200);
    pressShift('keydown');
    pressShift('keyup');
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });

  it('does not trigger outside the threshold or when another key/modifier is involved', () => {
    vi.useFakeTimers();
    const onTrigger = vi.fn();
    renderHook(() => useDoubleShift({ onTrigger }));

    pressShift('keydown');
    pressShift('keyup');
    vi.advanceTimersByTime(450);
    pressShift('keydown');
    pressShift('keyup');
    expect(onTrigger).not.toHaveBeenCalled();

    vi.advanceTimersByTime(450);
    pressShift('keydown');
    pressShift('keyup');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
    pressShift('keydown');
    pressShift('keyup');
    expect(onTrigger).not.toHaveBeenCalled();

    vi.advanceTimersByTime(450);
    pressShift('keydown', { repeat: true });
    pressShift('keyup');
    pressShift('keydown');
    pressShift('keyup');
    expect(onTrigger).not.toHaveBeenCalled();

    vi.advanceTimersByTime(450);
    doubleShift({ ctrlKey: true });
    expect(onTrigger).not.toHaveBeenCalled();
  });

  it('ignores double Shift when disabled, composing or a modal dialog is open', () => {
    vi.useFakeTimers();
    const onTrigger = vi.fn();
    const { rerender } = renderHook(({ enabled }) => useDoubleShift({ onTrigger, enabled }), {
      initialProps: { enabled: false },
    });
    doubleShift();
    expect(onTrigger).not.toHaveBeenCalled();

    rerender({ enabled: true });
    doubleShift({ isComposing: true });
    expect(onTrigger).not.toHaveBeenCalled();

    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    document.body.append(dialog);
    doubleShift();
    expect(onTrigger).not.toHaveBeenCalled();
  });
});
