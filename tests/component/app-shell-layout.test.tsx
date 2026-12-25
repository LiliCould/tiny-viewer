// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppShell } from '../../src/renderer/app/AppShell';
import { StatusBar } from '../../src/renderer/app/StatusBar';
import { ModeSwitch } from '../../src/renderer/components/ModeSwitch';
import { DocumentHeader } from '../../src/renderer/features/tabs/DocumentHeader';
import { initRendererI18n } from '../../src/renderer/i18n';

let i18n = initRendererI18n('zh-CN', 'zh-CN');

beforeEach(() => {
  i18n = initRendererI18n('zh-CN', 'zh-CN');
});

describe('ModeSwitch', () => {
  it('renders three modes with source active and disabled non-source modes', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <I18nextProvider i18n={i18n}>
        <ModeSwitch value="source" onChange={onChange} disabledModes={['read', 'edit']} />
      </I18nextProvider>,
    );

    const group = screen.getByRole('radiogroup', { name: i18n.t('editor.modeLegend') });
    const read = within(group).getByRole('radio', { name: i18n.t('editor.modeRead') });
    const edit = within(group).getByRole('radio', { name: i18n.t('editor.modeEdit') });
    const source = within(group).getByRole('radio', { name: i18n.t('editor.modeSource') });

    expect(source).toBeChecked();
    expect(read).toBeDisabled();
    expect(edit).toBeDisabled();
    expect(read).toHaveAttribute('title', i18n.t('editor.modeUnavailable'));
    expect(edit).toHaveAttribute('title', i18n.t('editor.modeUnavailable'));

    await user.click(edit);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('calls onChange for all enabled mode choices', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    render(
      <I18nextProvider i18n={i18n}>
        <ModeSwitch value="source" onChange={onChange} />
      </I18nextProvider>,
    );

    await user.click(screen.getByRole('radio', { name: i18n.t('editor.modeEdit') }));
    expect(onChange).toHaveBeenCalledWith('edit');
    await user.click(screen.getByRole('radio', { name: i18n.t('editor.modeRead') }));
    expect(onChange).toHaveBeenCalledWith('read');
  });
});

describe('DocumentHeader', () => {
  it('shows the document title and mode switch for single-file windows', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <DocumentHeader title="开始.md" mode="source" disabledModes={['read', 'edit']} />
      </I18nextProvider>,
    );

    expect(screen.getByText('开始.md')).toBeInTheDocument();
    expect(
      screen.getByRole('radiogroup', { name: i18n.t('editor.modeLegend') }),
    ).toBeInTheDocument();
  });
});

describe('StatusBar', () => {
  it('shows encoding, eol, clean state and markdown label', () => {
    render(
      <I18nextProvider i18n={i18n}>
        <StatusBar encoding="utf8" eol="lf" dirty={false} conflict={false} missing={false} />
      </I18nextProvider>,
    );
    expect(screen.getByText('UTF-8 · LF')).toBeInTheDocument();
    expect(screen.getByText(i18n.t('status.saved'))).toBeInTheDocument();
    expect(screen.getByText(i18n.t('status.markdown'))).toBeInTheDocument();
  });

  it('prioritizes conflict and missing over dirty', () => {
    const { rerender } = render(
      <I18nextProvider i18n={i18n}>
        <StatusBar encoding="utf16le" eol="crlf" dirty conflict missing={false} />
      </I18nextProvider>,
    );
    expect(screen.getByText('UTF-16 LE · CRLF')).toBeInTheDocument();
    expect(screen.getByText(i18n.t('status.conflict'))).toBeInTheDocument();

    rerender(
      <I18nextProvider i18n={i18n}>
        <StatusBar encoding="utf8-bom" eol="cr" dirty missing conflict={false} />
      </I18nextProvider>,
    );
    expect(screen.getByText(i18n.t('status.missing'))).toBeInTheDocument();
    expect(screen.getByText('UTF-8 BOM · CR')).toBeInTheDocument();

    rerender(
      <I18nextProvider i18n={i18n}>
        <StatusBar encoding="utf16be" eol="lf" dirty conflict={false} missing={false} />
      </I18nextProvider>,
    );
    expect(screen.getByText(i18n.t('status.unsaved'))).toBeInTheDocument();
    expect(screen.getByText('UTF-16 BE · LF')).toBeInTheDocument();
  });
});

describe('AppShell drag overlay', () => {
  it('shows the localized drop overlay only for file drags', () => {
    const { container } = render(
      <I18nextProvider i18n={i18n}>
        <AppShell statusBar={<span>status-slot</span>}>
          <div>content-slot</div>
        </AppShell>
      </I18nextProvider>,
    );
    const shell = container.firstElementChild as HTMLElement;
    expect(shell).not.toBeNull();
    expect(screen.getByText('status-slot')).toBeInTheDocument();

    fireEvent.dragEnter(shell as HTMLElement, {
      dataTransfer: { types: ['text/plain'], files: [] },
    });
    expect(screen.queryByText(i18n.t('drop.overlayHint'))).not.toBeInTheDocument();

    fireEvent.dragEnter(shell as HTMLElement, {
      dataTransfer: { types: ['Files'], files: [] },
    });
    expect(screen.getByText(i18n.t('drop.overlayHint'))).toBeInTheDocument();

    fireEvent.dragLeave(shell as HTMLElement, {
      dataTransfer: { types: ['Files'], files: [] },
    });
    expect(screen.queryByText(i18n.t('drop.overlayHint'))).not.toBeInTheDocument();

    fireEvent.dragEnter(shell as HTMLElement, {
      dataTransfer: { types: ['Files'], files: [] },
    });
    fireEvent.drop(shell as HTMLElement, {
      dataTransfer: { types: ['Files'], files: [] },
    });
    expect(screen.queryByText(i18n.t('drop.overlayHint'))).not.toBeInTheDocument();
  });
});
