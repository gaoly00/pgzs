import { describe, expect, it } from 'vitest';

import { resolveOnlyOfficeAppBaseUrl } from '@/lib/onlyoffice-public-url';

describe('resolveOnlyOfficeAppBaseUrl', () => {
  it('maps local browser origins to Docker host with the same port', () => {
    expect(resolveOnlyOfficeAppBaseUrl('http://127.0.0.1:4000')).toBe('http://host.docker.internal:4000');
    expect(resolveOnlyOfficeAppBaseUrl('http://localhost:3000')).toBe('http://host.docker.internal:3000');
  });

  it('keeps configured public URLs unchanged except trailing slash', () => {
    expect(resolveOnlyOfficeAppBaseUrl('http://127.0.0.1:4000', 'https://smartval.example.com/')).toBe('https://smartval.example.com');
  });
});
