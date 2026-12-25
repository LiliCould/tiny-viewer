// @vitest-environment jsdom
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorController } from '../../src/renderer/editor/EditorController';
import { livePreviewExtension } from '../../src/renderer/editor/livePreview';
import { editModeExtensions } from '../../src/renderer/editor/markdownLanguage';
import type { ImageResolution } from '../../src/renderer/markdown/images';

const views: EditorView[] = [];
const parents: HTMLElement[] = [];

afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy();
  }
  for (const parent of parents.splice(0)) {
    parent.remove();
  }
});

function resolveImage(src: string): ImageResolution {
  if (src === 'img/a.png') {
    return { kind: 'asset', url: 'tv-asset://local/?base=x&path=y' };
  }
  if (src === 'https://cdn.example/x.png') {
    return { kind: 'remote', url: src };
  }
  return { kind: 'blocked' };
}

function createEditor(doc: string, selectionAnchor = doc.length) {
  const parent = document.createElement('div');
  document.body.append(parent);
  parents.push(parent);
  const onOpenLink = vi.fn();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc,
      selection: { anchor: selectionAnchor },
      extensions: [
        ...editModeExtensions(),
        livePreviewExtension({
          onOpenLink,
          resolveImage,
          imageFallbackText: () => '图片不可用',
        }),
      ],
    }),
  });
  views.push(view);
  return { view, onOpenLink };
}

describe('live preview decorations', () => {
  it('styles headings and reveals markup when the cursor enters', () => {
    const { view } = createEditor('# Title\n\nplain', 13);
    const heading = view.dom.querySelector('.tv-h1');
    expect(heading).not.toBeNull();
    expect(heading?.textContent).not.toContain('#');
    expect(heading?.textContent).toContain('Title');

    view.dispatch({ selection: { anchor: 3 } });
    const activeHeading = view.dom.querySelector('.tv-h1');
    expect(activeHeading?.textContent).toContain('#');
  });

  it('styles inline emphasis, strong and code while hiding marks outside', () => {
    const doc = '*em* and **bold** and `code`';
    const { view } = createEditor(doc);
    expect(view.dom.querySelector('.tv-em')?.textContent).toBe('em');
    expect(view.dom.querySelector('.tv-strong')?.textContent).toBe('bold');
    expect(view.dom.querySelector('.tv-inline-code')?.textContent).toBe('code');
    expect(view.dom.querySelector('.cm-content')?.textContent).not.toContain('*');
    expect(view.dom.querySelector('.cm-content')?.textContent).not.toContain('`');

    view.dispatch({ selection: { anchor: 1 } });
    expect(view.dom.querySelector('.tv-em')?.textContent).toContain('*em*');
  });

  it('opens links on Ctrl+Click and keeps ordinary clicks non-navigating', () => {
    const { view, onOpenLink } = createEditor('[site](https://example.com)');
    const link = view.dom.querySelector('.tv-link');
    expect(link).not.toBeNull();
    expect(link?.textContent).toBe('site');
    expect(view.dom.querySelector('.cm-content')?.textContent).not.toContain('https://example.com');

    link?.dispatchEvent(
      new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }),
    );
    expect(onOpenLink).not.toHaveBeenCalled();

    link?.dispatchEvent(
      new MouseEvent('mousedown', {
        bubbles: true,
        cancelable: true,
        button: 0,
        ctrlKey: true,
      }),
    );
    expect(onOpenLink).toHaveBeenCalledWith('https://example.com');
  });

  it('renders images as widgets with fallback text for blocked sources', () => {
    const doc = '![a](img/a.png) ![r](https://cdn.example/x.png) ![b](http://example.com/x.png)';
    const parent = document.createElement('div');
    document.body.append(parent);
    parents.push(parent);
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc,
        selection: { anchor: doc.length },
        extensions: [
          ...editModeExtensions(),
          livePreviewExtension({
            onOpenLink: vi.fn(),
            resolveImage,
            imageFallbackText: () => '图片不可用',
          }),
        ],
      }),
    });
    views.push(view);

    const images = Array.from(view.dom.querySelectorAll('.tv-image-frame img'));
    expect(images).toHaveLength(2);
    expect(images[0]?.getAttribute('src')).toContain('tv-asset://local/');
    expect(images[0]?.getAttribute('loading')).toBe('lazy');
    expect(images[1]?.getAttribute('src')).toBe('https://cdn.example/x.png');
    expect(images[1]?.getAttribute('referrerpolicy')).toBe('no-referrer');
    const fallback = view.dom.querySelector('.tv-image-fallback:not([hidden])');
    expect(fallback?.textContent).toBe('图片不可用');
  });

  it('styles blockquote, lists, fenced code and horizontal rules; keeps raw unsupported syntax', () => {
    const doc = '> quote\n\n- item\n\n```ts\nconst a = 1\n```\n\n---\n\n- [ ] task';
    const { view } = createEditor(doc);
    expect(view.dom.querySelector('.tv-blockquote')?.textContent).toContain('quote');
    expect(view.dom.querySelector('.tv-blockquote')?.textContent).not.toContain('>');
    expect(view.dom.querySelector('.tv-list-item')?.textContent).toContain('•');
    const codeText = Array.from(view.dom.querySelectorAll('.tv-codeblock'))
      .map((element) => element.textContent ?? '')
      .join('\n');
    expect(codeText).toContain('const a = 1');
    expect(view.dom.querySelector('.cm-content')?.textContent).not.toContain('```');
    expect(view.dom.querySelector('.tv-hr')).not.toBeNull();
    expect(view.dom.querySelector('.cm-content')?.textContent).toContain('[ ] task');
  });
});

describe('EditorController live preview hooks', () => {
  it('renders live preview decorations immediately after switching from source mode', () => {
    const controller = new EditorController();
    const view = new EditorView();
    views.push(view);
    controller.attach(view);
    controller.createDocument('a', '# Title\n\n**bold**', 'source');
    controller.activate('a');
    view.dispatch({ selection: { anchor: view.state.doc.length } });
    controller.setMode('a', 'edit');

    const heading = view.dom.querySelector('.tv-heading');
    expect(heading).not.toBeNull();
    expect(heading?.textContent).toContain('Title');
    expect(heading?.textContent).not.toContain('#');
    expect(view.dom.querySelector('.tv-strong')?.textContent).toBe('bold');
  });

  it('reports cursor line changes for the active document', () => {
    const onCursorLineChange = vi.fn();
    const controller = new EditorController({ onCursorLineChange });
    const view = new EditorView();
    views.push(view);
    controller.attach(view);
    controller.createDocument('a', 'one\ntwo');
    controller.activate('a');
    view.dispatch({ selection: { anchor: 4 } });
    expect(onCursorLineChange).toHaveBeenLastCalledWith('a', 2);
    expect(controller.getMode('a')).toBe('edit');
  });
});
