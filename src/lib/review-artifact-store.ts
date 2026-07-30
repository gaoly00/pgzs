import {
  chmodSync,
  constants,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'fs';
import path from 'path';
import PizZip from 'pizzip';

import { sha256 } from '@/lib/solution-file-store';
import {
  readImmutableSubmissionDocuments,
  type SubmissionStage,
  verifyImmutableSubmissionPackage,
} from '@/lib/submission-package-store';
import type { ReviewArtifactStage } from '@/types/institution-workflow';

const DOCUMENT_ROOT = path.join(process.cwd(), 'data', 'documents');
const WORKING_DIR = 'ReviewWorking';
const RETURN_DIR = 'ReviewReturns';

export type ReviewDocumentKind = 'word' | 'excel';

export interface ReviewReturnManifest {
  schemaVersion: 1;
  artifactId: string;
  sourceSubmissionPackageId: string;
  tenantId: string;
  projectId: string;
  stage: ReviewArtifactStage;
  reviewerId: string;
  reviewedAt: string;
  baseHashes: {
    calculation: string;
    report: string;
  };
  files: {
    'calculation.xlsx': { sha256: string; size: number };
    'report.docx': { sha256: string; size: number };
  };
}

export interface ReviewReturnPackageFiles {
  id: string;
  packagePath: string;
  baseCalculationHash: string;
  baseReportHash: string;
  reviewedCalculationHash: string;
  reviewedReportHash: string;
  manifestHash: string;
  manifest: ReviewReturnManifest;
}

export interface ReviewArtifactDocuments {
  calculationBytes: Buffer;
  reportBytes: Buffer;
}

function safeSegment(value: string, label: string): string {
  if (!value || value === '.' || value === '..' || /[\\/\0]/.test(value)) {
    throw new Error(`${label} is invalid`);
  }
  return value;
}

function resolveDocumentPath(storagePath: string): string {
  const absolute = path.resolve(process.cwd(), storagePath);
  const root = path.resolve(DOCUMENT_ROOT);
  if (!absolute.startsWith(`${root}${path.sep}`)) throw new Error('Document path is invalid');
  return absolute;
}

function fileName(kind: ReviewDocumentKind): 'calculation.xlsx' | 'report.docx' {
  return kind === 'excel' ? 'calculation.xlsx' : 'report.docx';
}

function assertOfficeDocument(kind: ReviewDocumentKind, bytes: Buffer): void {
  if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error(kind === 'excel' ? 'File is not a valid .xlsx workbook' : 'File is not a valid .docx document');
  }
  const zip = new PizZip(bytes);
  const required = kind === 'excel' ? 'xl/workbook.xml' : 'word/document.xml';
  if (!zip.file(required)) {
    throw new Error(kind === 'excel' ? 'File is not a valid .xlsx workbook' : 'File is not a valid .docx document');
  }
}

function relativePath(absolute: string): string {
  return path.relative(process.cwd(), absolute).replace(/\\/g, '/');
}

function makeReadOnly(dir: string, names: string[]): void {
  for (const name of names) chmodSync(path.join(dir, name), 0o444);
  chmodSync(dir, 0o555);
}

function promoteDirectory(tempDir: string, finalDir: string): void {
  try {
    renameSync(tempDir, finalDir);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (process.platform !== 'win32' || (code !== 'EPERM' && code !== 'EBUSY')) throw error;
    mkdirSync(finalDir, { recursive: false });
    copyFileSync(path.join(tempDir, 'calculation.xlsx'), path.join(finalDir, 'calculation.xlsx'), constants.COPYFILE_EXCL);
    copyFileSync(path.join(tempDir, 'report.docx'), path.join(finalDir, 'report.docx'), constants.COPYFILE_EXCL);
    copyFileSync(path.join(tempDir, 'manifest.json'), path.join(finalDir, 'manifest.json'), constants.COPYFILE_EXCL);
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export function getReviewWorkingCopyPath(
  tenantId: string,
  projectId: string,
  submissionId: string,
  kind: ReviewDocumentKind,
): string {
  return path.join(
    DOCUMENT_ROOT,
    safeSegment(tenantId, 'tenantId'),
    safeSegment(projectId, 'projectId'),
    WORKING_DIR,
    safeSegment(submissionId, 'submissionId'),
    fileName(kind),
  );
}

export function ensureReviewWorkingCopy(input: {
  tenantId: string;
  projectId: string;
  submissionId: string;
  sourcePackagePath: string;
  kind: ReviewDocumentKind;
}): string {
  const target = getReviewWorkingCopyPath(input.tenantId, input.projectId, input.submissionId, input.kind);
  if (existsSync(target)) return target;

  const verification = verifyImmutableSubmissionPackage(input.sourcePackagePath, {
    submissionId: input.submissionId,
    tenantId: input.tenantId,
    projectId: input.projectId,
  });
  if (!verification.ok) throw new Error(`Source submission package failed verification: ${verification.errors.join('; ')}`);

  const documents = readImmutableSubmissionDocuments(input.sourcePackagePath);
  const bytes = input.kind === 'excel' ? documents.calculationBytes : documents.reportBytes;
  assertOfficeDocument(input.kind, bytes);
  mkdirSync(path.dirname(target), { recursive: true });
  try {
    writeFileSync(target, bytes, { flag: 'wx' });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  }
  return target;
}

export function readReviewWorkingCopy(input: {
  tenantId: string;
  projectId: string;
  submissionId: string;
  kind: ReviewDocumentKind;
}): Buffer {
  return readFileSync(getReviewWorkingCopyPath(input.tenantId, input.projectId, input.submissionId, input.kind));
}

export function writeReviewWorkingCopy(input: {
  tenantId: string;
  projectId: string;
  submissionId: string;
  kind: ReviewDocumentKind;
  bytes: Buffer;
}): void {
  assertOfficeDocument(input.kind, input.bytes);
  const target = getReviewWorkingCopyPath(input.tenantId, input.projectId, input.submissionId, input.kind);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, input.bytes);
}

export function hashReviewWorkingCopy(input: {
  tenantId: string;
  projectId: string;
  submissionId: string;
  kind: ReviewDocumentKind;
}): string {
  return sha256(readReviewWorkingCopy(input));
}

export function buildReviewDocumentKey(input: {
  tenantId: string;
  projectId: string;
  submissionId: string;
  kind: ReviewDocumentKind;
}): string {
  const submissionId = safeSegment(input.submissionId, 'submissionId');
  if (submissionId.length > 64) throw new Error('submissionId is too long for an ONLYOFFICE document key');
  const scopeHash = sha256(Buffer.from(`${input.tenantId}:${input.projectId}`)).slice(0, 32);
  return `smartval-review-${input.kind}-${submissionId}-${scopeHash}`;
}

export function readReviewWorkingDocuments(input: {
  tenantId: string;
  projectId: string;
  submissionId: string;
}): ReviewArtifactDocuments {
  return {
    calculationBytes: readReviewWorkingCopy({ ...input, kind: 'excel' }),
    reportBytes: readReviewWorkingCopy({ ...input, kind: 'word' }),
  };
}

export function clearReviewWorkingCopies(input: {
  tenantId: string;
  projectId: string;
  submissionId: string;
}): void {
  const wordPath = getReviewWorkingCopyPath(input.tenantId, input.projectId, input.submissionId, 'word');
  const workingDir = path.dirname(wordPath);
  const root = path.resolve(DOCUMENT_ROOT);
  const resolved = path.resolve(workingDir);
  if (!resolved.startsWith(`${root}${path.sep}`)) throw new Error('Review working path is invalid');
  rmSync(resolved, { recursive: true, force: true });
}

export function createImmutableReviewReturnArtifact(input: {
  id: string;
  tenantId: string;
  projectId: string;
  sourceSubmissionPackageId: string;
  stage: SubmissionStage;
  reviewerId: string;
  baseCalculationHash: string;
  baseReportHash: string;
  calculationBytes: Buffer;
  reportBytes: Buffer;
  reviewedAt?: string;
}): ReviewReturnPackageFiles {
  const artifactId = safeSegment(input.id, 'artifactId');
  const tenantId = safeSegment(input.tenantId, 'tenantId');
  const projectId = safeSegment(input.projectId, 'projectId');
  safeSegment(input.sourceSubmissionPackageId, 'sourceSubmissionPackageId');
  safeSegment(input.reviewerId, 'reviewerId');
  assertOfficeDocument('excel', input.calculationBytes);
  assertOfficeDocument('word', input.reportBytes);
  if (input.stage !== 'review' && input.stage !== 'final_review') {
    throw new Error('Issuance submissions cannot create review return artifacts');
  }
  const stage: ReviewArtifactStage = input.stage;

  const root = path.join(DOCUMENT_ROOT, tenantId, projectId, RETURN_DIR);
  const tempDir = path.join(root, `.${artifactId}.tmp`);
  const finalDir = path.join(root, artifactId);
  if (existsSync(finalDir) || existsSync(tempDir)) throw new Error('Review return artifact already exists');
  mkdirSync(tempDir, { recursive: true });

  const reviewedAt = input.reviewedAt ?? new Date().toISOString();
  const manifest: ReviewReturnManifest = {
    schemaVersion: 1,
    artifactId,
    sourceSubmissionPackageId: input.sourceSubmissionPackageId,
    tenantId,
    projectId,
    stage,
    reviewerId: input.reviewerId,
    reviewedAt,
    baseHashes: {
      calculation: input.baseCalculationHash,
      report: input.baseReportHash,
    },
    files: {
      'calculation.xlsx': { sha256: sha256(input.calculationBytes), size: input.calculationBytes.length },
      'report.docx': { sha256: sha256(input.reportBytes), size: input.reportBytes.length },
    },
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');

  try {
    writeFileSync(path.join(tempDir, 'calculation.xlsx'), input.calculationBytes, { flag: 'wx' });
    writeFileSync(path.join(tempDir, 'report.docx'), input.reportBytes, { flag: 'wx' });
    writeFileSync(path.join(tempDir, 'manifest.json'), manifestBytes, { flag: 'wx' });
    promoteDirectory(tempDir, finalDir);
    makeReadOnly(finalDir, ['calculation.xlsx', 'report.docx', 'manifest.json']);
  } catch (error) {
    if (existsSync(tempDir)) rmSync(tempDir, { recursive: true, force: true });
    throw error;
  }

  return {
    id: artifactId,
    packagePath: relativePath(finalDir),
    baseCalculationHash: input.baseCalculationHash,
    baseReportHash: input.baseReportHash,
    reviewedCalculationHash: manifest.files['calculation.xlsx'].sha256,
    reviewedReportHash: manifest.files['report.docx'].sha256,
    manifestHash: sha256(manifestBytes),
    manifest,
  };
}

export function verifyImmutableReviewReturnArtifact(
  packagePath: string,
  expected?: {
    artifactId?: string;
    sourceSubmissionPackageId?: string;
    tenantId?: string;
    projectId?: string;
    stage?: ReviewArtifactStage;
    reviewerId?: string;
    baseCalculationHash?: string;
    baseReportHash?: string;
    reviewedCalculationHash?: string;
    reviewedReportHash?: string;
    manifestHash?: string;
  },
): { ok: boolean; errors: string[] } {
  const dir = resolveDocumentPath(packagePath);
  const manifestPath = path.join(dir, 'manifest.json');
  const errors: string[] = [];
  if (!existsSync(manifestPath) || lstatSync(manifestPath).isSymbolicLink()) {
    return { ok: false, errors: ['manifest.json is missing or invalid'] };
  }
  const manifestBytes = readFileSync(manifestPath);
  const manifest = JSON.parse(manifestBytes.toString('utf8')) as ReviewReturnManifest;
  if (expected?.manifestHash && sha256(manifestBytes) !== expected.manifestHash) errors.push('manifest.json hash does not match');
  if (expected?.artifactId && manifest.artifactId !== expected.artifactId) errors.push('artifactId does not match');
  if (expected?.sourceSubmissionPackageId && manifest.sourceSubmissionPackageId !== expected.sourceSubmissionPackageId) errors.push('sourceSubmissionPackageId does not match');
  if (expected?.tenantId && manifest.tenantId !== expected.tenantId) errors.push('tenantId does not match');
  if (expected?.projectId && manifest.projectId !== expected.projectId) errors.push('projectId does not match');
  if (expected?.stage && manifest.stage !== expected.stage) errors.push('stage does not match');
  if (expected?.reviewerId && manifest.reviewerId !== expected.reviewerId) errors.push('reviewerId does not match');
  if (expected?.baseCalculationHash && manifest.baseHashes.calculation !== expected.baseCalculationHash) errors.push('base calculation hash does not match');
  if (expected?.baseReportHash && manifest.baseHashes.report !== expected.baseReportHash) errors.push('base report hash does not match');
  if (expected?.reviewedCalculationHash && manifest.files['calculation.xlsx'].sha256 !== expected.reviewedCalculationHash) errors.push('reviewed calculation hash does not match');
  if (expected?.reviewedReportHash && manifest.files['report.docx'].sha256 !== expected.reviewedReportHash) errors.push('reviewed report hash does not match');

  for (const name of ['calculation.xlsx', 'report.docx'] as const) {
    const target = path.join(dir, name);
    if (!existsSync(target) || lstatSync(target).isSymbolicLink() || !lstatSync(target).isFile()) {
      errors.push(`${name} is missing or invalid`);
      continue;
    }
    const bytes = readFileSync(target);
    const descriptor = manifest.files[name];
    if (bytes.length !== descriptor.size || sha256(bytes) !== descriptor.sha256) errors.push(`${name} hash does not match`);
  }
  return { ok: errors.length === 0, errors };
}

export function readImmutableReviewReturnDocuments(packagePath: string): ReviewArtifactDocuments {
  const dir = resolveDocumentPath(packagePath);
  const read = (name: 'calculation.xlsx' | 'report.docx'): Buffer => {
    const target = path.join(dir, name);
    if (!existsSync(target) || lstatSync(target).isSymbolicLink() || !lstatSync(target).isFile()) {
      throw new Error(`${name} is missing or invalid`);
    }
    return readFileSync(target);
  };
  return { calculationBytes: read('calculation.xlsx'), reportBytes: read('report.docx') };
}

export function removeUncommittedReviewReturnArtifact(packagePath: string): void {
  const dir = resolveDocumentPath(packagePath);
  const returnsMarker = `${path.sep}${RETURN_DIR}${path.sep}`;
  if (!dir.includes(returnsMarker)) throw new Error('Review return artifact path is invalid');
  if (!existsSync(dir)) return;
  for (const name of ['calculation.xlsx', 'report.docx', 'manifest.json']) {
    const target = path.join(dir, name);
    if (existsSync(target)) chmodSync(target, 0o644);
  }
  chmodSync(dir, 0o755);
  rmSync(dir, { recursive: true, force: true });
}
