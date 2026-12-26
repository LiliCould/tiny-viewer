// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState, type ReactElement } from 'react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { FindReplaceBar } from '../../src/renderer/features/search/FindReplaceBar';
import {
  useDocumentSearch,
  type DocumentSearchController,
} from '../../src/renderer/features/search/useDocumentSearch';
import { initRendererI18n } from '../../src/renderer/i18n';

function renderWithI18n(element: ReactElement) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  return { i18n, ...render(<I18nextProvider i18n={i18n}>{element}</I18nextProvider>) };
}

describe('FindReplaceBar', () => {
  it('shows match count, toggles options and handles next/previous/escape', async () => {
    const user = userEvent.setup();
    const onToggleOption = vi.fn();
    const onNext = vi.fn();
    const onPrevious = vi.fn();
    const onClose = vi.fn();
    const { i18n } = renderWithI18n(
      <FindReplaceBar
        open
        replaceMode={false}
        query="task"
        replacement=""
        options={{ caseSensitive: false, wholeWord: false, regex: false }}
        matchCount={3}
        activeIndex={1}
        onChangeQuery={vi.fn()}
        onChangeReplacement={vi.fn()}
        onToggleOption={onToggleOption}
        onNext={onNext}
        onPrevious={onPrevious}
        onReplaceCurrent={vi.fn()}
        onReplaceAll={vi.fn()}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('search', { name: i18n.t('search.barLabel') })).toBeInTheDocument();
    expect(screen.getByText('2 / 3')).toBeInTheDocument();
    const queryInput = screen.getByRole('textbox', { name: i18n.t('search.findLabel') });
    expect(queryInput).toHaveFocus();

    await user.click(screen.getByRole('button', { name: i18n.t('search.caseSensitive') }));
    expect(onToggleOption).toHaveBeenCalledWith('caseSensitive');
    await user.click(screen.getByRole('button', { name: i18n.t('search.regex') }));
    expect(onToggleOption).toHaveBeenCalledWith('regex');
    await user.click(screen.getByRole('button', { name: i18n.t('search.next') }));
    expect(onNext).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole('button', { name: i18n.t('search.previous') }));
    expect(onPrevious).toHaveBeenCalledTimes(1);

    await user.type(queryInput, '{Enter}');
    expect(onNext).toHaveBeenCalledTimes(2);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shows replace controls, invalid regex message and replaces through callbacks', () => {
    const onReplaceCurrent = vi.fn();
    const onReplaceAll = vi.fn();
    const { i18n } = renderWithI18n(
      <FindReplaceBar
        open
        replaceMode
        query="["
        replacement="x"
        options={{ caseSensitive: false, wholeWord: false, regex: true }}
        matchCount={0}
        activeIndex={-1}
        error="INVALID_REGEX"
        onChangeQuery={vi.fn()}
        onChangeReplacement={vi.fn()}
        onToggleOption={vi.fn()}
        onNext={vi.fn()}
        onPrevious={vi.fn()}
        onReplaceCurrent={onReplaceCurrent}
        onReplaceAll={onReplaceAll}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert')).toHaveTextContent(i18n.t('search.invalidRegex'));
    const replaceButton = screen.getByRole('button', { name: i18n.t('search.replaceCurrent') });
    const replaceAllButton = screen.getByRole('button', { name: i18n.t('search.replaceAll') });
    expect(replaceButton).toBeDisabled();
    expect(replaceAllButton).toBeDisabled();
    expect(screen.getByRole('textbox', { name: i18n.t('search.replaceLabel') })).toHaveValue('x');
  });
});

function SearchHarness({
  initialText,
  onText,
}: {
  initialText: string;
  onText?: (text: string) => void;
}) {
  const [text, setText] = useState(initialText);
  const search: DocumentSearchController = useDocumentSearch({
    docId: 'doc-1',
    text,
    onReplaceText: (nextText) => {
      setText(nextText);
      onText?.(nextText);
    },
  });
  return (
    <div>
      <button type="button" onClick={search.openFind}>
        open-find
      </button>
      <button type="button" onClick={search.openReplace}>
        open-replace
      </button>
      <button type="button" onClick={search.next}>
        next
      </button>
      <button type="button" onClick={search.previous}>
        previous
      </button>
      <button type="button" onClick={search.replaceCurrent}>
        replace-one
      </button>
      <button type="button" onClick={search.replaceEvery}>
        replace-every
      </button>
      <input
        aria-label="query"
        value={search.query}
        onChange={(event) => search.setQuery(event.target.value)}
      />
      <input
        aria-label="replacement"
        value={search.replacement}
        onChange={(event) => search.setReplacement(event.target.value)}
      />
      <button type="button" onClick={() => search.toggleOption('wholeWord')}>
        toggle-whole
      </button>
      <FindReplaceBar
        open={search.open}
        replaceMode={search.replaceMode}
        query={search.query}
        replacement={search.replacement}
        options={search.options}
        matchCount={search.matches.length}
        activeIndex={search.activeIndex}
        error={search.error}
        onChangeQuery={search.setQuery}
        onChangeReplacement={search.setReplacement}
        onToggleOption={search.toggleOption}
        onNext={search.next}
        onPrevious={search.previous}
        onReplaceCurrent={search.replaceCurrent}
        onReplaceAll={search.replaceEvery}
        onClose={search.close}
      />
      <output data-testid="active-match">{search.activeMatch?.from ?? -1}</output>
      <div data-testid="text">{text}</div>
    </div>
  );
}

describe('useDocumentSearch', () => {
  it('opens find/replace, cycles matches and replaces current/all with dirty text updates', async () => {
    const user = userEvent.setup();
    const onText = vi.fn();
    const { i18n } = renderWithI18n(<SearchHarness initialText="one two one" onText={onText} />);

    await user.click(screen.getByRole('button', { name: 'open-find' }));
    await user.type(screen.getByRole('textbox', { name: i18n.t('search.findLabel') }), 'one');
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    expect(screen.getByTestId('active-match')).toHaveTextContent('0');

    await user.click(screen.getByRole('button', { name: i18n.t('search.next') }));
    expect(screen.getByText('2 / 2')).toBeInTheDocument();
    expect(screen.getByTestId('active-match')).toHaveTextContent('8');
    await user.click(screen.getByRole('button', { name: i18n.t('search.next') }));
    expect(screen.getByTestId('active-match')).toHaveTextContent('0');

    await user.click(screen.getByRole('button', { name: 'open-replace' }));
    await user.type(screen.getByRole('textbox', { name: i18n.t('search.replaceLabel') }), 'X');
    await user.click(screen.getByRole('button', { name: i18n.t('search.replaceCurrent') }));
    expect(screen.getByTestId('text')).toHaveTextContent('X two one');
    expect(onText).toHaveBeenLastCalledWith('X two one');

    await user.click(screen.getByRole('button', { name: i18n.t('search.replaceAll') }));
    expect(screen.getByTestId('text')).toHaveTextContent('X two X');
    expect(onText).toHaveBeenLastCalledWith('X two X');
  });
});
