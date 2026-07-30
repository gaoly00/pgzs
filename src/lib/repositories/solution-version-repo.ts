import { v4 as uuidv4 } from 'uuid';
import { getDb } from '@/lib/db/index';
import type { SolutionFileDescriptor, SolutionVersion, VersionStatus } from '@/types/institution-workflow';
import {
    ImmutableVersionError,
    RepositoryConflictError,
    RepositoryNotFoundError,
    RepositoryValidationError,
} from './workflow-errors';

interface SolutionVersionRow {
    id: string;
    tenant_id: string;
    solution_key: string;
    name: string;
    description: string;
    version_number: number;
    status: VersionStatus;
    excel_metadata: string;
    word_metadata: string;
    contract_json: string;
    preflight_json: string;
    created_by: string;
    created_at: string;
    updated_at: string;
    published_by: string | null;
    published_at: string | null;
    retired_at: string | null;
}

function parseJson<T>(value: string, fallback: T): T {
    try {
        return JSON.parse(value) as T;
    } catch {
        return fallback;
    }
}

function rowToSolution(row: SolutionVersionRow): SolutionVersion {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        solutionKey: row.solution_key,
        name: row.name,
        description: row.description,
        versionNumber: row.version_number,
        status: row.status,
        excel: parseJson<SolutionFileDescriptor | null>(row.excel_metadata, null),
        word: parseJson<SolutionFileDescriptor | null>(row.word_metadata, null),
        contract: parseJson<unknown>(row.contract_json, {}),
        preflightRules: parseJson<unknown>(row.preflight_json, []),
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

function hasReadyFile(file: SolutionFileDescriptor | null): file is SolutionFileDescriptor {
    return Boolean(
        file?.fileName
        && file.storagePath
        && file.sha256
        && Number.isFinite(file.size)
        && file.size > 0,
    );
}

export interface CreateSolutionVersionInput {
    solutionKey?: string;
    name: string;
    description?: string;
    versionNumber?: number;
    excel?: SolutionFileDescriptor | null;
    word?: SolutionFileDescriptor | null;
    contract?: unknown;
    preflightRules?: unknown;
    createdBy: string;
}

export interface UpdateDraftSolutionInput {
    name?: string;
    description?: string;
    versionNumber?: number;
    excel?: SolutionFileDescriptor | null;
    word?: SolutionFileDescriptor | null;
    contract?: unknown;
    preflightRules?: unknown;
}

export interface PublishSolutionInput {
    excel: SolutionFileDescriptor;
    word: SolutionFileDescriptor;
    contract: unknown;
    preflightRules: unknown;
}

export interface ListSolutionVersionsFilters {
    status?: VersionStatus;
    solutionKey?: string;
}

export function createSolutionVersion(
    tenantId: string,
    input: CreateSolutionVersionInput,
): SolutionVersion {
    if (!input.name.trim()) throw new RepositoryValidationError('方案名称不能为空');
    assertTenantUser(tenantId, input.createdBy);

    const db = getDb();
    const solutionKey = input.solutionKey || uuidv4();
    const row = db.prepare(
        `SELECT COALESCE(MAX(version_number), 0) AS max_version
         FROM solution_versions WHERE tenant_id = ? AND solution_key = ?`,
    ).get(tenantId, solutionKey) as { max_version: number };
    const versionNumber = input.versionNumber ?? row.max_version + 1;
    if (!Number.isInteger(versionNumber) || versionNumber < 1) {
        throw new RepositoryValidationError('版本号必须为正整数');
    }

    const id = uuidv4();
    const now = new Date().toISOString();
    db.prepare(
        `INSERT INTO solution_versions (
            id, tenant_id, solution_key, name, description, version_number, status,
            excel_metadata, word_metadata, contract_json, preflight_json,
            created_by, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'draft', ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
        id,
        tenantId,
        solutionKey,
        input.name.trim(),
        input.description?.trim() || '',
        versionNumber,
        JSON.stringify(input.excel ?? null),
        JSON.stringify(input.word ?? null),
        JSON.stringify(input.contract ?? {}),
        JSON.stringify(input.preflightRules ?? []),
        input.createdBy,
        now,
        now,
    );

    return getSolutionVersion(tenantId, id)!;
}

export function listSolutionVersions(
    tenantId: string,
    filters: ListSolutionVersionsFilters = {},
): SolutionVersion[] {
    const clauses = ['tenant_id = ?'];
    const params: unknown[] = [tenantId];
    if (filters.status) {
        clauses.push('status = ?');
        params.push(filters.status);
    }
    if (filters.solutionKey) {
        clauses.push('solution_key = ?');
        params.push(filters.solutionKey);
    }
    const rows = getDb().prepare(
        `SELECT * FROM solution_versions
         WHERE ${clauses.join(' AND ')}
         ORDER BY updated_at DESC, version_number DESC`,
    ).all(...params) as SolutionVersionRow[];
    return rows.map(rowToSolution);
}

export function getSolutionVersion(tenantId: string, id: string): SolutionVersion | null {
    const row = getDb().prepare(
        'SELECT * FROM solution_versions WHERE tenant_id = ? AND id = ?',
    ).get(tenantId, id) as SolutionVersionRow | undefined;
    return row ? rowToSolution(row) : null;
}

export function updateDraftSolutionVersion(
    tenantId: string,
    id: string,
    patch: UpdateDraftSolutionInput,
): SolutionVersion {
    const existing = getSolutionVersion(tenantId, id);
    if (!existing) throw new RepositoryNotFoundError('方案版本不存在');
    if (existing.status !== 'draft') throw new ImmutableVersionError();

    const next = { ...existing, ...patch };
    if (!next.name.trim()) throw new RepositoryValidationError('方案名称不能为空');
    if (!Number.isInteger(next.versionNumber) || next.versionNumber < 1) {
        throw new RepositoryValidationError('版本号必须为正整数');
    }
    const now = new Date().toISOString();
    const result = getDb().prepare(
        `UPDATE solution_versions SET
            name = ?, description = ?, version_number = ?, excel_metadata = ?,
            word_metadata = ?, contract_json = ?, preflight_json = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ? AND status = 'draft'`,
    ).run(
        next.name.trim(),
        next.description.trim(),
        next.versionNumber,
        JSON.stringify(next.excel),
        JSON.stringify(next.word),
        JSON.stringify(next.contract),
        JSON.stringify(next.preflightRules),
        now,
        tenantId,
        id,
    );
    if (result.changes !== 1) {
        throw new ImmutableVersionError('方案版本状态已经发生变化');
    }
    return getSolutionVersion(tenantId, id)!;
}

export function publishSolutionVersion(
    tenantId: string,
    id: string,
    actorId: string,
    finalized?: PublishSolutionInput,
): SolutionVersion {
    assertTenantUser(tenantId, actorId);
    const db = getDb();
    const publish = db.transaction(() => {
        const existing = getSolutionVersion(tenantId, id);
        if (!existing) throw new RepositoryNotFoundError('方案版本不存在');
        if (existing.status !== 'draft') throw new ImmutableVersionError('只有草稿方案可以发布');

        const excel = finalized?.excel ?? existing.excel;
        const word = finalized?.word ?? existing.word;
        if (!hasReadyFile(excel) || !hasReadyFile(word)) {
            throw new RepositoryValidationError('发布前必须上传有效的 Excel 和 Word 母版');
        }
        const contract = finalized?.contract ?? existing.contract;
        const preflightRules = finalized?.preflightRules ?? existing.preflightRules;
        const now = new Date().toISOString();
        const result = db.prepare(
            `UPDATE solution_versions SET
                status = 'published', excel_metadata = ?, word_metadata = ?,
                contract_json = ?, preflight_json = ?, published_by = ?,
                published_at = ?, updated_at = ?
             WHERE tenant_id = ? AND id = ? AND status = 'draft'`,
        ).run(
            JSON.stringify(excel),
            JSON.stringify(word),
            JSON.stringify(contract),
            JSON.stringify(preflightRules),
            actorId,
            now,
            now,
            tenantId,
            id,
        );
        if (result.changes !== 1) throw new ImmutableVersionError('方案发布状态已发生变化');
    });
    publish();
    return getSolutionVersion(tenantId, id)!;
}

export function deleteDraftSolutionVersion(tenantId: string, id: string): void {
    const db = getDb();
    const remove = db.transaction(() => {
        const existing = getSolutionVersion(tenantId, id);
        if (!existing) throw new RepositoryNotFoundError('方案版本不存在');
        if (existing.status !== 'draft') {
            throw new ImmutableVersionError('只有未发布的方案草稿可以删除');
        }

        const projectReference = db.prepare(
            `SELECT 1 FROM project_solution_bindings
             WHERE tenant_id = ? AND solution_version_id = ? LIMIT 1`,
        ).get(tenantId, id);
        const submissionReference = db.prepare(
            `SELECT 1 FROM submission_packages
             WHERE tenant_id = ? AND solution_version_id = ? LIMIT 1`,
        ).get(tenantId, id);
        if (projectReference || submissionReference) {
            throw new RepositoryConflictError('方案版本已被项目或提交包引用，不能删除');
        }

        const result = db.prepare(
            `DELETE FROM solution_versions
             WHERE tenant_id = ? AND id = ? AND status = 'draft'`,
        ).run(tenantId, id);
        if (result.changes !== 1) {
            throw new RepositoryConflictError('方案草稿状态已经发生变化，请刷新后重试');
        }
    });
    remove();
}

export function retireSolutionVersion(tenantId: string, id: string): SolutionVersion {
    const existing = getSolutionVersion(tenantId, id);
    if (!existing) throw new RepositoryNotFoundError('方案版本不存在');
    if (existing.status !== 'published') {
        throw new RepositoryValidationError('只有已发布方案可以停用');
    }
    const now = new Date().toISOString();
    const result = getDb().prepare(
        `UPDATE solution_versions SET status = 'retired', retired_at = ?, updated_at = ?
         WHERE tenant_id = ? AND id = ? AND status = 'published'`,
    ).run(now, now, tenantId, id);
    if (result.changes !== 1) {
        throw new RepositoryConflictError('方案版本状态已经发生变化');
    }
    return getSolutionVersion(tenantId, id)!;
}
