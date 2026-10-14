import { assertOnlyOfficeDownloadUrl, downloadOnlyOfficeFile } from '@/lib/onlyoffice-download';

interface ConversionResponse {
  endConvert?: boolean;
  error?: number;
  fileType?: string;
  fileUrl?: string;
  percent?: number;
}

export const MAX_ONLYOFFICE_PDF_BYTES = 50 * 1024 * 1024;
const CONVERSION_TIMEOUT_MS = 60_000;

function normalizeBaseUrl(value: string): string {
  const url = new URL(value);
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
    throw new Error('ONLYOFFICE 文档服务器地址无效');
  }
  return url.toString().replace(/\/$/, '');
}

export async function convertDocxUrlToPdf(input: {
  documentServerUrl: string;
  sourceUrl: string;
  key: string;
  title: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxPdfBytes?: number;
}): Promise<Buffer> {
  const fetcher = input.fetchImpl ?? fetch;
  const server = normalizeBaseUrl(input.documentServerUrl);
  const endpoint = `${server}/converter?shardkey=${encodeURIComponent(input.key)}`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs ?? CONVERSION_TIMEOUT_MS);
  let response: Response;
  try {
    response = await fetcher(endpoint, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        async: false,
        filetype: 'docx',
        key: input.key,
        outputtype: 'pdf',
        title: input.title,
        url: input.sourceUrl,
        documentLayout: { isPrint: true, drawPlaceHolders: false, drawFormHighlight: false },
      }),
      cache: 'no-store',
      redirect: 'error',
      signal: controller.signal,
    });
  } catch (error) {
    if (controller.signal.aborted) throw new Error('ONLYOFFICE PDF 转换请求超时');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
  if (!response.ok) throw new Error(`ONLYOFFICE PDF 转换请求失败（${response.status}）`);
  const result = await response.json() as ConversionResponse;
  if (typeof result.error === 'number' && result.error !== 0) {
    throw new Error(`ONLYOFFICE PDF 转换失败（错误码 ${result.error}）`);
  }
  if (!result.endConvert || !result.fileUrl) {
    throw new Error(`ONLYOFFICE PDF 转换尚未完成（${result.percent ?? 0}%）`);
  }
  assertOnlyOfficeDownloadUrl(result.fileUrl, server);
  const bytes = await downloadOnlyOfficeFile(result.fileUrl, {
    documentServerUrl: server,
    fetchImpl: fetcher,
    maxBytes: input.maxPdfBytes ?? MAX_ONLYOFFICE_PDF_BYTES,
    timeoutMs: input.timeoutMs,
  });
  if (bytes.length < 5 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('ONLYOFFICE 返回的文件不是有效 PDF');
  }
  return bytes;
}
