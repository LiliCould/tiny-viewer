import { describe, expect, it } from 'vitest';
import { buildContentSecurityPolicy } from '../../src/main/window/csp';
import { VITE_DEV_SERVER_ORIGINS } from '../../src/shared/constants/dev';

describe('buildContentSecurityPolicy', () => {
  it('allows tv-asset images in production without unsafe-eval', () => {
    const policy = buildContentSecurityPolicy(false);
    expect(policy).toContain("img-src 'self' tv-asset: data: https:");
    expect(policy).not.toContain('unsafe-eval');
  });

  it('adds tv-asset and dev origins in development', () => {
    const policy = buildContentSecurityPolicy(true);
    expect(policy).toContain('tv-asset:');
    for (const origin of VITE_DEV_SERVER_ORIGINS) {
      expect(policy).toContain(origin);
    }
    expect(policy).not.toContain('unsafe-eval');
  });
});
