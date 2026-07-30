import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'fs';
import path from 'path';

import { sha256 } from '@/lib/solution-file-store';

const DOCUMENT_ROOT = path.join(process.cwd(), 'data', 'documents');

function safeSegment(value: string): string {
  if (!value || value === '.' || value === '..' || /[\\/\0]/.test(value)) {
    throw new Error('项目文档路径标识无效');
  }
  return value;
}

export function removeProjectDocumentFiles(tenantId: string, projectId: string): void {
  const tenant = safeSegment(tenantId);
  const project = safeSegment(projectId);
  const root = path.resolve(DOCUMENT_ROOT);
  const target = path.resolve(root, tenant, project);
  if (!target.startsWith(`${root}${path.sep}`)) throw new Error('项目文档路径无效');
  rmSync(target, { recursive: true, force: true });
}

export function getProjectReportPath(tenantId: string, projectId: string): string {
  return path.join(DOCUMENT_ROOT, tenantId, projectId, 'report.docx');
}

export function readProjectReport(tenantId: string, projectId: string): Buffer {
  return readFileSync(getProjectReportPath(tenantId, projectId));
}

export function getProjectFileHashes(tenantId: string, projectId: string): { calculation: string; report: string } {
  const dir = path.join(DOCUMENT_ROOT, tenantId, projectId);
  return {
    calculation: sha256(readFileSync(path.join(dir, 'calculation.xlsx'))),
    report: sha256(readFileSync(path.join(dir, 'report.docx'))),
  };
}

export function adoptReportDraft(tenantId: string, projectId: string, draftBytes: Buffer): { reportHash: string } {
  const reportPath = getProjectReportPath(tenantId, projectId);
  const projectDir = path.dirname(reportPath);
  mkdirSync(projectDir, { recursive: true });
  if (existsSync(reportPath)) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = path.join(projectDir, 'Versions', 'Report');
    mkdirSync(backupDir, { recursive: true });
    copyFileSync(reportPath, path.join(backupDir, `report-before-adopt-${timestamp}.docx`));
  }
  writeFileSync(reportPath, draftBytes);
  return { reportHash: sha256(draftBytes) };
}
