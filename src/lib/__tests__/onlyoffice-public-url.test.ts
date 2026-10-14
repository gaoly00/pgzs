import { afterEach, describe, expect, it, vi } from 'vitest';

import { resolveOnlyOfficeAppBaseUrl } from '@/lib/onlyoffice-public-url';

describe('resolveOnlyOfficeAppBaseUrl', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('maps local browser origins to Docker host with the same port', () => {
    expect(resolveOnlyOfficeAppBaseUrl('http://127.0.0.1:4000')).toBe('http://host.docker.internal:4000');
    expect(resolveOnlyOfficeAppBaseUrl('http://localhost:3000')).toBe('http://host.docker.internal:3000');
  });

  it('keeps configured public URLs unchanged except trailing slash', () => {
    expect(resolveOnlyOfficeAppBaseUrl('http://127.0.0.1:4000', 'https://smartval.example.com/')).toBe('https://smartval.example.com');
  });

  it('does not trust the request Host when production has no fixed public URL', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => resolveOnlyOfficeAppBaseUrl('https://attacker.example'))
      .toThrow('必须配置 ONLYOFFICE_PUBLIC_APP_URL');
  });

  it.each([
    'http://smartval.example.com',
    'https://localhost:3000',
    'https://user:pass@smartval.example.com',
  ])('rejects an unsafe production public URL: %s', (configuredUrl) => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(() => resolveOnlyOfficeAppBaseUrl('https://attacker.example', configuredUrl)).toThrow();
  });

  it('always uses a fixed valid production URL instead of the request Host', () => {
    vi.stubEnv('NODE_ENV', 'production');
    expect(resolveOnlyOfficeAppBaseUrl(
      'https://attacker.example',
      'https://smartval.example.com/',
    )).toBe('https://smartval.example.com');
  });
});
