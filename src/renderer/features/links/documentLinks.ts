import { decodeTinyViewerError, type ErrorPayload } from '../../../shared/errors';
import type { WindowContext } from '../../../shared/types';
import { classifyMarkdownLink } from '../../markdown/links';
import type { DocumentMeta } from '../../stores/documentStore';

export interface DocumentLinkHandlerDeps {
  getDocument(): DocumentMeta | null;
  getContext(): WindowContext | null;
  openExternal(url: string): Promise<void>;
  openDocument(path: string): Promise<void>;
  syncWindowDocuments(): Promise<void>;
  navigateAnchor(anchor: string): void;
  reportError(error: ErrorPayload | null): void;
}

export function createDocumentLinkHandler(
  deps: DocumentLinkHandlerDeps,
): (href: string) => Promise<void> {
  return async (href: string): Promise<void> => {
    const document = deps.getDocument();
    const context = deps.getContext();
    if (!document || !context) {
      return;
    }
    const resolution = classifyMarkdownLink(href, document.filePath, context.allowedRoots);
    switch (resolution.kind) {
      case 'anchor':
        deps.navigateAnchor(resolution.anchor);
        return;
      case 'error':
        deps.reportError({ code: resolution.code, params: resolution.params });
        return;
      case 'external':
        try {
          await deps.openExternal(resolution.url);
        } catch (caught) {
          deps.reportError(decodeTinyViewerError(caught).toPayload());
        }
        return;
      case 'document':
        try {
          await deps.syncWindowDocuments();
          await deps.openDocument(resolution.path);
        } catch (caught) {
          deps.reportError(decodeTinyViewerError(caught).toPayload());
        }
        return;
    }
  };
}
