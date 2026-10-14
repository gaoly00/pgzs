import path from 'path';
import fs from 'fs/promises';
import { createWriteStream } from 'fs';
import crypto from 'crypto';
import { assertSafeOfficeArchive, UnsafeOfficeArchiveError } from '@/lib/office-archive-validation';
import {
  createMaterial,
  createMaterialAtomic,
  getMaterialById,
  listMaterialsByProject,
  getProjectMaterialsUsage,
  retireMaterial,
  updateMaterialMetadata,
  QuotaExceededDatabaseError,
} from './repositories/material-repo';

export {
  createMaterial,
  createMaterialAtomic,
  getMaterialById,
  listMaterialsByProject,
  getProjectMaterialsUsage,
  retireMaterial,
  updateMaterialMetadata,
  QuotaExceededDatabaseError,
};
import type { ProjectMaterial, ProjectMaterialCategory, ProjectMaterialQuota } from '@/types/shared';

export const MAX_PROJECT_MATERIAL_QUOTA_BYTES = 50 * 1024 * 1024; // 50MB
export const MAX_SINGLE_MATERIAL_FILE_BYTES = 20 * 1024 * 1024; // 20MB
export const MAX_MATERIAL_UPLOAD_REQUEST_BYTES = MAX_SINGLE_MATERIAL_FILE_BYTES + 1024 * 1024;
export const PROJECT_MAX_QUOTA_BYTES = MAX_PROJECT_MATERIAL_QUOTA_BYTES;
export const FILE_MAX_SIZE_BYTES = MAX_SINGLE_MATERIAL_FILE_BYTES;

// 允许的文件格式及扩展名
export const ALLOWED_MATERIAL_EXTENSIONS = new Set([
  '.pdf',
  '.docx',
  '.xlsx',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
]);

export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

// 严格限定安全在线预览的 MIME 类型（绝不允许 HTML/SVG/可执行文件内联）
export const SAFE_PREVIEW_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

const DOCUMENTS_ROOT = path.join(process.cwd(), 'data', 'documents');

export function getProjectMaterialsDir(tenantId: string, projectId: string): string {
  return path.join(DOCUMENTS_ROOT, tenantId, projectId, 'materials');
}

export function getProjectMaterialsTmpDir(tenantId: string, projectId: string): string {
  return path.join(DOCUMENTS_ROOT, tenantId, projectId, 'materials', '.tmp');
}

export function getMaterialFilePath(tenantId: string, projectId: string, materialId: string): string {
  return path.join(getProjectMaterialsDir(tenantId, projectId), materialId);
}

export function isAllowedFileExtension(fileName: string): boolean {
  const ext = path.extname(fileName).toLowerCase();
  return ALLOWED_MATERIAL_EXTENSIONS.has(ext);
}

export function isAllowedMimeType(mimeType: string): boolean {
  return ALLOWED_MIME_TYPES.has(mimeType);
}

export function validateMaterialFileType(fileName: string, mimeType?: string): { valid: boolean; reason?: string } {
  const ext = path.extname(fileName).toLowerCase();
  if (!ALLOWED_MATERIAL_EXTENSIONS.has(ext)) {
    return {
      valid: false,
      reason: `不支持的文件扩展名 (${ext || '无后缀'})。仅支持 PDF、Word (.docx)、Excel (.xlsx) 和常见图片 (.jpg, .jpeg, .png, .webp)。`,
    };
  }

  // 严格拦截危险格式 (SVG, HTML, JS, EXE 等)
  const dangerous = ['.svg', '.html', '.htm', '.xhtml', '.js', '.mjs', '.exe', '.sh', '.bat', '.cmd', '.vbs', '.php', '.asp', '.jsp'];
  if (dangerous.includes(ext)) {
    return {
      valid: false,
      reason: `安全策略拦截：禁止上传 ${ext} 格式的文件。`,
    };
  }

  if (mimeType) {
    const normalizedMime = mimeType.toLowerCase().split(';')[0].trim();
    // 如果声明了 MIME，且不在白名单内或属于危险 MIME，则拦截
    if (
      normalizedMime === 'text/html' ||
      normalizedMime === 'image/svg+xml' ||
      normalizedMime === 'application/javascript' ||
      normalizedMime === 'text/javascript'
    ) {
      return {
        valid: false,
        reason: `安全策略拦截：禁止上传 ${normalizedMime} 类型的活跃内容。`,
      };
    }
  }

  return { valid: true };
}

/**
 * 校验文件头部魔数（Magic Number），防止文件扩展名/MIME 伪造
 */
export function validateFileMagicBytes(headerBuffer: Buffer, ext: string): { valid: boolean; detectedMime?: string; reason?: string } {
  if (headerBuffer.length < 4) {
    return { valid: false, reason: '文件内容过短或损坏' };
  }

  const cleanExt = ext.toLowerCase();

  // 1. PDF: %PDF (25 50 44 46)
  if (cleanExt === '.pdf') {
    if (headerBuffer.slice(0, 4).toString('ascii') === '%PDF') {
      return { valid: true, detectedMime: 'application/pdf' };
    }
    return { valid: false, reason: '文件内容不是合法的 PDF 格式' };
  }

  // 2. PNG: 89 50 4E 47 0D 0A 1A 0A
  if (cleanExt === '.png') {
    if (
      headerBuffer[0] === 0x89 &&
      headerBuffer[1] === 0x50 &&
      headerBuffer[2] === 0x4e &&
      headerBuffer[3] === 0x47
    ) {
      return { valid: true, detectedMime: 'image/png' };
    }
    return { valid: false, reason: '文件内容不是合法的 PNG 格式' };
  }

  // 3. JPEG/JPG: FF D8 FF
  if (cleanExt === '.jpg' || cleanExt === '.jpeg') {
    if (headerBuffer[0] === 0xff && headerBuffer[1] === 0xd8 && headerBuffer[2] === 0xff) {
      return { valid: true, detectedMime: 'image/jpeg' };
    }
    return { valid: false, reason: '文件内容不是合法的 JPEG 格式' };
  }

  // 4. WebP: RIFF .... WEBP
  if (cleanExt === '.webp') {
    if (
      headerBuffer.length >= 12 &&
      headerBuffer.slice(0, 4).toString('ascii') === 'RIFF' &&
      headerBuffer.slice(8, 12).toString('ascii') === 'WEBP'
    ) {
      return { valid: true, detectedMime: 'image/webp' };
    }
    return { valid: false, reason: '文件内容不是合法的 WebP 格式' };
  }

  // 5. DOCX / XLSX: PK (50 4B 03 04 或 50 4B 05 06 或 50 4B 07 08)
  if (cleanExt === '.docx' || cleanExt === '.xlsx') {
    if (headerBuffer[0] === 0x50 && headerBuffer[1] === 0x4b) {
      const mime =
        cleanExt === '.docx'
          ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
          : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      return { valid: true, detectedMime: mime };
    }
    return { valid: false, reason: `文件内容不是合法的 Office OpenXML (${cleanExt}) 格式` };
  }

  return { valid: true };
}

export async function getProjectQuotaInfo(tenantId: string, projectId: string): Promise<ProjectMaterialQuota> {
  const usage = getProjectMaterialsUsage(tenantId, projectId);
  return {
    usedBytes: usage.usedBytes,
    maxBytes: MAX_PROJECT_MATERIAL_QUOTA_BYTES,
    fileCount: usage.fileCount,
  };
}

export interface SaveMaterialStreamOptions {
  tenantId: string;
  projectId: string;
  fileName: string;
  mimeType: string;
  category?: ProjectMaterialCategory;
  remark?: string | null;
  replacesMaterialId?: string | null;
  uploadedBy: string;
  inputStream: AsyncIterable<Uint8Array> | NodeJS.ReadableStream;
  declaredSizeBytes?: number;
}

export class MaterialValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'MaterialValidationError';
    this.statusCode = statusCode;
  }
}

export class MaterialQuotaExceededError extends MaterialValidationError {
  constructor(message: string) {
    super(message, 400);
    this.name = 'MaterialQuotaExceededError';
  }
}

export class InvalidFileFormatError extends MaterialValidationError {
  constructor(message: string) {
    super(message, 400);
    this.name = 'InvalidFileFormatError';
  }
}

/**
 * 安全流式落盘与原子写入
 */
export async function saveMaterialFromStream(options: SaveMaterialStreamOptions): Promise<ProjectMaterial> {
  const {
    tenantId,
    projectId,
    fileName,
    mimeType,
    category,
    remark,
    replacesMaterialId,
    uploadedBy,
    inputStream,
    declaredSizeBytes,
  } = options;

  // 1. 文件名与声明 MIME 扩展名白名单预检
  const typeValidation = validateMaterialFileType(fileName, mimeType);
  if (!typeValidation.valid) {
    throw new InvalidFileFormatError(typeValidation.reason || '不支持的文件格式');
  }

  // 2. 单文件大小预检
  if (declaredSizeBytes && declaredSizeBytes > MAX_SINGLE_MATERIAL_FILE_BYTES) {
    throw new MaterialValidationError(
      `单文件大小超出上限 (${(declaredSizeBytes / 1024 / 1024).toFixed(1)}MB > 20MB)`
    );
  }

  // 3. 项目总配额预检 (包含退役文件)
  const currentUsage = getProjectMaterialsUsage(tenantId, projectId);
  if (declaredSizeBytes && currentUsage.usedBytes + declaredSizeBytes > MAX_PROJECT_MATERIAL_QUOTA_BYTES) {
    const remainingMB = Math.max(0, (MAX_PROJECT_MATERIAL_QUOTA_BYTES - currentUsage.usedBytes) / 1024 / 1024).toFixed(1);
    throw new MaterialQuotaExceededError(
      `项目存储空间不足：当前剩余可用空间 ${remainingMB}MB，已无法容纳该文件`
    );
  }

  const { v4: uuidv4 } = await import('uuid');
  const materialId = uuidv4();

  // 4. 临时目录同卷流式写入（放在同一 documents/{tenantId}/{projectId}/materials/.tmp 目录下，避免跨卷 EXDEV）
  const tmpDir = getProjectMaterialsTmpDir(tenantId, projectId);
  await fs.mkdir(tmpDir, { recursive: true });

  const tempFilePath = path.join(tmpDir, `upload-${materialId}.tmp`);
  const tempWriteStream = createWriteStream(tempFilePath);
  const hash = crypto.createHash('sha256');

  let writtenBytes = 0;
  let headerBuffer: Buffer = Buffer.alloc(0);
  const ext = path.extname(fileName).toLowerCase();
  let finalFilePath: string | null = null;
  let verifiedMimeType = mimeType;

  try {
    for await (const chunk of inputStream as AsyncIterable<Uint8Array | Buffer>) {
      const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      writtenBytes += buffer.length;

      // 截取前 64 字节用于魔数检测
      if (headerBuffer.length < 64) {
        const needed = 64 - headerBuffer.length;
        headerBuffer = Buffer.concat([headerBuffer, buffer.slice(0, needed)]);
      }

      // 实时校验单文件上限
      if (writtenBytes > MAX_SINGLE_MATERIAL_FILE_BYTES) {
        throw new MaterialValidationError('单文件大小超过 20MB 硬限制');
      }

      // 实时校验项目总配额上限
      if (currentUsage.usedBytes + writtenBytes > MAX_PROJECT_MATERIAL_QUOTA_BYTES) {
        throw new MaterialQuotaExceededError('项目总存储空间已超过 50MB 硬限制');
      }

      hash.update(buffer);
      if (!tempWriteStream.write(buffer)) {
        await new Promise<void>((resolve) => {
          tempWriteStream.once('drain', () => resolve());
        });
      }
    }

    tempWriteStream.end();
    await new Promise<void>((resolve, reject) => {
      tempWriteStream.on('finish', () => resolve());
      tempWriteStream.on('error', reject);
    });

    // 5. 校验真实文件魔数（Magic Number），严禁伪造
    const magicCheck = validateFileMagicBytes(headerBuffer, ext);
    if (!magicCheck.valid) {
      throw new InvalidFileFormatError(magicCheck.reason || '文件内容与扩展名不匹配，格式校验失败');
    }
    if (magicCheck.detectedMime) {
      verifiedMimeType = magicCheck.detectedMime;
    }
    if (ext === '.docx' || ext === '.xlsx') {
      try {
        assertSafeOfficeArchive(await fs.readFile(tempFilePath));
      } catch (error) {
        if (error instanceof UnsafeOfficeArchiveError) {
          throw new InvalidFileFormatError(error.message);
        }
        throw error;
      }
    }

    const sha256 = hash.digest('hex');

    // 6. 目标目录准备与同卷原子落盘 (Rename)
    const targetDir = getProjectMaterialsDir(tenantId, projectId);
    await fs.mkdir(targetDir, { recursive: true });

    finalFilePath = getMaterialFilePath(tenantId, projectId, materialId);
    await fs.rename(tempFilePath, finalFilePath);

    // 7. 数据库事务记录（原子并发配额检查与入库）
    const material = createMaterialAtomic({
      id: materialId,
      tenantId,
      projectId,
      fileName,
      storageKey: materialId,
      mimeType: verifiedMimeType,
      sizeBytes: writtenBytes,
      sha256,
      category,
      remark,
      replacesMaterialId,
      uploadedBy,
    });

    return material;
  } catch (err) {
    // 销毁流并清理所有孤儿文件（包括 temp 和已经 rename 的正式文件）
    tempWriteStream.destroy();
    await fs.unlink(tempFilePath).catch(() => {});
    if (finalFilePath) {
      await fs.unlink(finalFilePath).catch(() => {});
    }

    if (err instanceof QuotaExceededDatabaseError) {
      throw new MaterialQuotaExceededError(err.message);
    }
    throw err;
  }
}

export const saveProjectMaterialStream = saveMaterialFromStream;
