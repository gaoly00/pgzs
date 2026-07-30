import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import path from 'path';
import PizZip from 'pizzip';
import { repairSmartValCompatibilityArtifacts } from '@/lib/xlsx-chinese-uppercase-compat';

const DOCUMENT_ROOT = path.join(process.cwd(), 'data', 'documents');

function getProjectDocumentDir(tenantId: string, projectId: string): string {
  return path.join(DOCUMENT_ROOT, tenantId, projectId);
}

function getCalculationVersionsDir(tenantId: string, projectId: string): string {
  return path.join(getProjectDocumentDir(tenantId, projectId), 'Versions', 'Calculation');
}

function assertXlsxBuffer(bytes: Buffer): void {
  if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error('ONLYOFFICE 返回的测算文件不是有效的 .xlsx 文件');
  }
  const zip = new PizZip(bytes);
  if (!zip.file('xl/workbook.xml')) {
    throw new Error('ONLYOFFICE 返回的测算文件不是有效的 .xlsx 文件');
  }
}

export function getCalculationWorkbookPath(tenantId: string, projectId: string): string {
  return path.join(getProjectDocumentDir(tenantId, projectId), 'calculation.xlsx');
}

export function hasCalculationWorkbook(tenantId: string, projectId: string): boolean {
  return existsSync(getCalculationWorkbookPath(tenantId, projectId));
}

export function readCalculationWorkbook(tenantId: string, projectId: string): Buffer {
  return readFileSync(getCalculationWorkbookPath(tenantId, projectId));
}

export function repairCalculationWorkbookCompatibilityArtifacts(
  tenantId: string,
  projectId: string,
): number {
  const filePath = getCalculationWorkbookPath(tenantId, projectId);
  if (!existsSync(filePath)) return 0;
  const current = readFileSync(filePath);
  const result = repairSmartValCompatibilityArtifacts(current);
  if (result.restoredCells === 0) return 0;
  writeCalculationWorkbook(tenantId, projectId, result.bytes);
  return result.restoredCells;
}

export function readCalculationWorkbookBody(tenantId: string, projectId: string): ArrayBuffer {
  const buffer = readCalculationWorkbook(tenantId, projectId);
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

export function writeCalculationWorkbook(tenantId: string, projectId: string, bytes: Buffer): void {
  assertXlsxBuffer(bytes);
  const filePath = getCalculationWorkbookPath(tenantId, projectId);
  mkdirSync(path.dirname(filePath), { recursive: true });

  if (existsSync(filePath)) {
    const current = readFileSync(filePath);
    if (current.equals(bytes)) return;

    const versionDir = getCalculationVersionsDir(tenantId, projectId);
    mkdirSync(versionDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    copyFileSync(filePath, path.join(versionDir, `calculation-${timestamp}.xlsx`));
  }

  writeFileSync(filePath, bytes);
}

export function getCalculationDocumentKey(tenantId: string, projectId: string): string {
  const filePath = getCalculationWorkbookPath(tenantId, projectId);
  const suffix = existsSync(filePath) ? String(Math.floor(statSync(filePath).mtimeMs)) : 'missing';
  return `smartval-calculation-${tenantId}-${projectId}-${suffix}`;
}
