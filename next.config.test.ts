import { describe, expect, it } from 'vitest';

import { buildContentSecurityPolicy } from './next.config';

describe('environment-sensitive content security policy', () => {
  it('keeps local ONLYOFFICE and eval support limited to development', () => {
    const policy = buildContentSecurityPolicy({ isProduction: false });
    expect(policy).toContain("'unsafe-eval'");
    expect(policy).toContain('http://localhost:18080');
    expect(policy).toContain('ws://localhost:18080');
  });

  it('allows only the configured HTTPS ONLYOFFICE origin in production', () => {
    const policy = buildContentSecurityPolicy({
      isProduction: true,
      onlyOfficeUrl: 'https://docs.example.com/path/',
    });
    expect(policy).toContain('https://docs.example.com');
    expect(policy).toContain('wss://docs.example.com');
    expect(policy).not.toContain('localhost');
    expect(policy).not.toContain("'unsafe-eval'");
    expect(policy).not.toContain('/path');
  });

  it('excludes an insecure production ONLYOFFICE origin without blocking the build', () => {
    const policy = buildContentSecurityPolicy({
      isProduction: true,
      onlyOfficeUrl: 'http://docs.internal:8080',
    });
    expect(policy).not.toContain('http://docs.internal:8080');
    expect(policy).not.toContain('ws://docs.internal:8080');
    expect(policy).not.toContain('localhost');
    expect(policy).not.toContain("'unsafe-eval'");
  });

  it.each([
    'https://localhost:8443',
    'https://127.0.0.1',
    'https://[::1]',
  ])('excludes loopback production origin %s', (onlyOfficeUrl) => {
    const policy = buildContentSecurityPolicy({ isProduction: true, onlyOfficeUrl });
    expect(policy).not.toContain(new URL(onlyOfficeUrl).host);
    expect(policy).not.toContain("'unsafe-eval'");
  });

  it('allows an explicitly configured HTTPS private origin for enterprise self-hosting', () => {
    const policy = buildContentSecurityPolicy({
      isProduction: true,
      onlyOfficeUrl: 'https://10.20.30.40:8443',
    });
    expect(policy).toContain('https://10.20.30.40:8443');
    expect(policy).toContain('wss://10.20.30.40:8443');
  });
});
