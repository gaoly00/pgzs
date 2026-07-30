import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'fs';
import path from 'path';
import PizZip from 'pizzip';

const DOCUMENT_ROOT = path.join(process.cwd(), 'data', 'documents');
const LEGACY_TENANT_FOLDER = 'default';

function getProjectDocumentDir(tenantId: string, projectId: string): string {
  return path.join(DOCUMENT_ROOT, tenantId, projectId);
}

export function getOnlyOfficeReportPath(tenantId: string, projectId: string): string {
  return path.join(getProjectDocumentDir(tenantId, projectId), 'report.docx');
}

export function getOnlyOfficeVersionsDir(tenantId: string, projectId: string): string {
  return path.join(getProjectDocumentDir(tenantId, projectId), 'Versions');
}

function ensureLegacyReportCompatibility(tenantId: string, projectId: string): void {
  const reportPath = getOnlyOfficeReportPath(tenantId, projectId);
  if (existsSync(reportPath) || tenantId === LEGACY_TENANT_FOLDER) return;

  const legacyPath = getOnlyOfficeReportPath(LEGACY_TENANT_FOLDER, projectId);
  if (!existsSync(legacyPath)) return;

  mkdirSync(path.dirname(reportPath), { recursive: true });
  copyFileSync(legacyPath, reportPath);
}

export function hasOnlyOfficeMainReport(tenantId: string, projectId: string): boolean {
  ensureLegacyReportCompatibility(tenantId, projectId);
  return existsSync(getOnlyOfficeReportPath(tenantId, projectId));
}

export function readOnlyOfficeReport(tenantId: string, projectId: string): Buffer {
  ensureLegacyReportCompatibility(tenantId, projectId);
  return readFileSync(getOnlyOfficeReportPath(tenantId, projectId));
}

export function readOnlyOfficeReportBody(tenantId: string, projectId: string): ArrayBuffer {
  const buffer = readOnlyOfficeReport(tenantId, projectId);
  return buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
}

export function writeOnlyOfficeReport(tenantId: string, projectId: string, bytes: Buffer): void {
  const zip = new PizZip(bytes);
  if (!zip.file('word/document.xml')) throw new Error('ONLYOFFICE 返回的报告不是有效的 .docx 文件');
  const reportPath = getOnlyOfficeReportPath(tenantId, projectId);
  mkdirSync(path.dirname(reportPath), { recursive: true });

  if (existsSync(reportPath)) {
    const current = readFileSync(reportPath);
    if (current.equals(bytes)) return;

    const backupDir = path.join(getOnlyOfficeVersionsDir(tenantId, projectId), 'Report');
    mkdirSync(backupDir, { recursive: true });
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    copyFileSync(reportPath, path.join(backupDir, `report-${timestamp}.docx`));
  }

  writeFileSync(reportPath, bytes);
}

export function getOnlyOfficeDocumentKey(tenantId: string, projectId: string): string {
  const filePath = getOnlyOfficeReportPath(tenantId, projectId);
  const suffix = existsSync(filePath) ? String(Math.floor(statSync(filePath).mtimeMs)) : 'missing';
  return `smartval-report-${tenantId}-${projectId}-${suffix}`;
}
