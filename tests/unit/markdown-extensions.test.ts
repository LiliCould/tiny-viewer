// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { renderDocument } from '../../src/renderer/markdown/markdownIt';
import { parseFrontMatter } from '../../src/renderer/markdown/frontMatter';
import { toggleTaskLine } from '../../src/renderer/markdown/taskList';

describe('parseFrontMatter', () => {
  it('parses YAML front matter at file start and reports invalid yaml', () => {
    const parsed = parseFrontMatter('---\ntitle: Hello\ntags:\n  - a\n---\n# Body\n');
    expect(parsed.meta).toEqual({ title: 'Hello', tags: ['a'] });
    expect(parsed.body).toBe('# Body\n');
    expect(parsed.lineCount).toBe(5);
    const invalid = parseFrontMatter('---\ntitle: [unclosed\n---\nbody');
    expect(invalid.error).toBe('INVALID_FRONT_MATTER');
    expect(invalid.body).toBe('body');
  });
});

describe('markdown extensions', () => {
  it('renders task checkboxes, footnotes, math, front matter and sanitized html toggles', () => {
    const source =
      '---\ntitle: T\n---\n- [ ] task one\n- [x] done\n\ninline $E=mc^2$\n\n$$\na+b\n$$\n\nfootnote[^1]\n\n[^1]: note\n';
    const result = renderDocument(source, { docInfoLabel: (n) => `Document info · ${n}` });
    expect(result.html).toContain('tv-doc-meta');
    expect(result.html).toContain('Document info · 1');
    expect(result.html).toContain('tv-task-checkbox');
    expect(result.html).toContain('data-task-line="3"');
    expect(result.html).toContain('katex');
    expect(result.html).toContain('footnote');
    expect(result.meta).toEqual({ title: 'T' });

    const off = renderDocument('- [ ] task', { plugins: { taskList: false } });
    expect(off.html).not.toContain('tv-task-checkbox');

    const safe = renderDocument('<div class="ok">hi</div><script>alert(1)</script>', {
      plugins: { inlineHtml: true },
    });
    expect(safe.html).toContain('<div class="ok">hi</div>');
    expect(safe.html).not.toContain('<script');
    const blocked = renderDocument('<div hidden>hi</div><script>alert(1)</script>');
    expect(blocked.html).not.toContain('<div hidden>hi</div>');
  });

  it('toggles task markers only on matching lines', () => {
    expect(toggleTaskLine('- [ ] a\n- [x] b', 0)).toBe('- [x] a\n- [x] b');
    expect(toggleTaskLine('- [ ] a\r\n- [x] b', 1)).toBe('- [ ] a\r\n- [ ] b');
    expect(toggleTaskLine('plain', 0)).toBe('plain');
  });
});
