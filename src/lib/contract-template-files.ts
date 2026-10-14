import { randomUUID } from 'crypto';
import { mkdir, readFile, unlink, writeFile } from 'fs/promises';
import path from 'path';
import PizZip from 'pizzip';
import { assertSafeOfficeArchive } from '@/lib/office-archive-validation';

export const MAX_CONTRACT_TEMPLATE_BYTES = 15 * 1024 * 1024;
export const MAX_CONTRACT_TEMPLATE_REQUEST_BYTES = MAX_CONTRACT_TEMPLATE_BYTES + 1024 * 1024;

const DOCX_MIME_TYPES = new Set([
  '',
  'application/octet-stream',
  'application/zip',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
]);

export class ContractTemplateFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ContractTemplateFileError';
  }
}

function assertTenantPathSegment(tenantId: string): void {
  if (!tenantId || !/^[a-zA-Z0-9._:-]+$/.test(tenantId)) {
    throw new ContractTemplateFileError('机构标识无效');
  }
}

export function getContractTemplateRoot(tenantId: string): string {
  assertTenantPathSegment(tenantId);
  return path.resolve(process.cwd(), 'data', 'templates', 'contracts', tenantId);
}

export function resolveContractTemplatePath(tenantId: string, storedPath: string): string {
  const root = getContractTemplateRoot(tenantId);
  const target = path.resolve(process.cwd(), storedPath);
  const relative = path.relative(root, target);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new ContractTemplateFileError('模板文件路径无效');
  }
  return target;
}

export function validateContractTemplateUpload(file: File, bytes: Buffer): void {
  if (!file.name.toLowerCase().endsWith('.docx')) {
    throw new ContractTemplateFileError('合同模板必须是 .docx 格式文件');
  }
  if (file.size > MAX_CONTRACT_TEMPLATE_BYTES || bytes.length > MAX_CONTRACT_TEMPLATE_BYTES) {
    throw new ContractTemplateFileError('模板文件大小不能超过 15MB');
  }
  if (!DOCX_MIME_TYPES.has(file.type.toLowerCase())) {
    throw new ContractTemplateFileError('模板文件类型无效');
  }

  try {
    assertSafeOfficeArchive(bytes);
    const zip = new PizZip(bytes);
    if (!zip.file('[Content_Types].xml') || !zip.file('word/document.xml')) {
      throw new Error('missing DOCX parts');
    }
  } catch {
    throw new ContractTemplateFileError('非法或损坏的 Word (.docx) 文件');
  }
}

export async function writeContractTemplateFile(tenantId: string, bytes: Buffer): Promise<string> {
  const root = getContractTemplateRoot(tenantId);
  await mkdir(root, { recursive: true });
  const fullPath = path.join(root, `${randomUUID()}.docx`);
  await writeFile(fullPath, bytes, { flag: 'wx' });
  return path.relative(process.cwd(), fullPath).replace(/\\/g, '/');
}

export async function readContractTemplateFile(tenantId: string, storedPath: string): Promise<Buffer> {
  return readFile(resolveContractTemplatePath(tenantId, storedPath));
}

export async function removeContractTemplateFile(tenantId: string, storedPath: string): Promise<void> {
  const fullPath = resolveContractTemplatePath(tenantId, storedPath);
  try {
    await unlink(fullPath);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
}
