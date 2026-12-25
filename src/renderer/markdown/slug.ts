/** 标题锚点 slug：保留 Unicode 字母/数字/组合记号与下划线，空白转连字符并去重。 */
export interface Slugger {
  slug(text: string): string;
}

const FALLBACK_SLUG = 'section';

export function slugifyHeading(text: string): string {
  const normalized = text
    .trim()
    .toLowerCase()
    .replace(/\s+/gu, '-')
    .replace(/[^\p{L}\p{N}\p{M}_-]/gu, '')
    .replace(/-+/gu, '-')
    .replace(/^-+|-+$/gu, '');
  return normalized.length > 0 ? normalized : FALLBACK_SLUG;
}

export function createSlugger(): Slugger {
  const used = new Set<string>();
  return {
    slug(text: string): string {
      const base = slugifyHeading(text);
      if (!used.has(base)) {
        used.add(base);
        return base;
      }
      let suffix = 1;
      while (used.has(`${base}-${String(suffix)}`)) {
        suffix += 1;
      }
      const candidate = `${base}-${String(suffix)}`;
      used.add(candidate);
      return candidate;
    },
  };
}
