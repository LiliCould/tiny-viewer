import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../src/renderer/markdown/markdownIt';

describe('renderMarkdown', () => {
  it('disables embedded HTML and keeps unsupported GFM syntax as literal text', () => {
    const html = renderMarkdown('<script>alert(1)</script>');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');

    expect(renderMarkdown('~~x~~')).toContain('~~x~~');
    expect(renderMarkdown('- [ ] x')).toContain('[ ] x');
    expect(renderMarkdown('https://example.com')).not.toContain('<a href');
    expect(renderMarkdown('[[wiki]]')).toContain('[[wiki]]');
  });

  it('does not treat single newlines as hard breaks and renders GFM tables', () => {
    const html = renderMarkdown('line one\nline two');
    expect(html).not.toContain('<br');

    const table = renderMarkdown('| a | b |\n| --- | --- |\n| 1 | 2 |');
    expect(table).toContain('<table');
    expect(table).toContain('<th>a</th>');
    expect(table).toContain('<td>2</td>');
  });

  it('highlights fenced code with highlight.js semantic classes and escapes unknown blocks', () => {
    const highlighted = renderMarkdown('```ts\nconst a = 1\n```');
    expect(highlighted).toContain('hljs');
    expect(highlighted).toContain('hljs-keyword');

    const unknown = renderMarkdown('```not-a-real-lang\n<tag>\n```');
    expect(unknown).toContain('&lt;tag&gt;');
  });

  it('adds 0-based source line attributes to block elements', () => {
    const html = renderMarkdown('# T\n\nPara');
    expect(html).toContain('data-source-line="0"');
    expect(html).toContain('data-source-line="2"');
  });

  it('renders table alignment through semantic classes without inline styles', () => {
    const html = renderMarkdown('| a | b |\n| :---: | ---: |\n| 1 | 2 |');
    expect(html).toContain('tv-align-center');
    expect(html).toContain('tv-align-right');
    expect(html).not.toContain('style=');
  });

  it('rewrites relative images, protects remote images and renders blocked image fallbacks', () => {
    const html = renderMarkdown(
      '![a](img/a%20b.png)\n\n![r](https://cdn.example/x.png)\n\n![x](http://example.com/x.png)',
      { docFilePath: 'C:\\Notes\\a.md', imageFallbackText: '图片不可用' },
    );
    expect(html).toContain('tv-asset://local/');
    expect(html).toContain('referrerpolicy="no-referrer"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('tv-image-fallback');
    expect(html).toContain('图片不可用');
    expect(html).not.toContain('http://example.com/x.png');
  });
});
