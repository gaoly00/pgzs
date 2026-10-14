/**
 * 项目 Repository — SQLite
 *
 * 🚨 数据隔离红线：所有可变操作必须同时匹配 userId + tenantId。
 *    只读查询必须经 canReadProject 校验，不能仅凭 tenantId 或 projectId 返回项目。
 */

import { getDb } from '@/lib/db/index';
import {
    getManagedOrganizationUnitIds,
    getOrEnsureUserOrganizationUnitId,
    getUserOrganizationUnitScope,
    hasBusinessRole,
} from '@/lib/organization-store';
import type { SharedProject } from '@/types/shared';
import { RepositoryConflictError } from '@/lib/repositories/workflow-errors';

// 向后兼容：ServerProject 即 SharedProject
export type ServerProject = SharedProject;

export interface ProjectReadScope {
    institutionWide: boolean;
    organizationUnitIds: string[];
}

export function getProjectReadScope(
    tenantId: string,
    userId: string,
    role: string,
): ProjectReadScope {
    const institutionWide = role === 'admin'
        || hasBusinessRole(tenantId, userId, 'institution_viewer')
        || hasBusinessRole(tenantId, userId, 'final_reviewer');
    const organizationUnitIds = new Set(getManagedOrganizationUnitIds(tenantId, userId));
    if (hasBusinessRole(tenantId, userId, 'reviewer')) {
        for (const unitId of getUserOrganizationUnitScope(tenantId, userId)) organizationUnitIds.add(unitId);
    }
    return { institutionWide, organizationUnitIds: [...organizationUnitIds] };
}

// Compatibility lookup alias
export function getProjectById(
    tenantId: string,
    projectId: string,
    userId?: string,
    role?: string,
): ServerProject | null {
    if (userId && role !== undefined) {
        return getProjectForReadAccess(tenantId, projectId, userId, role);
    }
    const row = getDb().prepare(
        'SELECT * FROM projects WHERE tenant_id = ? AND id = ?',
    ).get(tenantId, projectId) as any;
    if (!row) return null;
    return rowToProject(row);
}


function rowToProject(r: any): SharedProject {
    return {
        id: r.id,
        tenantId: r.tenant_id,
        userId: r.user_id,
        organizationUnitId: r.organization_unit_id || undefined,
        name: r.name,
        projectNumber: r.project_number || undefined,
        projectType: r.project_type,
        valuationDate: r.valuation_date,
        propertyType: r.property_type,
        gfa: r.gfa,
        address: r.address,
        valuationMethods: JSON.parse(r.valuation_methods || '[]'),
        salesAnchors: JSON.parse(r.sales_anchors || '{}'),
        salesResult: JSON.parse(r.sales_result || '{}'),
        valuationConclusion: JSON.parse(r.valuation_conclusion || '{}'),
        extractedMetrics: JSON.parse(r.extracted_metrics || '{}'),
        customFields: JSON.parse(r.custom_fields || '[]'),
        templateId: r.template_id || undefined,
        reportContent: r.report_content || undefined,
        status: JSON.parse(r.status || '{}'),
        basicInfo: JSON.parse(r.basic_info || '{}'),
        createdBy: r.created_by,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
    };
}

/** 列出当前用户在指定租户下的所有项目（支持分页） */
export function listProjects(
    tenantId: string,
    userId: string,
    page = 1,
    pageSize = 20,
    role = '',
): { projects: ServerProject[]; total: number } {
    const db = getDb();
    const scope = getProjectReadScope(tenantId, userId, role);
    const visibility = scope.institutionWide
        ? { where: 'WHERE tenant_id = ?', params: [tenantId] as unknown[] }
        : {
            where: `WHERE tenant_id = ? AND (
                user_id = ?
                OR EXISTS (
                    SELECT 1 FROM submission_packages sp
                    WHERE sp.tenant_id = projects.tenant_id
                      AND sp.project_id = projects.id
                      AND sp.assignee_id = ?
                )
                ${scope.organizationUnitIds.length > 0 ? `OR organization_unit_id IN (${scope.organizationUnitIds.map(() => '?').join(', ')})` : ''}
            )`,
            params: [tenantId, userId, userId, ...scope.organizationUnitIds] as unknown[],
        };

    // 总数
    const countRow = db.prepare(`SELECT COUNT(*) as total FROM projects ${visibility.where}`).get(...visibility.params) as any;
    const total = countRow.total;

    // 分页查询
    const offset = (page - 1) * pageSize;
    const rows = db.prepare(
        `SELECT * FROM projects ${visibility.where} ORDER BY updated_at DESC LIMIT ? OFFSET ?`
    ).all(...visibility.params, pageSize, offset) as any[];

    return { projects: rows.map(rowToProject), total };
}

/** 获取单个项目（双重校验：tenantId + userId） */
export function getProject(tenantId: string, projectId: string, userId: string): ServerProject | null {
    const db = getDb();
    const row = db.prepare(
        'SELECT * FROM projects WHERE tenant_id = ? AND id = ? AND user_id = ?'
    ).get(tenantId, projectId, userId) as any;
    if (!row) return null;
    return rowToProject(row);
}

/**
 * Read-only project lookup used by project layout and review screens.
 * Read access follows project ownership, managed department scope, assigned review tasks,
 * or institution-wide viewing permission.
 * Never use this helper for update, delete, or mutable document operations.
 */
export function getProjectForReadAccess(
    tenantId: string,
    projectId: string,
    userId: string,
    role: string,
): ServerProject | null {
    const row = getDb().prepare(
        'SELECT * FROM projects WHERE tenant_id = ? AND id = ?',
    ).get(tenantId, projectId) as any;
    if (!row) return null;
    const project = rowToProject(row);
    return canReadProject(tenantId, project, userId, role) ? project : null;
}

export function canReadProject(
    tenantId: string,
    project: Pick<ServerProject, 'id' | 'userId' | 'organizationUnitId'>,
    userId: string,
    role: string,
): boolean {
    if (project.userId === userId) return true;
    const scope = getProjectReadScope(tenantId, userId, role);
    if (scope.institutionWide) return true;
    if (project.organizationUnitId && scope.organizationUnitIds.includes(project.organizationUnitId)) {
        return true;
    }
    return Boolean(getDb().prepare(
        `SELECT 1 FROM submission_packages
         WHERE tenant_id = ? AND project_id = ? AND assignee_id = ? LIMIT 1`,
    ).get(tenantId, project.id, userId));
}

/** 创建项目（强制写入 userId） */
export function createProject(tenantId: string, userId: string, project: ServerProject): void {
    const db = getDb();
    const organizationUnitId = project.organizationUnitId
        ?? getOrEnsureUserOrganizationUnitId(tenantId, userId);
    db.prepare(
        `INSERT INTO projects (id, tenant_id, user_id, name, project_number, project_type, valuation_date,
         property_type, gfa, address, valuation_methods, sales_anchors, sales_result, valuation_conclusion,
         extracted_metrics, custom_fields, template_id, report_content, status, basic_info,
         created_by, created_at, updated_at, organization_unit_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
        project.id, tenantId, userId, project.name, project.projectNumber || null,
        project.projectType, project.valuationDate, project.propertyType,
        project.gfa, project.address,
        JSON.stringify(project.valuationMethods),
        JSON.stringify(project.salesAnchors),
        JSON.stringify(project.salesResult),
        JSON.stringify(project.valuationConclusion ?? {}),
        JSON.stringify(project.extractedMetrics),
        JSON.stringify(project.customFields),
        project.templateId || null, project.reportContent || null,
        JSON.stringify(project.status),
        JSON.stringify(project.basicInfo || {}),
        project.createdBy, project.createdAt, project.updatedAt, organizationUnitId,
    );
}

/** 更新项目（三重校验：id + tenantId + userId） */
export function updateProject(
    tenantId: string,
    projectId: string,
    userId: string,
    patch: Partial<ServerProject>
): ServerProject | null {
    const existing = getProject(tenantId, projectId, userId);
    if (!existing) return null;

    const merged = {
        ...existing,
        ...patch,
        id: existing.id,
        tenantId: existing.tenantId,
        userId: existing.userId,
        updatedAt: new Date().toISOString(),
    };

    const db = getDb();
    db.prepare(
        `UPDATE projects SET name=?, project_number=?, project_type=?, valuation_date=?,
         property_type=?, gfa=?, address=?, valuation_methods=?, sales_anchors=?,
         sales_result=?, valuation_conclusion=?, extracted_metrics=?, custom_fields=?, template_id=?,
         report_content=?, status=?, basic_info=?, updated_at=?
         WHERE id=? AND tenant_id=? AND user_id=?`
    ).run(
        merged.name, merged.projectNumber || null, merged.projectType,
        merged.valuationDate, merged.propertyType, merged.gfa, merged.address,
        JSON.stringify(merged.valuationMethods),
        JSON.stringify(merged.salesAnchors),
        JSON.stringify(merged.salesResult),
        JSON.stringify(merged.valuationConclusion ?? {}),
        JSON.stringify(merged.extractedMetrics),
        JSON.stringify(merged.customFields),
        merged.templateId || null, merged.reportContent || null,
        JSON.stringify(merged.status),
        JSON.stringify(merged.basicInfo || {}),
        merged.updatedAt,
        projectId, tenantId, userId,
    );

    return merged;
}

/** 删除项目（双重校验：projectId + tenantId + userId） */
export function deleteProject(tenantId: string, projectId: string, userId: string): boolean {
    const db = getDb();
    const deleteWithRelatedData = db.transaction(() => {
        const binding = db.prepare(
            `SELECT workflow_state FROM project_solution_bindings
             WHERE tenant_id = ? AND project_id = ?`,
        ).get(tenantId, projectId) as { workflow_state: string } | undefined;
        const submission = db.prepare(
            `SELECT 1 FROM submission_packages
             WHERE tenant_id = ? AND project_id = ? LIMIT 1`,
        ).get(tenantId, projectId);
        if (binding?.workflow_state !== undefined && binding.workflow_state !== 'working') {
            throw new RepositoryConflictError('审核中的项目不能删除');
        }
        if (submission) {
            throw new RepositoryConflictError('已有提交包的项目不能删除');
        }

        const result = db.prepare(
            'DELETE FROM projects WHERE id = ? AND tenant_id = ? AND user_id = ?'
        ).run(projectId, tenantId, userId);

        if (result.changes === 0) {
            return false;
        }

        db.prepare('DELETE FROM sheets WHERE tenant_id = ? AND project_id = ?').run(tenantId, projectId);
        db.prepare('DELETE FROM snapshots WHERE project_id = ?').run(projectId);

        return true;
    });

    return deleteWithRelatedData();
}

/** Delete a tenant project after the caller has already enforced an elevated role. */
export function deleteTenantProject(tenantId: string, projectId: string): boolean {
    const db = getDb();
    const deleteWithRelatedData = db.transaction(() => {
        const result = db.prepare(
            'DELETE FROM projects WHERE id = ? AND tenant_id = ?'
        ).run(projectId, tenantId);
        if (result.changes === 0) return false;

        db.prepare('DELETE FROM sheets WHERE tenant_id = ? AND project_id = ?').run(tenantId, projectId);
        db.prepare('DELETE FROM snapshots WHERE project_id = ?').run(projectId);
        return true;
    });
    return deleteWithRelatedData();
}
