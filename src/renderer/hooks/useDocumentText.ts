import { useEffect, useState } from 'react';
import type { EditorController } from '../editor/EditorController';

/** 订阅 EditorController 的文档内容变化，返回当前文本与递增版本。 */
export function useDocumentText(
  controller: EditorController,
  docId: string | null,
): { text: string; version: number } {
  const [version, setVersion] = useState(0);

  useEffect(() => {
    setVersion((current) => current + 1);
    if (docId === null) {
      return undefined;
    }
    return controller.subscribeDocumentChanges((changed) => {
      if (changed === docId) {
        setVersion((current) => current + 1);
      }
    });
  }, [controller, docId]);

  if (docId === null || !controller.hasDocument(docId)) {
    return { text: '', version };
  }
  return { text: controller.getText(docId), version };
}
