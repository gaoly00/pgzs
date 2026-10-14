export interface UploadLengthValidation {
  ok: boolean;
  contentLength?: number;
  status?: 400 | 411 | 413;
  error?: string;
}

export function validateUploadContentLength(
  headers: Headers,
  maxBytes: number,
  label = '上传请求',
): UploadLengthValidation {
  const raw = headers.get('content-length');
  if (raw === null) return { ok: false, status: 411, error: `${label}缺少 Content-Length` };
  if (!/^\d+$/.test(raw)) return { ok: false, status: 400, error: `${label}的 Content-Length 无效` };
  const contentLength = Number(raw);
  if (!Number.isSafeInteger(contentLength) || contentLength <= 0) {
    return { ok: false, status: 400, error: `${label}的 Content-Length 无效` };
  }
  if (contentLength > maxBytes) {
    return { ok: false, status: 413, error: `${label}超过大小上限` };
  }
  return { ok: true, contentLength };
}

export function fileExceedsLimit(file: File, maxBytes: number): boolean {
  return !Number.isSafeInteger(file.size) || file.size <= 0 || file.size > maxBytes;
}
