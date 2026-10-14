/**
 * 项目资料仓储 (SQLite)
 * 遵循严格的数据多租户隔离与项目关联约束
 */

import { getDb } from '@/lib/db/index';
import { ProjectMaterial, ProjectMaterialCategory, ProjectMaterialStatus, MAX_PROJECT_MATERIAL_QUOTA_BYTES } from '@/types/shared';

interface MaterialRow {
  id: string;
  tenant_id: string;
  project_id: string;
  file_name: string;
  storage_key: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  category: string;
  remark: string | null;
  status: string;
  replaces_material_id: string | null;
  uploaded_by: string;
  created_at: string;
  retired_at: string | null;
  retired_by: string | null;
}

function mapRowToMaterial(row: MaterialRow): ProjectMaterial {
  return {
    id: row.id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    fileName: row.file_name,
    storageKey: row.storage_key,
    mimeType: row.mime_type,
    sizeBytes: Number(row.size_bytes),
    sha256: row.sha256,
    category: row.category as ProjectMaterialCategory,
    remark: row.remark,
    status: row.status as ProjectMaterialStatus,
    replacesMaterialId: row.replaces_material_id,
    uploadedBy: row.uploaded_by,
    createdAt: row.created_at,
    retiredAt: row.retired_at,
    retiredBy: row.retired_by,
  };
}

export interface CreateMaterialParams {
  id?: string;
  tenantId: string;
  projectId: string;
  fileName: string;
  storageKey?: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  category?: ProjectMaterialCategory;
  remark?: string | null;
  replacesMaterialId?: string | null;
  uploadedBy: string;
}

export class QuotaExceededDatabaseError extends Error {
  constructor(message: string = '项目资料总容量超出 50MB 上限') {
    super(message);
    this.name = 'QuotaExceededDatabaseError';
  }
}

/**
 * 在 SQLite 独占/立即事务中原子性校验配额并插入记录
 * 防止高并发上传突破 50MB 上限
 */
export function createMaterialAtomic(params: CreateMaterialParams): ProjectMaterial {
  const db = getDb();
  const id = params.id || crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const category = params.category || 'other';
  const storageKey = params.storageKey || `data/documents/${params.tenantId}/${params.projectId}/materials/${id}`;

  const insertWithQuotaCheck = db.transaction(() => {
    // 1. 检查并校验配额（包含 ready 和 retired）
    const usageRow = db.prepare(`
      SELECT COALESCE(SUM(size_bytes), 0) as total_bytes
      FROM project_materials
      WHERE tenant_id = ? AND project_id = ?
    `).get(params.tenantId, params.projectId) as { total_bytes: number } | undefined;

    const currentUsed = usageRow?.total_bytes ?? 0;
    if (currentUsed + params.sizeBytes > MAX_PROJECT_MATERIAL_QUOTA_BYTES) {
      throw new QuotaExceededDatabaseError(
        `项目资料库总容量超限：当前已用 ${(currentUsed / (1024 * 1024)).toFixed(2)}MB，新增 ${(params.sizeBytes / (1024 * 1024)).toFixed(2)}MB，超出上限 50MB`
      );
    }

    // 2. 若指定了 replacesMaterialId，校验其合法性（必须同租户、同项目）
    if (params.replacesMaterialId) {
      const parentRow = db.prepare(`
        SELECT id FROM project_materials
        WHERE tenant_id = ? AND project_id = ? AND id = ?
      `).get(params.tenantId, params.projectId, params.replacesMaterialId);
      if (!parentRow) {
        throw new Error('被替换的资料不存在或不属于当前项目');
      }
    }

    // 3. 插入记录
    const stmt = db.prepare(`
      INSERT INTO project_materials (
        id, tenant_id, project_id, file_name, storage_key,
        mime_type, size_bytes, sha256, category, remark,
        status, replaces_material_id, uploaded_by, created_at
      ) VALUES (
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        'ready', ?, ?, ?
      )
    `);

    stmt.run(
      id,
      params.tenantId,
      params.projectId,
      params.fileName,
      storageKey,
      params.mimeType,
      params.sizeBytes,
      params.sha256,
      category,
      params.remark ?? null,
      params.replacesMaterialId ?? null,
      params.uploadedBy,
      createdAt
    );

    return {
      id,
      tenantId: params.tenantId,
      projectId: params.projectId,
      fileName: params.fileName,
      storageKey,
      mimeType: params.mimeType,
      sizeBytes: params.sizeBytes,
      sha256: params.sha256,
      category,
      remark: params.remark ?? null,
      status: 'ready' as ProjectMaterialStatus,
      replacesMaterialId: params.replacesMaterialId ?? null,
      uploadedBy: params.uploadedBy,
      createdAt,
      retiredAt: null,
      retiredBy: null,
    };
  });

  return insertWithQuotaCheck.immediate();
}

export const createMaterial = createMaterialAtomic;

export function getMaterialById(tenantId: string, projectId: string, materialId: string): ProjectMaterial | null {
  const db = getDb();
  const row = db.prepare(`
    SELECT * FROM project_materials
    WHERE tenant_id = ? AND project_id = ? AND id = ?
  `).get(tenantId, projectId, materialId) as MaterialRow | undefined;

  return row ? mapRowToMaterial(row) : null;
}

export interface ListMaterialsOptions {
  category?: ProjectMaterialCategory;
  status?: 'active' | 'retired' | 'all';
  search?: string;
  includeRetired?: boolean;
}

export function listMaterialsByProject(
  tenantId: string,
  projectId: string,
  optionsOrIncludeRetired: boolean | ListMaterialsOptions = true
): ProjectMaterial[] {
  const db = getDb();
  const options: ListMaterialsOptions =
    typeof optionsOrIncludeRetired === 'boolean'
      ? { includeRetired: optionsOrIncludeRetired }
      : optionsOrIncludeRetired;

  let query = `
    SELECT * FROM project_materials
    WHERE tenant_id = ? AND project_id = ?
  `;
  const params: unknown[] = [tenantId, projectId];

  if (options.status === 'active' || options.includeRetired === false) {
    query += " AND status = 'ready'";
  } else if (options.status === 'retired') {
    query += " AND status = 'retired'";
  }

  if (options.category) {
    query += " AND category = ?";
    params.push(options.category);
  }

  if (options.search && options.search.trim()) {
    query += " AND (file_name LIKE ? OR remark LIKE ?)";
    const term = `%${options.search.trim()}%`;
    params.push(term, term);
  }

  query += ' ORDER BY created_at DESC';

  const rows = db.prepare(query).all(...params) as MaterialRow[];
  return rows.map(mapRowToMaterial);
}

export function getProjectMaterialsUsage(tenantId: string, projectId: string): { usedBytes: number; fileCount: number } {
  const db = getDb();
  const row = db.prepare(`
    SELECT 
      COALESCE(SUM(size_bytes), 0) as total_bytes,
      COUNT(id) as total_count
    FROM project_materials
    WHERE tenant_id = ? AND project_id = ?
  `).get(tenantId, projectId) as { total_bytes: number; total_count: number } | undefined;

  return {
    usedBytes: row?.total_bytes ?? 0,
    fileCount: row?.total_count ?? 0,
  };
}

export function retireMaterial(
  tenantId: string,
  projectId: string,
  materialId: string,
  retiredBy: string
): ProjectMaterial | null {
  const db = getDb();
  const retiredAt = new Date().toISOString();

  const stmt = db.prepare(`
    UPDATE project_materials
    SET status = 'retired', retired_at = ?, retired_by = ?
    WHERE tenant_id = ? AND project_id = ? AND id = ? AND status = 'ready'
  `);

  const info = stmt.run(retiredAt, retiredBy, tenantId, projectId, materialId);
  if (info.changes === 0) return null;

  return getMaterialById(tenantId, projectId, materialId);
}

export function updateMaterialMetadata(params: {
  tenantId: string;
  projectId: string;
  materialId: string;
  category?: ProjectMaterialCategory;
  remark?: string | null;
}): ProjectMaterial | null {
  const db = getDb();
  const sets: string[] = [];
  const values: unknown[] = [];

  if (params.category !== undefined) {
    sets.push('category = ?');
    values.push(params.category);
  }
  if (params.remark !== undefined) {
    sets.push('remark = ?');
    values.push(params.remark);
  }

  if (sets.length === 0) {
    return getMaterialById(params.tenantId, params.projectId, params.materialId);
  }

  values.push(params.tenantId, params.projectId, params.materialId);

  db.prepare(`
    UPDATE project_materials
    SET ${sets.join(', ')}
    WHERE tenant_id = ? AND project_id = ? AND id = ?
  `).run(...values);

  return getMaterialById(params.tenantId, params.projectId, params.materialId);
}
