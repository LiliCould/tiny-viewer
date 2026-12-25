/** Markdown 渲染与本地资源相关的共享常量；调用处不得散落字面量。 */
export const MARKDOWN_IT_OPTIONS = {
  html: false,
  breaks: false,
  linkify: false,
  typographer: false,
  strikethrough: false,
} as const;

export const SOURCE_LINE_ATTRIBUTE = 'data-source-line';

/** 需要附加 data-source-line 的块级开标签/自闭合 token 类型。 */
export const SOURCE_LINE_BLOCK_TOKENS = [
  'paragraph_open',
  'heading_open',
  'blockquote_open',
  'bullet_list_open',
  'ordered_list_open',
  'list_item_open',
  'table_open',
  'fence',
  'code_block',
  'hr',
] as const;

export const ASSET_PROTOCOL = 'tv-asset';
export const ASSET_URL_HOST = 'local';
export const EXTERNAL_LINK_PROTOCOLS = ['http:', 'https:', 'mailto:'] as const;
export const REMOTE_IMAGE_PROTOCOLS = ['https:'] as const;
