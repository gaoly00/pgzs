import PizZip from 'pizzip';

export function createSubmissionDocumentsZip(input: {
  calculationBytes: Buffer;
  reportBytes: Buffer;
  projectName: string;
  sequence: number;
  stageLabel: string;
  versionLabel: '提交' | '退回';
}): Buffer {
  const prefix = `${safeFileNamePart(input.projectName, 80, '项目')}-第${input.sequence}版-${safeFileNamePart(input.stageLabel, 20, '审核')}-${input.versionLabel}`;
  const zip = new PizZip();
  zip.file(`${prefix}-测算表.xlsx`, input.calculationBytes);
  zip.file(`${prefix}-估价报告.docx`, input.reportBytes);
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

export function createIssuanceDocumentsZip(input: {
  calculationBytes: Buffer;
  reportBytes: Buffer;
  pdfBytes: Buffer;
  projectName: string;
  sequence: number;
}): Buffer {
  const prefix = `${safeFileNamePart(input.projectName, 80, '项目')}-第${input.sequence}版-终审通过`;
  const zip = new PizZip();
  zip.file(`${prefix}-测算表.xlsx`, input.calculationBytes);
  zip.file(`${prefix}-估价报告.docx`, input.reportBytes);
  zip.file(`${prefix}-估价报告.pdf`, input.pdfBytes);
  return zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function safeFileNamePart(value: string, maxLength: number, fallback: string): string {
  return value
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .trim()
    .slice(0, maxLength) || fallback;
}

export function submissionDownloadFileName(input: {
  projectName: string;
  sequence: number;
  stageLabel: string;
}): string {
  const safeProjectName = safeFileNamePart(input.projectName, 80, '项目');
  return `${safeProjectName}-第${input.sequence}版-${input.stageLabel}-提交文件.zip`;
}

export function issuanceDownloadFileName(input: {
  projectName: string;
  sequence: number;
}): string {
  const safeProjectName = safeFileNamePart(input.projectName, 80, '项目');
  return `${safeProjectName}-第${input.sequence}版-正式出具文件.zip`;
}
