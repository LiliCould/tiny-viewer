import { describe, expect, it } from 'vitest';
import {
  APP_NAME,
  DEFAULT_LOCALE,
  MARKDOWN_EXTENSION,
  SUPPORTED_LOCALES,
} from '../../src/shared/constants/app';

describe('smoke', () => {
  it('runs in a valid runtime environment', () => {
    expect(typeof process.version).toBe('string');
    expect(process.version.length).toBeGreaterThan(0);
    expect(typeof process.platform).toBe('string');
    expect(process.platform.length).toBeGreaterThan(0);
    expect(typeof import.meta.env.MODE).toBe('string');
    expect(import.meta.env.MODE.length).toBeGreaterThan(0);
  });

  it('exposes the core app constants', () => {
    expect(APP_NAME).toBe('tiny-viewer');
    expect(MARKDOWN_EXTENSION).toBe('.md');
    expect(DEFAULT_LOCALE).toBe('zh-CN');
    expect(SUPPORTED_LOCALES).toContain('zh-CN');
    expect(SUPPORTED_LOCALES).toContain('en-US');
  });
});
