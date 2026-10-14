import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import { rejectCrossSiteMutation } from '@/lib/auth/request-origin';
import {
  getProjectContract,
  saveProjectContractDraft,
  submitProjectContractForApproval,
  approveProjectContract,
  rejectProjectContract,
  archiveProjectContract,
  getContractTemplates,
  listProjectContractEvents,
} from '@/lib/repositories/contract-repo';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import { hasBusinessRole } from '@/lib/organization-store';
import {
  RepositoryConflictError,
  RepositoryNotFoundError,
  RepositoryValidationError,
} from '@/lib/repositories/workflow-errors';

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await verifySession();
  if (!session) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }
  const { id: projectId } = await context.params;
  const project = getProjectForReadAccess(session.tenantId, projectId, session.userId, session.role);
  if (!project) return NextResponse.json({ error: '项目不存在' }, { status: 404 });
  const contract = getProjectContract(session.tenantId, projectId);
  const templates = getContractTemplates(session.tenantId);
  const events = listProjectContractEvents(session.tenantId, projectId);

  return NextResponse.json({
    contract,
    events,
    templates,
    projectBasic: project
      ? {
          projectName: project.name,
          clientName: project.basicInfo?.clientInfo?.clientName || '',
          clientContact: project.basicInfo?.clientInfo?.clientContact || '',
          clientPhone: project.basicInfo?.clientInfo?.clientPhone || '',
          valuationPurpose: project.basicInfo?.valuationPurpose || '',
        }
      : null,
  });
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const session = await verifySession();
  if (!session) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }
  const originError = rejectCrossSiteMutation(request);
  if (originError) return originError;

  const { id: projectId } = await context.params;
  const project = getProjectForReadAccess(session.tenantId, projectId, session.userId, session.role);
  if (!project) return NextResponse.json({ error: '项目不存在' }, { status: 404 });

  try {
    const body = await request.json();
    const { action } = body;

    const isProjectOwner = project.userId === session.userId;

    if (action === 'draft') {
      if (!isProjectOwner) return NextResponse.json({ error: '只有项目作业人可以起草合同' }, { status: 403 });
      const amountCents = body.amountCents;
      if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
        return NextResponse.json({ error: '合同金额无效' }, { status: 400 });
      }
      const contract = saveProjectContractDraft(session.tenantId, projectId, session.userId, {
        templateId: body.templateId,
        title: body.title || '估价委托合同',
        amountCents,
        clientName: body.clientName || project.basicInfo?.clientInfo?.clientName || project.name,
        clientContact: body.clientContact ?? project.basicInfo?.clientInfo?.clientContact ?? null,
        clientPhone: body.clientPhone ?? project.basicInfo?.clientInfo?.clientPhone ?? null,
        valuationPurpose: body.valuationPurpose ?? project.basicInfo?.valuationPurpose ?? null,
        content: body.content,
      });
      return NextResponse.json({ ok: true, contract });
    }

    if (action === 'submit' || action === 'submit_approval') {
      if (!isProjectOwner) return NextResponse.json({ error: '只有项目作业人可以提交合同审批' }, { status: 403 });
      const contract = submitProjectContractForApproval(session.tenantId, projectId, session.userId);
      return NextResponse.json({ ok: true, contract });
    }

    if (action === 'approve') {
      const isApprover =
        session.role === 'admin' ||
        session.role === 'manager' ||
        hasBusinessRole(session.tenantId, session.userId, 'finance') ||
        hasBusinessRole(session.tenantId, session.userId, 'final_reviewer');

      if (!isApprover) {
        return NextResponse.json({ error: '无权审批合同' }, { status: 403 });
      }

      const contract = approveProjectContract(session.tenantId, projectId, session.userId);
      return NextResponse.json({ ok: true, contract });
    }

    if (action === 'reject') {
      const isApprover =
        session.role === 'admin' ||
        session.role === 'manager' ||
        hasBusinessRole(session.tenantId, session.userId, 'finance') ||
        hasBusinessRole(session.tenantId, session.userId, 'final_reviewer');

      if (!isApprover) {
        return NextResponse.json({ error: '无权审批合同' }, { status: 403 });
      }

      const contract = rejectProjectContract(
        session.tenantId,
        projectId,
        session.userId,
        body.reason || body.comment || '审批驳回',
      );
      return NextResponse.json({ ok: true, contract });
    }

    if (action === 'archive') {
      if (!isProjectOwner) return NextResponse.json({ error: '只有项目作业人可以归档合同' }, { status: 403 });
      const contract = archiveProjectContract(session.tenantId, projectId, session.userId, {
        signedDate: body.signedDate || body.signedAt,
        archiveFileName: body.archiveFileName || body.attachmentName || body.archivedFile || '盖章归档件.pdf',
        archiveFileUrl: body.archiveFileUrl || body.attachmentUrl,
      });
      return NextResponse.json({ ok: true, contract });
    }

    return NextResponse.json({ error: '未知操作' }, { status: 400 });
  } catch (error) {
    const status = error instanceof RepositoryConflictError
      ? 409
      : error instanceof RepositoryNotFoundError
        ? 404
        : error instanceof RepositoryValidationError
          ? 400
          : 500;
    const message = error instanceof Error ? error.message : '操作失败';
    return NextResponse.json({ error: message }, { status });
  }
}
