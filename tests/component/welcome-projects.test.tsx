// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { initRendererI18n } from '../../src/renderer/i18n';
import {
  WelcomePage,
  type WelcomePageProps,
} from '../../src/renderer/features/welcome/WelcomePage';
import type { LanguageSetting, ProjectWithExists } from '../../src/shared/types';

function renderWithLocale(ui: ReactElement, locale: LanguageSetting = 'zh-CN') {
  const i18n = initRendererI18n(locale, 'zh-CN');
  return { ...render(<I18nextProvider i18n={i18n}>{ui}</I18nextProvider>), i18n };
}

const PROJECTS: ProjectWithExists[] = [
  {
    id: 'project-1',
    name: '工作笔记',
    path: 'C:\\Users\\测试\\工作笔记',
    addedAt: 1,
    exists: true,
  },
  {
    id: 'project-2',
    name: '归档',
    path: 'D:\\Archive',
    addedAt: 2,
    exists: false,
  },
];

function createProps(overrides: Partial<WelcomePageProps> = {}): WelcomePageProps {
  return {
    mode: 'workspace',
    projects: [],
    onOpenFolder: vi.fn(),
    onOpenFile: vi.fn(),
    onOpenProject: vi.fn(),
    onRemoveProject: vi.fn(),
    onSettings: vi.fn(),
    ...overrides,
  };
}

describe('WelcomePage', () => {
  it('renders projects, paths and prominent localized remove buttons in workspace mode', async () => {
    const user = userEvent.setup();
    const props = createProps({ mode: 'workspace', projects: PROJECTS });
    const { i18n } = renderWithLocale(<WelcomePage {...props} />);

    expect(
      screen.getByRole('heading', { level: 1, name: i18n.t('welcome.title') }),
    ).toBeInTheDocument();
    expect(screen.getByText(i18n.t('welcome.subtitle'))).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: i18n.t('projects.title') })).toBeInTheDocument();

    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]!).getByText('工作笔记')).toBeInTheDocument();
    expect(within(items[0]!).getByText('C:\\Users\\测试\\工作笔记')).toBeInTheDocument();
    expect(within(items[1]!).getByText('归档')).toBeInTheDocument();
    expect(within(items[1]!).getByText('D:\\Archive')).toBeInTheDocument();

    const firstRemove = within(items[0]!).getByRole('button', {
      name: i18n.t('projects.remove'),
    });
    const secondRemove = within(items[1]!).getByRole('button', {
      name: i18n.t('projects.remove'),
    });
    expect(firstRemove).toBeVisible();
    expect(secondRemove).toBeVisible();

    await user.click(secondRemove);
    expect(props.onRemoveProject).toHaveBeenCalledTimes(1);
    expect(props.onRemoveProject).toHaveBeenCalledWith(PROJECTS[1]);

    await user.click(screen.getByRole('button', { name: i18n.t('welcome.openFolder') }));
    expect(props.onOpenFolder).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: i18n.t('welcome.openFile') }));
    expect(props.onOpenFile).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: i18n.t('common.settings') }));
    expect(props.onSettings).toHaveBeenCalledTimes(1);
  });

  it('opens a historical project from its row without triggering removal', async () => {
    const user = userEvent.setup();
    const props = createProps({ mode: 'workspace', projects: PROJECTS });
    renderWithLocale(<WelcomePage {...props} />);

    await user.click(screen.getByRole('button', { name: /工作笔记/ }));
    expect(props.onOpenProject).toHaveBeenCalledTimes(1);
    expect(props.onOpenProject).toHaveBeenCalledWith(PROJECTS[0]);
    expect(props.onRemoveProject).not.toHaveBeenCalled();

    const items = screen.getAllByRole('listitem');
    await user.click(within(items[1]!).getByRole('button', { name: /移除项目/ }));
    expect(props.onRemoveProject).toHaveBeenCalledWith(PROJECTS[1]);
    expect(props.onOpenProject).toHaveBeenCalledTimes(1);
  });

  it('shows a localized missing marker only for projects whose path no longer exists', () => {
    const props = createProps({ mode: 'workspace', projects: PROJECTS });
    const { i18n } = renderWithLocale(<WelcomePage {...props} />);

    const items = screen.getAllByRole('listitem');
    expect(within(items[0]!).queryByText(i18n.t('projects.missing'))).not.toBeInTheDocument();
    expect(within(items[1]!).getByText(i18n.t('projects.missing'))).toBeInTheDocument();
    expect(screen.getAllByText(i18n.t('projects.missing'))).toHaveLength(1);
  });

  it('shows localized empty-state copy when there are no projects', () => {
    const props = createProps({ mode: 'workspace', projects: [] });
    const { i18n } = renderWithLocale(<WelcomePage {...props} />);

    expect(screen.getByText(i18n.t('projects.empty'))).toBeInTheDocument();
    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: i18n.t('welcome.openFolder') })).toBeInTheDocument();
  });

  it('renders only the open-file entry and hint in single-file mode', async () => {
    const user = userEvent.setup();
    const props = createProps({ mode: 'single-file', projects: PROJECTS });
    const { i18n } = renderWithLocale(<WelcomePage {...props} />);

    expect(screen.queryByRole('list')).not.toBeInTheDocument();
    expect(screen.queryByText('工作笔记')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: i18n.t('welcome.openFolder') }),
    ).not.toBeInTheDocument();
    expect(screen.getByText(i18n.t('welcome.singlePageHint'))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: i18n.t('welcome.openFile') }));
    expect(props.onOpenFile).toHaveBeenCalledTimes(1);
    expect(props.onOpenFolder).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: i18n.t('common.settings') }));
    expect(props.onSettings).toHaveBeenCalledTimes(1);
  });

  it('renders copy from en-US resources when the locale changes', () => {
    const props = createProps({ mode: 'workspace', projects: [PROJECTS[1]!] });
    const { i18n } = renderWithLocale(<WelcomePage {...props} />, 'en-US');

    expect(i18n.language).toBe('en-US');
    expect(screen.getByRole('heading', { level: 1, name: 'tiny-viewer' })).toBeInTheDocument();
    expect(
      screen.getByText('A local-first Markdown reading and writing workspace.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open Folder' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open File' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Remove project' })).toBeInTheDocument();
    expect(screen.getByText('Path not found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Settings' })).toBeInTheDocument();
    expect(screen.queryByText('路径不存在')).not.toBeInTheDocument();
    expect(screen.queryByText('打开文件夹')).not.toBeInTheDocument();
  });
});
