function allowedDocumentServerOrigin(): string {
  const configured = process.env.ONLYOFFICE_INTERNAL_URL
    || process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL
    || 'http://localhost:8080';
  return new URL(configured).origin;
}

export function assertOnlyOfficeDownloadUrl(value: string): URL {
  const url = new URL(value);
  if ((url.protocol !== 'http:' && url.protocol !== 'https:')
    || url.username
    || url.password
    || url.origin !== allowedDocumentServerOrigin()) {
    throw new Error('ONLYOFFICE 下载地址不受信任');
  }
  return url;
}

export async function downloadOnlyOfficeFile(value: string): Promise<Buffer> {
  const url = assertOnlyOfficeDownloadUrl(value);
  const response = await fetch(url, { redirect: 'error' });
  if (!response.ok) throw new Error(`ONLYOFFICE document download failed: ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}
