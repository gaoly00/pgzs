/**
 * 项目阶段切换 API
 *
 * PATCH /api/projects/[id]/phase
 * Body: { phase: ProjectPhase }
 *
 * 支持：draft → data-entry → pending-review → completed → archived
 */

import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { getProject, updateProject } from '@/lib/repositories/project-repo';
import { writeAuditLog } from '@/lib/audit-logger';

// 项目阶段的有效转换关系
const VALID_TRANSITIONS: Record<string, string[]> = {
    'draft': ['data-entry'],
    'data-entry': ['pending-review', 'draft'],
    'pending-review': ['completed', 'data-entry'],
    'completed': ['archived', 'data-entry'],
    'archived': ['data-entry'],
};

// 阶段名称映射（用于审计日志）
const PHASE_LABELS: Record<string, string> = {
    'draft': '草稿',
    'data-entry': '数据录入',
    'pending-review': '待审核',
    'completed': '已完成',
    'archived': '已归档',
};

export const PATCH = withAuth(async (
    request: NextRequest,
    session,
    context: { params: Promise<{ id: string }> },
) => {
    const { id } = await context.params;
    const body = await request.json();
    const newPhase = body.phase as string;

    // 验证阶段值
    if (!PHASE_LABELS[newPhase]) {
        return NextResponse.json(
            { error: `无效的项目阶段: ${newPhase}` },
            { status: 400 },
        );
    }

    // 获取项目
    const project = getProject(session.tenantId, id, session.userId);
    if (!project) {
        return NextResponse.json({ error: '项目不存在' }, { status: 404 });
    }

    const currentPhase = project.status?.phase || 'draft';

    // 验证状态转换合法性
    const validNext = VALID_TRANSITIONS[currentPhase] || [];
    if (!validNext.includes(newPhase)) {
        return NextResponse.json(
            { error: `不允许从「${PHASE_LABELS[currentPhase]}」转换到「${PHASE_LABELS[newPhase]}」` },
            { status: 400 },
        );
    }

    // 执行更新
    const updated = updateProject(session.tenantId, id, session.userId, {
        status: {
            ...project.status,
            phase: newPhase,
        },
    });

    // 记录审计日志
    try {
        writeAuditLog({
            action: 'project.phase_change',
            userId: session.userId,
            username: session.username,
            tenantId: session.tenantId,
            targetId: id,
            targetType: 'project',
            details: `项目「${project.name}」阶段从「${PHASE_LABELS[currentPhase]}」变更为「${PHASE_LABELS[newPhase]}」`,
        });
    } catch (err) {
        console.warn('[Phase API] 审计日志记录失败:', err);
    }

    return NextResponse.json({ project: updated });
});
