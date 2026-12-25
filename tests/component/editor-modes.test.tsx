// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { I18nextProvider } from 'react-i18next';
import { describe, expect, it } from 'vitest';
import { EditorController } from '../../src/renderer/editor/EditorController';
import { SourceEditor } from '../../src/renderer/editor/SourceEditor';
import { initRendererI18n } from '../../src/renderer/i18n';

describe('SourceEditor mode presentation', () => {
  it('applies document typography classes in edit mode only', async () => {
    const i18n = initRendererI18n('zh-CN', 'zh-CN');
    const controller = new EditorController();
    controller.createDocument('a', '# Title');

    const renderEditor = (mode: 'edit' | 'source') => (
      <I18nextProvider i18n={i18n}>
        <SourceEditor controller={controller} activeId="a" mode={mode} />
      </I18nextProvider>
    );

    const { container, rerender } = render(renderEditor('edit'));
    const region = screen.getByRole('region', { name: i18n.t('editor.label') });
    expect(region).toHaveClass('tv-document');
    await waitFor(() => {
      expect(container.querySelector('.cm-content')).not.toBeNull();
    });

    rerender(renderEditor('source'));
    expect(screen.getByRole('region', { name: i18n.t('editor.label') })).not.toHaveClass(
      'tv-document',
    );
  });
});
