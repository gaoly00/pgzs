import { NextRequest, NextResponse } from 'next/server';

import { writeAuditLog } from '@/lib/audit-logger';
import { withAuth } from '@/lib/auth/with-auth';
import { hasBusinessRole, listOrganizationMembers } from '@/lib/organization-store';
import {
  COMMISSION_CONTRIBUTION_ROLES,
  canManageProjectCommercialTerms,
  canManageProjectCommissionSplits,
  canViewProjectCommercial,
  confirmProjectPayment,
  getProjectCommercialSummary,
  recordProjectPayment,
  rejectProjectPayment,
  replaceProjectCommissionSplits,
  upsertProjectCommercialCard,
  voidProjectPayment,
  type CommissionContributionRole,
} from '@/lib/repositories/commercial-repo';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import { workflowApiError } from '@/lib/api/workflow-api-errors';

function writeCommercialAudit(input: {
  action: string;
  session: { userId: string; username: string; tenantId: string };
  projectId: string;
}): void {
  writeAuditLog({
    action: input.action,
    userId: input.session.userId,
    username: input.session.username,
    tenantId: input.session.tenantId,
    targetId: input.projectId,
    targetType: 'project-commercial',
  });
}

function asCents(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function asSplitInputs(value: unknown): Array<{ userId: string; contributionRole: CommissionContributionRole; ratioBps: number }> | null {
  if (!Array.isArray(value)) return null;
  const splits: Array<{ userId: string; contributionRole: CommissionContributionRole; ratioBps: number }> = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const entry = item as Record<string, unknown>;
    if (typeof entry.userId !== 'string'
      || typeof entry.contributionRole !== 'string'
      || !COMMISSION_CONTRIBUTION_ROLES.includes(entry.contributionRole as CommissionContributionRole)
      || typeof entry.ratioBps !== 'number'
      || !Number.isSafeInteger(entry.ratioBps)) return null;
    splits.push({
      userId: entry.userId,
      contributionRole: entry.contributionRole as CommissionContributionRole,
      ratioBps: entry.ratioBps,
    });
  }
  return splits;
}

export const GET = withAuth(async (_request, session, { params }: { params: Promise<{ id: string }> }) => {
  const { id: projectId } = await params;
  try {
    if (!canViewProjectCommercial({ tenantId: session.tenantId, projectId, userId: session.userId, role: session.role })) {
      const readableProject = getProjectForReadAccess(session.tenantId, projectId, session.userId, session.role);
      if (readableProject) {
        return NextResponse.json({ error: '没有查看项目商务信息的权限' }, { status: 403 });
      }
      return NextResponse.json({ error: '项目不存在' }, { status: 404 });
    }
    const isFinance = hasBusinessRole(session.tenantId, session.userId, 'finance');
    const canManageSplits = canManageProjectCommissionSplits({ tenantId: session.tenantId, projectId, userId: session.userId });
    return NextResponse.json({
      ...getProjectCommercialSummary(session.tenantId, projectId),
      members: listOrganizationMembers(session.tenantId).map((member) => ({
        id: member.id,
        displayName: member.displayName,
      })),
      permissions: {
        canManageTerms: canManageProjectCommercialTerms({ tenantId: session.tenantId, projectId, userId: session.userId }),
        canClaimPayment: canManageProjectCommercialTerms({ tenantId: session.tenantId, projectId, userId: session.userId }) || isFinance,
        canManagePayments: isFinance,
        canManageSplits,
        canExportMonthly: isFinance,
      },
    });
  } catch (error) {
    return workflowApiError(error);
  }
});

export const POST = withAuth(async (request: NextRequest, session, { params }: { params: Promise<{ id: string }> }) => {
  const { id: projectId } = await params;
  const isFinance = hasBusinessRole(session.tenantId, session.userId, 'finance');
  const canManage = canManageProjectCommercialTerms({ tenantId: session.tenantId, projectId, userId: session.userId });
  if (!isFinance && !canManage) {
    return NextResponse.json({ error: '需要项目作业人或财务身份才能认领登记收款' }, { status: 403 });
  }
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  const amountCents = asCents(body.amountCents);
  if (amountCents === null || amountCents === 0 || typeof body.receivedAt !== 'string') {
    return NextResponse.json({ error: '收款金额或到账日期无效' }, { status: 400 });
  }
  try {
    const payment = recordProjectPayment({
      tenantId: session.tenantId,
      projectId,
      amountCents,
      receivedAt: body.receivedAt,
      referenceNumber: typeof body.referenceNumber === 'string' ? body.referenceNumber : '',
      note: typeof body.note === 'string' ? body.note : '',
      actorId: session.userId,
    });
    writeCommercialAudit({ action: isFinance ? 'commercial.payment_recorded' : 'commercial.payment_claimed', session, projectId });
    return NextResponse.json({ payment, summary: getProjectCommercialSummary(session.tenantId, projectId) }, { status: 201 });
  } catch (error) {
    return workflowApiError(error);
  }
});

export const PATCH = withAuth(async (request: NextRequest, session, { params }: { params: Promise<{ id: string }> }) => {
  const { id: projectId } = await params;
  const body = await request.json().catch(() => ({})) as Record<string, unknown>;
  try {
    if (body.action === 'configure_card') {
      if (!canManageProjectCommercialTerms({ tenantId: session.tenantId, projectId, userId: session.userId })) {
        return NextResponse.json({ error: '没有维护项目商务信息的权限' }, { status: 403 });
      }
      const expectedAmountCents = asCents(body.expectedAmountCents);
      if (expectedAmountCents === null) return NextResponse.json({ error: '应收金额无效' }, { status: 400 });
      upsertProjectCommercialCard({
        tenantId: session.tenantId,
        projectId,
        expectedAmountCents,
        contractNumber: typeof body.contractNumber === 'string' ? body.contractNumber : '',
        pricingSource: typeof body.pricingSource === 'string' ? body.pricingSource : '',
        dueDate: typeof body.dueDate === 'string' && body.dueDate ? body.dueDate : null,
        actorId: session.userId,
      });
      writeCommercialAudit({ action: 'commercial.card_updated', session, projectId });
    } else if (body.action === 'set_splits') {
      if (!canManageProjectCommissionSplits({ tenantId: session.tenantId, projectId, userId: session.userId })) {
        return NextResponse.json({ error: '需要财务或主管身份才能设定业绩提成分配' }, { status: 403 });
      }
      const splits = asSplitInputs(body.splits);
      if (!splits) return NextResponse.json({ error: '提成分配无效' }, { status: 400 });
      replaceProjectCommissionSplits({ tenantId: session.tenantId, projectId, actorId: session.userId, splits });
      writeCommercialAudit({ action: 'commercial.splits_updated', session, projectId });
    } else if (body.action === 'confirm_payment') {
      if (!hasBusinessRole(session.tenantId, session.userId, 'finance')) {
        return NextResponse.json({ error: '需要财务身份才能确认入账' }, { status: 403 });
      }
      if (typeof body.paymentId !== 'string') {
        return NextResponse.json({ error: '收款记录无效' }, { status: 400 });
      }
      confirmProjectPayment({ tenantId: session.tenantId, projectId, paymentId: body.paymentId, actorId: session.userId });
      writeCommercialAudit({ action: 'commercial.payment_confirmed', session, projectId });
    } else if (body.action === 'reject_payment') {
      if (!hasBusinessRole(session.tenantId, session.userId, 'finance')) {
        return NextResponse.json({ error: '需要财务身份才能驳回认领' }, { status: 403 });
      }
      if (typeof body.paymentId !== 'string' || typeof body.reason !== 'string') {
        return NextResponse.json({ error: '收款记录或驳回原因无效' }, { status: 400 });
      }
      rejectProjectPayment({ tenantId: session.tenantId, projectId, paymentId: body.paymentId, reason: body.reason, actorId: session.userId });
      writeCommercialAudit({ action: 'commercial.payment_rejected', session, projectId });
    } else if (body.action === 'void_payment') {
      if (!hasBusinessRole(session.tenantId, session.userId, 'finance')) {
        return NextResponse.json({ error: '需要财务身份才能作废收款' }, { status: 403 });
      }
      if (typeof body.paymentId !== 'string' || typeof body.reason !== 'string') {
        return NextResponse.json({ error: '收款记录或作废原因无效' }, { status: 400 });
      }
      voidProjectPayment({ tenantId: session.tenantId, projectId, paymentId: body.paymentId, reason: body.reason, actorId: session.userId });
      writeCommercialAudit({ action: 'commercial.payment_voided', session, projectId });
    } else {
      return NextResponse.json({ error: '商务操作无效' }, { status: 400 });
    }
    return NextResponse.json({ summary: getProjectCommercialSummary(session.tenantId, projectId) });
  } catch (error) {
    return workflowApiError(error);
  }
});
