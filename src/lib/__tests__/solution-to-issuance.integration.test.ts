import { randomUUID } from 'crypto';
import { existsSync, readFileSync, rmSync } from 'fs';
import path from 'path';

import { Document, Packer, Paragraph } from 'docx';
import * as XLSX from 'xlsx';
import { afterEach, describe, expect, it } from 'vitest';

import { getDb } from '@/lib/db/index';
import { getUserOrganizationUnitScope } from '@/lib/organization-store';
import { readCalculationWorkbook } from '@/lib/onlyoffice-calculation-store';
import { getProjectFileHashes, readProjectReport } from '@/lib/project-document-files';
import { decideWorkflowTransition } from '@/lib/project-workflow-domain';
import { createContentVersion, publishContentVersion } from '@/lib/repositories/content-version-repo';
import {
  approveReviewAndCreateFinalSubmission,
  bindProjectSolution,
  createSubmissionAndTransition,
  getProjectSolutionBinding,
  listProjectSubmissionPackages,
  listProjectWorkflowEvents,
  updateSubmissionAndTransition,
} from '@/lib/repositories/project-workflow-repo';
import { createSolutionVersion, publishSolutionVersion } from '@/lib/repositories/solution-version-repo';
import {
  initializeProjectFilesFromSolution,
  publishSolutionFiles,
  saveDraftSolutionAsset,
} from '@/lib/solution-file-store';
import {
  createImmutableSubmissionPackage,
  removeUncommittedSubmissionPackage,
  verifyImmutableSubmissionPackage,
} from '@/lib/submission-package-store';
import { preflightWorkbook } from '@/lib/xlsx-output-contract';

interface CreatedFixture {
  tenantId: string;
  projectId: string;
  packagePaths: string[];
}

const fixtures: CreatedFixture[] = [];

function workbookBytes(): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['key', 'type', 'value', 'required', 'label'],
    ['SV_RESULT_PRICE', 'scalar', 12800, true, 'Unit price'],
  ]), '_SmartVal');
  return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
}

async function reportTemplateBytes(): Promise<Buffer> {
  return Packer.toBuffer(new Document({
    sections: [{ children: [new Paragraph('SmartVal integration report')] }],
  }));
}

afterEach(() => {
  for (const fixture of fixtures.splice(0)) {
    for (const packagePath of fixture.packagePaths) {
      if (existsSync(path.resolve(process.cwd(), packagePath))) {
        removeUncommittedSubmissionPackage(packagePath);
      }
    }
    rmSync(path.join(process.cwd(), 'data', 'documents', fixture.tenantId), { recursive: true, force: true });
    rmSync(path.join(process.cwd(), 'data', 'solutions', fixture.tenantId), { recursive: true, force: true });
    const db = getDb();
    db.prepare('DELETE FROM workflow_events WHERE tenant_id = ?').run(fixture.tenantId);
    db.prepare('DELETE FROM review_issues WHERE tenant_id = ?').run(fixture.tenantId);
    db.prepare('DELETE FROM submission_packages WHERE tenant_id = ?').run(fixture.tenantId);
    db.prepare('DELETE FROM project_solution_bindings WHERE tenant_id = ?').run(fixture.tenantId);
    db.prepare('DELETE FROM projects WHERE tenant_id = ?').run(fixture.tenantId);
    db.prepare('DELETE FROM content_versions WHERE tenant_id = ?').run(fixture.tenantId);
    db.prepare('DELETE FROM solution_versions WHERE tenant_id = ?').run(fixture.tenantId);
    db.prepare('DELETE FROM users WHERE tenant_id = ?').run(fixture.tenantId);
    db.prepare('DELETE FROM tenants WHERE id = ?').run(fixture.tenantId);
  }
});

describe('solution-to-issuance integration', () => {
  it('freezes the published solution, project files, and approvals into three verifiable packages', async () => {
    const suffix = randomUUID();
    const tenantId = `issuance-tenant-${suffix}`;
    const projectId = `issuance-project-${suffix}`;
    const valuerId = `issuance-valuer-${suffix}`;
    const reviewerId = `issuance-reviewer-${suffix}`;
    const managerId = `issuance-manager-${suffix}`;
    const packagePaths: string[] = [];
    fixtures.push({ tenantId, projectId, packagePaths });

    const db = getDb();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, 'Issuance integration tenant', now);
    const insertUser = db.prepare(
      'INSERT INTO users (id, tenant_id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    );
    insertUser.run(valuerId, tenantId, valuerId, 'hash', 'valuer', now);
    insertUser.run(reviewerId, tenantId, reviewerId, 'hash', 'reviewer', now);
    insertUser.run(managerId, tenantId, managerId, 'hash', 'manager', now);
    getUserOrganizationUnitScope(tenantId, valuerId);
    getUserOrganizationUnitScope(tenantId, reviewerId);
    db.prepare(
      `INSERT INTO projects (id, tenant_id, user_id, name, valuation_date, created_by, created_at, updated_at, organization_unit_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(projectId, tenantId, valuerId, 'Issuance integration project', '2026-07-19', valuerId, now, now, `default:${tenantId}`);

    const solutionDraft = createSolutionVersion(tenantId, {
      name: 'Issuance integration solution',
      createdBy: managerId,
    });
    const excelDraft = saveDraftSolutionAsset(
      tenantId,
      solutionDraft.id,
      'excel',
      'calculation.xlsx',
      workbookBytes(),
    );
    const wordDraft = saveDraftSolutionAsset(
      tenantId,
      solutionDraft.id,
      'word',
      'report.docx',
      await reportTemplateBytes(),
    );
    const publishedFiles = publishSolutionFiles(tenantId, solutionDraft.id, excelDraft, wordDraft);
    const solution = publishSolutionVersion(tenantId, solutionDraft.id, managerId, {
      excel: publishedFiles.excel,
      word: publishedFiles.word,
      contract: publishedFiles.contract,
      preflightRules: publishedFiles.preflight,
    });
    const contentDraft = createContentVersion(tenantId, {
      contentKey: 'CONTENT_MARKET_ANALYSIS',
      title: 'Market analysis',
      category: 'market',
      body: 'Stable published content',
      createdBy: managerId,
    });
    const content = publishContentVersion(tenantId, contentDraft.id, managerId);

    bindProjectSolution({
      tenantId,
      projectId,
      projectOwnerId: valuerId,
      solutionVersionId: solution.id,
      contentVersionIds: [content.id],
      boundBy: valuerId,
    });
    initializeProjectFilesFromSolution({
      tenantId,
      projectId,
      solutionVersionId: solution.id,
      excel: publishedFiles.excel,
      word: publishedFiles.word,
    });

    const calculationBytes = readCalculationWorkbook(tenantId, projectId);
    const reportBytes = readProjectReport(tenantId, projectId);
    const { extraction, preflight } = preflightWorkbook(calculationBytes);
    expect(preflight.ok).toBe(true);
    expect(extraction.scalars.SV_RESULT_PRICE).toBe(12800);
    expect(getProjectFileHashes(tenantId, projectId)).toEqual({
      calculation: publishedFiles.excel.sha256,
      report: publishedFiles.word.sha256,
    });

    const freeze = (input: {
      stage: 'review' | 'final_review' | 'issuance';
      action: 'submit_review' | 'submit_final' | 'issue';
      actorId: string;
      actorRole: 'valuer' | 'manager';
      assigneeId?: string;
      expectedState: 'working' | 'approved';
      nextState: 'review_pending' | 'final_pending' | 'issued';
      status?: 'submitted' | 'issued';
      base?: { calculationHash: string; reportHash: string };
      reviewMetadata?: Record<string, unknown>;
    }) => {
      const id = randomUUID();
      const reviewMetadata = { action: input.action, ...input.reviewMetadata };
      const files = createImmutableSubmissionPackage({
        id,
        tenantId,
        projectId,
        stage: input.stage,
        solutionVersionId: solution.id,
        contentVersionIds: [content.id],
        calculationBytes,
        reportBytes,
        extraction,
        preflight,
        content: { [content.contentKey]: content.body },
        reviewMetadata,
      });
      packagePaths.push(files.packagePath);
      const result = createSubmissionAndTransition({
        submission: {
          id,
          tenantId,
          projectId,
          stage: input.stage,
          status: input.status,
          actorId: input.actorId,
          actorRole: input.actorRole,
          assigneeId: input.assigneeId,
          solutionVersionId: solution.id,
          contentVersionIds: [content.id],
          calculationHash: files.calculationHash,
          reportHash: files.reportHash,
          baseCalculationHash: input.base?.calculationHash ?? null,
          baseReportHash: input.base?.reportHash ?? null,
          packagePath: files.packagePath,
          extraction,
          preflight,
          reviewMetadata: { ...reviewMetadata, manifestHash: files.manifestHash },
        },
        expectedState: input.expectedState,
        nextState: input.nextState,
        eventType: input.action,
      });
      expect(verifyImmutableSubmissionPackage(files.packagePath)).toEqual({ ok: true, errors: [] });
      return result.submission;
    };

    const reviewDecision = decideWorkflowTransition({ state: 'working' }, 'submit_review');
    const review = freeze({
      stage: reviewDecision.submissionStage!,
      action: 'submit_review',
      actorId: valuerId,
      actorRole: 'valuer',
      assigneeId: reviewerId,
      expectedState: 'working',
      nextState: reviewDecision.nextState as 'review_pending',
    });
    const finalReviewId = randomUUID();
    const finalReviewMetadata = {
      action: 'approve_review_submit_final',
      sourceReviewSubmissionPackageId: review.id,
    };
    const finalReviewFiles = createImmutableSubmissionPackage({
      id: finalReviewId,
      tenantId,
      projectId,
      stage: 'final_review',
      solutionVersionId: solution.id,
      contentVersionIds: [content.id],
      calculationBytes,
      reportBytes,
      extraction,
      preflight,
      content: { [content.contentKey]: content.body },
      reviewMetadata: finalReviewMetadata,
    });
    packagePaths.push(finalReviewFiles.packagePath);
    const finalReview = approveReviewAndCreateFinalSubmission({
      tenantId,
      reviewSubmissionPackageId: review.id,
      finalSubmission: {
        id: finalReviewId,
        tenantId,
        projectId,
        stage: 'final_review',
        actorId: reviewerId,
        actorRole: 'reviewer',
        assigneeId: managerId,
        assignedBy: reviewerId,
        solutionVersionId: solution.id,
        contentVersionIds: [content.id],
        calculationHash: finalReviewFiles.calculationHash,
        reportHash: finalReviewFiles.reportHash,
        baseCalculationHash: review.calculationHash,
        baseReportHash: review.reportHash,
        packagePath: finalReviewFiles.packagePath,
        extraction,
        preflight,
        reviewMetadata: { ...finalReviewMetadata, manifestHash: finalReviewFiles.manifestHash },
      },
      actorId: reviewerId,
      actorRole: 'reviewer',
    });
    expect(verifyImmutableSubmissionPackage(finalReviewFiles.packagePath)).toEqual({ ok: true, errors: [] });
    const finalReviewSubmission = finalReview.submission;
    const finalApprovalDecision = decideWorkflowTransition(
      { state: 'final_pending', reviewStage: 'final_review' },
      'approve',
    );
    updateSubmissionAndTransition({
      tenantId,
      submissionPackageId: finalReviewSubmission.id,
      expectedStatus: 'submitted',
      nextStatus: 'approved',
      expectedState: 'final_pending',
      nextState: finalApprovalDecision.nextState,
      actorId: managerId,
      actorRole: 'manager',
      eventType: 'approve',
    });

    const hashes = getProjectFileHashes(tenantId, projectId);
    const finalApprovalEvent = [...listProjectWorkflowEvents(tenantId, projectId)].reverse()
      .find((event) => event.eventType === 'approve'
        && event.submissionPackageId === finalReviewSubmission.id
        && event.toState === 'approved');
    expect(finalApprovalEvent).toBeDefined();
    const finalApprovalProvenance = {
      submissionPackageId: finalReviewSubmission.id,
      approvedBy: finalApprovalEvent!.actorId,
      approvedAt: finalApprovalEvent!.createdAt,
      calculationHash: finalReviewSubmission.calculationHash,
      reportHash: finalReviewSubmission.reportHash,
    };
    const issueDecision = decideWorkflowTransition({
      state: 'approved',
      currentHashes: hashes,
      approvedHashes: {
        calculation: finalReviewSubmission.calculationHash,
        report: finalReviewSubmission.reportHash,
      },
    }, 'issue');
    const issuance = freeze({
      stage: issueDecision.submissionStage!,
      action: 'issue',
      actorId: managerId,
      actorRole: 'manager',
      expectedState: 'approved',
      nextState: issueDecision.nextState as 'issued',
      status: 'issued',
      base: finalReviewSubmission,
      reviewMetadata: { finalApproval: finalApprovalProvenance },
    });

    const submissions = listProjectSubmissionPackages(tenantId, projectId).reverse();
    expect(submissions.map(({ sequence, stage, status }) => ({ sequence, stage, status }))).toEqual([
      { sequence: 1, stage: 'review', status: 'approved' },
      { sequence: 2, stage: 'final_review', status: 'approved' },
      { sequence: 3, stage: 'issuance', status: 'issued' },
    ]);
    expect(submissions[2].baseCalculationHash).toBe(submissions[1].calculationHash);
    expect(submissions[2].baseReportHash).toBe(submissions[1].reportHash);
    expect(issuance.reviewMetadata).toEqual(expect.objectContaining({
      finalApproval: finalApprovalProvenance,
    }));
    expect(JSON.parse(readFileSync(
      path.join(process.cwd(), issuance.packagePath, 'review.json'),
      'utf8',
    ))).toEqual({ action: 'issue', finalApproval: finalApprovalProvenance });
    expect(getProjectSolutionBinding(tenantId, projectId)?.workflowState).toBe('issued');
    expect(listProjectWorkflowEvents(tenantId, projectId).map((event) => event.eventType)).toEqual(
      expect.arrayContaining(['submit_review', 'approve', 'issue']),
    );
    expect(readFileSync(path.join(process.cwd(), submissions[2].packagePath, 'calculation.xlsx'))
      .equals(calculationBytes)).toBe(true);
    expect(readFileSync(path.join(process.cwd(), submissions[2].packagePath, 'report.docx'))
      .equals(reportBytes)).toBe(true);
  }, 15_000);
});
