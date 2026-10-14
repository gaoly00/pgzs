import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import { getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import { isProjectEditableState } from '@/lib/project-workflow-domain';
import {
  getMaterialById,
  updateMaterialMetadata,
} from '@/lib/repositories/material-repo';
import { writeAuditLog, AuditAction } from '@/lib/audit-logger';
import { ProjectMaterialCategory, PROJECT_MATERIAL_CATEGORIES } from '@/types/shared';
import { rejectCrossSiteMutation } from '@/lib/auth/request-origin';

export const runtime = 'nodejs';

const VALID_CATEGORIES = new Set<string>(Object.keys(PROJECT_MATERIAL_CATEGORIES));

export async function PATCH(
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
      return NextResponse.json({ error: '仅项目负责人可以修改资料信息' }, { status: 403 });
    }
    if (!isProjectEditableState(workflowState)) {
      return NextResponse.json({ error: '项目处于只读锁定状态，无法修改资料信息' }, { status: 403 });
    }

    const material = getMaterialById(session.tenantId, projectId, materialId);
    if (!material) {
      return NextResponse.json({ error: '资料不存在' }, { status: 404 });
    }

    if (material.status === 'retired') {
      return NextResponse.json({ error: '已退役的资料不可编辑' }, { status: 400 });
    }

    const body = await request.json();
    let category: ProjectMaterialCategory | undefined = undefined;
    if (body.category !== undefined) {
      if (typeof body.category !== 'string' || !VALID_CATEGORIES.has(body.category)) {
        return NextResponse.json({ error: '无效的资料分类' }, { status: 400 });
      }
      category = body.category as ProjectMaterialCategory;
    }

    let remark: string | null | undefined = undefined;
    if (body.remark !== undefined) {
      if (body.remark !== null && typeof body.remark !== 'string') {
        return NextResponse.json({ error: '备注格式不正确' }, { status: 400 });
      }
      remark = body.remark ? body.remark.slice(0, 500) : null;
    }

    const updated = updateMaterialMetadata({
      tenantId: session.tenantId,
      projectId,
      materialId,
      category,
      remark,
    });

    if (!updated) {
      return NextResponse.json({ error: '资料更新失败' }, { status: 500 });
    }

    writeAuditLog({
      action: AuditAction.MATERIAL_UPDATE,
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: material.id,
      targetType: 'project_material',
      details: JSON.stringify({
        projectId,
        fileName: material.fileName,
        updatedFields: { category, remark },
      }),
    });

    return NextResponse.json({
      success: true,
      material: updated,
    });
  } catch (error: any) {
    console.error('Failed to update material metadata:', error);
    return NextResponse.json({ error: error.message || '更新资料信息失败' }, { status: 500 });
  }
}
