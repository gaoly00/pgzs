import { randomUUID } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { getCalculationDocumentKey, readCalculationWorkbook, writeCalculationWorkbook } from '@/lib/onlyoffice-calculation-store';
import { getOnlyOfficeDocumentKey, writeOnlyOfficeReport } from '@/lib/onlyoffice-document-store';
import { forceSaveOnlyOfficeDocument } from '@/lib/onlyoffice-force-save';
import { convertDocxUrlToPdf } from '@/lib/onlyoffice-conversion';
import { resolveOnlyOfficeAppBaseUrl } from '@/lib/onlyoffice-public-url';
import { createOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { getProjectFileHashes, readProjectReport } from '@/lib/project-document-files';
import {
  approvalStillValid,
  decideWorkflowTransition,
  InvalidWorkflowTransitionError,
  type WorkflowAction,
} from '@/lib/project-workflow-domain';
import { buildContentPayload } from '@/lib/report-content-payload';
import { getContentVersionsByIds } from '@/lib/repositories/content-version-repo';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import { assertIssuancePaymentReady } from '@/lib/repositories/commercial-repo';
import {
  approveReviewAndCreateFinalSubmission,
  assertProjectWorkflowAccess,
  assertSubmissionAssignedTo,
  createSubmissionAndTransition,
  getProjectSolutionBinding,
  getSubmissionPackage,
  listProjectSubmissionPackages,
  listProjectWorkflowEvents,
  listWorkflowAssignees,
  returnSubmissionWithArtifactAndCreateIssues,
  updateSubmissionAndTransition,
} from '@/lib/repositories/project-workflow-repo';
import {
  buildReviewDocumentKey,
  clearReviewWorkingCopies,
  createImmutableReviewReturnArtifact,
  ensureReviewWorkingCopy,
  hashReviewWorkingCopy,
  readReviewWorkingDocuments,
  removeUncommittedReviewReturnArtifact,
} from '@/lib/review-artifact-store';
import {
  createImmutableSubmissionPackage,
  readImmutableSubmissionDocuments,
  removeUncommittedSubmissionPackage,
  verifyImmutableSubmissionPackage,
} from '@/lib/submission-package-store';
import {
  createIssuanceDocumentsZip,
  issuanceDownloadFileName,
} from '@/lib/submission-download';
import { preflightWorkbook } from '@/lib/xlsx-output-contract';
import { getAiReviewPolicy, getLatestAiReviewRun } from '@/lib/ai-review/repository';
import { AiReviewSubmissionError, assertAiReviewReadyForSubmission } from '@/lib/ai-review/submission-gate';

type ReviewIssueInput = {
  targetType?: 'report' | 'calculation' | 'general';
  targetRef?: string | null;
  message?: string;
};

const ACTIONS: WorkflowAction[] = ['submit_review', 'submit_final', 'approve', 'return', 'issue', 'invalidate'];

function accessForAction(action: WorkflowAction, stage?: string) {
  if (action === 'submit_review' || action === 'submit_final') return 'operate' as const;
  if (action === 'issue') return 'owner_operate' as const;
  if (action === 'invalidate') return 'issue' as const;
  return stage === 'final_review' ? 'final_review' as const : 'review' as const;
}

function getAppBaseUrl(request: NextRequest): string {
  const configuredUrl = process.env.ONLYOFFICE_PUBLIC_APP_URL || process.env.NEXT_PUBLIC_APP_URL;
  return resolveOnlyOfficeAppBaseUrl(request.nextUrl.origin, configuredUrl);
}

function getDocumentServerUrl(): string {
  return (process.env.NEXT_PUBLIC_ONLYOFFICE_DOCS_URL || 'http://localhost:8080').replace(/\/$/, '');
}

function safeOfficeTitle(value: string): string {
  return value.replace(/[\\/:*?"<>|\r\n]+/g, '-').trim() || '估价报告';
}

async function saveAndReadReviewCopies(input: {
  tenantId: string;
  projectId: string;
  submission: NonNullable<ReturnType<typeof getSubmissionPackage>>;
}): Promise<{
  calculationBytes: Buffer;
  reportBytes: Buffer;
  calculationHash: string;
  reportHash: string;
}> {
  const metadata = input.submission.reviewMetadata && typeof input.submission.reviewMetadata === 'object'
    ? input.submission.reviewMetadata as Record<string, unknown>
    : {};
  const integrity = verifyImmutableSubmissionPackage(input.submission.packagePath, {
    manifestHash: typeof metadata.manifestHash === 'string' ? metadata.manifestHash : undefined,
    submissionId: input.submission.id,
    tenantId: input.submission.tenantId,
    projectId: input.submission.projectId,
    stage: input.submission.stage,
    calculationHash: input.submission.calculationHash,
    reportHash: input.submission.reportHash,
    methodProfileId: input.submission.methodProfileId,
    methodSelection: input.submission.methodSelection,
  });
  if (!integrity.ok) {
    throw new Error(`原始提交版本校验失败：${integrity.errors.join('；')}`);
  }
  for (const kind of ['excel', 'word'] as const) {
    ensureReviewWorkingCopy({
      tenantId: input.tenantId,
      projectId: input.projectId,
      submissionId: input.submission.id,
      sourcePackagePath: input.submission.packagePath,
      kind,
    });
  }
  await Promise.all((['excel', 'word'] as const).map(async (kind) => {
    const key = buildReviewDocumentKey({
      tenantId: input.tenantId,
      projectId: input.projectId,
      submissionId: input.submission.id,
      kind,
    });
    try {
      await forceSaveOnlyOfficeDocument({ key });
    } catch (error) {
      const label = kind === 'excel' ? 'Excel' : 'Word';
      throw new Error(`${label} 审核副本保存失败：${error instanceof Error ? error.message : '未知错误'}`);
    }
  }));
  const documents = readReviewWorkingDocuments({
    tenantId: input.tenantId,
    projectId: input.projectId,
    submissionId: input.submission.id,
  });
  return {
    ...documents,
    calculationHash: hashReviewWorkingCopy({
      tenantId: input.tenantId,
      projectId: input.projectId,
      submissionId: input.submission.id,
      kind: 'excel',
    }),
    reportHash: hashReviewWorkingCopy({
      tenantId: input.tenantId,
      projectId: input.projectId,
      submissionId: input.submission.id,
      kind: 'word',
    }),
  };
}

export const POST = withAuth(async (
  request: NextRequest,
  session,
  { params }: { params: Promise<{ id: string }> },
) => {
  const { id: projectId } = await params;
  const body = (await request.json().catch(() => ({}))) as {
    action?: unknown;
    submissionPackageId?: unknown;
    comment?: unknown;
    issues?: unknown;
    assigneeId?: unknown;
  };
  const action = typeof body.action === 'string' && ACTIONS.includes(body.action as WorkflowAction)
    ? body.action as WorkflowAction
    : null;
  if (!action) return NextResponse.json({ error: '工作流操作无效' }, { status: 400 });
  const submissionPackageId = typeof body.submissionPackageId === 'string' ? body.submissionPackageId : undefined;
  const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
  const issueInputs = Array.isArray(body.issues) ? body.issues as ReviewIssueInput[] : [];
  const assigneeId = typeof body.assigneeId === 'string' ? body.assigneeId : undefined;

  try {
    const binding = getProjectSolutionBinding(session.tenantId, projectId);
    if (!binding) return NextResponse.json({ error: '项目尚未绑定机构方案' }, { status: 409 });
    const selectedSubmission = submissionPackageId
      ? getSubmissionPackage(session.tenantId, submissionPackageId)
      : undefined;
    if (selectedSubmission && selectedSubmission.projectId !== projectId) {
      return NextResponse.json({ error: '提交包不存在' }, { status: 404 });
    }
    const submissions = listProjectSubmissionPackages(session.tenantId, projectId);
    const pending = selectedSubmission ?? submissions.find((item) => item.status === 'submitted');
    const approvedReview = submissions.find((item) => item.stage === 'review' && item.status === 'approved');
    if (action === 'submit_final' && binding.workflowState === 'working') {
      assertProjectWorkflowAccess({
        tenantId: session.tenantId,
        projectId,
        userId: session.userId,
        role: session.role,
        access: 'read',
      });
      if (!approvedReview) {
        return NextResponse.json({ error: '尚无复审通过版本，不能提交终审' }, { status: 409 });
      }
      assertSubmissionAssignedTo(approvedReview, session.userId);
    } else if (action === 'submit_final' && binding.workflowState === 'final_returned') {
      assertProjectWorkflowAccess({
        tenantId: session.tenantId,
        projectId,
        userId: session.userId,
        role: session.role,
        access: 'owner_operate',
      });
    } else {
      assertProjectWorkflowAccess({
        tenantId: session.tenantId,
        projectId,
        userId: session.userId,
        role: session.role,
        access: accessForAction(action, pending?.stage),
      });
    }
    const assignmentStage = action === 'submit_review'
      ? 'review'
      : action === 'submit_final' || (action === 'approve' && pending?.stage === 'review')
        ? 'final_review'
        : null;
    if (assignmentStage) {
      const stage = assignmentStage;
      if (!assigneeId) {
        return NextResponse.json({ error: stage === 'review' ? '请选择复审人' : '请选择终审人' }, { status: 400 });
      }
      const eligible = listWorkflowAssignees(session.tenantId, stage)
        .some((candidate) => candidate.id === assigneeId && candidate.id !== session.userId);
      if (!eligible) {
        return NextResponse.json({ error: stage === 'review' ? '所选复审人无效' : '所选终审人无效' }, { status: 400 });
      }
    }

    if (action === 'submit_review' || action === 'submit_final') {
      await Promise.all([
        forceSaveOnlyOfficeDocument({ key: getCalculationDocumentKey(session.tenantId, projectId) }),
        forceSaveOnlyOfficeDocument({ key: getOnlyOfficeDocumentKey(session.tenantId, projectId) }),
      ]);
    }

    const currentHashes = getProjectFileHashes(session.tenantId, projectId);
    let aiReviewSnapshot: ReturnType<typeof getLatestAiReviewRun> | undefined;
    if (action === 'submit_review') {
      try {
        aiReviewSnapshot = assertAiReviewReadyForSubmission({
          required: getAiReviewPolicy(session.tenantId).requireBeforeReview,
          run: getLatestAiReviewRun(session.tenantId, projectId),
          currentHashes,
        });
      } catch (error) {
        if (error instanceof AiReviewSubmissionError) {
          return NextResponse.json({ error: error.message }, { status: 409 });
        }
        throw error;
      }
    }
    const approvedFinal = submissions.find((item) => item.stage === 'final_review' && item.status === 'approved');
    const approvedReviewMatchesCurrent = Boolean(approvedReview && approvalStillValid({
      state: binding.workflowState,
      currentHashes,
      approvedHashes: { calculation: approvedReview.calculationHash, report: approvedReview.reportHash },
    }));
    const decision = decideWorkflowTransition({
      state: binding.workflowState,
      reviewStage: pending?.stage === 'review' || pending?.stage === 'final_review' ? pending.stage : undefined,
      hasApprovedReview: approvedReviewMatchesCurrent || binding.workflowState === 'final_returned',
      currentHashes,
      approvedHashes: approvedFinal
        ? { calculation: approvedFinal.calculationHash, report: approvedFinal.reportHash }
        : undefined,
    }, action);

    if (action === 'submit_review' || action === 'submit_final' || action === 'issue') {
      if (action === 'issue' && !approvedFinal) {
        return NextResponse.json({ error: '终审审批来源不完整，不能正式出具' }, { status: 409 });
      }
      if (action === 'issue') {
        const metadata = approvedFinal!.reviewMetadata && typeof approvedFinal!.reviewMetadata === 'object'
          ? approvedFinal!.reviewMetadata as Record<string, unknown>
          : {};
        const integrity = verifyImmutableSubmissionPackage(approvedFinal!.packagePath, {
          manifestHash: typeof metadata.manifestHash === 'string' ? metadata.manifestHash : undefined,
          submissionId: approvedFinal!.id,
          tenantId: approvedFinal!.tenantId,
          projectId: approvedFinal!.projectId,
          stage: approvedFinal!.stage,
          calculationHash: approvedFinal!.calculationHash,
          reportHash: approvedFinal!.reportHash,
          methodProfileId: approvedFinal!.methodProfileId,
          methodSelection: approvedFinal!.methodSelection,
        });
        if (!integrity.ok) {
          return NextResponse.json({ error: '终审通过版本校验失败，不能正式出具' }, { status: 409 });
        }
      }
      const frozenDocuments = action === 'issue'
        ? readImmutableSubmissionDocuments(approvedFinal!.packagePath)
        : null;
      const calculationBytes = frozenDocuments?.calculationBytes
        ?? readCalculationWorkbook(session.tenantId, projectId);
      const reportBytes = frozenDocuments?.reportBytes
        ?? readProjectReport(session.tenantId, projectId);
      const { extraction, preflight } = preflightWorkbook(
        calculationBytes,
        binding.methodProfileId ? { selectedMethods: binding.methodSelection } : undefined,
      );
      if (!preflight.ok) return NextResponse.json({ error: '测算工作簿预检未通过', preflight }, { status: 422 });
      const contents = getContentVersionsByIds(session.tenantId, binding.contentVersionIds);
      if (contents.length !== binding.contentVersionIds.length) {
        return NextResponse.json({ error: '项目绑定的内容版本不完整' }, { status: 422 });
      }
      const content = buildContentPayload(contents, { methodReason: binding.methodReason });
      const approvalEvent = action === 'issue' && approvedFinal
        ? [...listProjectWorkflowEvents(session.tenantId, projectId)].reverse()
          .find((event) => event.eventType === 'approve'
            && event.submissionPackageId === approvedFinal.id
            && event.toState === 'approved')
        : undefined;
    if (action === 'issue' && (!approvedFinal || !approvalEvent)) {
      return NextResponse.json({ error: '终审审批来源不完整，不能签发' }, { status: 409 });
    }
    if (action === 'issue') {
      assertIssuancePaymentReady(session.tenantId, projectId);
    }
      const project = action === 'issue'
        ? getProjectForReadAccess(session.tenantId, projectId, session.userId, session.role)
        : null;
      if (action === 'issue' && !project) {
        return NextResponse.json({ error: '项目不存在' }, { status: 404 });
      }
      let issuancePdfBytes: Buffer | undefined;
      if (action === 'issue') {
        const tenant = encodeURIComponent(session.tenantId);
        const access = createOnlyOfficeToken(
          projectId,
          `issuance-pdf:${session.tenantId}:${approvedFinal!.id}`,
        );
        const sourceUrl = `${getAppBaseUrl(request)}/api/projects/${encodeURIComponent(projectId)}`
          + `/workflow/submissions/${encodeURIComponent(approvedFinal!.id)}`
          + `/report-source?tenant=${tenant}&access=${access}`;
        try {
          issuancePdfBytes = await convertDocxUrlToPdf({
            documentServerUrl: getDocumentServerUrl(),
            sourceUrl,
            key: `issuance-${approvedFinal!.id}-${approvedFinal!.reportHash.slice(0, 16)}`,
            title: `${safeOfficeTitle(project!.name)}.docx`,
          });
        } catch (error) {
          return NextResponse.json({
            error: error instanceof Error ? error.message : 'PDF 生成失败',
          }, { status: 502 });
        }
      }
      const reviewMetadata = {
        action,
        comment,
        ...(action === 'submit_review' && aiReviewSnapshot ? {
          aiReview: {
            runId: aiReviewSnapshot.id,
            calculationHash: aiReviewSnapshot.calculationHash,
            reportHash: aiReviewSnapshot.reportHash,
            serviceScope: aiReviewSnapshot.serviceScope,
            provider: aiReviewSnapshot.provider,
            model: aiReviewSnapshot.model,
            rulesVersion: aiReviewSnapshot.rulesVersion,
            completedAt: aiReviewSnapshot.completedAt,
            findings: [...aiReviewSnapshot.localFindings, ...aiReviewSnapshot.aiFindings],
            handling: aiReviewSnapshot.handling,
          },
        } : {}),
        ...(approvedFinal && approvalEvent ? {
          finalApproval: {
            submissionPackageId: approvedFinal.id,
            approvedBy: approvalEvent.actorId,
            approvedAt: approvalEvent.createdAt,
            calculationHash: approvedFinal.calculationHash,
            reportHash: approvedFinal.reportHash,
          },
        } : {}),
      };
      const id = randomUUID();
      const files = createImmutableSubmissionPackage({
        id,
        tenantId: session.tenantId,
        projectId,
        stage: decision.submissionStage!,
        solutionVersionId: binding.solutionVersionId,
        contentVersionIds: binding.contentVersionIds,
        methodProfileId: binding.methodProfileId,
        methodSelection: binding.methodSelection,
        methodReason: binding.methodReason,
        calculationBytes,
        reportBytes,
        pdfBytes: issuancePdfBytes,
        extraction,
        preflight,
        content,
        reviewMetadata,
      });
      const base = action === 'issue' ? approvedFinal : submissions[0];
      try {
        const issuanceDownload = action === 'issue'
          ? (() => {
              const stored = readImmutableSubmissionDocuments(files.packagePath);
              if (!stored.pdfBytes) throw new Error('正式出具包未保存 PDF');
              return {
                bytes: createIssuanceDocumentsZip({
                  calculationBytes: stored.calculationBytes,
                  reportBytes: stored.reportBytes,
                  pdfBytes: stored.pdfBytes,
                  projectName: project!.name,
                  sequence: approvedFinal!.sequence,
                }),
                fileName: issuanceDownloadFileName({
                  projectName: project!.name,
                  sequence: approvedFinal!.sequence,
                }),
              };
            })()
          : null;
        const result = createSubmissionAndTransition({
          submission: {
            id,
            tenantId: session.tenantId,
            projectId,
            stage: decision.submissionStage!,
            status: action === 'issue' ? 'issued' : 'submitted',
            actorId: session.userId,
            actorRole: session.role,
            assigneeId: action === 'submit_review' || action === 'submit_final' ? assigneeId : null,
            assignedBy: action === 'submit_review' || action === 'submit_final' ? session.userId : null,
            solutionVersionId: binding.solutionVersionId,
            contentVersionIds: binding.contentVersionIds,
            calculationHash: files.calculationHash,
            reportHash: files.reportHash,
            baseCalculationHash: base?.calculationHash ?? null,
            baseReportHash: base?.reportHash ?? null,
            packagePath: files.packagePath,
            extraction,
            preflight,
            reviewMetadata: { ...reviewMetadata, manifestHash: files.manifestHash },
          },
          expectedState: binding.workflowState,
          nextState: decision.nextState,
          eventType: action,
          details: { comment },
        });
        if (action === 'issue' && issuanceDownload) {
          return new Response(new Uint8Array(issuanceDownload.bytes), {
            status: 201,
            headers: {
              'Content-Type': 'application/zip',
              'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(issuanceDownload.fileName)}`,
              'Cache-Control': 'no-store',
            },
          });
        }
        return NextResponse.json(result, { status: 201 });
      } catch (error) {
        removeUncommittedSubmissionPackage(files.packagePath);
        throw error;
      }
    }

    if (action === 'invalidate') {
      const target = binding.workflowState === 'issued'
        ? submissions.find((item) => item.stage === 'issuance' && item.status === 'issued')
        : approvedFinal;
      if (!target) return NextResponse.json({ error: '没有可失效的审批版本' }, { status: 409 });
      const result = updateSubmissionAndTransition({
        tenantId: session.tenantId,
        submissionPackageId: target.id,
        expectedStatus: target.status,
        nextStatus: 'invalidated',
        expectedState: binding.workflowState,
        nextState: decision.nextState,
        actorId: session.userId,
        actorRole: session.role,
        eventType: 'invalidate',
        details: { comment },
      });
      return NextResponse.json(result);
    }

    if (!pending || pending.projectId !== projectId || pending.status !== 'submitted') {
      return NextResponse.json({ error: '当前没有可审核的提交包' }, { status: 409 });
    }
    if (action === 'approve' || action === 'return') {
      assertSubmissionAssignedTo(pending, session.userId);
    }
    const reviewed = action === 'approve' || action === 'return'
      ? await saveAndReadReviewCopies({
        tenantId: session.tenantId,
        projectId,
        submission: pending,
      })
      : null;
    if (
      action === 'approve'
      && reviewed
      && (pending.calculationHash !== reviewed.calculationHash || pending.reportHash !== reviewed.reportHash)
    ) {
      return NextResponse.json(
        { error: '审核副本中的 Word 或 Excel 已被修改，不能直接通过；请退回作业人员确认修改后重新提交。' },
        { status: 409 },
      );
    }
    if (
      action === 'approve'
      && (pending.calculationHash !== currentHashes.calculation || pending.reportHash !== currentHashes.report)
    ) {
      return NextResponse.json(
        { error: '项目工作文件已经偏离本次提交版本，不能通过审核；请退回修改后重新提交。' },
        { status: 409 },
      );
    }
    if (action === 'approve' && pending.stage === 'review') {
      const { extraction, preflight } = preflightWorkbook(
        reviewed!.calculationBytes,
        binding.methodProfileId ? { selectedMethods: binding.methodSelection } : undefined,
      );
      if (!preflight.ok) {
        return NextResponse.json({ error: '测算工作簿预检未通过', preflight }, { status: 422 });
      }
      const contents = getContentVersionsByIds(session.tenantId, binding.contentVersionIds);
      if (contents.length !== binding.contentVersionIds.length) {
        return NextResponse.json({ error: '项目绑定的内容版本不完整' }, { status: 422 });
      }
      const content = buildContentPayload(contents, { methodReason: binding.methodReason });
      const finalSubmissionId = randomUUID();
      const reviewMetadata = {
        action: 'approve_review_submit_final',
        comment,
        sourceReviewSubmissionPackageId: pending.id,
      };
      const files = createImmutableSubmissionPackage({
        id: finalSubmissionId,
        tenantId: session.tenantId,
        projectId,
        stage: 'final_review',
        solutionVersionId: binding.solutionVersionId,
        contentVersionIds: binding.contentVersionIds,
        methodProfileId: binding.methodProfileId,
        methodSelection: binding.methodSelection,
        methodReason: binding.methodReason,
        calculationBytes: reviewed!.calculationBytes,
        reportBytes: reviewed!.reportBytes,
        extraction,
        preflight,
        content,
        reviewMetadata,
      });
      try {
        const result = approveReviewAndCreateFinalSubmission({
          tenantId: session.tenantId,
          reviewSubmissionPackageId: pending.id,
          finalSubmission: {
            id: finalSubmissionId,
            tenantId: session.tenantId,
            projectId,
            stage: 'final_review',
            actorId: session.userId,
            actorRole: session.role,
            assigneeId: assigneeId!,
            assignedBy: session.userId,
            solutionVersionId: binding.solutionVersionId,
            contentVersionIds: binding.contentVersionIds,
            calculationHash: files.calculationHash,
            reportHash: files.reportHash,
            baseCalculationHash: pending.calculationHash,
            baseReportHash: pending.reportHash,
            packagePath: files.packagePath,
            extraction,
            preflight,
            reviewMetadata: { ...reviewMetadata, manifestHash: files.manifestHash },
          },
          actorId: session.userId,
          actorRole: session.role,
          details: {
            comment,
            finalSubmissionPackageId: finalSubmissionId,
            finalAssigneeId: assigneeId,
          },
        });
        try {
          clearReviewWorkingCopies({
            tenantId: session.tenantId,
            projectId,
            submissionId: pending.id,
          });
        } catch { /* 复审移交已提交，临时副本可由后续清理任务回收。 */ }
        return NextResponse.json(result, { status: 201 });
      } catch (error) {
        removeUncommittedSubmissionPackage(files.packagePath);
        throw error;
      }
    }
    if (action === 'approve') {
      const result = updateSubmissionAndTransition({
        tenantId: session.tenantId,
        submissionPackageId: pending.id,
        expectedStatus: 'submitted',
        nextStatus: 'approved',
        expectedState: binding.workflowState,
        nextState: decision.nextState,
        actorId: session.userId,
        actorRole: session.role,
        eventType: action,
        details: { comment },
      });
      try {
        clearReviewWorkingCopies({
          tenantId: session.tenantId,
          projectId,
          submissionId: pending.id,
        });
      } catch { /* 审批已提交，审核临时副本可由后续清理任务回收。 */ }
      return NextResponse.json(result);
    }

    if (action === 'return') {
      if (pending.stage !== 'review' && pending.stage !== 'final_review') {
        return NextResponse.json({ error: '正式出具版本不能执行审核退回' }, { status: 409 });
      }
      const normalized = issueInputs
        .filter((issue) => typeof issue.message === 'string' && issue.message.trim())
        .map((issue) => ({
          targetType: issue.targetType === 'report' || issue.targetType === 'calculation' ? issue.targetType : 'general' as const,
          targetRef: typeof issue.targetRef === 'string' ? issue.targetRef : null,
          message: issue.message!.trim(),
        }));
      const artifactId = randomUUID();
      const reviewedAt = new Date().toISOString();
      const files = createImmutableReviewReturnArtifact({
        id: artifactId,
        tenantId: session.tenantId,
        projectId,
        sourceSubmissionPackageId: pending.id,
        stage: pending.stage,
        reviewerId: session.userId,
        baseCalculationHash: pending.calculationHash,
        baseReportHash: pending.reportHash,
        calculationBytes: reviewed!.calculationBytes,
        reportBytes: reviewed!.reportBytes,
        reviewedAt,
      });
      const previousCalculation = readCalculationWorkbook(session.tenantId, projectId);
      const previousReport = readProjectReport(session.tenantId, projectId);
      let result: ReturnType<typeof returnSubmissionWithArtifactAndCreateIssues>;
      try {
        writeCalculationWorkbook(session.tenantId, projectId, reviewed!.calculationBytes);
        writeOnlyOfficeReport(session.tenantId, projectId, reviewed!.reportBytes);
        result = returnSubmissionWithArtifactAndCreateIssues({
          tenantId: session.tenantId,
          submissionPackageId: pending.id,
          expectedState: binding.workflowState,
          nextState: decision.nextState,
          actorId: session.userId,
          actorRole: session.role,
          details: { comment, reviewReturnArtifactId: artifactId },
          artifact: {
            id: artifactId,
            baseCalculationHash: files.baseCalculationHash,
            baseReportHash: files.baseReportHash,
            reviewedCalculationHash: files.reviewedCalculationHash,
            reviewedReportHash: files.reviewedReportHash,
            manifestHash: files.manifestHash,
            packagePath: files.packagePath,
            reviewedAt,
          },
          issues: normalized,
        });
      } catch (error) {
        try {
          writeCalculationWorkbook(session.tenantId, projectId, previousCalculation);
          writeOnlyOfficeReport(session.tenantId, projectId, previousReport);
        } finally {
          removeUncommittedReviewReturnArtifact(files.packagePath);
        }
        throw error;
      }
      try {
        clearReviewWorkingCopies({
          tenantId: session.tenantId,
          projectId,
          submissionId: pending.id,
        });
      } catch { /* 退回版本已固定，临时副本清理失败不影响业务结果。 */ }
      return NextResponse.json(result);
    }

    return NextResponse.json({ error: '工作流操作无效' }, { status: 400 });

  } catch (error) {
    if (error instanceof InvalidWorkflowTransitionError) {
      return NextResponse.json({ error: error.message }, { status: 409 });
    }
    return workflowApiError(error);
  }
});
