import { afterEach, describe, expect, it, vi } from 'vitest';

import { createOnlyOfficeToken, verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';

describe('ONLYOFFICE callback token', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps legacy report tokens valid without a scope', () => {
    const token = createOnlyOfficeToken('project-1');
    expect(verifyOnlyOfficeToken('project-1', token)).toBe(true);
  });

  it('binds calculation tokens to their tenant scope', () => {
    const token = createOnlyOfficeToken('project-1', 'calculation:tenant-a');

    expect(verifyOnlyOfficeToken('project-1', token, 'calculation:tenant-a')).toBe(true);
    expect(verifyOnlyOfficeToken('project-1', token, 'calculation:tenant-b')).toBe(false);
    expect(verifyOnlyOfficeToken('project-2', token, 'calculation:tenant-a')).toBe(false);
  });

  it('rejects expired tokens', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-16T00:00:00.000Z'));
    const token = createOnlyOfficeToken('project-1', 'calculation:tenant-a', 1);
    vi.setSystemTime(new Date('2026-08-16T00:00:02.000Z'));
    expect(verifyOnlyOfficeToken('project-1', token, 'calculation:tenant-a')).toBe(false);
  });

  it('expires default tokens after fifteen minutes', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-16T00:00:00.000Z'));
    const token = createOnlyOfficeToken('project-1', 'calculation:tenant-a');
    expect(Number(token.split('.')[0])).toBe(Math.floor(Date.now() / 1000) + 15 * 60);
    vi.setSystemTime(new Date('2026-08-16T00:15:01.000Z'));
    expect(verifyOnlyOfficeToken('project-1', token, 'calculation:tenant-a')).toBe(false);
  });
});
