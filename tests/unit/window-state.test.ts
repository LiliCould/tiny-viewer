import { describe, expect, it, vi } from 'vitest';
import { buildBrowserWindowOptions } from '../../src/main/window/options';
import { clampWindowBounds, createWindowStateStore, type Rect } from '../../src/main/window/state';
import { STORAGE_KEYS } from '../../src/shared/constants/storage';
import { WINDOW_MIN_SIZE } from '../../src/shared/constants/window';

function memoryAdapter(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    get(key: string) {
      return data.get(key);
    },
    set(key: string, value: unknown) {
      data.set(key, value);
    },
    snapshot() {
      return Object.fromEntries(data);
    },
  };
}

const PRIMARY: Rect = { x: 0, y: 0, width: 1920, height: 1040 };
const LEFT: Rect = { x: -1920, y: 0, width: 1920, height: 1040 };

describe('clampWindowBounds', () => {
  it('moves off-screen windows into the nearest visible work area', () => {
    const result = clampWindowBounds({ x: 5000, y: 5000, width: 800, height: 600 }, [
      PRIMARY,
      LEFT,
    ]);
    expect(result).toEqual({ x: 1120, y: 440, width: 800, height: 600 });
  });

  it('shrinks oversized windows and enforces minimum dimensions', () => {
    expect(clampWindowBounds({ x: -50, y: -20, width: 3000, height: 2000 }, [PRIMARY])).toEqual({
      x: 0,
      y: 0,
      width: 1920,
      height: 1040,
    });
    expect(clampWindowBounds({ x: 10, y: 10, width: 100, height: 100 }, [PRIMARY])).toEqual({
      x: 10,
      y: 10,
      width: WINDOW_MIN_SIZE.width,
      height: WINDOW_MIN_SIZE.height,
    });
  });

  it('keeps windows on a visible secondary display with negative coordinates', () => {
    expect(
      clampWindowBounds({ x: -1500, y: 100, width: 800, height: 600 }, [PRIMARY, LEFT]),
    ).toEqual({ x: -1500, y: 100, width: 800, height: 600 });
  });

  it('falls back to rounded bounds when no displays are available', () => {
    expect(clampWindowBounds({ x: 1.4, y: 2.6, width: 800.2, height: 600.8 }, [])).toEqual({
      x: 1,
      y: 3,
      width: 800,
      height: 601,
    });
  });
});

describe('createWindowStateStore', () => {
  const sample = { x: 10, y: 20, width: 1120, height: 720, maximized: false };

  it('saves and loads per window kind without overwriting other kinds', () => {
    const adapter = memoryAdapter();
    const store = createWindowStateStore(adapter);
    expect(store.load('workspace')).toBeUndefined();
    store.save('workspace', sample);
    store.save('single-file', { ...sample, x: 50, maximized: true });
    expect(store.load('workspace')).toEqual(sample);
    expect(store.load('single-file')).toEqual({ ...sample, x: 50, maximized: true });
    expect(adapter.snapshot()[STORAGE_KEYS.windowState]).toEqual({
      workspace: sample,
      'single-file': { ...sample, x: 50, maximized: true },
    });
  });

  it('reports corrupt persisted state and falls back to defaults', () => {
    const onError = vi.fn();
    const adapter = memoryAdapter({ [STORAGE_KEYS.windowState]: { workspace: { bad: true } } });
    const store = createWindowStateStore(adapter, { onError });
    expect(store.load('workspace')).toBeUndefined();
    expect(onError).toHaveBeenCalled();
    store.save('workspace', sample);
    expect(store.load('workspace')).toEqual(sample);
  });
});

describe('buildBrowserWindowOptions window init', () => {
  it('applies bounds and minimum size without changing security options', () => {
    const options = buildBrowserWindowOptions(
      'file:///C:/app/index.html',
      'C:\\app\\preload.cjs',
      undefined,
      { bounds: { x: 30, y: 40, width: 1120, height: 720 }, minSize: WINDOW_MIN_SIZE },
    );
    expect(options).toMatchObject({
      x: 30,
      y: 40,
      width: 1120,
      height: 720,
      minWidth: 720,
      minHeight: 480,
      webPreferences: {
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
      },
    });
  });
});
