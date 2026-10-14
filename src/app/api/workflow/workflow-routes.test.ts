import { randomUUID } from 'crypto';
import { NextRequest } from 'next/server';
import PizZip from 'pizzip';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { verifySession } from '@/lib/auth/session';
import { getDb } from '@/lib/db/index';
import { getUserOrganizationUnitScope } from '@/lib/organization-store';
import {
  createReviewReturnArtifact,
  createSubmissionPackage,
  getSubmissionPackage,
} from '@/lib/repositories/project-workflow-repo';
import {
  createImmutableReviewReturnArtifact,
  removeUncommittedReviewReturnArtifact,
} from '@/lib/review-artifact-store';
import {
  createImmutableSubmissionPackage,
  removeUncommittedSubmissionPackage,
} from '@/lib/submission-package-store';
import { GET as getAssignees } from './assignees/route';
import { GET as getTasks } from './tasks/route';
import { PATCH as assignSubmission } from '../projects/[id]/workflow/assignment/route';
import { GET as getProjectWorkflow } from '../projects/[id]/workflow/route';
import { GET as downloadSubmission } from '../projects/[id]/workflow/submissions/[submissionId]/download/route';
import { GET as downloadReviewReturn } from '../projects/[id]/workflow/review-returns/[artifactId]/download/route';

vi.mock('@/lib/auth/session', () => ({
  verifySession: vi.fn(),
}));

describe('assigned workflow routes', () => {
  const suffix = randomUUID();
  const tenantId = `route-tenant-${suffix}`;
  const valuerId = `route-valuer-${suffix}`;
  const reviewerId = `route-reviewer-${suffix}`;
  const managerId = `route-manager-${suffix}`;
  const otherValuerId = `route-other-valuer-${suffix}`;
  const projectId = `route-project-${suffix}`;
  const solutionId = `route-solution-${suffix}`;
  let submissionId = '';
  let immutablePackagePath = '';
  let reviewReturnArtifactId = '';
  let reviewReturnPackagePath = '';

  function officeDocument(kind: 'excel' | 'word', value: string): Buffer {
    const zip = new PizZip();
    zip.file(kind === 'excel' ? 'xl/workbook.xml' : 'word/document.xml', value);
    return zip.generate({ type: 'nodebuffer' });
  }

  beforeEach(() => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare('INSERT OR IGNORE INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, '路由测试机构', now);
    const insertUser = db.prepare(
      `INSERT OR IGNORE INTO users (id, username, password_hash, role, tenant_id, created_at)
       VALUES (?, ?, 'hash', ?, ?, ?)`,
    );
    insertUser.run(valuerId, valuerId, 'valuer', tenantId, now);
    insertUser.run(reviewerId, reviewerId, 'reviewer', tenantId, now);
    insertUser.run(managerId, managerId, 'manager', tenantId, now);
    insertUser.run(otherValuerId, otherValuerId, 'valuer', tenantId, now);
    getUserOrganizationUnitScope(tenantId, valuerId);
    getUserOrganizationUnitScope(tenantId, reviewerId);
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run('张作业', valuerId);
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run('李复审', reviewerId);
    db.prepare('UPDATE users SET display_name = ? WHERE id = ?').run('王终审', managerId);
    db.prepare(
      `INSERT OR IGNORE INTO projects (
        id, tenant_id, user_id, name, project_number, valuation_date, created_by, created_at, updated_at, organization_unit_id
       ) VALUES (?, ?, ?, '路由测试项目', 'ROUTE-001', '', ?, ?, ?, ?)`,
    ).run(projectId, tenantId, valuerId, valuerId, now, now, `default:${tenantId}`);
    db.prepare(
      `INSERT OR IGNORE INTO solution_versions (
        id, tenant_id, solution_key, name, description, version_number, status,
        excel_metadata, word_metadata, contract_json, preflight_json,
        created_by, created_at, updated_at, published_by, published_at
       ) VALUES (?, ?, ?, '测试方案', '', 1, 'published', 'null', 'null', '{}', '[]', ?, ?, ?, ?, ?)`,
    ).run(solutionId, tenantId, solutionId, valuerId, now, now, valuerId, now);
    db.prepare(
      `INSERT OR IGNORE INTO project_solution_bindings (
        project_id, tenant_id, solution_version_id, content_selection, method_selection,
        workflow_state, bound_by, bound_at, updated_at
       ) VALUES (?, ?, ?, '[]', '[]', 'review_pending', ?, ?, ?)`,
    ).run(projectId, tenantId, solutionId, valuerId, now, now);
    if (!submissionId) {
      submissionId = createSubmissionPackage({
        tenantId,
        projectId,
        stage: 'review',
        actorId: valuerId,
        actorRole: 'valuer',
        assigneeId: reviewerId,
        solutionVersionId: solutionId,
        contentVersionIds: [],
        calculationHash: 'route-calculation',
        reportHash: 'route-report',
        packagePath: 'route/package',
        extraction: {},
        preflight: { ok: true },
      }).id;
    }
    if (!immutablePackagePath) {
      const immutablePackage = createImmutableSubmissionPackage({
        id: submissionId,
        tenantId,
        projectId,
        stage: 'review',
        solutionVersionId: solutionId,
        contentVersionIds: [],
        calculationBytes: Buffer.from('route frozen calculation'),
        reportBytes: Buffer.from('route frozen report'),
        extraction: {},
        preflight: { ok: true },
        content: {},
        reviewMetadata: {},
      });
      immutablePackagePath = immutablePackage.packagePath;
      db.prepare(
        `UPDATE submission_packages
         SET calculation_hash = ?, report_hash = ?, package_path = ?, review_metadata = ?
         WHERE id = ?`,
      ).run(
        immutablePackage.calculationHash,
        immutablePackage.reportHash,
        immutablePackage.packagePath,
        JSON.stringify({ manifestHash: immutablePackage.manifestHash }),
        submissionId,
      );
    }
    if (!reviewReturnArtifactId) {
      const source = getSubmissionPackage(tenantId, submissionId)!;
      reviewReturnArtifactId = randomUUID();
      const reviewedAt = new Date().toISOString();
      const reviewReturn = createImmutableReviewReturnArtifact({
        id: reviewReturnArtifactId,
        tenantId,
        projectId,
        sourceSubmissionPackageId: submissionId,
        stage: 'review',
        reviewerId,
        baseCalculationHash: source.calculationHash,
        baseReportHash: source.reportHash,
        calculationBytes: officeDocument('excel', 'reviewed calculation'),
        reportBytes: officeDocument('word', 'reviewed report'),
        reviewedAt,
      });
      reviewReturnPackagePath = reviewReturn.packagePath;
      createReviewReturnArtifact({
        id: reviewReturnArtifactId,
        tenantId,
        projectId,
        sourceSubmissionPackageId: submissionId,
        stage: 'review',
        reviewerId,
        baseCalculationHash: reviewReturn.baseCalculationHash,
        baseReportHash: reviewReturn.baseReportHash,
        reviewedCalculationHash: reviewReturn.reviewedCalculationHash,
        reviewedReportHash: reviewReturn.reviewedReportHash,
        manifestHash: reviewReturn.manifestHash,
        packagePath: reviewReturn.packagePath,
        reviewedAt,
      });
    }
  });

  afterAll(() => {
    if (immutablePackagePath) removeUncommittedSubmissionPackage(immutablePackagePath);
    if (reviewReturnPackagePath) removeUncommittedReviewReturnArtifact(reviewReturnPackagePath);
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('returns stage-eligible candidates and only the signed-in reviewer tasks', async () => {
    vi.mocked(verifySession).mockResolvedValue({
      userId: valuerId,
      username: valuerId,
      role: 'valuer',
      tenantId,
    } as never);
    const assigneeResponse = await getAssignees(new NextRequest(
      `http://localhost/api/workflow/assignees?projectId=${projectId}&stage=review`,
    ));
    expect(assigneeResponse.status).toBe(200);
    expect((await assigneeResponse.json()).assignees).toEqual([
      expect.objectContaining({
        id: reviewerId,
        username: reviewerId,
        displayName: '李复审',
        role: 'reviewer',
      }),
    ]);

    vi.mocked(verifySession).mockResolvedValue({
      userId: reviewerId,
      username: reviewerId,
      role: 'reviewer',
      tenantId,
    } as never);
    const finalAssigneeResponse = await getAssignees(new NextRequest(
      `http://localhost/api/workflow/assignees?projectId=${projectId}&stage=final_review`,
    ));
    expect(finalAssigneeResponse.status).toBe(200);
    expect((await finalAssigneeResponse.json()).assignees).toEqual([
      expect.objectContaining({
        id: managerId,
        username: managerId,
        displayName: '王终审',
        role: 'manager',
      }),
    ]);

    const taskResponse = await getTasks(new NextRequest('http://localhost/api/workflow/tasks'));
    expect(taskResponse.status).toBe(200);
    expect((await taskResponse.json()).tasks).toEqual([
      expect.objectContaining({
        submissionPackageId: submissionId,
        projectId,
        assigneeId: reviewerId,
        submittedByUsername: valuerId,
        submittedByDisplayName: '张作业',
        assigneeUsername: reviewerId,
        assigneeDisplayName: '李复审',
      }),
    ]);
  });

  it('includes display names and accounts in project workflow history', async () => {
    vi.mocked(verifySession).mockResolvedValue({
      userId: reviewerId,
      username: reviewerId,
      role: 'reviewer',
      tenantId,
    } as never);

    const response = await getProjectWorkflow(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow`),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.submissions).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: submissionId,
        actorUsername: valuerId,
        actorDisplayName: '张作业',
        assigneeUsername: reviewerId,
        assigneeDisplayName: '李复审',
      }),
    ]));
    expect(body.reviewReturns).toEqual(expect.arrayContaining([
      expect.objectContaining({
        id: reviewReturnArtifactId,
        reviewerUsername: reviewerId,
        reviewerDisplayName: '李复审',
      }),
    ]));
    expect(body.events).toEqual(expect.arrayContaining([
      expect.objectContaining({
        actorUsername: valuerId,
        actorDisplayName: '张作业',
      }),
    ]));
  });

  it('lets the original submitter assign an existing unassigned task', async () => {
    getDb().prepare(
      'UPDATE submission_packages SET assignee_id = NULL, assigned_by = NULL, assigned_at = NULL WHERE id = ?',
    ).run(submissionId);
    vi.mocked(verifySession).mockResolvedValue({
      userId: valuerId,
      username: valuerId,
      role: 'valuer',
      tenantId,
    } as never);
    const response = await assignSubmission(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/assignment`, {
        method: 'PATCH',
        body: JSON.stringify({ submissionPackageId: submissionId, assigneeId: reviewerId }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(response.status).toBe(200);
    expect((await response.json()).submission).toEqual(
      expect.objectContaining({ assigneeId: reviewerId, assignedBy: valuerId }),
    );
  });

  it('downloads the exact frozen Excel and Word files for an authorized reviewer', async () => {
    vi.mocked(verifySession).mockResolvedValue({
      userId: reviewerId,
      username: reviewerId,
      role: 'reviewer',
      tenantId,
    } as never);
    const response = await downloadSubmission(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/submissions/${submissionId}/download`),
      { params: Promise.resolve({ id: projectId, submissionId }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/zip');
    const zip = new PizZip(Buffer.from(await response.arrayBuffer()));
    expect(zip.file('路由测试项目-第1版-复审-提交-测算表.xlsx')?.asText())
      .toBe('route frozen calculation');
    expect(zip.file('路由测试项目-第1版-复审-提交-估价报告.docx')?.asText())
      .toBe('route frozen report');
  });

  it('re-downloads the exact stored issuance PDF without conversion', async () => {
    const issuanceId = randomUUID();
    const pdfBytes = Buffer.from('%PDF-1.7\nstored issuance');
    const immutable = createImmutableSubmissionPackage({
      id: issuanceId,
      tenantId,
      projectId,
      stage: 'issuance',
      solutionVersionId: solutionId,
      contentVersionIds: [],
      calculationBytes: Buffer.from('issued calculation'),
      reportBytes: Buffer.from('issued report'),
      pdfBytes,
      extraction: {},
      preflight: { ok: true },
      content: {},
      reviewMetadata: {},
    });
    try {
      createSubmissionPackage({
        id: issuanceId,
        tenantId,
        projectId,
        stage: 'issuance',
        status: 'issued',
        actorId: valuerId,
        actorRole: 'valuer',
        solutionVersionId: solutionId,
        contentVersionIds: [],
        calculationHash: immutable.calculationHash,
        reportHash: immutable.reportHash,
        packagePath: immutable.packagePath,
        extraction: {},
        preflight: { ok: true },
        reviewMetadata: { manifestHash: immutable.manifestHash },
      });
      vi.mocked(verifySession).mockResolvedValue({
        userId: valuerId,
        username: valuerId,
        role: 'valuer',
        tenantId,
      } as never);
      const response = await downloadSubmission(
        new NextRequest(`http://localhost/api/projects/${projectId}/workflow/submissions/${issuanceId}/download`),
        { params: Promise.resolve({ id: projectId, submissionId: issuanceId }) },
      );
      expect(response.status).toBe(200);
      const zip = new PizZip(Buffer.from(await response.arrayBuffer()));
      expect(zip.file(/\.pdf$/)[0]?.asNodeBuffer().equals(pdfBytes)).toBe(true);
    } finally {
      getDb().prepare('DELETE FROM submission_packages WHERE id = ?').run(issuanceId);
      removeUncommittedSubmissionPackage(immutable.packagePath);
    }
  });

  it('rejects a legacy issuance package that has no stored PDF', async () => {
    const issuanceId = randomUUID();
    const immutable = createImmutableSubmissionPackage({
      id: issuanceId,
      tenantId,
      projectId,
      stage: 'issuance',
      solutionVersionId: solutionId,
      contentVersionIds: [],
      calculationBytes: Buffer.from('legacy calculation'),
      reportBytes: Buffer.from('legacy report'),
      extraction: {},
      preflight: { ok: true },
      content: {},
      reviewMetadata: {},
    });
    try {
      createSubmissionPackage({
        id: issuanceId,
        tenantId,
        projectId,
        stage: 'issuance',
        status: 'issued',
        actorId: valuerId,
        actorRole: 'valuer',
        solutionVersionId: solutionId,
        contentVersionIds: [],
        calculationHash: immutable.calculationHash,
        reportHash: immutable.reportHash,
        packagePath: immutable.packagePath,
        extraction: {},
        preflight: { ok: true },
        reviewMetadata: { manifestHash: immutable.manifestHash },
      });
      vi.mocked(verifySession).mockResolvedValue({
        userId: valuerId,
        username: valuerId,
        role: 'valuer',
        tenantId,
      } as never);
      const response = await downloadSubmission(
        new NextRequest(`http://localhost/api/projects/${projectId}/workflow/submissions/${issuanceId}/download`),
        { params: Promise.resolve({ id: projectId, submissionId: issuanceId }) },
      );
      expect(response.status).toBe(409);
      expect((await response.json()).error).toContain('历史出具版本未保存原始 PDF');
    } finally {
      getDb().prepare('DELETE FROM submission_packages WHERE id = ?').run(issuanceId);
      removeUncommittedSubmissionPackage(immutable.packagePath);
    }
  });

  it('does not expose a submission download to another valuer', async () => {
    vi.mocked(verifySession).mockResolvedValue({
      userId: otherValuerId,
      username: otherValuerId,
      role: 'valuer',
      tenantId,
    } as never);
    const response = await downloadSubmission(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/submissions/${submissionId}/download`),
      { params: Promise.resolve({ id: projectId, submissionId }) },
    );

    expect(response.status).toBe(404);
  });

  it('downloads the immutable Word and Excel from a review return artifact', async () => {
    vi.mocked(verifySession).mockResolvedValue({
      userId: reviewerId,
      username: reviewerId,
      role: 'reviewer',
      tenantId,
    } as never);
    const response = await downloadReviewReturn(
      new NextRequest(
        `http://localhost/api/projects/${projectId}/workflow/review-returns/${reviewReturnArtifactId}/download`,
      ),
      { params: Promise.resolve({ id: projectId, artifactId: reviewReturnArtifactId }) },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('application/zip');
    const zip = new PizZip(Buffer.from(await response.arrayBuffer()));
    expect(zip.file('路由测试项目-第1版-复审-退回-测算表.xlsx')).not.toBeNull();
    expect(zip.file('路由测试项目-第1版-复审-退回-估价报告.docx')).not.toBeNull();
  });
});
