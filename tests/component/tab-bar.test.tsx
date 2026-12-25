// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/renderer/app/AppShell';
import { ModeSwitch } from '../../src/renderer/components/ModeSwitch';
import { EditorController } from '../../src/renderer/editor/EditorController';
import { SourceEditor } from '../../src/renderer/editor/SourceEditor';
import { TabBar, type TabBarProps } from '../../src/renderer/features/tabs/TabBar';
import { initRendererI18n } from '../../src/renderer/i18n';
import type { DocumentMeta } from '../../src/renderer/stores/documentStore';
import type { LanguageSetting } from '../../src/shared/types';

function createTab(id: string, overrides: Partial<DocumentMeta> = {}): DocumentMeta {
  return {
    id,
    kind: 'file',
    filePath: `C:\\docs\\${id}.md`,
    title: `${id}.md`,
    dirty: false,
    baselineVersion: 'v1',
    encoding: 'utf8',
    eol: 'lf',
    mode: 'edit',
    conflict: null,
    missing: false,
    ...overrides,
  };
}

const TABS: DocumentMeta[] = [
  createTab('a', { title: '笔记.md' }),
  createTab('b', { title: '草稿.md', dirty: true }),
  createTab('c', { title: '归档.md' }),
];

function renderTabBar(overrides: Partial<TabBarProps> = {}, locale: LanguageSetting = 'zh-CN') {
  const i18n = initRendererI18n(locale, 'zh-CN');
  const props: TabBarProps = {
    tabs: TABS,
    activeId: 'a',
    onSelect: vi.fn(),
    onRequestClose: vi.fn(),
    ...overrides,
  };
  const renderResult = render(
    <I18nextProvider i18n={i18n}>
      <TabBar {...props} />
    </I18nextProvider>,
  );
  const rerenderWithProps = (nextProps: Partial<TabBarProps>): ReactElement => {
    const merged = { ...props, ...nextProps };
    return (
      <I18nextProvider i18n={i18n}>
        <TabBar {...merged} />
      </I18nextProvider>
    );
  };
  return { ...renderResult, props, i18n, rerenderWithProps };
}

describe('TabBar', () => {
  it('renders a single tab as well as multiple tabs with the active selection', () => {
    const single = renderTabBar({ tabs: [TABS[0]!], activeId: 'a' });
    expect(single.i18n.t('tabs.list')).toBeTruthy();
    const singleTab = screen.getByRole('tab', { name: '笔记.md' });
    expect(singleTab).toHaveAttribute('aria-selected', 'true');
    single.unmount();

    const { i18n } = renderTabBar();
    expect(screen.getByRole('tablist', { name: i18n.t('tabs.list') })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: '笔记.md' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /草稿\.md/ })).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByText('归档.md')).toBeInTheDocument();
  });

  it('scrolls the active tab into view when the active tab changes', () => {
    const scrollIntoView = vi.fn();
    const proto = HTMLElement.prototype as unknown as {
      scrollIntoView?: typeof scrollIntoView;
    };
    const original = proto.scrollIntoView;
    proto.scrollIntoView = scrollIntoView;
    try {
      const { rerender, rerenderWithProps } = renderTabBar({ activeId: 'a' });
      scrollIntoView.mockClear();
      rerender(rerenderWithProps({ activeId: 'c' }));
      expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'nearest' });
      expect(scrollIntoView.mock.instances[0]).toBe(screen.getByRole('tab', { name: '归档.md' }));
    } finally {
      if (original === undefined) {
        delete proto.scrollIntoView;
      } else {
        proto.scrollIntoView = original;
      }
    }
  });

  it('renders trailing content at the right of the tab bar even with one tab', () => {
    const { i18n } = renderTabBar({
      tabs: [TABS[0]!],
      activeId: 'a',
      trailing: <span data-testid="mode-slot">mode-slot</span>,
    });
    expect(screen.getByTestId('mode-slot')).toBeInTheDocument();
    expect(screen.getByRole('tablist', { name: i18n.t('tabs.list') })).toBeInTheDocument();
  });

  it('keeps trailing controls outside the tablist and does not intercept their arrow keys', () => {
    const onSelect = vi.fn();
    const onModeChange = vi.fn();
    const { i18n } = renderTabBar({
      onSelect,
      trailing: <ModeSwitch value="source" onChange={onModeChange} disabledModes={['edit']} />,
    });
    const tabList = screen.getByRole('tablist', { name: i18n.t('tabs.list') });
    const modeGroup = screen.getByRole('radiogroup', { name: i18n.t('editor.modeLegend') });

    expect(within(tabList).queryByRole('radiogroup')).not.toBeInTheDocument();
    expect(tabList).not.toContainElement(modeGroup);
    fireEvent.keyDown(modeGroup, { key: 'ArrowRight' });
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.keyDown(screen.getByRole('tab', { name: '笔记.md' }), { key: 'ArrowRight' });
    expect(onSelect).toHaveBeenCalledWith('b');
  });

  it('shows a visible dirty dot with accessible unsaved text only on dirty tabs', () => {
    const { i18n } = renderTabBar();
    const dirtyTab = screen.getByRole('tab', { name: /草稿\.md/ });
    expect(dirtyTab).toHaveAccessibleName(expect.stringContaining(i18n.t('tabs.unsaved')));
    expect(screen.getByText(i18n.t('tabs.unsaved'))).toBeInTheDocument();
    expect(screen.getAllByText(i18n.t('tabs.unsaved'))).toHaveLength(1);
    expect(screen.getByRole('tab', { name: '笔记.md' })).not.toHaveTextContent(
      i18n.t('tabs.unsaved'),
    );
    expect(dirtyTab.querySelector('[data-dirty-dot="true"]')).not.toBeNull();
  });

  it('calls onSelect on click and closes with a localized accessible name including the title', async () => {
    const user = userEvent.setup();
    const { props, container } = renderTabBar();

    await user.click(screen.getByRole('tab', { name: '笔记.md' }));
    expect(props.onSelect).toHaveBeenCalledWith('a');

    const close = container.querySelector<HTMLButtonElement>(
      'button[aria-label="关闭标签 笔记.md"]',
    );
    expect(close).not.toBeNull();
    expect(close?.getAttribute('aria-label')).toBe('关闭标签 笔记.md');
    await user.click(close!);
    expect(props.onRequestClose).toHaveBeenCalledWith('a');
  });

  it('supports closing the focused tab with Delete', async () => {
    const user = userEvent.setup();
    const { props } = renderTabBar();
    await user.click(screen.getByRole('tab', { name: '笔记.md' }));
    await user.keyboard('{Delete}');
    expect(props.onRequestClose).toHaveBeenCalledWith('a');
  });

  it('localizes close labels in en-US', () => {
    const { container, i18n } = renderTabBar({}, 'en-US');
    expect(screen.getByRole('tablist', { name: i18n.t('tabs.list') })).toBeInTheDocument();
    const close = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Close tab 笔记.md"]',
    );
    expect(close?.getAttribute('aria-label')).toBe('Close tab 笔记.md');
    expect(screen.getByText(i18n.t('tabs.unsaved'))).toBeInTheDocument();
  });

  it('closes a tab on auxiliary click without closing on primary click or mousedown', () => {
    const { props } = renderTabBar();
    const tab = screen.getByRole('tab', { name: '笔记.md' });

    fireEvent.mouseDown(tab, { button: 0 });
    fireEvent.mouseDown(tab, { button: 1 });
    expect(props.onRequestClose).not.toHaveBeenCalled();

    fireEvent(tab, new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }));
    expect(props.onRequestClose).toHaveBeenCalledTimes(1);
    expect(props.onRequestClose).toHaveBeenCalledWith('a');

    fireEvent(
      screen.getByRole('tab', { name: /草稿\.md/ }),
      new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }),
    );
    expect(props.onRequestClose).toHaveBeenCalledTimes(2);
    expect(props.onRequestClose).toHaveBeenLastCalledWith('b');
  });

  it('closes only the original tab once when the first tab disappears between mousedown and auxclick', () => {
    const onRequestClose = vi.fn();
    const { rerender, rerenderWithProps } = renderTabBar({ onRequestClose });
    const firstTab = screen.getByRole('tab', { name: '笔记.md' });

    fireEvent.mouseDown(firstTab, { button: 1 });
    expect(onRequestClose).not.toHaveBeenCalled();

    // 模拟 mousedown 后第一个标签被移除、相邻标签移到指针下方。
    rerender(rerenderWithProps({ tabs: TABS.slice(1), activeId: 'b' }));
    fireEvent(
      screen.getByRole('tab', { name: /草稿\.md/ }),
      new MouseEvent('auxclick', { bubbles: true, cancelable: true, button: 1 }),
    );

    expect(onRequestClose).toHaveBeenCalledTimes(1);
    expect(onRequestClose).toHaveBeenCalledWith('b');
  });

  it('cycles tabs with Ctrl+Tab and Ctrl+Shift+Tab and prevents the default action', () => {
    const { props, rerender, rerenderWithProps } = renderTabBar({ activeId: 'a' });

    const forward = new KeyboardEvent('keydown', {
      key: 'Tab',
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(forward);
    expect(forward.defaultPrevented).toBe(true);
    expect(props.onSelect).toHaveBeenLastCalledWith('b');

    const backward = new KeyboardEvent('keydown', {
      key: 'Tab',
      ctrlKey: true,
      shiftKey: true,
      cancelable: true,
    });
    window.dispatchEvent(backward);
    expect(backward.defaultPrevented).toBe(true);
    expect(props.onSelect).toHaveBeenLastCalledWith('c');

    rerender(rerenderWithProps({ activeId: 'c' }));
    fireEvent.keyDown(window, { key: 'Tab', ctrlKey: true });
    expect(props.onSelect).toHaveBeenLastCalledWith('a');

    rerender(rerenderWithProps({ activeId: 'a' }));
    fireEvent.keyDown(window, { key: 'Tab', ctrlKey: true, shiftKey: true });
    expect(props.onSelect).toHaveBeenLastCalledWith('c');

    const plainTab = new KeyboardEvent('keydown', { key: 'Tab', cancelable: true });
    window.dispatchEvent(plainTab);
    expect(plainTab.defaultPrevented).toBe(false);
  });
});

describe('SourceEditor active document mounting', () => {
  it('renders the editor container before the document exists and activates once it is created', async () => {
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    const controller = new EditorController();
    const renderEditor = () => (
      <I18nextProvider i18n={i18n}>
        <SourceEditor controller={controller} activeId="a" />
      </I18nextProvider>
    );
    const { container, rerender } = render(renderEditor());

    expect(screen.getByRole('region', { name: i18n.t('editor.label') })).toBeInTheDocument();
    expect(container.querySelector('.cm-editor')).not.toBeNull();

    controller.createDocument('a', 'alpha');
    rerender(renderEditor());

    await waitFor(() => {
      expect(container.querySelector('.cm-content')).toHaveTextContent('alpha');
    });
  });

  it('does not render the editor when there is no active document', () => {
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    const controller = new EditorController();
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <SourceEditor controller={controller} activeId={null} />
      </I18nextProvider>,
    );

    expect(container.querySelector('.cm-editor')).toBeNull();
    expect(screen.queryByRole('region', { name: i18n.t('editor.label') })).not.toBeInTheDocument();
  });
});

describe('AppShell top bar slot', () => {
  it('renders the tab bar above the main content without changing the sidebar slot', () => {
    render(
      <AppShell topBar={<span data-testid="top-bar" />} sidebar={<span data-testid="sidebar" />}>
        <span data-testid="main-content" />
      </AppShell>,
    );

    const main = screen.getByRole('main');
    expect(screen.getByTestId('top-bar')).toBeInTheDocument();
    expect(screen.getByTestId('sidebar')).toBeInTheDocument();
    expect(main).toContainElement(screen.getByTestId('main-content'));
    expect(main).not.toContainElement(screen.getByTestId('top-bar'));
  });
});
