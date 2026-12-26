// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { buildExportHtml } from '../../src/renderer/features/export/exportHtml';

const TOKENS = {
  '--tv-color-bg': '#fbfaf7',
  '--tv-color-text': '#1f2a24',
  '--tv-color-accent': '#2f6b5b',
  '--tv-font-body': "'Segoe UI', sans-serif",
};

describe('buildExportHtml', () => {
  it('builds a self-contained document with escaped title, theme tokens and markdown content', async () => {
    const html = await buildExportHtml({
      text: '# 标题\n\n正文 **加粗**。\n',
      filePath: null,
      title: '文档 <标题> & "引号"',
      tokens: TOKENS,
    });
    expect(html.startsWith('<!doctype html>')).toBe(true);
    expect(html).toContain('<title>文档 &lt;标题&gt; &amp; &quot;引号&quot;</title>');
    expect(html).toContain('--tv-color-bg: #fbfaf7;');
    expect(html).toContain('--tv-color-accent: #2f6b5b;');
    expect(html).toContain('<h1');
    expect(html).toContain('加粗');
    expect(html).toContain('Content-Security-Policy');
    expect(html).not.toContain('<script');
  });

  it('filters unsafe theme values and escapes document text', async () => {
    const html = await buildExportHtml({
      text: '<script>alert(1)</script>\n',
      filePath: null,
      title: 'safe',
      tokens: {
        '--tv-color-bg': 'red; } </style><script>alert(2)</script>',
        '--tv-color-text': '#111',
        'not-a-token': '#222',
      },
    });
    expect(html).not.toContain('alert(2)');
    expect(html).not.toContain('not-a-token');
    expect(html).toContain('--tv-color-text: #111;');
    expect(html).not.toContain('<script>alert(1)');
  });

  it('embeds resolved local images as data URLs and falls back when resolution fails or is oversized', async () => {
    const resolver = vi.fn(async (url: string) => {
      if (url.includes('ok.png')) {
        return 'data:image/png;base64,AAAA';
      }
      if (url.includes('big.png')) {
        return `data:image/png;base64,${'A'.repeat(9 * 1024 * 1024)}`;
      }
      throw new Error('read failed');
    });
    const html = await buildExportHtml({
      text: '![ok](ok.png)\n\n![big](big.png)\n\n![bad](bad.png)\n',
      filePath: 'C:\\Notes\\doc.md',
      title: 'images',
      tokens: TOKENS,
      imageFallbackText: '图片不可用',
      resolveAsset: resolver,
    });
    expect(resolver).toHaveBeenCalledTimes(3);
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).not.toContain('tv-asset://');
    expect(html.match(/class="tv-image-fallback">图片不可用/g)).toHaveLength(2);
  });

  it('sanitizes inline HTML when enabled and never emits script tags', async () => {
    const html = await buildExportHtml({
      text: '<div class="ok">hi</div><script>alert(1)</script>',
      filePath: null,
      title: 'html',
      tokens: TOKENS,
      plugins: { inlineHtml: true },
    });
    expect(html).toContain('<div class="ok">hi</div>');
    expect(html).not.toContain('<script');
  });
});
