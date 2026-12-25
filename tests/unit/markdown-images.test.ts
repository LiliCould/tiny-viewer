import { describe, expect, it } from 'vitest';
import { buildAssetUrl, resolveImageSource } from '../../src/renderer/markdown/images';

const DOC = 'C:\\工作 项目\\notes\\a.md';

describe('markdown image resolution', () => {
  it('builds tv-asset urls for relative images', () => {
    const result = resolveImageSource('img/a%20b.png', DOC);
    expect(result).toEqual({
      kind: 'asset',
      url: buildAssetUrl('C:\\工作 项目\\notes', 'img/a b.png'),
    });
    if (result.kind !== 'asset') {
      throw new Error('expected asset');
    }
    const parsed = new URL(result.url);
    expect(parsed.protocol).toBe('tv-asset:');
    expect(parsed.host).toBe('local');
    expect(parsed.searchParams.get('base')).toBe('C:\\工作 项目\\notes');
    expect(parsed.searchParams.get('path')).toBe('img/a b.png');
  });

  it('allows only https remote images', () => {
    expect(resolveImageSource('https://cdn.example/x.png', DOC)).toEqual({
      kind: 'remote',
      url: 'https://cdn.example/x.png',
    });
  });

  it('blocks unsafe or unsupported image sources', () => {
    for (const src of [
      'http://example.com/x.png',
      'data:image/png;base64,AAAA',
      'file:///C:/x.png',
      '//cdn.example/x.png',
      '/abs/x.png',
      'C:\\x.png',
      'img/x.png',
    ]) {
      const doc = src === 'img/x.png' ? null : DOC;
      expect(resolveImageSource(src, doc)).toEqual({ kind: 'blocked' });
    }
  });
});
