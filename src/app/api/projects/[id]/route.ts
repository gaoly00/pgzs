/**
 * 单项目 API
 * GET    /api/projects/[id] — 获取项目详情
 * PATCH  /api/projects/[id] — 更新项目（部分更新）
 * DELETE /api/projects/[id] — 删除项目
 */

import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import {
    getProjectForReadAccess,
    updateProject,
    deleteTenantProject,
} from '@/lib/repositories/project-repo';
import { writeAuditLog, AuditAction } from '@/lib/audit-logger';
import { removeProjectDocumentFiles } from '@/lib/project-document-files';
import { logger } from '@/lib/logger';

/** GET — 获取项目详情 */
export const GET = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> }
) => {
    const { id: projectId } = await params;
    const project = getProjectForReadAccess(
        session.tenantId,
        projectId,
        session.userId,
        session.role,
    );

    if (!project) {
        return NextResponse.json({ error: '项目不存在' }, { status: 404 });
    }

    return NextResponse.json({ project });
});

/** PATCH — 部分更新项目 */
export const PATCH = withAuth(async (
    request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> }
) => {
    const { id: projectId } = await params;
    const body = await request.json();

    // 安全字段白名单（不允许修改 id/tenantId/createdAt/createdBy）
    const allowedFields = [
        'name', 'projectNumber', 'projectType', 'valuationDate',
        'propertyType', 'gfa', 'address', 'basicInfo',
    ];

    const patch: Record<string, any> = {};
    for (const key of allowedFields) {
        if (key in body) {
            patch[key] = body[key];
        }
    }

    const updated = updateProject(session.tenantId, projectId, session.userId, patch);
    if (!updated) {
        return NextResponse.json({ error: '项目不存在' }, { status: 404 });
    }

    writeAuditLog({
        action: AuditAction.PROJECT_UPDATE,
        userId: session.userId,
        username: session.username,
        tenantId: session.tenantId,
        targetId: projectId,
        targetType: 'project',
        details: `更新项目: ${updated.name}`,
    });

    return NextResponse.json({ ok: true, project: updated });
});

/** DELETE — 删除项目 */
export const DELETE = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> }
) => {
    const { id: projectId } = await params;
    const success = deleteTenantProject(session.tenantId, projectId);

    if (!success) {
        return NextResponse.json({ error: '项目不存在' }, { status: 404 });
    }

    // 审计日志
    try {
        removeProjectDocumentFiles(session.tenantId, projectId);
    } catch (error) {
        logger.error('Project database record deleted but document cleanup failed', error instanceof Error ? error : undefined, {
            tenantId: session.tenantId,
            projectId,
        });
        return NextResponse.json({
            error: '项目记录已删除，但文档文件清理失败',
            deleted: true,
        }, { status: 500 });
    }

    writeAuditLog({
        action: AuditAction.PROJECT_DELETE,
        userId: session.userId,
        username: session.username,
        tenantId: session.tenantId,
        targetId: projectId,
        targetType: 'project',
        details: `删除项目: ${projectId}`,
    });

    return NextResponse.json({ ok: true, message: '项目已删除' });
}, ['admin', 'manager']);
