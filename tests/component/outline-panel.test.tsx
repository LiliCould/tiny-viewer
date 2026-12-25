// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { DocumentHeader } from '../../src/renderer/features/tabs/DocumentHeader';
import { OutlinePanel } from '../../src/renderer/features/outline/OutlinePanel';
import { initRendererI18n } from '../../src/renderer/i18n';
import type { OutlineItem } from '../../src/renderer/markdown/outline';

const ITEMS: OutlineItem[] = [
  { id: 'intro', level: 1, text: 'Intro', line: 1, anchor: 'intro' },
  { id: 'sub', level: 2, text: 'Sub', line: 3, anchor: 'sub' },
];

function wrap(i18n: ReturnType<typeof initRendererI18n>, node: ReactNode) {
  return <I18nextProvider i18n={i18n}>{node}</I18nextProvider>;
}

describe('OutlinePanel', () => {
  it('renders hierarchy, active item and calls onSelect', async () => {
    const user = userEvent.setup();
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    const onSelect = vi.fn();
    const { container } = render(
      wrap(i18n, <OutlinePanel items={ITEMS} activeAnchor="sub" onSelect={onSelect} />),
    );
    expect(screen.getByRole('navigation', { name: i18n.t('outline.title') })).toBeInTheDocument();
    const subButton = screen.getByRole('button', { name: 'Sub' });
    expect(subButton).toHaveAttribute('aria-current', 'location');
    expect(subButton).toHaveClass('outline-level-2');
    expect(container.querySelector('.outline-level-2')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Intro' }));
    expect(onSelect).toHaveBeenCalledWith(ITEMS[0]);
  });

  it('shows an empty state and supports collapsing', async () => {
    const user = userEvent.setup();
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    const { unmount } = render(
      wrap(i18n, <OutlinePanel items={[]} activeAnchor={null} onSelect={vi.fn()} collapsible />),
    );
    const toggle = screen.getByRole('button', { name: i18n.t('outline.title') });
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(i18n.t('outline.empty'))).toBeInTheDocument();
    await user.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    unmount();
    render(
      wrap(
        i18n,
        <OutlinePanel items={ITEMS} activeAnchor={null} onSelect={vi.fn()} showTitle={false} />,
      ),
    );
    expect(screen.getByRole('button', { name: 'Intro' })).toBeInTheDocument();
    expect(screen.queryByText(i18n.t('outline.title'))).not.toBeInTheDocument();
  });
});

describe('DocumentHeader outline toggle', () => {
  it('renders a localized toggle button and calls the callback', async () => {
    const user = userEvent.setup();
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    const onToggleOutline = vi.fn();
    render(
      wrap(
        i18n,
        <DocumentHeader
          title="a.md"
          mode="edit"
          outlineOpen={false}
          onToggleOutline={onToggleOutline}
        />,
      ),
    );
    await user.click(screen.getByRole('button', { name: i18n.t('outline.toggle') }));
    expect(onToggleOutline).toHaveBeenCalledTimes(1);
  });
});
