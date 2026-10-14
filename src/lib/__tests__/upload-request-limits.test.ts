import { describe, expect, it } from 'vitest';

import { fileExceedsLimit, validateUploadContentLength } from '@/lib/upload-request-limits';

describe('upload request limits', () => {
  it('rejects missing, malformed, and oversized Content-Length before multipart parsing', () => {
    expect(validateUploadContentLength(new Headers(), 100)).toMatchObject({ ok: false, status: 411 });
    expect(validateUploadContentLength(new Headers({ 'Content-Length': 'unknown' }), 100))
      .toMatchObject({ ok: false, status: 400 });
    expect(validateUploadContentLength(new Headers({ 'Content-Length': '101' }), 100))
      .toMatchObject({ ok: false, status: 413 });
  });

  it('accepts a bounded request and independently enforces File.size', () => {
    expect(validateUploadContentLength(new Headers({ 'Content-Length': '100' }), 100))
      .toEqual({ ok: true, contentLength: 100 });
    expect(fileExceedsLimit(new File([new Uint8Array(101)], 'large.docx'), 100)).toBe(true);
    expect(fileExceedsLimit(new File([new Uint8Array(100)], 'valid.docx'), 100)).toBe(false);
  });
});
