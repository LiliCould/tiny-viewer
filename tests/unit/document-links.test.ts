import { describe, expect, it, vi } from 'vitest';
import { createDocumentLinkHandler } from '../../src/renderer/features/links/documentLinks';
import type { WindowContext } from '../../src/shared/types';
import type { DocumentMeta } from '../../src/renderer/stores/documentStore';

const context: WindowContext = {
  windowId: 'w1',
  kind: 'workspace',
  workspacePath: 'C:\\Notes',
  filePath: 'C:\\Notes\\a.md',
  allowedRoots: ['C:\\Notes'],
};
const doc: DocumentMeta = {
  id: 'a',
  kind: 'file',
  filePath: 'C:\\Notes\\a.md',
  title: 'a.md',
  dirty: false,
  baselineVersion: 'v1',
  encoding: 'utf8',
  eol: 'lf',
  mode: 'edit',
  conflict: null,
  missing: false,
};

function createDeps(overrides: Partial<Parameters<typeof createDocumentLinkHandler>[0]> = {}) {
  const order: string[] = [];
  const deps = {
    getDocument: vi.fn(() => doc as DocumentMeta | null),
    getContext: vi.fn(() => context as WindowContext | null),
    openExternal: vi.fn(async (url: string) => {
      order.push(`external:${url}`);
    }),
    openDocument: vi.fn(async (path: string) => {
      order.push(`document:${path}`);
    }),
    syncWindowDocuments: vi.fn(async () => {
      order.push('sync');
    }),
    navigateAnchor: vi.fn((anchor: string) => {
      order.push(`anchor:${anchor}`);
    }),
    reportError: vi.fn(),
    ...overrides,
  };
  return { deps, order, handler: createDocumentLinkHandler(deps) };
}

describe('createDocumentLinkHandler', () => {
  it('navigates anchors and opens safe external links', async () => {
    const { deps, handler, order } = createDeps();
    await handler('#section%201');
    expect(deps.navigateAnchor).toHaveBeenCalledWith('section 1');
    await handler('https://example.com/a');
    expect(deps.openExternal).toHaveBeenCalledWith('https://example.com/a');
    expect(order).toEqual(['anchor:section 1', 'external:https://example.com/a']);
  });

  it('syncs window documents before opening a resolved relative markdown path', async () => {
    const { deps, handler, order } = createDeps();
    await handler('./子目录/b%20c.md');
    expect(deps.syncWindowDocuments).toHaveBeenCalled();
    expect(deps.openDocument).toHaveBeenCalledWith('C:/Notes/子目录/b c.md');
    expect(order).toEqual(['sync', 'document:C:/Notes/子目录/b c.md']);
  });

  it('reports localized error payloads and never opens rejected targets', async () => {
    const { deps, handler } = createDeps();
    await handler('../../outside.md');
    expect(deps.reportError).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: 'PATH_OUTSIDE_ALLOWED_ROOTS' }),
    );
    await handler('index.html');
    expect(deps.reportError).toHaveBeenLastCalledWith(
      expect.objectContaining({ code: 'LINK_UNSUPPORTED' }),
    );
    await handler('javascript:alert(1)');
    expect(deps.openDocument).not.toHaveBeenCalled();
    expect(deps.openExternal).not.toHaveBeenCalled();
  });

  it('reports async external and open failures via reportError', async () => {
    const failing = createDeps({
      openExternal: vi.fn(async () => {
        throw new Error('blocked');
      }),
    });
    await failing.handler('https://example.com');
    expect(failing.deps.reportError).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'UNKNOWN_ERROR' }),
    );

    const noDoc = createDeps({ getDocument: vi.fn(() => null) });
    await noDoc.handler('a.md');
    expect(noDoc.deps.openDocument).not.toHaveBeenCalled();
  });
});
