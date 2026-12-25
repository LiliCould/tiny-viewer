import type { Token } from 'markdown-it';
import { createSlugger } from './slug';

export interface OutlineItem {
  id: string;
  level: number;
  text: string;
  /** 1 基源码行号（markdown-it map[0] + 1），用于 CM6 定位。 */
  line: number;
  anchor: string;
}

function tokenPlainText(token: Token): string {
  if (token.children !== null && token.children.length > 0) {
    return token.children.map((child) => tokenPlainText(child)).join('');
  }
  if (token.type === 'text' || token.type === 'code_inline' || token.type === 'image') {
    return token.content;
  }
  if (token.type === 'softbreak' || token.type === 'hardbreak') {
    return ' ';
  }
  return '';
}

export function buildOutline(tokens: Token[]): OutlineItem[] {
  const slugger = createSlugger();
  const items: OutlineItem[] = [];
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens[index];
    if (!token || token.type !== 'heading_open') {
      continue;
    }
    const levelMatch = /^h([1-6])$/u.exec(token.tag);
    const level = levelMatch ? Number(levelMatch[1]) : 1;
    const inline = tokens[index + 1];
    const text = inline && inline.type === 'inline' ? tokenPlainText(inline).trim() : '';
    const id = slugger.slug(text);
    items.push({
      id,
      level,
      text,
      line: token.map === null ? 1 : token.map[0] + 1,
      anchor: id,
    });
  }
  return items;
}
