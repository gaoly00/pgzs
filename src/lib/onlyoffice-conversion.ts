interface ConversionResponse {
  endConvert?: boolean;
  error?: number;
  fileType?: string;
  fileUrl?: string;
  percent?: number;
}

function normalizeBaseUrl(value: string): string {
  return value.replace(/\/$/, '');
}

export async function convertDocxUrlToPdf(input: {
  documentServerUrl: string;
  sourceUrl: string;
  key: string;
  title: string;
  fetchImpl?: typeof fetch;
}): Promise<Buffer> {
  const fetcher = input.fetchImpl ?? fetch;
  const server = normalizeBaseUrl(input.documentServerUrl);
  const endpoint = `${server}/converter?shardkey=${encodeURIComponent(input.key)}`;
  const response = await fetcher(endpoint, {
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
  });
  if (!response.ok) throw new Error(`ONLYOFFICE PDF 转换请求失败（${response.status}）`);
  const result = await response.json() as ConversionResponse;
  if (typeof result.error === 'number' && result.error !== 0) {
    throw new Error(`ONLYOFFICE PDF 转换失败（错误码 ${result.error}）`);
  }
  if (!result.endConvert || !result.fileUrl) {
    throw new Error(`ONLYOFFICE PDF 转换尚未完成（${result.percent ?? 0}%）`);
  }
  const fileResponse = await fetcher(result.fileUrl, { cache: 'no-store' });
  if (!fileResponse.ok) throw new Error(`ONLYOFFICE PDF 文件读取失败（${fileResponse.status}）`);
  const bytes = Buffer.from(await fileResponse.arrayBuffer());
  if (bytes.length < 5 || bytes.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('ONLYOFFICE 返回的文件不是有效 PDF');
  }
  return bytes;
}
