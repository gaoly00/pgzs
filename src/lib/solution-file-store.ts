import { createHash, randomUUID } from 'crypto';
import { copyFileSync, cpSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'fs';
import path from 'path';
import PizZip from 'pizzip';

import { preflightWorkbook, type WorkbookPreflight } from '@/lib/xlsx-output-contract';
import { applyChineseUppercaseCompatibility } from '@/lib/xlsx-chinese-uppercase-compat';
import { generateMethodProfiles, type SolutionContractV2 } from '@/lib/solution-contract';
import {
  compileXlsxMethodProfile,
  parseXlsxMethodContract,
  XlsxMethodProfileError,
} from '@/lib/xlsx-method-profile';
import { compileDocxMethodProfile, inspectDocxMethodTemplate } from '@/lib/docx-method-profile';
import { assertSafeOfficeArchive } from '@/lib/office-archive-validation';

const SOLUTION_ROOT = path.join(process.cwd(), 'data', 'solutions');
const DOCUMENT_ROOT = path.join(process.cwd(), 'data', 'documents');
export const MAX_SOLUTION_ASSET_BYTES = 25 * 1024 * 1024;
export const MAX_SOLUTION_ASSET_REQUEST_BYTES = (MAX_SOLUTION_ASSET_BYTES * 2) + (1024 * 1024);

export type SolutionAssetKind = 'excel' | 'word';

export interface StoredFileDescriptor {
  fileName: string;
  storagePath: string;
  sha256: string;
  size: number;
}

export interface PublishSolutionFilesResult {
  excel: StoredFileDescriptor;
  word: StoredFileDescriptor;
  contract: unknown;
  preflight: WorkbookPreflight;
}

export interface StagedDraftSolutionAssetWrite {
  file: StoredFileDescriptor;
  commit: () => void;
  rollback: () => void;
}

function safeSegment(value: string, label: string): string {
  if (!value || value === '.' || value === '..' || /[\\/\0]/.test(value)) {
    throw new Error(`${label} 无效`);
  }
  return value;
}

function relativeStoragePath(filePath: string): string {
  return path.relative(process.cwd(), filePath).replace(/\\/g, '/');
}

export function resolveStoragePath(storagePath: string): string {
  const absolute = path.resolve(process.cwd(), storagePath);
  const allowedRoots = [path.resolve(SOLUTION_ROOT), path.resolve(DOCUMENT_ROOT)];
  if (!allowedRoots.some((root) => absolute === root || absolute.startsWith(`${root}${path.sep}`))) {
    throw new Error('文件路径超出 SmartVal 存储目录');
  }
  return absolute;
}

export function sha256(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}

function assertZipKind(kind: SolutionAssetKind, bytes: Buffer): void {
  if (bytes.length > MAX_SOLUTION_ASSET_BYTES) {
    throw new Error('方案母版单个文件大小不能超过 25MB');
  }
  if (bytes.length < 2 || bytes[0] !== 0x50 || bytes[1] !== 0x4b) {
    throw new Error(kind === 'excel' ? '文件不是标准 .xlsx 工作簿' : '文件不是标准 .docx 文档');
  }
  assertSafeOfficeArchive(bytes);
  const zip = new PizZip(bytes);
  const required = kind === 'excel' ? 'xl/workbook.xml' : 'word/document.xml';
  if (!zip.file(required)) {
    throw new Error(kind === 'excel' ? '文件不是标准 .xlsx 工作簿' : '文件不是标准 .docx 文档');
  }
}

function descriptor(filePath: string, fileName: string, bytes: Buffer): StoredFileDescriptor {
  return { fileName, storagePath: relativeStoragePath(filePath), sha256: sha256(bytes), size: bytes.length };
}

function assertReportTemplateContract(bytes: Buffer, blockKeys: string[]): void {
  const zip = new PizZip(bytes);
  const documentXml = zip.file('word/document.xml')?.asText() ?? '';
  const visibleText = documentXml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>/g, '\n')
    .replace(/<[^>]+>/g, '');
  const missing = blockKeys.filter((key) => !visibleText.includes(`{{${key}}}`));
  if (missing.length > 0) {
    throw new Error(`Word 母版缺少表格占位符：${missing.map((key) => `{{${key}}}`).join('、')}`);
  }
}

export function commitPublishedDirectory(
  tempDir: string,
  targetDir: string,
  renameDirectory: (oldPath: string, newPath: string) => void = renameSync,
): void {
  if (existsSync(targetDir)) {
    throw new Error('该方案版本已存在发布文件，不能覆盖');
  }
  try {
    renameDirectory(tempDir, targetDir);
    return;
  } catch (error) {
    const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
    if (!['EPERM', 'EXDEV', 'EACCES'].includes(code)) throw error;
    if (existsSync(targetDir)) throw new Error('该方案版本已存在发布文件，不能覆盖');
    cpSync(tempDir, targetDir, { recursive: true, errorOnExist: true, force: false });
    rmSync(tempDir, { recursive: true, force: true });
  }
}

export function saveDraftSolutionAsset(
  tenantId: string,
  solutionVersionId: string,
  kind: SolutionAssetKind,
  fileName: string,
  bytes: Buffer,
): StoredFileDescriptor {
  const staged = stageDraftSolutionAssetWrite(tenantId, solutionVersionId, kind, fileName, bytes);
  staged.commit();
  return staged.file;
}

export function stageDraftSolutionAssetWrite(
  tenantId: string,
  solutionVersionId: string,
  kind: SolutionAssetKind,
  fileName: string,
  bytes: Buffer,
): StagedDraftSolutionAssetWrite {
  safeSegment(tenantId, '租户标识');
  safeSegment(solutionVersionId, '方案版本标识');
  assertZipKind(kind, bytes);
  const extension = kind === 'excel' ? '.xlsx' : '.docx';
  const targetDir = path.join(SOLUTION_ROOT, tenantId, solutionVersionId, 'draft');
  const contentHash = sha256(bytes);
  const targetPath = path.join(
    targetDir,
    kind === 'excel' ? `calculation-${contentHash}.xlsx` : `report-template-${contentHash}.docx`,
  );
  mkdirSync(targetDir, { recursive: true });
  const created = !existsSync(targetPath);
  if (created) writeFileSync(targetPath, bytes, { flag: 'wx' });
  else if (!readFileSync(targetPath).equals(bytes)) throw new Error('方案草稿文件内容与哈希路径不一致');
  const file = descriptor(targetPath, path.basename(fileName || `template${extension}`), bytes);
  let active = true;
  return {
    file,
    commit: () => {
      active = false;
    },
    rollback: () => {
      if (!active) return;
      if (created) rmSync(targetPath, { force: true });
      active = false;
    },
  };
}

export function readStoredAsset(file: StoredFileDescriptor): Buffer {
  const filePath = resolveStoragePath(file.storagePath);
  const bytes = readFileSync(filePath);
  if (sha256(bytes) !== file.sha256 || bytes.length !== file.size) {
    throw new Error('文件内容与登记的 hash 或大小不一致');
  }
  return bytes;
}

export function stageDraftSolutionAssetDeletion(input: {
  tenantId: string;
  solutionVersionId: string;
  kind: SolutionAssetKind;
  file: StoredFileDescriptor;
}): { commit: () => void; rollback: () => void } {
  const tenantId = safeSegment(input.tenantId, '租户标识');
  const solutionVersionId = safeSegment(input.solutionVersionId, '方案版本标识');
  const draftDir = path.resolve(SOLUTION_ROOT, tenantId, solutionVersionId, 'draft');
  const sourcePath = resolveStoragePath(input.file.storagePath);
  if (path.dirname(sourcePath) !== draftDir) {
    throw new Error('只能删除当前租户方案草稿目录内的文件');
  }
  const expectedName = input.kind === 'excel' ? /^calculation-[a-f0-9]{64}\.xlsx$/ : /^report-template-[a-f0-9]{64}\.docx$/;
  if (!expectedName.test(path.basename(sourcePath))) throw new Error('方案草稿文件路径与类型不一致');
  readStoredAsset(input.file);

  const stagedPath = path.join(draftDir, `.delete-${randomUUID()}.tmp`);
  renameSync(sourcePath, stagedPath);
  let active = true;
  return {
    commit: () => {
      if (!active) return;
      rmSync(stagedPath, { force: false });
      active = false;
    },
    rollback: () => {
      if (!active) return;
      if (existsSync(sourcePath)) throw new Error('方案草稿原路径已被占用，无法恢复删除');
      renameSync(stagedPath, sourcePath);
      active = false;
    },
  };
}

function publishLegacySolutionFiles(
  tenantId: string,
  solutionVersionId: string,
  excelDraft: StoredFileDescriptor,
  wordDraft: StoredFileDescriptor,
): PublishSolutionFilesResult {
  safeSegment(tenantId, '租户标识');
  safeSegment(solutionVersionId, '方案版本标识');
  const excelBytes = readStoredAsset(excelDraft);
  const wordBytes = readStoredAsset(wordDraft);
  assertZipKind('excel', excelBytes);
  assertZipKind('word', wordBytes);
  const result = preflightWorkbook(excelBytes);
  if (!result.preflight.ok) {
    throw new Error(`方案发布前检查未通过：${result.preflight.issues.map((issue) => issue.message).join('；')}`);
  }
  assertReportTemplateContract(wordBytes, Object.keys(result.extraction.blocks));

  const targetDir = path.join(SOLUTION_ROOT, tenantId, solutionVersionId, 'published');
  const tempDir = path.join(SOLUTION_ROOT, tenantId, solutionVersionId, `.published-${randomUUID()}.tmp`);
  const excelPath = path.join(targetDir, 'calculation.xlsx');
  const wordPath = path.join(targetDir, 'report-template.docx');
  mkdirSync(tempDir, { recursive: true });
  try {
    writeFileSync(path.join(tempDir, 'calculation.xlsx'), excelBytes, { flag: 'wx' });
    writeFileSync(path.join(tempDir, 'report-template.docx'), wordBytes, { flag: 'wx' });
    commitPublishedDirectory(tempDir, targetDir);
  } catch (error) {
    if (existsSync(tempDir)) rmSync(tempDir, { recursive: true, force: true });
    throw error;
  }
  return {
    excel: descriptor(excelPath, excelDraft.fileName, excelBytes),
    word: descriptor(wordPath, wordDraft.fileName, wordBytes),
    contract: {
      scalarKeys: Object.keys(result.extraction.scalars),
      blockKeys: Object.keys(result.extraction.blocks),
    },
    preflight: result.preflight,
  };
}

export function publishSolutionFiles(
  tenantId: string,
  solutionVersionId: string,
  excelDraft: StoredFileDescriptor,
  wordDraft: StoredFileDescriptor,
): PublishSolutionFilesResult {
  const excelBytes = readStoredAsset(excelDraft);
  let methodContract: ReturnType<typeof parseXlsxMethodContract>;
  try {
    methodContract = parseXlsxMethodContract(excelBytes);
  } catch (error) {
    if (error instanceof XlsxMethodProfileError && error.code === 'method_contract_missing') {
      return publishLegacySolutionFiles(tenantId, solutionVersionId, excelDraft, wordDraft);
    }
    throw error;
  }

  safeSegment(tenantId, 'tenant id');
  safeSegment(solutionVersionId, 'solution version id');
  const wordBytes = readStoredAsset(wordDraft);
  assertZipKind('excel', excelBytes);
  assertZipKind('word', wordBytes);
  const wordInspection = inspectDocxMethodTemplate(wordBytes);
  if (JSON.stringify(methodContract.supportedMethods) !== JSON.stringify(wordInspection.supportedMethods)) {
    throw new Error('Excel 与 Word 母版声明的估价方法不一致');
  }

  const targetDir = path.join(SOLUTION_ROOT, tenantId, solutionVersionId, 'published');
  const tempDir = path.join(SOLUTION_ROOT, tenantId, solutionVersionId, `.published-${randomUUID()}.tmp`);
  mkdirSync(tempDir, { recursive: true });
  try {
    writeFileSync(path.join(tempDir, 'calculation.xlsx'), excelBytes, { flag: 'wx' });
    writeFileSync(path.join(tempDir, 'report-template.docx'), wordBytes, { flag: 'wx' });
    const profiles = generateMethodProfiles(methodContract.supportedMethods);
    const issues: WorkbookPreflight['issues'] = [];

    for (const profile of profiles) {
      const compiledExcel = compileXlsxMethodProfile({
        templateBytes: excelBytes,
        selectedMethods: profile.selectedMethods,
      });
      const compiledWord = compileDocxMethodProfile({
        templateBytes: wordBytes,
        selectedMethods: profile.selectedMethods,
      });
      const profileCheck = preflightWorkbook(compiledExcel.bytes, {
        selectedMethods: profile.selectedMethods,
      });
      if (!profileCheck.preflight.ok) {
        throw new Error(`${profile.label} 组合发布前检查未通过：${profileCheck.preflight.issues.map((issue) => issue.message).join('；')}`);
      }
      assertReportTemplateContract(compiledWord.bytes, Object.keys(profileCheck.extraction.blocks));
      issues.push(...profileCheck.preflight.issues);

      const tempProfileDir = path.join(tempDir, 'profiles', profile.id);
      const targetProfileDir = path.join(targetDir, 'profiles', profile.id);
      mkdirSync(tempProfileDir, { recursive: true });
      const compiledExcelPath = path.join(tempProfileDir, 'calculation.xlsx');
      const compiledWordPath = path.join(tempProfileDir, 'report-template.docx');
      writeFileSync(compiledExcelPath, compiledExcel.bytes, { flag: 'wx' });
      writeFileSync(compiledWordPath, compiledWord.bytes, { flag: 'wx' });
      profile.compiled = {
        excel: descriptor(
          path.join(targetProfileDir, 'calculation.xlsx'),
          excelDraft.fileName,
          compiledExcel.bytes,
        ),
        word: descriptor(
          path.join(targetProfileDir, 'report-template.docx'),
          wordDraft.fileName,
          compiledWord.bytes,
        ),
      };
    }

    commitPublishedDirectory(tempDir, targetDir);
    const contract = {
      schemaVersion: 2,
      supportedMethods: [...methodContract.supportedMethods],
      profiles,
    } satisfies SolutionContractV2;
    return {
      excel: descriptor(path.join(targetDir, 'calculation.xlsx'), excelDraft.fileName, excelBytes),
      word: descriptor(path.join(targetDir, 'report-template.docx'), wordDraft.fileName, wordBytes),
      contract,
      preflight: { ok: true, issues },
    };
  } catch (error) {
    if (existsSync(tempDir)) rmSync(tempDir, { recursive: true, force: true });
    throw error;
  }
}

export function rollbackUncommittedPublishedSolutionFiles(tenantId: string, solutionVersionId: string): void {
  safeSegment(tenantId, '租户标识');
  safeSegment(solutionVersionId, '方案版本标识');
  const targetDir = path.resolve(SOLUTION_ROOT, tenantId, solutionVersionId, 'published');
  const root = path.resolve(SOLUTION_ROOT);
  if (!targetDir.startsWith(`${root}${path.sep}`)) throw new Error('发布目录无效');
  if (existsSync(targetDir)) rmSync(targetDir, { recursive: true, force: true });
}

export function initializeProjectFilesFromSolution(input: {
  tenantId: string;
  projectId: string;
  solutionVersionId: string;
  excel: StoredFileDescriptor;
  word: StoredFileDescriptor;
}): { calculation: StoredFileDescriptor; report: StoredFileDescriptor } {
  safeSegment(input.tenantId, '租户标识');
  safeSegment(input.projectId, '项目标识');
  const sourceExcelBytes = readStoredAsset(input.excel);
  const excelBytes = applyChineseUppercaseCompatibility(sourceExcelBytes).bytes;
  const wordBytes = readStoredAsset(input.word);
  const projectDir = path.join(DOCUMENT_ROOT, input.tenantId, input.projectId);
  const calculationPath = path.join(projectDir, 'calculation.xlsx');
  const reportPath = path.join(projectDir, 'report.docx');
  mkdirSync(projectDir, { recursive: true });
  if (existsSync(calculationPath) || existsSync(reportPath)) {
    const sameCalculation = existsSync(calculationPath) && sha256(readFileSync(calculationPath)) === sha256(excelBytes);
    const sameReport = existsSync(reportPath) && sha256(readFileSync(reportPath)) === sha256(wordBytes);
    if (sameCalculation && sameReport) {
      return {
        calculation: descriptor(calculationPath, 'calculation.xlsx', excelBytes),
        report: descriptor(reportPath, 'report.docx', wordBytes),
      };
    }
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupDir = path.join(projectDir, 'Versions', 'BeforeSolutionBinding', timestamp);
    mkdirSync(backupDir, { recursive: true });
    if (existsSync(calculationPath)) copyFileSync(calculationPath, path.join(backupDir, 'calculation.xlsx'));
    if (existsSync(reportPath)) copyFileSync(reportPath, path.join(backupDir, 'report.docx'));
  }
  writeFileSync(calculationPath, excelBytes);
  copyFileSync(resolveStoragePath(input.word.storagePath), reportPath);
  const source = {
    solutionVersionId: input.solutionVersionId,
    initializedAt: new Date().toISOString(),
    calculationHash: sha256(excelBytes),
    reportHash: sha256(wordBytes),
  };
  writeFileSync(path.join(projectDir, 'solution-source.json'), JSON.stringify(source, null, 2));
  return {
    calculation: descriptor(calculationPath, 'calculation.xlsx', excelBytes),
    report: descriptor(reportPath, 'report.docx', wordBytes),
  };
}
