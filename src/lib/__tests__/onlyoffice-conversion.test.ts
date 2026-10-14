import { describe, expect, it, vi } from 'vitest';

import { convertDocxUrlToPdf } from '@/lib/onlyoffice-conversion';

describe('ONLYOFFICE conversion', () => {
  it('requests synchronous DOCX-to-PDF conversion and validates the result', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        endConvert: true,
        fileType: 'pdf',
        fileUrl: 'http://localhost:8080/cache/result.pdf',
        percent: 100,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(Buffer.from('%PDF-1.7\ncontent'), { status: 200 }));

    const result = await convertDocxUrlToPdf({
      documentServerUrl: 'http://localhost:8080/',
      sourceUrl: 'http://host.docker.internal:3000/report.docx',
      key: 'document-key',
      title: '估价报告.docx',
      fetchImpl,
    });

    expect(result.subarray(0, 5).toString('ascii')).toBe('%PDF-');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl.mock.calls[0][0]).toBe('http://localhost:8080/converter?shardkey=document-key');
    const request = JSON.parse(fetchImpl.mock.calls[0][1].body as string);
    expect(request).toMatchObject({
      async: false,
      filetype: 'docx',
      outputtype: 'pdf',
      key: 'document-key',
    });
  });

  it('rejects an invalid conversion response', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      endConvert: true,
      fileUrl: 'http://localhost:8080/result.pdf',
    }), { status: 200 }));
    fetchImpl.mockResolvedValueOnce(new Response(JSON.stringify({
      endConvert: true,
      fileUrl: 'http://localhost:8080/result.pdf',
    }), { status: 200 }));
    fetchImpl.mockResolvedValueOnce(new Response(Buffer.from('not-pdf'), { status: 200 }));

    await expect(convertDocxUrlToPdf({
      documentServerUrl: 'http://localhost:8080',
      sourceUrl: 'http://localhost/report.docx',
      key: 'key',
      title: 'report.docx',
      fetchImpl,
    })).rejects.toThrow('不是有效 PDF');
  });

  it.each([
    'http://127.0.0.1:8080/private.pdf',
    'http://localhost:9090/other-port.pdf',
    'http://user:pass@localhost:8080/credential.pdf',
  ])('rejects conversion results outside the configured document server origin: %s', async (fileUrl) => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify({
      endConvert: true,
      fileUrl,
      percent: 100,
    }), { status: 200 }));

    await expect(convertDocxUrlToPdf({
      documentServerUrl: 'http://localhost:8080',
      sourceUrl: 'http://host.docker.internal:3000/report.docx',
      key: 'key',
      title: 'report.docx',
      fetchImpl,
    })).rejects.toThrow('不受信任');
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('uses redirect rejection for both conversion and PDF download', async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        endConvert: true,
        fileUrl: 'http://localhost:8080/result.pdf',
      }), { status: 200 }))
      .mockRejectedValueOnce(new TypeError('redirect mode is set to error'));

    await expect(convertDocxUrlToPdf({
      documentServerUrl: 'http://localhost:8080',
      sourceUrl: 'http://host.docker.internal:3000/report.docx',
      key: 'key',
      title: 'report.docx',
      fetchImpl,
    })).rejects.toThrow('redirect');
    expect(fetchImpl.mock.calls[0][1]).toMatchObject({ redirect: 'error' });
    expect(fetchImpl.mock.calls[1][1]).toMatchObject({ redirect: 'error' });
  });
});
