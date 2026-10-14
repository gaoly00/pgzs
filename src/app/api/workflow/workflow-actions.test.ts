import { randomUUID } from 'crypto';
import PizZip from 'pizzip';
import * as XLSX from 'xlsx';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { verifySession } from '@/lib/auth/session';
import { getDb } from '@/lib/db/index';
import { getUserOrganizationUnitScope, setUserBusinessRoles } from '@/lib/organization-store';
import { convertDocxUrlToPdf } from '@/lib/onlyoffice-conversion';
import { writeCalculationWorkbook } from '@/lib/onlyoffice-calculation-store';
import { writeOnlyOfficeReport } from '@/lib/onlyoffice-document-store';
import { createOnlyOfficeToken } from '@/lib/onlyoffice-token';
import { getProjectFileHashes, removeProjectDocumentFiles } from '@/lib/project-document-files';
import {
  getProjectSolutionBinding,
  getReviewReturnArtifactBySourceSubmission,
  getSubmissionPackage,
  createSubmissionPackage,
  listProjectReviewReturnArtifacts,
  listProjectSubmissionPackages,
} from '@/lib/repositories/project-workflow-repo';
import { confirmProjectPayment, recordProjectPayment, upsertProjectCommercialCard } from '@/lib/repositories/commercial-repo';
import {
  ensureReviewWorkingCopy,
  removeUncommittedReviewReturnArtifact,
  writeReviewWorkingCopy,
} from '@/lib/review-artifact-store';
import {
  createImmutableSubmissionPackage,
  readImmutableSubmissionDocuments,
  removeUncommittedSubmissionPackage,
  verifyImmutableSubmissionPackage,
} from '@/lib/submission-package-store';
import { POST as workflowAction } from '../projects/[id]/workflow/actions/route';
import { GET as getIssuanceReportSource } from '../projects/[id]/workflow/submissions/[submissionId]/report-source/route';

vi.mock('@/lib/auth/session', () => ({ verifySession: vi.fn() }));
vi.mock('@/lib/onlyoffice-force-save', () => ({
  forceSaveOnlyOfficeDocument: vi.fn().mockResolvedValue('unchanged'),
}));
vi.mock('@/lib/onlyoffice-conversion', () => ({
  convertDocxUrlToPdf: vi.fn(),
}));

function officeDocument(kind: 'excel' | 'word', value: string): Buffer {
  const zip = new PizZip();
  zip.file(kind === 'excel' ? 'xl/workbook.xml' : 'word/document.xml', value);
  return zip.generate({ type: 'nodebuffer' });
}

function validCalculationWorkbook(): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['key', 'type', 'value', 'required', 'label'],
    ['SV_RESULT_PRICE', 'scalar', 12800, true, 'Unit price'],
  ]), '_SmartVal');
  return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
}

describe('review workflow actions', () => {
  const suffix = randomUUID();
  const tenantId = `action-tenant-${suffix}`;
  const projectId = `action-project-${suffix}`;
  const valuerId = `action-valuer-${suffix}`;
  const reviewerId = `action-reviewer-${suffix}`;
  const managerId = `action-manager-${suffix}`;
  const solutionId = `action-solution-${suffix}`;
  const submissionId = `action-submission-${suffix}`;
  let submissionPackagePath = '';

  beforeAll(() => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, '审核动作测试机构', now);
    const insertUser = db.prepare(
      `INSERT INTO users (id, username, password_hash, role, tenant_id, created_at)
       VALUES (?, ?, 'hash', ?, ?, ?)`,
    );
    insertUser.run(valuerId, valuerId, 'valuer', tenantId, now);
    insertUser.run(reviewerId, reviewerId, 'reviewer', tenantId, now);
    insertUser.run(managerId, managerId, 'manager', tenantId, now);
    getUserOrganizationUnitScope(tenantId, valuerId);
    getUserOrganizationUnitScope(tenantId, reviewerId);
    db.prepare(
      `INSERT INTO projects (
        id, tenant_id, user_id, name, valuation_date, created_by, created_at, updated_at, organization_unit_id
       ) VALUES (?, ?, ?, '审核动作测试项目', '', ?, ?, ?, ?)`,
    ).run(projectId, tenantId, valuerId, valuerId, now, now, `default:${tenantId}`);
    db.prepare(
      `INSERT INTO solution_versions (
        id, tenant_id, solution_key, name, description, version_number, status,
        excel_metadata, word_metadata, contract_json, preflight_json,
        created_by, created_at, updated_at, published_by, published_at
       ) VALUES (?, ?, ?, '审核动作测试方案', '', 1, 'published', 'null', 'null', '{}', '[]', ?, ?, ?, ?, ?)`,
    ).run(solutionId, tenantId, solutionId, valuerId, now, now, valuerId, now);
    db.prepare(
      `INSERT INTO project_solution_bindings (
        project_id, tenant_id, solution_version_id, content_selection, method_selection,
        workflow_state, bound_by, bound_at, updated_at
       ) VALUES (?, ?, ?, '[]', '[]', 'review_pending', ?, ?, ?)`,
    ).run(projectId, tenantId, solutionId, valuerId, now, now);

    const originalCalculation = officeDocument('excel', 'original calculation');
    const originalReport = officeDocument('word', 'original report');
    writeCalculationWorkbook(tenantId, projectId, originalCalculation);
    writeOnlyOfficeReport(tenantId, projectId, originalReport);
    const immutable = createImmutableSubmissionPackage({
      id: submissionId,
      tenantId,
      projectId,
      stage: 'review',
      solutionVersionId: solutionId,
      contentVersionIds: [],
      calculationBytes: originalCalculation,
      reportBytes: originalReport,
      extraction: {},
      preflight: { ok: true },
      content: {},
      reviewMetadata: {},
    });
    submissionPackagePath = immutable.packagePath;
    createSubmissionPackage({
      id: submissionId,
      tenantId,
      projectId,
      stage: 'review',
      actorId: valuerId,
      actorRole: 'valuer',
      assigneeId: reviewerId,
      assignedBy: valuerId,
      solutionVersionId: solutionId,
      contentVersionIds: [],
      calculationHash: immutable.calculationHash,
      reportHash: immutable.reportHash,
      packagePath: immutable.packagePath,
      extraction: {},
      preflight: { ok: true },
      reviewMetadata: { manifestHash: immutable.manifestHash },
    });
    for (const kind of ['excel', 'word'] as const) {
      ensureReviewWorkingCopy({
        tenantId,
        projectId,
        submissionId,
        sourcePackagePath: immutable.packagePath,
        kind,
      });
    }
    writeReviewWorkingCopy({
      tenantId,
      projectId,
      submissionId,
      kind: 'excel',
      bytes: officeDocument('excel', 'reviewed calculation'),
    });
    writeReviewWorkingCopy({
      tenantId,
      projectId,
      submissionId,
      kind: 'word',
      bytes: officeDocument('word', 'reviewed report'),
    });
    vi.mocked(verifySession).mockResolvedValue({
      userId: reviewerId,
      username: reviewerId,
      role: 'reviewer',
      tenantId,
    } as never);
  });

  afterAll(() => {
    const artifact = getReviewReturnArtifactBySourceSubmission(tenantId, submissionId);
    if (artifact) removeUncommittedReviewReturnArtifact(artifact.packagePath);
    if (submissionPackagePath) removeUncommittedSubmissionPackage(submissionPackagePath);
    removeProjectDocumentFiles(tenantId, projectId);
  });

  it('blocks approval after either review copy changes, then returns without requiring a separate note', async () => {
    const approve = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'approve',
          submissionPackageId: submissionId,
          assigneeId: managerId,
        }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(approve.status).toBe(409);
    expect((await approve.json()).error).toContain('审核副本');
    expect(getSubmissionPackage(tenantId, submissionId)?.status).toBe('submitted');

    const returned = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'return',
          submissionPackageId: submissionId,
        }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(returned.status).toBe(200);
    expect(getSubmissionPackage(tenantId, submissionId)?.status).toBe('returned');
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('review_returned');

    const artifact = getReviewReturnArtifactBySourceSubmission(tenantId, submissionId);
    expect(artifact).not.toBeNull();
    expect(getProjectFileHashes(tenantId, projectId)).toEqual({
      calculation: artifact!.reviewedCalculationHash,
      report: artifact!.reviewedReportHash,
    });
    expect(verifyImmutableSubmissionPackage(submissionPackagePath)).toEqual({ ok: true, errors: [] });
  });
});

describe('review approval handoff', () => {
  const suffix = randomUUID();
  const tenantId = `handoff-tenant-${suffix}`;
  const projectId = `handoff-project-${suffix}`;
  const valuerId = `handoff-valuer-${suffix}`;
  const reviewerId = `handoff-reviewer-${suffix}`;
  const managerId = `handoff-manager-${suffix}`;
  const financeId = `handoff-finance-${suffix}`;
  const solutionId = `handoff-solution-${suffix}`;
  const reviewSubmissionId = `handoff-review-${suffix}`;
  let finalPackagePath = '';
  let finalSubmissionId = '';

  beforeAll(() => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, '复审移交测试机构', now);
    const insertUser = db.prepare(
      `INSERT INTO users (id, username, password_hash, role, tenant_id, created_at)
       VALUES (?, ?, 'hash', ?, ?, ?)`,
    );
    insertUser.run(valuerId, valuerId, 'valuer', tenantId, now);
    insertUser.run(reviewerId, reviewerId, 'reviewer', tenantId, now);
    insertUser.run(managerId, managerId, 'manager', tenantId, now);
    insertUser.run(financeId, financeId, 'valuer', tenantId, now);
    setUserBusinessRoles({ tenantId, userId: financeId, roles: ['finance'] });
    getUserOrganizationUnitScope(tenantId, valuerId);
    getUserOrganizationUnitScope(tenantId, reviewerId);
    db.prepare(
      `INSERT INTO projects (
        id, tenant_id, user_id, name, valuation_date, created_by, created_at, updated_at, organization_unit_id
       ) VALUES (?, ?, ?, '复审移交测试项目', '', ?, ?, ?, ?)`,
    ).run(projectId, tenantId, valuerId, valuerId, now, now, `default:${tenantId}`);
    db.prepare(
      `INSERT INTO solution_versions (
        id, tenant_id, solution_key, name, description, version_number, status,
        excel_metadata, word_metadata, contract_json, preflight_json,
        created_by, created_at, updated_at, published_by, published_at
       ) VALUES (?, ?, ?, '复审移交测试方案', '', 1, 'published', 'null', 'null', '{}', '[]', ?, ?, ?, ?, ?)`,
    ).run(solutionId, tenantId, solutionId, valuerId, now, now, valuerId, now);
    db.prepare(
      `INSERT INTO project_solution_bindings (
        project_id, tenant_id, solution_version_id, content_selection, method_selection,
        workflow_state, bound_by, bound_at, updated_at
       ) VALUES (?, ?, ?, '[]', '[]', 'review_pending', ?, ?, ?)`,
    ).run(projectId, tenantId, solutionId, valuerId, now, now);

    const calculation = validCalculationWorkbook();
    const report = officeDocument('word', 'unchanged review report');
    writeCalculationWorkbook(tenantId, projectId, calculation);
    writeOnlyOfficeReport(tenantId, projectId, report);
    const immutable = createImmutableSubmissionPackage({
      id: reviewSubmissionId,
      tenantId,
      projectId,
      stage: 'review',
      solutionVersionId: solutionId,
      contentVersionIds: [],
      calculationBytes: calculation,
      reportBytes: report,
      extraction: {},
      preflight: { ok: true },
      content: {},
      reviewMetadata: {},
    });
    createSubmissionPackage({
      id: reviewSubmissionId,
      tenantId,
      projectId,
      stage: 'review',
      actorId: valuerId,
      actorRole: 'valuer',
      assigneeId: reviewerId,
      assignedBy: valuerId,
      solutionVersionId: solutionId,
      contentVersionIds: [],
      calculationHash: immutable.calculationHash,
      reportHash: immutable.reportHash,
      packagePath: immutable.packagePath,
      extraction: {},
      preflight: { ok: true },
      reviewMetadata: { manifestHash: immutable.manifestHash },
    });
    for (const kind of ['excel', 'word'] as const) {
      ensureReviewWorkingCopy({
        tenantId,
        projectId,
        submissionId: reviewSubmissionId,
        sourcePackagePath: immutable.packagePath,
        kind,
      });
    }
    vi.mocked(verifySession).mockResolvedValue({
      userId: reviewerId,
      username: reviewerId,
      role: 'reviewer',
      tenantId,
    } as never);
  });

  afterAll(() => {
    for (const artifact of listProjectReviewReturnArtifacts(tenantId, projectId)) {
      removeUncommittedReviewReturnArtifact(artifact.packagePath);
    }
    for (const submission of listProjectSubmissionPackages(tenantId, projectId)) {
      removeUncommittedSubmissionPackage(submission.packagePath);
    }
    removeProjectDocumentFiles(tenantId, projectId);
  });

  it('moves review directly to final review and prevents the final reviewer from resubmitting a return', async () => {
    const missingAssignee = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'approve', submissionPackageId: reviewSubmissionId }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(missingAssignee.status).toBe(400);
    expect((await missingAssignee.json()).error).toBe('请选择终审人');

    const approved = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'approve',
          submissionPackageId: reviewSubmissionId,
          assigneeId: managerId,
        }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(approved.status).toBe(201);

    const submissions = listProjectSubmissionPackages(tenantId, projectId);
    const finalSubmission = submissions.find((submission) => submission.stage === 'final_review');
    finalPackagePath = finalSubmission?.packagePath ?? '';
    finalSubmissionId = finalSubmission?.id ?? '';
    expect(getSubmissionPackage(tenantId, reviewSubmissionId)?.status).toBe('approved');
    expect(finalSubmission).toMatchObject({
      status: 'submitted',
      actorId: reviewerId,
      assigneeId: managerId,
      baseCalculationHash: getSubmissionPackage(tenantId, reviewSubmissionId)?.calculationHash,
      baseReportHash: getSubmissionPackage(tenantId, reviewSubmissionId)?.reportHash,
    });
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('final_pending');
    expect(verifyImmutableSubmissionPackage(finalPackagePath)).toEqual({ ok: true, errors: [] });

    vi.mocked(verifySession).mockResolvedValue({
      userId: managerId,
      username: managerId,
      role: 'manager',
      tenantId,
    } as never);
    const returned = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'return', submissionPackageId: finalSubmissionId }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(returned.status).toBe(200);
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('final_returned');

    const managerResubmit = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'submit_final', assigneeId: managerId }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(managerResubmit.status).toBe(404);
    expect((await managerResubmit.json()).error).toBe('项目不存在');

    vi.mocked(verifySession).mockResolvedValue({
      userId: valuerId,
      username: valuerId,
      role: 'valuer',
      tenantId,
    } as never);
    const resubmitted = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'submit_final', assigneeId: managerId }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(resubmitted.status).toBe(201);
    const resubmittedFinal = listProjectSubmissionPackages(tenantId, projectId)
      .find((submission) => submission.stage === 'final_review' && submission.status === 'submitted');
    expect(resubmittedFinal).toBeDefined();

    vi.mocked(verifySession).mockResolvedValue({
      userId: managerId,
      username: managerId,
      role: 'manager',
      tenantId,
    } as never);
    const finalApproved = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'approve', submissionPackageId: resubmittedFinal!.id }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(finalApproved.status).toBe(200);
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('approved');

    upsertProjectCommercialCard({
      tenantId,
      projectId,
      actorId: valuerId,
      expectedAmountCents: 10_000,
      requireFullPaymentBeforeIssuance: true,
    });
    const managerIssue = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'issue' }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(managerIssue.status).toBe(404);
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('approved');

    vi.mocked(verifySession).mockResolvedValue({
      userId: valuerId,
      username: valuerId,
      role: 'valuer',
      tenantId,
    } as never);
    const paymentBlockedIssue = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'issue' }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(paymentBlockedIssue.status).toBe(409);
    expect((await paymentBlockedIssue.json()).error).toContain('项目尚未足额回款且未特批放行');
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('approved');

    const reportToken = createOnlyOfficeToken(
      projectId,
      `issuance-pdf:${tenantId}:${resubmittedFinal!.id}`,
    );
    const reportSource = await getIssuanceReportSource(
      new NextRequest(
        `http://localhost/api/projects/${projectId}/workflow/submissions/${resubmittedFinal!.id}`
          + `/report-source?tenant=${encodeURIComponent(tenantId)}&access=${reportToken}`,
      ),
      { params: Promise.resolve({ id: projectId, submissionId: resubmittedFinal!.id }) },
    );
    expect(reportSource.status).toBe(200);
    expect(Buffer.from(await reportSource.arrayBuffer()).equals(
      readImmutableSubmissionDocuments(resubmittedFinal!.packagePath).reportBytes,
    )).toBe(true);

    const payment = recordProjectPayment({
      tenantId,
      projectId,
      actorId: valuerId,
      amountCents: 10_000,
      receivedAt: '2026-08-22',
    });
    confirmProjectPayment({
      tenantId,
      projectId,
      paymentId: payment.id,
      actorId: financeId,
    });

    vi.mocked(convertDocxUrlToPdf).mockRejectedValueOnce(new Error('PDF 转换测试失败'));
    vi.mocked(verifySession).mockResolvedValue({
      userId: valuerId,
      username: valuerId,
      role: 'valuer',
      tenantId,
    } as never);
    const failedIssue = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'issue' }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(failedIssue.status).toBe(502);
    expect((await failedIssue.json()).error).toBe('PDF 转换测试失败');
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('approved');
    expect(listProjectSubmissionPackages(tenantId, projectId)
      .some((submission) => submission.stage === 'issuance')).toBe(false);

    const pdfBytes = Buffer.from('%PDF-1.7\nfinal approved report');
    vi.mocked(convertDocxUrlToPdf).mockResolvedValue(pdfBytes);
    const issued = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'issue' }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(issued.status).toBe(201);
    expect(issued.headers.get('content-type')).toBe('application/zip');
    const issuedZip = new PizZip(Buffer.from(await issued.arrayBuffer()));
    const prefix = `复审移交测试项目-第${resubmittedFinal!.sequence}版-终审通过`;
    const frozen = readImmutableSubmissionDocuments(resubmittedFinal!.packagePath);
    expect(issuedZip.file(`${prefix}-测算表.xlsx`)?.asNodeBuffer().equals(frozen.calculationBytes)).toBe(true);
    expect(issuedZip.file(`${prefix}-估价报告.docx`)?.asNodeBuffer().equals(frozen.reportBytes)).toBe(true);
    expect(issuedZip.file(`${prefix}-估价报告.pdf`)?.asNodeBuffer().equals(pdfBytes)).toBe(true);
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('issued');
    expect(listProjectSubmissionPackages(tenantId, projectId)[0]).toMatchObject({
      stage: 'issuance',
      status: 'issued',
      actorId: valuerId,
      baseCalculationHash: resubmittedFinal!.calculationHash,
      baseReportHash: resubmittedFinal!.reportHash,
    });
    const issuedSubmission = listProjectSubmissionPackages(tenantId, projectId)[0];
    const issuedDocuments = readImmutableSubmissionDocuments(issuedSubmission.packagePath);
    expect(issuedDocuments.pdfBytes?.equals(pdfBytes)).toBe(true);
    expect(verifyImmutableSubmissionPackage(issuedSubmission.packagePath)).toEqual({ ok: true, errors: [] });

    vi.mocked(verifySession).mockResolvedValue({
      userId: managerId,
      username: managerId,
      role: 'manager',
      tenantId,
    } as never);
    const invalidated = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'invalidate' }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(invalidated.status).toBe(200);
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('invalidated');
    expect(listProjectSubmissionPackages(tenantId, projectId)[0]).toMatchObject({
      stage: 'issuance',
      status: 'invalidated',
    });
  }, 15_000);
});
