import { STORAGE_KEYS } from '../../shared/constants/storage';
import { WINDOW_MIN_SIZE } from '../../shared/constants/window';
import {
  WindowBoundsSchema,
  WindowStateRecordSchema,
  type WindowBounds,
  type WindowStateRecord,
} from '../../shared/schemas/windowState';
import type { WindowKind } from '../../shared/types';
import type { KeyValueStore } from '../config/store';

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** 把窗口矩形钳制到最近的可见工作区内，满足最小尺寸且坐标为整数。 */
export function clampWindowBounds(
  bounds: Rect,
  workAreas: readonly Rect[],
  minSize: { width: number; height: number } = WINDOW_MIN_SIZE,
): Rect {
  const width = Math.max(minSize.width, Math.round(bounds.width));
  const height = Math.max(minSize.height, Math.round(bounds.height));
  const inputX = Math.round(bounds.x);
  const inputY = Math.round(bounds.y);
  if (workAreas.length === 0) {
    return { x: inputX, y: inputY, width, height };
  }

  let chosen = workAreas[0]!;
  let bestOverlap = -1;
  for (const area of workAreas) {
    const overlapWidth = Math.max(
      0,
      Math.min(inputX + width, area.x + area.width) - Math.max(inputX, area.x),
    );
    const overlapHeight = Math.max(
      0,
      Math.min(inputY + height, area.y + area.height) - Math.max(inputY, area.y),
    );
    const overlap = overlapWidth * overlapHeight;
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      chosen = area;
    }
  }

  if (bestOverlap <= 0) {
    const centerX = inputX + width / 2;
    const centerY = inputY + height / 2;
    let closest = Infinity;
    for (const area of workAreas) {
      const dx = area.x + area.width / 2 - centerX;
      const dy = area.y + area.height / 2 - centerY;
      const distance = dx * dx + dy * dy;
      if (distance < closest) {
        closest = distance;
        chosen = area;
      }
    }
  }

  const fittedWidth = Math.min(width, Math.max(minSize.width, chosen.width));
  const fittedHeight = Math.min(height, Math.max(minSize.height, chosen.height));
  const maxX = chosen.x + Math.max(0, chosen.width - fittedWidth);
  const maxY = chosen.y + Math.max(0, chosen.height - fittedHeight);
  return {
    x: Math.min(Math.max(inputX, chosen.x), maxX),
    y: Math.min(Math.max(inputY, chosen.y), maxY),
    width: fittedWidth,
    height: fittedHeight,
  };
}

export interface WindowStateStore {
  load(kind: WindowKind): WindowBounds | undefined;
  save(kind: WindowKind, state: WindowBounds): void;
}

export function createWindowStateStore(
  adapter: KeyValueStore,
  options: { onError?: (error: unknown) => void } = {},
): WindowStateStore {
  const report = (error: unknown): void => {
    try {
      options.onError?.(error);
    } catch {
      // 错误回调不得阻止启动或保存回退
    }
  };

  const readRecord = (): WindowStateRecord => {
    let raw: unknown;
    try {
      raw = adapter.get(STORAGE_KEYS.windowState);
    } catch (error) {
      report(error);
      return {};
    }
    if (raw === undefined) {
      return {};
    }
    const parsed = WindowStateRecordSchema.safeParse(raw);
    if (!parsed.success) {
      report(parsed.error);
      return {};
    }
    return parsed.data;
  };

  return {
    load(kind: WindowKind): WindowBounds | undefined {
      const value = readRecord()[kind];
      if (value === undefined) {
        return undefined;
      }
      const parsed = WindowBoundsSchema.safeParse(value);
      if (!parsed.success) {
        report(parsed.error);
        return undefined;
      }
      return parsed.data;
    },
    save(kind: WindowKind, state: WindowBounds): void {
      const parsedState = WindowBoundsSchema.safeParse(state);
      if (!parsedState.success) {
        report(parsedState.error);
        return;
      }
      const merged = WindowStateRecordSchema.safeParse({
        ...readRecord(),
        [kind]: parsedState.data,
      });
      if (!merged.success) {
        report(merged.error);
        return;
      }
      try {
        adapter.set(STORAGE_KEYS.windowState, merged.data);
      } catch (error) {
        report(error);
      }
    },
  };
}
