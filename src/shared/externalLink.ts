import { EXTERNAL_LINK_PROTOCOLS } from './constants/markdown';

/** 外链接口仅允许安全协议，具体地址由主进程再次校验。 */
export function isAllowedExternalUrl(value: string): boolean {
  const candidate = value.trim();
  if (candidate.length === 0) {
    return false;
  }
  try {
    const parsed = new URL(candidate);
    return (EXTERNAL_LINK_PROTOCOLS as readonly string[]).includes(parsed.protocol);
  } catch {
    return false;
  }
}
