import { describe, expect, it } from 'vitest';

import { createOnlyOfficeToken, verifyOnlyOfficeToken } from '@/lib/onlyoffice-token';

describe('ONLYOFFICE callback token', () => {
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
});
