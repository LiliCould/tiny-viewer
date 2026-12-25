import { useEffect, useState } from 'react';
import { OUTLINE_DEBOUNCE_MS } from '../../../shared/constants/limits';
import { extractOutline } from '../../markdown/markdownIt';
import type { OutlineItem } from '../../markdown/outline';

/** 从当前内存文档提取大纲；文本变化后按集中防抖常量延迟更新。 */
export function useDocumentOutline(text: string): OutlineItem[] {
  const [items, setItems] = useState<OutlineItem[]>(() => extractOutline(text));

  useEffect(() => {
    const timer = setTimeout(() => {
      setItems(extractOutline(text));
    }, OUTLINE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
    };
  }, [text]);

  return items;
}
