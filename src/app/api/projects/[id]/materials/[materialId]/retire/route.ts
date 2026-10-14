import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import { getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import { isProjectEditableState } from '@/lib/project-workflow-domain';
import {
  getMaterialById,
  retireMaterial,
} from '@/lib/repositories/material-repo';
import { getProjectQuotaInfo } from '@/lib/material-service';
import { writeAuditLog, AuditAction } from '@/lib/audit-logger';
import { rejectCrossSiteMutation } from '@/lib/auth/request-origin';

export const runtime = 'nodejs';

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; materialId: string }> }
) {
  try {
    const session = await verifySession();
    if (!session) {
      return NextResponse.json({ error: '未授权' }, { status: 401 });
    }
    const originError = rejectCrossSiteMutation(request);
    if (originError) return originError;

    const { id: projectId, materialId } = await params;
    const project = getProjectForReadAccess(session.tenantId, projectId, session.userId, session.role);
    if (!project) {
      return NextResponse.json({ error: '项目不存在或无权访问' }, { status: 404 });
    }

    // 检查项目工作流与负责人权限
    const binding = getProjectSolutionBinding(session.tenantId, projectId);
    const workflowState = binding?.workflowState ?? 'working';
    if (project.userId !== session.userId) {
      return NextResponse.json({ error: '仅项目负责人可以退役资料' }, { status: 403 });
    }
    if (!isProjectEditableState(workflowState)) {
      return NextResponse.json({ error: '项目处于只读锁定状态，无法退役资料' }, { status: 403 });
    }

    const material = getMaterialById(session.tenantId, projectId, materialId);
    if (!material) {
      return NextResponse.json({ error: '资料不存在' }, { status: 404 });
    }

    if (material.status === 'retired') {
      return NextResponse.json({ error: '该资料已经是退役状态' }, { status: 400 });
    }

    const body = await request.json().catch(() => ({}));
    const reason = body.reason as string | undefined;

    const retired = retireMaterial(session.tenantId, projectId, materialId, session.userId);
    if (!retired) {
      return NextResponse.json({ error: '退役资料失败' }, { status: 500 });
    }

    writeAuditLog({
      action: AuditAction.MATERIAL_RETIRE,
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: material.id,
      targetType: 'project_material',
      details: JSON.stringify({
        projectId,
        fileName: material.fileName,
        reason: reason || '用户手动退役',
      }),
    });

    const quota = await getProjectQuotaInfo(session.tenantId, projectId);

    return NextResponse.json({
      success: true,
      material: getMaterialById(session.tenantId, projectId, materialId),
      quota,
    });
  } catch (error: any) {
    console.error('Failed to retire material:', error);
    return NextResponse.json({ error: error.message || '退役资料失败' }, { status: 500 });
  }
}
