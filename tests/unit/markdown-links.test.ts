import { describe, expect, it } from 'vitest';
import { classifyMarkdownLink } from '../../src/renderer/markdown/links';

const ROOT = 'C:\\工作 项目';
const DOC = 'C:\\工作 项目\\notes\\a.md';

describe('classifyMarkdownLink', () => {
  it('decodes pure anchors', () => {
    expect(classifyMarkdownLink('#a%20b', DOC, [ROOT])).toEqual({
      kind: 'anchor',
      anchor: 'a b',
    });
  });

  it('accepts only safe external protocols', () => {
    expect(classifyMarkdownLink('https://example.com/a', DOC, [ROOT])).toEqual({
      kind: 'external',
      url: 'https://example.com/a',
    });
    expect(classifyMarkdownLink('http://example.com', DOC, [ROOT])).toMatchObject({
      kind: 'external',
    });
    expect(classifyMarkdownLink('mailto:a@b.com', DOC, [ROOT])).toMatchObject({
      kind: 'external',
    });
    for (const href of ['javascript:alert(1)', 'file:///C:/a.md', 'data:text/html,x']) {
      expect(classifyMarkdownLink(href, DOC, [ROOT])).toMatchObject({
        kind: 'error',
        code: 'LINK_UNSUPPORTED',
      });
    }
  });

  it('resolves encoded relative markdown paths within allowed roots', () => {
    expect(classifyMarkdownLink('./子目录/a%20b.MD', DOC, [ROOT])).toEqual({
      kind: 'document',
      path: 'C:/工作 项目/notes/子目录/a b.MD',
      fragment: null,
    });
    expect(classifyMarkdownLink('../note.md', DOC, [ROOT])).toEqual({
      kind: 'document',
      path: 'C:/工作 项目/note.md',
      fragment: null,
    });
    expect(classifyMarkdownLink('sub\\b.md', DOC, [ROOT])).toMatchObject({
      kind: 'document',
      path: 'C:/工作 项目/notes/sub/b.md',
    });
  });

  it('keeps and decodes fragments on document links', () => {
    expect(classifyMarkdownLink('other.md#frag', DOC, [ROOT])).toEqual({
      kind: 'document',
      path: 'C:/工作 项目/notes/other.md',
      fragment: 'frag',
    });
    expect(classifyMarkdownLink('../note.md#sec%201', DOC, [ROOT])).toEqual({
      kind: 'document',
      path: 'C:/工作 项目/note.md',
      fragment: 'sec 1',
    });
  });

  it('rejects paths outside allowed roots without prefix confusion', () => {
    expect(classifyMarkdownLink('../../outside.md', DOC, [ROOT])).toMatchObject({
      kind: 'error',
      code: 'PATH_OUTSIDE_ALLOWED_ROOTS',
    });
    expect(
      classifyMarkdownLink('../../Workspace2/x.md', 'C:\\Workspace\\a.md', ['C:\\Workspace']),
    ).toMatchObject({
      kind: 'error',
      code: 'PATH_OUTSIDE_ALLOWED_ROOTS',
    });
  });

  it('rejects unsupported, absolute, malformed and pathless links', () => {
    for (const [href, doc] of [
      ['sub/a.txt', DOC],
      ['C:\\a.md', DOC],
      ['\\\\Server\\share\\a.md', DOC],
      ['%E0%A4%A', DOC],
      ['a.md', null],
      ['', DOC],
      ['sub/a.md#%E0%A4%A', DOC],
    ] as const) {
      expect(classifyMarkdownLink(href, doc, [ROOT])).toMatchObject({
        kind: 'error',
        code: 'LINK_UNSUPPORTED',
      });
    }
  });
});
