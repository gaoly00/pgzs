import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import path from 'path';

import { sha256 } from '@/lib/solution-file-store';
import type { MethodKey } from '@/lib/solution-contract';

const DOCUMENT_ROOT = path.join(process.cwd(), 'data', 'documents');
const PACKAGE_PAYLOAD_FILES = [
  'calculation.xlsx',
  'report.docx',
  'report.pdf',
  'extraction.json',
  'preflight.json',
  'content.json',
  'review.json',
] as const;

export type SubmissionStage = 'review' | 'final_review' | 'issuance';

export interface SubmissionPackageFiles {
  id: string;
  packagePath: string;
  calculationHash: string;
  reportHash: string;
  pdfHash?: string;
  manifestHash: string;
  manifest: SubmissionManifest;
}

export interface SubmissionPackageDocuments {
  calculationBytes: Buffer;
  reportBytes: Buffer;
  pdfBytes?: Buffer;
}

export interface SubmissionManifest {
  schemaVersion: 1 | 2 | 3;
  submissionId: string;
  projectId: string;
  tenantId: string;
  stage: SubmissionStage;
  createdAt: string;
  solutionVersionId: string;
  contentVersionIds: string[];
  methodProfileId?: string | null;
  methodSelection?: MethodKey[];
  methodReason?: string | null;
  files: Record<string, { sha256: string; size: number }>;
}

function safeId(value: string): string {
  if (!value || /[\\/\0]/.test(value) || value === '.' || value === '..') throw new Error('文件包标识无效');
  return value;
}

function jsonBytes(value: unknown): Buffer {
  return Buffer.from(JSON.stringify(value ?? null, null, 2), 'utf8');
}

function makeReadOnly(dir: string, files: string[]): void {
  for (const file of files) chmodSync(path.join(dir, file), 0o444);
  chmodSync(dir, 0o555);
}

function promoteStagedDirectory(tempDir: string, finalDir: string): void {
  try {
    renameSync(tempDir, finalDir);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (process.platform !== 'win32' || (code !== 'EPERM' && code !== 'EBUSY')) throw error;

    // Windows 的实时扫描程序可能长期占用刚写完的目录，导致同盘 rename 失败。
    // 目标目录使用不可预测的提交 ID 且此前已验证不存在，因此可安全复制后删除暂存目录。
    cpSync(tempDir, finalDir, { recursive: true, force: false, errorOnExist: true });
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export function createImmutableSubmissionPackage(input: {
  id: string;
  tenantId: string;
  projectId: string;
  stage: SubmissionStage;
  solutionVersionId: string;
  contentVersionIds: string[];
  methodProfileId?: string | null;
  methodSelection?: MethodKey[];
  methodReason?: string | null;
  calculationBytes: Buffer;
  reportBytes: Buffer;
  pdfBytes?: Buffer;
  extraction: unknown;
  preflight: unknown;
  content: unknown;
  reviewMetadata: unknown;
}): SubmissionPackageFiles {
  safeId(input.id);
  safeId(input.tenantId);
  safeId(input.projectId);
  const root = path.join(DOCUMENT_ROOT, input.tenantId, input.projectId, 'Submissions');
  const tempDir = path.join(root, `.${input.id}.tmp`);
  const finalDir = path.join(root, input.id);
  if (existsSync(finalDir) || existsSync(tempDir)) throw new Error('提交包已经存在，不能覆盖');
  mkdirSync(tempDir, { recursive: true });
  const payloads: Record<string, Buffer> = {
    'calculation.xlsx': input.calculationBytes,
    'report.docx': input.reportBytes,
    ...(input.pdfBytes !== undefined ? { 'report.pdf': input.pdfBytes } : {}),
    'extraction.json': jsonBytes(input.extraction),
    'preflight.json': jsonBytes(input.preflight),
    'content.json': jsonBytes(input.content),
    'review.json': jsonBytes(input.reviewMetadata),
  };
  try {
    for (const [name, bytes] of Object.entries(payloads)) writeFileSync(path.join(tempDir, name), bytes, { flag: 'wx' });
    const manifest: SubmissionManifest = {
      schemaVersion: input.pdfBytes !== undefined ? 3 : 2,
      submissionId: input.id,
      projectId: input.projectId,
      tenantId: input.tenantId,
      stage: input.stage,
      createdAt: new Date().toISOString(),
      solutionVersionId: input.solutionVersionId,
      contentVersionIds: [...input.contentVersionIds],
      methodProfileId: input.methodProfileId ?? null,
      methodSelection: [...(input.methodSelection ?? [])],
      methodReason: input.methodReason ?? null,
      files: Object.fromEntries(Object.entries(payloads).map(([name, bytes]) => [name, { sha256: sha256(bytes), size: bytes.length }])),
    };
    const manifestBytes = jsonBytes(manifest);
    writeFileSync(path.join(tempDir, 'manifest.json'), manifestBytes, { flag: 'wx' });
    promoteStagedDirectory(tempDir, finalDir);
    makeReadOnly(finalDir, [...Object.keys(payloads), 'manifest.json']);
    return {
      id: input.id,
      packagePath: path.relative(process.cwd(), finalDir).replace(/\\/g, '/'),
      calculationHash: sha256(input.calculationBytes),
      reportHash: sha256(input.reportBytes),
      ...(input.pdfBytes !== undefined ? { pdfHash: sha256(input.pdfBytes) } : {}),
      manifestHash: sha256(manifestBytes),
      manifest,
    };
  } catch (error) {
    if (existsSync(tempDir)) rmSync(tempDir, { recursive: true, force: true });
    throw error;
  }
}

export function removeUncommittedSubmissionPackage(packagePath: string): void {
  const dir = path.resolve(process.cwd(), packagePath);
  const root = path.resolve(DOCUMENT_ROOT);
  if (!dir.startsWith(`${root}${path.sep}`)) throw new Error('提交包路径无效');
  if (!existsSync(dir)) return;
  const manifestPath = path.join(dir, 'manifest.json');
  for (const name of PACKAGE_PAYLOAD_FILES) {
    const filePath = path.join(dir, name);
    if (existsSync(filePath)) chmodSync(filePath, 0o644);
  }
  if (existsSync(manifestPath)) chmodSync(manifestPath, 0o644);
  chmodSync(dir, 0o755);
  rmSync(dir, { recursive: true, force: true });
}

export function verifyImmutableSubmissionPackage(
  packagePath: string,
  expected?: {
    manifestHash?: string;
    submissionId?: string;
    tenantId?: string;
    projectId?: string;
    stage?: SubmissionStage;
    calculationHash?: string;
    reportHash?: string;
    pdfHash?: string;
    methodProfileId?: string | null;
    methodSelection?: MethodKey[];
  },
): { ok: boolean; errors: string[] } {
  const dir = path.resolve(process.cwd(), packagePath);
  const root = path.resolve(DOCUMENT_ROOT);
  if (!dir.startsWith(`${root}${path.sep}`)) throw new Error('提交包路径无效');
  const manifestPath = path.join(dir, 'manifest.json');
  const manifestBytes = readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString('utf8')) as SubmissionManifest;
  const errors: string[] = [];
  if (expected?.manifestHash && sha256(manifestBytes) !== expected.manifestHash) errors.push('manifest.json hash 不一致');
  if (expected?.submissionId && manifest.submissionId !== expected.submissionId) errors.push('submissionId 不一致');
  if (expected?.tenantId && manifest.tenantId !== expected.tenantId) errors.push('tenantId 不一致');
  if (expected?.projectId && manifest.projectId !== expected.projectId) errors.push('projectId 不一致');
  if (expected?.stage && manifest.stage !== expected.stage) errors.push('stage 不一致');
  if (expected?.calculationHash && manifest.files?.['calculation.xlsx']?.sha256 !== expected.calculationHash) {
    errors.push('calculation.xlsx 登记 hash 不一致');
  }
  if (expected?.reportHash && manifest.files?.['report.docx']?.sha256 !== expected.reportHash) {
    errors.push('report.docx 登记 hash 不一致');
  }
  if (expected?.pdfHash && manifest.files?.['report.pdf']?.sha256 !== expected.pdfHash) {
    errors.push('report.pdf 登记 hash 不一致');
  }
  if (expected && 'methodProfileId' in expected && manifest.methodProfileId !== expected.methodProfileId) {
    errors.push('methodProfileId does not match');
  }
  if (expected?.methodSelection
    && JSON.stringify(manifest.methodSelection ?? []) !== JSON.stringify(expected.methodSelection)) {
    errors.push('methodSelection does not match');
  }
  for (const [name, expected] of Object.entries(manifest.files)) {
    if (!name || name === '.' || name === '..' || /[\\/\0]/.test(name)) {
      errors.push('manifest 包含无效文件名');
      continue;
    }
    const filePath = path.join(dir, name);
    if (!existsSync(filePath)) {
      errors.push(`${name} 缺失`);
      continue;
    }
    if (lstatSync(filePath).isSymbolicLink()) {
      errors.push(`${name} 不能是符号链接`);
      continue;
    }
    const bytes = readFileSync(filePath);
    if (bytes.length !== expected.size || sha256(bytes) !== expected.sha256) errors.push(`${name} hash 不一致`);
  }
  return { ok: errors.length === 0, errors };
}

export function readImmutableSubmissionDocuments(packagePath: string): SubmissionPackageDocuments {
  const dir = path.resolve(process.cwd(), packagePath);
  const root = path.resolve(DOCUMENT_ROOT);
  if (!dir.startsWith(`${root}${path.sep}`)) throw new Error('提交包路径无效');

  const readDocument = (name: 'calculation.xlsx' | 'report.docx' | 'report.pdf'): Buffer => {
    const filePath = path.join(dir, name);
    if (!existsSync(filePath) || lstatSync(filePath).isSymbolicLink() || !lstatSync(filePath).isFile()) {
      throw new Error(`${name} 不存在或不是有效文件`);
    }
    return readFileSync(filePath);
  };

  const pdfPath = path.join(dir, 'report.pdf');
  return {
    calculationBytes: readDocument('calculation.xlsx'),
    reportBytes: readDocument('report.docx'),
    ...(existsSync(pdfPath) ? { pdfBytes: readDocument('report.pdf') } : {}),
  };
}
