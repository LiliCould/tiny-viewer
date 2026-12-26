// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { SearchPalette } from '../../src/renderer/features/search/SearchPalette';
import { initRendererI18n } from '../../src/renderer/i18n';
import type { WorkspaceSearchRequest } from '../../src/shared/schemas/ipc';
import type { WorkspaceSearchResponse } from '../../src/shared/schemas/workspaceSearch';

function renderPalette(options: {
  workspacePath?: string | null;
  search?: (request: WorkspaceSearchRequest) => Promise<WorkspaceSearchResponse>;
  onOpenResult?: (result: {
    filePath: string;
    line: number;
    column: number;
    query: string;
    options: { caseSensitive: boolean; wholeWord: boolean; regex: boolean };
  }) => void;
  onClose?: () => void;
}) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  const onClose = options.onClose ?? vi.fn();
  const onOpenResult = options.onOpenResult ?? vi.fn();
  const search =
    options.search ??
    vi.fn(async () => ({
      files: [],
      totalMatches: 0,
      truncated: false,
    }));
  const result = render(
    <I18nextProvider i18n={i18n}>
      <SearchPalette
        open
        workspacePath={'workspacePath' in options ? (options.workspacePath ?? null) : 'C:\\work'}
        onClose={onClose}
        onOpenResult={onOpenResult}
        search={search}
        debounceMs={0}
      />
    </I18nextProvider>,
  );
  return { ...result, i18n, onClose, onOpenResult, search };
}

describe('SearchPalette', () => {
  it('debounces workspace search, shows grouped results and opens a match', async () => {
    const user = userEvent.setup();
    const search = vi.fn(async (): Promise<WorkspaceSearchResponse> => ({
      files: [
        {
          filePath: 'C:\\work\\guide.md',
          relativePath: 'guide.md',
          nameMatched: true,
          matches: [],
        },
        {
          filePath: 'C:\\work\\notes\\a.md',
          relativePath: 'notes/a.md',
          nameMatched: false,
          matches: [
            {
              line: 2,
              column: 1,
              preview: 'find me here',
              ranges: [{ start: 0, length: 4 }],
            },
          ],
        },
      ],
      totalMatches: 2,
      truncated: false,
    }));
    const { i18n, onOpenResult } = renderPalette({ search });

    const dialog = screen.getByRole('dialog', { name: i18n.t('search.paletteLabel') });
    const input = within(dialog).getByRole('textbox', { name: i18n.t('search.paletteLabel') });
    expect(input).toHaveFocus();
    await user.type(input, 'find');
    await waitFor(() => {
      expect(search).toHaveBeenCalledWith({
        workspacePath: 'C:\\work',
        query: 'find',
        caseSensitive: false,
        wholeWord: false,
        regex: false,
      });
    });

    expect(await within(dialog).findByText(i18n.t('search.fileMatch'))).toBeInTheDocument();
    const preview = within(dialog).getByText('find');
    expect(preview.tagName).toBe('MARK');
    expect(within(dialog).getByText('me here')).toBeInTheDocument();
    expect(
      within(dialog).getByText(i18n.t('search.resultCount', { count: 2 })),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /notes\/a\.md/ }));
    expect(onOpenResult).toHaveBeenCalledWith({
      filePath: 'C:\\work\\notes\\a.md',
      line: 2,
      column: 1,
      query: 'find',
      options: { caseSensitive: false, wholeWord: false, regex: false },
    });
  });

  it('toggles match options, shows empty workspace/no-result states and closes on Escape', async () => {
    const user = userEvent.setup();
    const search = vi.fn(async (): Promise<WorkspaceSearchResponse> => ({
      files: [],
      totalMatches: 0,
      truncated: false,
    }));
    const { i18n, onClose } = renderPalette({ search });

    const dialog = screen.getByRole('dialog', { name: i18n.t('search.paletteLabel') });
    expect(within(dialog).getByText(i18n.t('search.emptyPrompt'))).toBeInTheDocument();
    const input = within(dialog).getByRole('textbox', { name: i18n.t('search.paletteLabel') });
    await user.type(input, 'abc');
    await waitFor(() =>
      expect(search).toHaveBeenLastCalledWith({
        workspacePath: 'C:\\work',
        query: 'abc',
        caseSensitive: false,
        wholeWord: false,
        regex: false,
      }),
    );
    expect(await within(dialog).findByText(i18n.t('search.noResults'))).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: i18n.t('search.regex') }));
    await waitFor(() =>
      expect(search).toHaveBeenLastCalledWith({
        workspacePath: 'C:\\work',
        query: 'abc',
        caseSensitive: false,
        wholeWord: false,
        regex: true,
      }),
    );
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalled();
  });

  it('shows a no-workspace message without searching', async () => {
    const user = userEvent.setup();
    const { i18n, search } = renderPalette({ workspacePath: null });
    const dialog = screen.getByRole('dialog', { name: i18n.t('search.paletteLabel') });
    expect(within(dialog).getByText(i18n.t('search.noWorkspace'))).toBeInTheDocument();
    const input = within(dialog).getByRole('textbox', { name: i18n.t('search.paletteLabel') });
    await user.type(input, 'abc');
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(search).not.toHaveBeenCalled();
  });
});
