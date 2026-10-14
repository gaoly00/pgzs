import path from 'path';
import PizZip from 'pizzip';
import { describe, expect, it } from 'vitest';

import {
  getContractTemplateRoot,
  resolveContractTemplatePath,
  validateContractTemplateUpload,
} from '@/lib/contract-template-files';

function docxBytes(): Buffer {
  return new PizZip()
    .file('[Content_Types].xml', '<Types />')
    .file('word/document.xml', '<w:document />')
    .generate({ type: 'nodebuffer' });
}

function filePart(bytes: Buffer): ArrayBuffer {
  return Uint8Array.from(bytes).buffer;
}

function overwriteCentralDirectoryUncompressedSize(bytes: Buffer, size: number): Buffer {
  const copy = Buffer.from(bytes);
  const signature = Buffer.from([0x50, 0x4b, 0x01, 0x02]);
  const offset = copy.indexOf(signature);
  if (offset < 0) throw new Error('test ZIP central directory not found');
  copy.writeUInt32LE(size, offset + 24);
  return copy;
}

describe('contract template file security', () => {
  it('accepts a DOCX package with the required Word parts', () => {
    const bytes = docxBytes();
    const file = new File([filePart(bytes)], 'contract.docx', {
      type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    });

    expect(() => validateContractTemplateUpload(file, bytes)).not.toThrow();
  });

  it('rejects an ordinary ZIP renamed to DOCX', () => {
    const bytes = new PizZip().file('notes.txt', 'not a word document').generate({ type: 'nodebuffer' });
    const file = new File([filePart(bytes)], 'fake.docx', { type: 'application/zip' });

    expect(() => validateContractTemplateUpload(file, bytes)).toThrow('非法或损坏的 Word');
  });

  it('rejects ZIP-bomb-like uncompressed metadata before XML parsing', () => {
    const bytes = overwriteCentralDirectoryUncompressedSize(docxBytes(), 257 * 1024 * 1024);
    const file = new File([filePart(bytes)], 'bomb.docx', { type: 'application/zip' });

    expect(() => validateContractTemplateUpload(file, bytes)).toThrow('非法或损坏的 Word');
  });

  it('contains stored files inside the current tenant directory', () => {
    const tenantId = 'tenant-safe';
    const storedPath = path.join('data', 'templates', 'contracts', tenantId, 'template.docx');
    const resolved = resolveContractTemplatePath(tenantId, storedPath);

    expect(resolved.startsWith(`${getContractTemplateRoot(tenantId)}${path.sep}`)).toBe(true);
    expect(() => resolveContractTemplatePath(tenantId, 'data/templates/contracts/other/template.docx'))
      .toThrow('模板文件路径无效');
    expect(() => resolveContractTemplatePath('../other', storedPath)).toThrow('机构标识无效');
  });
});
