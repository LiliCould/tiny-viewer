// @vitest-environment jsdom
import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EditorController } from '../../src/renderer/editor/EditorController';
import { useDocumentText } from '../../src/renderer/hooks/useDocumentText';

describe('useDocumentText', () => {
  it('returns text and refreshes on controller content changes', () => {
    const controller = new EditorController();
    controller.createDocument('a', 'alpha');
    const { result } = renderHook(() => useDocumentText(controller, 'a'));
    expect(result.current.text).toBe('alpha');

    act(() => {
      controller.replaceText('a', 'beta', { suppressDirty: true });
    });
    expect(result.current.text).toBe('beta');

    act(() => {
      controller.resetText('a', 'disk');
    });
    expect(result.current.text).toBe('disk');
  });

  it('is empty when there is no active document', () => {
    const controller = new EditorController();
    const { result } = renderHook(() => useDocumentText(controller, null));
    expect(result.current.text).toBe('');
  });
});
