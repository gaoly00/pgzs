export const MAX_ONLYOFFICE_DOWNLOAD_BYTES = 50 * 1024 * 1024;
export const ONLYOFFICE_DOWNLOAD_TIMEOUT_MS = 30_000;

interface OnlyOfficeDownloadOptions {
  documentServerUrl?: string;
  fetchImpl?: typeof fetch;
  maxBytes?: number;
  timeoutMs?: number;
}

function configuredDocumentServerUrl(): string {
  const configured = process.env.ONLYOFFICE_INTERNAL_URL
    || process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL;
  if (configured) return configured;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('生产环境必须配置 ONLYOFFICE 文档服务器地址');
  }
  return 'http://localhost:8080';
}

function trustedOrigin(value: string): string {
  const url = new URL(value);
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || url.username || url.password) {
    throw new Error('ONLYOFFICE 文档服务器地址无效');
  }
  return url.origin;
}

export function assertOnlyOfficeDownloadUrl(value: string, documentServerUrl?: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('ONLYOFFICE 下载地址不受信任');
  }
  const allowedOrigin = trustedOrigin(documentServerUrl ?? configuredDocumentServerUrl());
  if ((url.protocol !== 'http:' && url.protocol !== 'https:')
    || url.username
    || url.password
    || url.origin !== allowedOrigin) {
    throw new Error('ONLYOFFICE 下载地址不受信任');
  }
  return url;
}

async function readBoundedBody(response: Response, maxBytes: number): Promise<Buffer> {
  const declaredLength = response.headers.get('content-length');
  if (declaredLength !== null) {
    const parsed = Number(declaredLength);
    if (!Number.isSafeInteger(parsed) || parsed < 0) {
      throw new Error('ONLYOFFICE 下载响应大小无效');
    }
    if (parsed > maxBytes) throw new Error('ONLYOFFICE 下载文件超过大小上限');
  }
  if (!response.body) throw new Error('ONLYOFFICE 下载响应为空');

  const reader = response.body.getReader();
  const chunks: Buffer[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel('response exceeds byte limit').catch(() => undefined);
        throw new Error('ONLYOFFICE 下载文件超过大小上限');
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export async function downloadOnlyOfficeFile(
  value: string,
  options: OnlyOfficeDownloadOptions = {},
): Promise<Buffer> {
  const url = assertOnlyOfficeDownloadUrl(value, options.documentServerUrl);
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? ONLYOFFICE_DOWNLOAD_TIMEOUT_MS;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await (options.fetchImpl ?? fetch)(url, {
      redirect: 'error',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`ONLYOFFICE document download failed: ${response.status}`);
    return await readBoundedBody(response, options.maxBytes ?? MAX_ONLYOFFICE_DOWNLOAD_BYTES);
  } catch (error) {
    if (controller.signal.aborted) throw new Error('ONLYOFFICE 文件下载超时');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
