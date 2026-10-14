/**
 * 单项目 API
 * GET    /api/projects/[id] — 获取项目详情
 * PATCH  /api/projects/[id] — 更新项目（部分更新）
 * DELETE /api/projects/[id] — 删除项目
 */

import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import {
    deleteProject,
    getProject,
    getProjectForReadAccess,
    updateProject,
} from '@/lib/repositories/project-repo';
import { getProjectSolutionBinding, listProjectSubmissionPackages } from '@/lib/repositories/project-workflow-repo';
import { hasBusinessRole } from '@/lib/organization-store';
import { writeAuditLog, AuditAction } from '@/lib/audit-logger';
import { removeProjectDocumentFiles } from '@/lib/project-document-files';
import { logger } from '@/lib/logger';
import { isProjectEditableState } from '@/lib/project-workflow-domain';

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
    if (!hasBusinessRole(session.tenantId, session.userId, 'valuer')) {
        return NextResponse.json({ error: '当前账号没有编辑项目的作业权限' }, { status: 403 });
    }

    const project = getProject(session.tenantId, projectId, session.userId);
    if (!project) {
        return NextResponse.json({ error: '项目不存在或无权修改（仅项目负责人可修改）' }, { status: 403 });
    }

    // 检查项目工作流状态：只有可编辑状态才能修改基础信息
    const binding = getProjectSolutionBinding(session.tenantId, projectId);
    if (binding) {
        if (!isProjectEditableState(binding.workflowState)) {
            return NextResponse.json({ error: '当前项目处于审核冻结状态，无法修改基础信息' }, { status: 409 });
        }
    }

    const rawBody: unknown = await request.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object' || Array.isArray(rawBody)) {
        return NextResponse.json({ error: '项目更新参数无效' }, { status: 400 });
    }
    const body = rawBody as Record<string, unknown>;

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
    if (!hasBusinessRole(session.tenantId, session.userId, 'valuer')) {
        return NextResponse.json({ error: '当前账号没有删除项目的作业权限' }, { status: 403 });
    }
    const binding = getProjectSolutionBinding(session.tenantId, projectId);
    const hasSubmissionPackage = listProjectSubmissionPackages(session.tenantId, projectId).length > 0;
    if ((binding && binding.workflowState !== 'working') || hasSubmissionPackage) {
        return NextResponse.json({ error: '项目已进入审核或正式流程，不能删除' }, { status: 409 });
    }

    const success = deleteProject(session.tenantId, projectId, session.userId);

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
});
