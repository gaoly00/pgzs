import { afterEach, describe, expect, it } from 'vitest';

import { assertOnlyOfficeDownloadUrl } from '@/lib/onlyoffice-download';

const originalInternalUrl = process.env.ONLYOFFICE_INTERNAL_URL;
const originalPublicUrl = process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL;

afterEach(() => {
  if (originalInternalUrl === undefined) delete process.env.ONLYOFFICE_INTERNAL_URL;
  else process.env.ONLYOFFICE_INTERNAL_URL = originalInternalUrl;
  if (originalPublicUrl === undefined) delete process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL;
  else process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL = originalPublicUrl;
});

describe('ONLYOFFICE callback download URL', () => {
  it('accepts only the configured document server origin', () => {
    process.env.ONLYOFFICE_INTERNAL_URL = 'http://onlyoffice.internal:8080';

    expect(assertOnlyOfficeDownloadUrl('http://onlyoffice.internal:8080/cache/file.docx').pathname)
      .toBe('/cache/file.docx');
    expect(() => assertOnlyOfficeDownloadUrl('http://127.0.0.1:3000/api/private')).toThrow('不受信任');
    expect(() => assertOnlyOfficeDownloadUrl('file:///etc/passwd')).toThrow('不受信任');
    expect(() => assertOnlyOfficeDownloadUrl('http://user:pass@onlyoffice.internal:8080/file')).toThrow('不受信任');
  });
});
