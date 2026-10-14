import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertOnlyOfficeDownloadUrl, downloadOnlyOfficeFile } from '@/lib/onlyoffice-download';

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
    expect(() => assertOnlyOfficeDownloadUrl('http://onlyoffice.internal:9090/file')).toThrow('不受信任');
  });

  it('rejects a declared response larger than the byte cap before reading it', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('small', {
      headers: { 'Content-Length': '101' },
    }));
    await expect(downloadOnlyOfficeFile('http://onlyoffice.internal:8080/file', {
      documentServerUrl: 'http://onlyoffice.internal:8080',
      fetchImpl,
      maxBytes: 100,
    })).rejects.toThrow('超过大小上限');
  });

  it('caps a streamed response even when Content-Length is missing', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(60));
        controller.enqueue(new Uint8Array(60));
        controller.close();
      },
    });
    const fetchImpl = vi.fn().mockResolvedValue(new Response(stream));
    await expect(downloadOnlyOfficeFile('http://onlyoffice.internal:8080/file', {
      documentServerUrl: 'http://onlyoffice.internal:8080',
      fetchImpl,
      maxBytes: 100,
    })).rejects.toThrow('超过大小上限');
  });

  it('aborts a slow download', async () => {
    const fetchImpl = vi.fn((_url: URL | RequestInfo, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    })) as unknown as typeof fetch;

    await expect(downloadOnlyOfficeFile('http://onlyoffice.internal:8080/file', {
      documentServerUrl: 'http://onlyoffice.internal:8080',
      fetchImpl,
      timeoutMs: 5,
    })).rejects.toThrow('下载超时');
  });

  it('requests the URL with redirects disabled', async () => {
    const fetchImpl = vi.fn().mockRejectedValue(new TypeError('redirect rejected'));
    await expect(downloadOnlyOfficeFile('http://onlyoffice.internal:8080/file', {
      documentServerUrl: 'http://onlyoffice.internal:8080',
      fetchImpl,
    })).rejects.toThrow('redirect rejected');
    expect(fetchImpl).toHaveBeenCalledWith(expect.any(URL), expect.objectContaining({ redirect: 'error' }));
  });
});
