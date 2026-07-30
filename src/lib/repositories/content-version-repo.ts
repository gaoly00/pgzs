import { v4 as uuidv4 } from 'uuid';
import { getDb } from '@/lib/db/index';
import type { ContentCategory, ContentVersion, VersionStatus } from '@/types/institution-workflow';
import {
    ImmutableVersionError,
    RepositoryConflictError,
    RepositoryNotFoundError,
    RepositoryValidationError,
} from './workflow-errors';

interface ContentVersionRow {
    id: string;
    tenant_id: string;
    content_key: string;
    title: string;
    category: ContentCategory;
    region: string | null;
    property_type: string | null;
    effective_from: string | null;
    effective_to: string | null;
    body: string;
    version_number: number;
    status: VersionStatus;
    created_by: string;
    created_at: string;
    updated_at: string;
    published_by: string | null;
    published_at: string | null;
    retired_at: string | null;
}

function rowToContent(row: ContentVersionRow): ContentVersion {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        contentKey: row.content_key,
        title: row.title,
        category: row.category,
        region: row.region,
        propertyType: row.property_type,
        effectiveFrom: row.effective_from,
        effectiveTo: row.effective_to,
        body: row.body,
        versionNumber: row.version_number,
        status: row.status,
        createdBy: row.created_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
        publishedBy: row.published_by,
        publishedAt: row.published_at,
        retiredAt: row.retired_at,
    };
}

function assertTenantUser(tenantId: string, userId: string): void {
    const user = getDb().prepare(
        'SELECT 1 FROM users WHERE id = ? AND tenant_id = ?',
    ).get(userId, tenantId);
    if (!user) throw new RepositoryValidationError('用户不属于当前机构');
}

const CONTENT_CATEGORIES: ContentCategory[] = ['fixed', 'regional', 'market', 'method', 'policy'];
const CONTENT_KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;

export interface CreateContentVersionInput {
    contentKey?: string;
    title: string;
    category: ContentCategory;
    region?: string | null;
    propertyType?: string | null;
    effectiveFrom?: string | null;
    effectiveTo?: string | null;
    body: string;
    versionNumber?: number;
    createdBy: string;
}

export type UpdateDraftContentInput = Partial<Omit<
    CreateContentVersionInput,
    'contentKey' | 'createdBy'
>>;

export interface ListContentVersionsFilters {
    status?: VersionStatus;
    category?: ContentCategory;
    region?: string;
    propertyType?: string;
    effectiveOn?: string;
    contentKey?: string;
}

function validateContentKey(contentKey: string): void {
    if (!contentKey.trim()) throw new RepositoryValidationError('内容键不能为空');
    if (!CONTENT_KEY_PATTERN.test(contentKey)) {
        throw new RepositoryValidationError('内容键只能使用大写英文字母、数字和下划线，并且必须以字母开头');
    }
}

function validateContent(input: Pick<ContentVersion, 'title' | 'category' | 'body' | 'versionNumber' | 'effectiveFrom' | 'effectiveTo'>): void {
    if (!input.title.trim()) throw new RepositoryValidationError('内容标题不能为空');
    if (!CONTENT_CATEGORIES.includes(input.category)) throw new RepositoryValidationError('内容分类无效');
    if (!input.body.trim()) throw new RepositoryValidationError('内容正文不能为空');
    if (!Number.isInteger(input.versionNumber) || input.versionNumber < 1) {
        throw new RepositoryValidationError('版本号必须为正整数');
    }
    if (input.effectiveFrom && input.effectiveTo && input.effectiveFrom > input.effectiveTo) {
        throw new RepositoryValidationError('生效开始日期不能晚于结束日期');
    }
}

export function createContentVersion(tenantId: string, input: CreateContentVersionInput): ContentVersion {
    assertTenantUser(tenantId, input.createdBy);
    const db = getDb();
    const contentKey = input.contentKey?.trim() ?? '';
    validateContentKey(contentKey);
    const row = db.prepare(
        `SELECT COALESCE(MAX(version_number), 0) AS max_version
         FROM content_versions WHERE tenant_id = ? AND content_key = ?`,
    ).get(tenantId, contentKey) as { max_version: number };
    const versionNumber = input.versionNumber ?? row.max_version + 1;
    const candidate = {
        title: input.title,
        category: input.category,
        body: input.body,
        versionNumber,
        effectiveFrom: input.effectiveFrom ?? null,
        effectiveTo: input.effectiveTo ?? null,
    };
    validateContent(candidate);

    const id = uuidv4();
    const now = new Date().toISOString();
    db.prepare(
        `INSERT INTO content_versions (
            id, tenant_id, content_key, title, category, region, property_type,
            effective_from, effective_to, body, version_number, status,
            created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?)`,
    ).run(
        id,
        tenantId,
        contentKey,
        input.title.trim(),
        input.category,
        input.region?.trim() || null,
        input.propertyType?.trim() || null,
        input.effectiveFrom || null,
        input.effectiveTo || null,
        input.body,
        versionNumber,
        input.createdBy,
        now,
        now,
    );
    return getContentVersion(tenantId, id)!;
}

export function listContentVersions(
    tenantId: string,
    filters: ListContentVersionsFilters = {},
): ContentVersion[] {
    const clauses = ['tenant_id = ?'];
    const params: unknown[] = [tenantId];
    if (filters.status) {
        clauses.push('status = ?');
        params.push(filters.status);
    }
    if (filters.category) {
        clauses.push('category = ?');
        params.push(filters.category);
    }
    if (filters.region) {
        clauses.push('region = ?');
        params.push(filters.region);
    }
    if (filters.propertyType) {
        clauses.push('property_type = ?');
        params.push(filters.propertyType);
    }
    if (filters.contentKey) {
        clauses.push('content_key = ?');
        params.push(filters.contentKey);
    }
    if (filters.effectiveOn) {
        clauses.push('(effective_from IS NULL OR effective_from <= ?)');
        clauses.push('(effective_to IS NULL OR effective_to >= ?)');
        params.push(filters.effectiveOn, filters.effectiveOn);
    }
    const rows = getDb().prepare(
        `SELECT * FROM content_versions
         WHERE ${clauses.join(' AND ')}
         ORDER BY updated_at DESC, version_number DESC`,
    ).all(...params) as ContentVersionRow[];
    return rows.map(rowToContent);
}

export function getContentVersion(tenantId: string, id: string): ContentVersion | null {
    const row = getDb().prepare(
        'SELECT * FROM content_versions WHERE tenant_id = ? AND id = ?',
    ).get(tenantId, id) as ContentVersionRow | undefined;
    return row ? rowToContent(row) : null;
}

export function getContentVersionsByIds(tenantId: string, ids: string[]): ContentVersion[] {
    const uniqueIds = [...new Set(ids)];
    if (uniqueIds.length === 0) return [];
    const placeholders = uniqueIds.map(() => '?').join(', ');
    const rows = getDb().prepare(
        `SELECT * FROM content_versions WHERE tenant_id = ? AND id IN (${placeholders})`,
    ).all(tenantId, ...uniqueIds) as ContentVersionRow[];
    const byId = new Map(rows.map((row) => [row.id, rowToContent(row)]));
    return uniqueIds.flatMap((id) => {
        const content = byId.get(id);
        return content ? [content] : [];
    });
}

export function updateDraftContentVersion(
    tenantId: string,
    id: string,
    patch: UpdateDraftContentInput,
): ContentVersion {
    const existing = getContentVersion(tenantId, id);
    if (!existing) throw new RepositoryNotFoundError('内容版本不存在');
    if (existing.status !== 'draft') throw new ImmutableVersionError();
    const next = { ...existing, ...patch };
    validateContent(next);

    const now = new Date().toISOString();
    const result = getDb().prepare(
        `UPDATE content_versions SET
            title = ?, category = ?, region = ?, property_type = ?, effective_from = ?,
            effective_to = ?, body = ?, version_number = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ? AND status = 'draft'`,
    ).run(
        next.title.trim(),
        next.category,
        next.region?.trim() || null,
        next.propertyType?.trim() || null,
        next.effectiveFrom || null,
        next.effectiveTo || null,
        next.body,
        next.versionNumber,
        now,
        tenantId,
        id,
    );
    if (result.changes !== 1) {
        throw new ImmutableVersionError('内容版本状态已经发生变化');
    }
    return getContentVersion(tenantId, id)!;
}

export function publishContentVersion(tenantId: string, id: string, actorId: string): ContentVersion {
    assertTenantUser(tenantId, actorId);
    const existing = getContentVersion(tenantId, id);
    if (!existing) throw new RepositoryNotFoundError('内容版本不存在');
    if (existing.status !== 'draft') throw new ImmutableVersionError('只有草稿内容可以发布');
    validateContentKey(existing.contentKey);
    const now = new Date().toISOString();
    const result = getDb().prepare(
        `UPDATE content_versions SET status = 'published', published_by = ?, published_at = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ? AND status = 'draft'`,
    ).run(actorId, now, now, tenantId, id);
    if (result.changes !== 1) throw new ImmutableVersionError('内容发布状态已发生变化');
    return getContentVersion(tenantId, id)!;
}

export function retireContentVersion(tenantId: string, id: string): ContentVersion {
    const existing = getContentVersion(tenantId, id);
    if (!existing) throw new RepositoryNotFoundError('内容版本不存在');
    if (existing.status !== 'published') {
        throw new RepositoryValidationError('只有已发布内容可以停用');
    }
    const now = new Date().toISOString();
    const result = getDb().prepare(
        `UPDATE content_versions SET status = 'retired', retired_at = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ? AND status = 'published'`,
    ).run(now, now, tenantId, id);
    if (result.changes !== 1) {
        throw new RepositoryConflictError('内容版本状态已经发生变化');
    }
    return getContentVersion(tenantId, id)!;
}
