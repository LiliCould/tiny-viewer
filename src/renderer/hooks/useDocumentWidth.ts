import { useEffect } from 'react';
import type { DocumentWidthSetting } from '../../shared/types';

export const DEFAULT_DOCUMENT_WIDTH: DocumentWidthSetting = 'wide';

/** Apply the persisted document width preference to the root element for CSS token selection. */
export function useDocumentWidth(
  setting: DocumentWidthSetting | null | undefined,
): DocumentWidthSetting {
  const effective = setting ?? DEFAULT_DOCUMENT_WIDTH;

  useEffect(() => {
    document.documentElement.dataset.docWidth = effective;
  }, [effective]);

  return effective;
}
