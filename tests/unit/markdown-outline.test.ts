import { describe, expect, it } from 'vitest';
import { extractOutline, renderDocument } from '../../src/renderer/markdown/markdownIt';

describe('markdown headings and outline', () => {
  it('creates stable, deduplicated slugs for headings', () => {
    const source = ['## 标题 A', '', '## 标题 A', '', '## ', '', '## Hello, World!'].join('\n');
    const outline = extractOutline(source);

    expect(outline.map((item) => item.anchor)).toEqual([
      '标题-a',
      '标题-a-1',
      'section',
      'hello-world',
    ]);
    expect(outline.map((item) => item.id)).toEqual(outline.map((item) => item.anchor));
    expect(outline.map((item) => item.level)).toEqual([2, 2, 2, 2]);
  });

  it('extracts plain text, 1-based lines and ignores headings inside code fences', () => {
    const source = [
      '# Top',
      '',
      '`# not heading`',
      '',
      '```md',
      '# hidden',
      '```',
      '',
      '## **粗体** 与 `代码`',
    ].join('\n');
    const outline = extractOutline(source);

    expect(outline).toHaveLength(2);
    expect(outline[0]).toMatchObject({ level: 1, text: 'Top', line: 1 });
    expect(outline[1]).toMatchObject({ level: 2, text: '粗体 与 代码', line: 9 });
  });

  it('renders heading ids matching the outline and source line attributes', () => {
    const source = '# 标题\n\n段落\n\n## 标题';
    const { html, outline } = renderDocument(source);

    expect(outline).toHaveLength(2);
    for (const item of outline) {
      expect(html).toContain(`id="${item.anchor}"`);
      expect(html).toContain(`data-source-line="${String(item.line - 1)}"`);
    }
    expect(html).toContain('id="标题-1"');
  });
});
