import { createHash } from 'node:crypto';

/** 计算字节内容的 SHA-256 十六进制版本哈希。 */
export function hashContent(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex');
}
