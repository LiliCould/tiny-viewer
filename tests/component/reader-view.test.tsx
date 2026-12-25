// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { ReaderView } from '../../src/renderer/features/reader/ReaderView';
import { initRendererI18n } from '../../src/renderer/i18n';

function renderReader(overrides: Partial<Parameters<typeof ReaderView>[0]> = {}) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  const props = {
    text: [
      '# 标题',
      '',
      '<script>alert(1)</script>',
      '',
      '[ext](https://example.com)',
      '',
      '![a](img/a%20b.png)',
      '',
      '![r](https://cdn.example/x.png)',
      '',
      '![x](http://example.com/y.png)',
    ].join('\n'),
    docFilePath: 'C:\\Notes\\a.md',
    imageFallbackText: '图片不可用',
    initialSourceLine: null,
    activeAnchor: null,
    onTopLineChange: vi.fn(),
    onActiveAnchorChange: vi.fn(),
    onLinkClick: vi.fn(),
    ...overrides,
  };
  const result = render(
    <I18nextProvider i18n={i18n}>
      <ReaderView {...props} />
    </I18nextProvider>,
  );
  return { ...result, props, i18n };
}

describe('ReaderView', () => {
  it('renders markdown from memory with .tv-document scope and link delegation', () => {
    const { container, props } = renderReader();
    const article = container.querySelector('.tv-document');
    expect(article).not.toBeNull();
    const heading = screen.getByRole('heading', { level: 1, name: '标题' });
    expect(heading).toHaveAttribute('id', '标题');
    expect(container.querySelector('script')).toBeNull();
    expect(container.textContent).toContain('<script>alert(1)</script>');

    const link = screen.getByRole('link', { name: 'ext' });
    fireEvent.click(link);
    expect(props.onLinkClick).toHaveBeenCalledWith('https://example.com');
  });

  it('rewrites relative images, protects remote images and shows fallback for blocked sources', () => {
    const { container } = renderReader();
    const images = Array.from(container.querySelectorAll('img'));
    expect(images).toHaveLength(2);
    expect(images[0]?.getAttribute('src')).toContain('tv-asset://local/');
    expect(images[0]?.getAttribute('loading')).toBe('lazy');
    expect(images[1]?.getAttribute('src')).toBe('https://cdn.example/x.png');
    expect(images[1]?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(container.textContent).toContain('图片不可用');
  });

  it('shows the localized fallback when an image fails to load', () => {
    const { container } = renderReader({
      text: '![a](https://cdn.example/x.png)',
      imageFallbackText: '图片不可用',
    });
    const image = container.querySelector('img');
    const fallback = container.querySelector('.tv-image-fallback');
    expect(image).not.toBeNull();
    expect(fallback).not.toBeNull();
    expect(fallback).toHaveProperty('hidden', true);
    fireEvent.error(image!);
    expect(image?.classList.contains('tv-image-broken')).toBe(true);
    expect(fallback).toHaveProperty('hidden', false);
  });

  it('highlights the active heading anchor', () => {
    const { rerender, props, i18n } = renderReader();
    const renderWithAnchor = (activeAnchor: string | null) => (
      <I18nextProvider i18n={i18n}>
        <ReaderView {...props} activeAnchor={activeAnchor} />
      </I18nextProvider>
    );
    rerender(renderWithAnchor('标题'));
    expect(screen.getByRole('heading', { level: 1, name: '标题' })).toHaveClass(
      'tv-heading-active',
    );
  });

  it('scrolls to the nearest source-line block at or before initialSourceLine', () => {
    const scrollIntoView = vi.fn();
    const original = HTMLElement.prototype.scrollIntoView;
    HTMLElement.prototype.scrollIntoView = scrollIntoView;
    try {
      const { container } = renderReader({ initialSourceLine: 4 });
      expect(scrollIntoView).toHaveBeenCalled();
      const target = container.querySelector('[data-source-line="4"]');
      expect(scrollIntoView.mock.instances[0]).toBe(target);
    } finally {
      HTMLElement.prototype.scrollIntoView = original;
    }
  });
});
