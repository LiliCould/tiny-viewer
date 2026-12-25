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
});
