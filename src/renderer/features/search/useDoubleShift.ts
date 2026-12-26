import { useEffect, useRef } from 'react';
import { DOUBLE_SHIFT_THRESHOLD_MS } from '../../../shared/constants/limits';

export interface UseDoubleShiftOptions {
  thresholdMs?: number;
  enabled?: boolean;
  onTrigger(): void;
}

function hasOpenModal(): boolean {
  return document.querySelector('[role="dialog"][aria-modal="true"]') !== null;
}

/**
 * 检测两次独立、无修饰键的 Shift 按下；其他按键、长按、IME 组合或模态框打开时不触发。
 */
export function useDoubleShift({
  thresholdMs = DOUBLE_SHIFT_THRESHOLD_MS,
  enabled = true,
  onTrigger,
}: UseDoubleShiftOptions): void {
  const onTriggerRef = useRef(onTrigger);
  onTriggerRef.current = onTrigger;

  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    let shiftDown = false;
    let lastShiftDownAt: number | null = null;

    const handleKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Shift') {
        lastShiftDownAt = null;
        return;
      }
      if (
        event.repeat ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        hasOpenModal()
      ) {
        lastShiftDownAt = null;
        return;
      }
      if (shiftDown) {
        return;
      }
      shiftDown = true;
      const now = Date.now();
      if (lastShiftDownAt !== null && now - lastShiftDownAt <= thresholdMs) {
        lastShiftDownAt = null;
        onTriggerRef.current();
      } else {
        lastShiftDownAt = now;
      }
    };

    const handleKeyUp = (event: KeyboardEvent): void => {
      if (event.key === 'Shift') {
        shiftDown = false;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('keyup', handleKeyUp, true);
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('keyup', handleKeyUp, true);
    };
  }, [enabled, thresholdMs]);
}
