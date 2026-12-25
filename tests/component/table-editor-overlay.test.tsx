// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it, vi } from 'vitest';
import { TableEditorOverlay } from '../../src/renderer/editor/table/TableEditorOverlay';
import type { TableModel } from '../../src/renderer/editor/table/tableModel';
import { initRendererI18n } from '../../src/renderer/i18n';

function makeProps(overrides: Partial<Parameters<typeof TableEditorOverlay>[0]> = {}) {
  const i18n = initRendererI18n('zh-CN', 'zh-CN');
  const model: TableModel = {
    align: ['default', 'default'],
    header: ['A', 'B'],
    rows: [['1', '2']],
  };
  const props = {
    session: { docId: 'a', range: { from: 0, to: 10 }, model },
    onModelChange: vi.fn(),
    onClose: vi.fn(),
    onEditSource: vi.fn(),
    registerFlush: vi.fn(() => () => undefined),
    ...overrides,
  };
  render(
    <I18nextProvider i18n={i18n}>
      <TableEditorOverlay {...props} />
    </I18nextProvider>,
  );
  return {
    i18n,
    props,
    overlay: screen.getByRole('group', { name: i18n.t('table.toolbarLabel') }),
  };
}

describe('TableEditorOverlay', () => {
  it('renders editable cells and localized toolbar controls', () => {
    const { i18n, overlay } = makeProps();
    expect(within(overlay).getAllByRole('textbox')).toHaveLength(4);
    expect(
      within(overlay).getByRole('button', { name: i18n.t('table.addRow') }),
    ).toBeInTheDocument();
    expect(within(overlay).getByRole('button', { name: i18n.t('table.removeRow') })).toBeDisabled();
    expect(
      within(overlay).getByRole('button', { name: i18n.t('table.addColumn') }),
    ).toBeInTheDocument();
    expect(
      within(overlay).getByRole('button', { name: i18n.t('table.removeColumn') }),
    ).toBeInTheDocument();
    expect(
      within(overlay).getByRole('button', { name: i18n.t('table.editSource') }),
    ).toBeInTheDocument();
    expect(overlay.style.getPropertyValue('--tv-table-overlay-top')).toMatch(/px$/u);
    expect(overlay.style.getPropertyValue('--tv-table-overlay-left')).toMatch(/px$/u);
    expect(overlay.style.getPropertyValue('--tv-table-overlay-width')).toMatch(/px$/u);
  });

  it('emits model changes for cell input and structural operations', async () => {
    const user = userEvent.setup();
    const { i18n, props, overlay } = makeProps();
    const inputs = within(overlay).getAllByRole('textbox');
    fireEvent.change(inputs[2]!, { target: { value: 'changed' } });
    expect(props.onModelChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ rows: [['changed', '2']] }),
    );

    await user.click(within(overlay).getByRole('button', { name: i18n.t('table.addRow') }));
    expect(props.onModelChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        rows: [
          ['changed', '2'],
          ['', ''],
        ],
      }),
    );
    await user.click(within(overlay).getByRole('button', { name: i18n.t('table.addColumn') }));
    expect(props.onModelChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ header: ['A', 'B', ''] }),
    );
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('defers IME composition updates until compositionend and flushes pending input', () => {
    const letFlush: { fn: (() => void) | null } = { fn: null };
    const { i18n, props, overlay } = makeProps({
      registerFlush: (flush: () => void) => {
        letFlush.fn = flush;
        return () => undefined;
      },
    });
    expect(props.registerFlush).toBeDefined();
    const input = within(overlay).getAllByRole('textbox')[2]!;
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: '中文' } });
    expect(props.onModelChange).not.toHaveBeenCalled();
    fireEvent.compositionEnd(input);
    expect(props.onModelChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ rows: [['中文', '2']] }),
    );

    vi.mocked(props.onModelChange).mockClear();
    fireEvent.compositionStart(input);
    fireEvent.change(input, { target: { value: '组合' } });
    letFlush.fn?.();
    expect(props.onModelChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ rows: [['组合', '2']] }),
    );
    expect(i18n.t('table.editSource')).toBeTruthy();
  });

  it('closes on outside blur or Escape, keeps focus inside toolbar, and handles edit source', async () => {
    const user = userEvent.setup();
    const { i18n, props, overlay } = makeProps();
    const addButton = within(overlay).getByRole('button', { name: i18n.t('table.addRow') });
    fireEvent.blur(overlay, { relatedTarget: addButton });
    expect(props.onClose).not.toHaveBeenCalled();

    const outside = document.createElement('button');
    document.body.append(outside);
    fireEvent.blur(overlay, { relatedTarget: outside });
    expect(props.onClose).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(overlay, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(2);

    await user.click(within(overlay).getByRole('button', { name: i18n.t('table.editSource') }));
    expect(props.onEditSource).toHaveBeenCalledTimes(1);
  });
});
