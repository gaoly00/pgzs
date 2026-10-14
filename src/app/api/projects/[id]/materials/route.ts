import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import { getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import { isProjectEditableState } from '@/lib/project-workflow-domain';
import {
  listMaterialsByProject,
  getProjectQuotaInfo,
  saveMaterialFromStream,
  getMaterialById,
  MaterialValidationError,
  MaterialQuotaExceededError,
  InvalidFileFormatError,
  MAX_SINGLE_MATERIAL_FILE_BYTES,
  MAX_MATERIAL_UPLOAD_REQUEST_BYTES,
} from '@/lib/material-service';
import { writeAuditLog, AuditAction } from '@/lib/audit-logger';
import { ProjectMaterialCategory, PROJECT_MATERIAL_CATEGORIES } from '@/types/shared';
import { fileExceedsLimit, validateUploadContentLength } from '@/lib/upload-request-limits';
import { rejectCrossSiteMutation } from '@/lib/auth/request-origin';

export const runtime = 'nodejs';

// 允许的分类枚举集合
const VALID_CATEGORIES = new Set<string>(Object.keys(PROJECT_MATERIAL_CATEGORIES));

// GET: 获取项目资料列表及配额信息
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await verifySession();
    if (!session) {
      return NextResponse.json({ error: '未授权' }, { status: 401 });
    }
    const { id: projectId } = await params;
    const project = getProjectForReadAccess(session.tenantId, projectId, session.userId, session.role);
    if (!project) {
      return NextResponse.json({ error: '项目不存在或无权访问' }, { status: 404 });
    }

    const url = new URL(request.url);
    const categoryParam = url.searchParams.get('category');
    const category = categoryParam && VALID_CATEGORIES.has(categoryParam) ? (categoryParam as ProjectMaterialCategory) : undefined;
    const status = url.searchParams.get('status') as 'active' | 'retired' | 'all' | undefined;
    const search = url.searchParams.get('search') || undefined;

    const materials = listMaterialsByProject(session.tenantId, projectId, {
      category,
      status: status || 'all',
      search,
    });

    const quota = await getProjectQuotaInfo(session.tenantId, projectId);

    const binding = getProjectSolutionBinding(session.tenantId, projectId);
    const workflowState = binding?.workflowState ?? 'working';
    const isOwner = project.userId === session.userId;
    const isEditable = isProjectEditableState(workflowState);

    const canUpload = isOwner && isEditable;
    let readOnlyReason: string | undefined = undefined;
    if (!isOwner) {
      readOnlyReason = '仅项目负责人拥有资料管理权限';
    } else if (!isEditable) {
      readOnlyReason = '项目当前处于流程审核中或已归档阶段，资料库已锁定';
    }

    // 统一契约：同时提供 isEditable, canUpload, readOnlyReason
    return NextResponse.json({
      materials,
      quota,
      isEditable: canUpload,
      canUpload,
      readOnlyReason,
    });
  } catch (error) {
    console.error('Failed to list materials:', error);
    return NextResponse.json({ error: '获取资料列表失败' }, { status: 500 });
  }
}

// POST: 上传资料文件 (支持 multipart/form-data 格式流式接收)
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const session = await verifySession();
    if (!session) {
      return NextResponse.json({ error: '未授权' }, { status: 401 });
    }
    const originError = rejectCrossSiteMutation(request);
    if (originError) return originError;

    const { id: projectId } = await params;
    const project = getProjectForReadAccess(session.tenantId, projectId, session.userId, session.role);
    if (!project) {
      return NextResponse.json({ error: '项目不存在或无权访问' }, { status: 404 });
    }

    // 权限与状态检查：只有可编辑状态下的项目拥有者才可上传资料
    const binding = getProjectSolutionBinding(session.tenantId, projectId);
    const workflowState = binding?.workflowState ?? 'working';
    if (project.userId !== session.userId) {
      return NextResponse.json({ error: '仅项目负责人可以上传资料' }, { status: 403 });
    }
    if (!isProjectEditableState(workflowState)) {
      return NextResponse.json({ error: '项目处于只读锁定状态，无法上传资料' }, { status: 403 });
    }

    // 提前从 Header 进行 Content-Length 粗筛限流，避免超大包解析打满资源
    const requestLength = validateUploadContentLength(
      request.headers,
      MAX_MATERIAL_UPLOAD_REQUEST_BYTES,
      '资料上传请求',
    );
    if (!requestLength.ok) {
      return NextResponse.json({ error: requestLength.error }, { status: requestLength.status });
    }

    const formData = await request.formData();
    const file = formData.get('file') as File | null;
    const rawCategory = formData.get('category') as string | null;
    const category: ProjectMaterialCategory =
      rawCategory && VALID_CATEGORIES.has(rawCategory)
        ? (rawCategory as ProjectMaterialCategory)
        : 'other';

    const rawRemark = formData.get('remark');
    const remark = typeof rawRemark === 'string' ? rawRemark.slice(0, 500) : null;
    const rawReplacesId = formData.get('replacesMaterialId');
    const replacesMaterialId = typeof rawReplacesId === 'string' && rawReplacesId.trim() ? rawReplacesId.trim() : null;

    if (!file) {
      return NextResponse.json({ error: '未提供上传文件' }, { status: 400 });
    }
    if (fileExceedsLimit(file, MAX_SINGLE_MATERIAL_FILE_BYTES)) {
      return NextResponse.json({ error: '单文件大小不能超过 20MB' }, { status: 413 });
    }

    // 校验被替换资料的归属性（同租户、同项目）
    if (replacesMaterialId) {
      const parentMaterial = getMaterialById(session.tenantId, projectId, replacesMaterialId);
      if (!parentMaterial) {
        return NextResponse.json({ error: '指定的被替换资料不存在或不属于当前项目' }, { status: 400 });
      }
    }

    // 将 Web File ReadableStream 转换为 AsyncIterable<Uint8Array>
    const stream = file.stream() as unknown as AsyncIterable<Uint8Array>;

    const material = await saveMaterialFromStream({
      tenantId: session.tenantId,
      projectId,
      fileName: file.name,
      mimeType: file.type || 'application/octet-stream',
      category,
      remark,
      replacesMaterialId,
      uploadedBy: session.userId,
      inputStream: stream,
      declaredSizeBytes: file.size,
    });

    // 记录审计日志
    writeAuditLog({
      action: AuditAction.MATERIAL_UPLOAD,
      userId: session.userId,
      username: session.username,
      tenantId: session.tenantId,
      targetId: material.id,
      targetType: 'project_material',
      details: JSON.stringify({
        projectId,
        materialId: material.id,
        fileName: material.fileName,
        sizeBytes: material.sizeBytes,
        category: material.category,
        sha256: material.sha256,
      }),
    });

    const quota = await getProjectQuotaInfo(session.tenantId, projectId);

    return NextResponse.json({
      success: true,
      material,
      quota,
    });
  } catch (error: any) {
    if (
      error instanceof MaterialQuotaExceededError ||
      error instanceof InvalidFileFormatError ||
      error instanceof MaterialValidationError
    ) {
      return NextResponse.json({ error: error.message }, { status: error.statusCode });
    }

    console.error('Failed to upload material:', error);
    return NextResponse.json({ error: error.message || '上传资料失败' }, { status: 500 });
  }
}
