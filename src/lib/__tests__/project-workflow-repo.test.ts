import { randomUUID } from 'crypto';
import { describe, expect, it } from 'vitest';

import { getDb } from '@/lib/db/index';
import { createProject } from '@/lib/repositories/project-repo';
import { generateMethodProfiles } from '@/lib/solution-contract';
import {
  createProjectFromSolutionProfile,
  initializeProjectSolutionBinding,
} from '@/lib/project-solution-initializer';
import {
  approveReviewAndCreateFinalSubmission,
  assertProjectWorkflowAccess,
  bindProjectSolution,
  createReviewReturnArtifact,
  createSubmissionAndTransition,
  getProjectSolutionBinding,
  getReviewReturnArtifactBySourceSubmission,
  getSubmissionPackage,
  isProjectWorkflowOwner,
  listProjectReviewReturnArtifacts,
  listProjectWorkflowSummaries,
  removeInitialProjectSolutionBinding,
  returnSubmissionWithArtifactAndCreateIssues,
  updateSubmissionAndTransition,
} from '@/lib/repositories/project-workflow-repo';

function fixture() {
  const db = getDb();
  const suffix = randomUUID();
  const tenantId = `tenant-${suffix}`;
  const userId = `valuer-${suffix}`;
  const reviewerId = `reviewer-${suffix}`;
  const managerId = `manager-${suffix}`;
  const projectId = `project-${suffix}`;
  const solutionId = `solution-${suffix}`;
  const now = new Date().toISOString();
  db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantId, 'Tenant', now);
  db.prepare('INSERT INTO users (id, tenant_id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(userId, tenantId, userId, 'hash', 'valuer', now);
  db.prepare('INSERT INTO users (id, tenant_id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(reviewerId, tenantId, reviewerId, 'hash', 'reviewer', now);
  db.prepare('INSERT INTO users (id, tenant_id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .run(managerId, tenantId, managerId, 'hash', 'manager', now);
  createProject(tenantId, userId, {
    id: projectId,
    tenantId,
    userId,
    name: 'Project',
    projectType: 'market-value',
    valuationDate: '2026-07-18',
    propertyType: '住宅',
    gfa: 100,
    address: 'Beijing',
    valuationMethods: [],
    salesAnchors: {},
    salesResult: { unitPrice: null, totalValue: null },
    valuationConclusion: { methodWeights: {}, finalUnitPrice: null, finalTotalPrice: null, finalTotalPriceWan: null, buildingArea: null, activeMethods: [] },
    extractedMetrics: {},
    customFields: [],
    status: { isDirty: false, reportGeneratedAt: null },
    basicInfo: {},
    createdBy: userId,
    createdAt: now,
    updatedAt: now,
  });
  db.prepare(`INSERT INTO solution_versions (
      id, tenant_id, solution_key, name, description, version_number, status,
      excel_metadata, word_metadata, contract_json, preflight_json,
      created_by, created_at, updated_at, published_by, published_at
    ) VALUES (?, ?, ?, ?, '', 1, 'published', 'null', 'null', '{}', '[]', ?, ?, ?, ?, ?)`)
    .run(solutionId, tenantId, solutionId, 'Solution', userId, now, now, userId, now);
  bindProjectSolution({ tenantId, projectId, projectOwnerId: userId, solutionVersionId: solutionId, contentVersionIds: [], boundBy: userId });
  return { tenantId, userId, reviewerId, managerId, projectId, solutionId };
}

describe('project workflow repository', () => {
  it('approves review and creates the assigned final-review submission atomically', () => {
    const f = fixture();
    const reviewSubmission = createSubmissionAndTransition({
      submission: {
        tenantId: f.tenantId,
        projectId: f.projectId,
        stage: 'review',
        actorId: f.userId,
        actorRole: 'valuer',
        assigneeId: f.reviewerId,
        solutionVersionId: f.solutionId,
        contentVersionIds: [],
        calculationHash: 'review-calculation',
        reportHash: 'review-report',
        packagePath: 'data/documents/review-package',
        extraction: {},
        preflight: { ok: true },
      },
      expectedState: 'working',
      nextState: 'review_pending',
      eventType: 'submit_review',
    }).submission;

    const result = approveReviewAndCreateFinalSubmission({
      tenantId: f.tenantId,
      reviewSubmissionPackageId: reviewSubmission.id,
      finalSubmission: {
        tenantId: f.tenantId,
        projectId: f.projectId,
        stage: 'final_review',
        actorId: f.reviewerId,
        actorRole: 'reviewer',
        assigneeId: f.managerId,
        assignedBy: f.reviewerId,
        solutionVersionId: f.solutionId,
        contentVersionIds: [],
        calculationHash: reviewSubmission.calculationHash,
        reportHash: reviewSubmission.reportHash,
        baseCalculationHash: reviewSubmission.calculationHash,
        baseReportHash: reviewSubmission.reportHash,
        packagePath: 'data/documents/final-package',
        extraction: {},
        preflight: { ok: true },
      },
      actorId: f.reviewerId,
      actorRole: 'reviewer',
    });

    expect(result.reviewSubmission.status).toBe('approved');
    expect(result.submission).toMatchObject({
      stage: 'final_review',
      status: 'submitted',
      actorId: f.reviewerId,
      assigneeId: f.managerId,
    });
    expect(result.binding.workflowState).toBe('final_pending');
  });

  it('distinguishes initial work from a review-approved project in list summaries', () => {
    const f = fixture();
    expect(listProjectWorkflowSummaries(f.tenantId, [f.projectId]).get(f.projectId)).toEqual({
      workflowState: 'working',
      hasApprovedReview: false,
    });

    const submitted = createSubmissionAndTransition({
      submission: {
        tenantId: f.tenantId,
        projectId: f.projectId,
        stage: 'review',
        actorId: f.userId,
        actorRole: 'valuer',
        assigneeId: f.reviewerId,
        solutionVersionId: f.solutionId,
        contentVersionIds: [],
        calculationHash: 'calculation-hash',
        reportHash: 'report-hash',
        packagePath: 'data/documents/list-summary-package',
        extraction: {},
        preflight: { ok: true },
      },
      expectedState: 'working',
      nextState: 'review_pending',
      eventType: 'submit_review',
    });
    updateSubmissionAndTransition({
      tenantId: f.tenantId,
      submissionPackageId: submitted.submission.id,
      expectedStatus: 'submitted',
      nextStatus: 'approved',
      expectedState: 'review_pending',
      nextState: 'working',
      actorId: f.reviewerId,
      actorRole: 'reviewer',
      eventType: 'approve',
    });

    expect(listProjectWorkflowSummaries(f.tenantId, [f.projectId]).get(f.projectId)).toEqual({
      workflowState: 'working',
      hasApprovedReview: true,
    });
  });

  it('removes a valuer-owned project when create-and-initialize fails', () => {
    const f = fixture();
    const projectId = `failed-project-${randomUUID()}`;
    const now = new Date().toISOString();
    const missing = {
      fileName: 'missing.xlsx',
      storagePath: `data/solutions/${f.tenantId}/missing.xlsx`,
      sha256: 'a'.repeat(64),
      size: 1,
    };
    expect(() => createProjectFromSolutionProfile({
      tenantId: f.tenantId,
      userId: f.userId,
      project: {
        id: projectId,
        tenantId: f.tenantId,
        userId: f.userId,
        name: 'Failed project',
        projectType: 'market-value',
        valuationDate: '',
        propertyType: '',
        gfa: null,
        address: '',
        valuationMethods: [],
        salesAnchors: {},
        salesResult: { unitPrice: null, totalValue: null },
        valuationConclusion: { methodWeights: {}, finalUnitPrice: null, finalTotalPrice: null, finalTotalPriceWan: null, buildingArea: null, activeMethods: [] },
        extractedMetrics: {},
        customFields: [],
        status: { isDirty: false, reportGeneratedAt: null },
        basicInfo: {},
        createdBy: f.userId,
        createdAt: now,
        updatedAt: now,
      },
      solutionVersionId: f.solutionId,
      contentVersionIds: [],
      excel: missing,
      word: { ...missing, fileName: 'missing.docx' },
    })).toThrow();
    expect(getDb().prepare('SELECT 1 FROM projects WHERE id = ?').get(projectId)).toBeUndefined();
    expect(getProjectSolutionBinding(f.tenantId, projectId)).toBeNull();
  });

  it('removes an initial binding when project file initialization fails', () => {
    const f = fixture();
    removeInitialProjectSolutionBinding({
      tenantId: f.tenantId,
      projectId: f.projectId,
      removedBy: f.userId,
    });
    const missing = {
      fileName: 'missing.xlsx',
      storagePath: `data/solutions/${f.tenantId}/missing.xlsx`,
      sha256: 'a'.repeat(64),
      size: 1,
    };
    expect(() => initializeProjectSolutionBinding({
      tenantId: f.tenantId,
      projectId: f.projectId,
      solutionVersionId: f.solutionId,
      contentVersionIds: [],
      boundBy: f.userId,
      excel: missing,
      word: { ...missing, fileName: 'missing.docx' },
    })).toThrow();
    expect(getProjectSolutionBinding(f.tenantId, f.projectId)).toBeNull();
  });

  it('freezes a V2 method profile in the binding, project, and submission', () => {
    const f = fixture();
    getDb().prepare('UPDATE solution_versions SET contract_json = ? WHERE id = ?').run(JSON.stringify({
      schemaVersion: 2,
      supportedMethods: ['cost-approach', 'income-approach'],
      profiles: generateMethodProfiles(['cost-approach', 'income-approach']),
    }), f.solutionId);

    const binding = bindProjectSolution({
      tenantId: f.tenantId,
      projectId: f.projectId,
      solutionVersionId: f.solutionId,
      contentVersionIds: [],
      selectedMethods: ['cost-approach'],
      methodReason: 'Income evidence is unavailable',
      boundBy: f.userId,
    });
    expect(binding).toMatchObject({
      methodProfileId: 'cost-approach',
      methodSelection: ['cost-approach'],
      methodReason: 'Income evidence is unavailable',
    });
    const project = getDb().prepare('SELECT valuation_methods FROM projects WHERE id = ?').get(f.projectId) as { valuation_methods: string };
    expect(JSON.parse(project.valuation_methods)).toEqual(['cost-approach']);

    const result = createSubmissionAndTransition({
      submission: {
        tenantId: f.tenantId,
        projectId: f.projectId,
        stage: 'review',
        actorId: f.userId,
        actorRole: 'valuer',
        assigneeId: f.reviewerId,
        solutionVersionId: f.solutionId,
        contentVersionIds: [],
        calculationHash: 'calculation-hash',
        reportHash: 'report-hash',
        packagePath: 'data/documents/package',
        extraction: {},
        preflight: { ok: true },
      },
      expectedState: 'working',
      nextState: 'review_pending',
      eventType: 'submit_review',
    });
    expect(result.submission).toMatchObject({
      methodProfileId: 'cost-approach',
      methodSelection: ['cost-approach'],
      methodReason: 'Income evidence is unavailable',
    });
  });

  it('allows method changes after review return but blocks pending review', () => {
    const f = fixture();
    getDb().prepare('UPDATE solution_versions SET contract_json = ? WHERE id = ?').run(JSON.stringify({
      schemaVersion: 2,
      supportedMethods: ['cost-approach', 'income-approach'],
      profiles: generateMethodProfiles(['cost-approach', 'income-approach']),
    }), f.solutionId);

    bindProjectSolution({
      tenantId: f.tenantId,
      projectId: f.projectId,
      solutionVersionId: f.solutionId,
      contentVersionIds: [],
      selectedMethods: ['cost-approach'],
      boundBy: f.userId,
    });
    getDb().prepare(
      "UPDATE project_solution_bindings SET workflow_state = 'review_returned' WHERE tenant_id = ? AND project_id = ?",
    ).run(f.tenantId, f.projectId);

    expect(bindProjectSolution({
      tenantId: f.tenantId,
      projectId: f.projectId,
      solutionVersionId: f.solutionId,
      contentVersionIds: [],
      selectedMethods: ['cost-approach', 'income-approach'],
      boundBy: f.userId,
    }).methodSelection).toEqual(['cost-approach', 'income-approach']);

    getDb().prepare(
      "UPDATE project_solution_bindings SET workflow_state = 'review_pending' WHERE tenant_id = ? AND project_id = ?",
    ).run(f.tenantId, f.projectId);
    expect(() => bindProjectSolution({
      tenantId: f.tenantId,
      projectId: f.projectId,
      solutionVersionId: f.solutionId,
      contentVersionIds: [],
      selectedMethods: ['income-approach'],
      boundBy: f.userId,
    })).toThrow('项目当前不在可修改状态');
  });

  it('rolls back submission metadata when the state transition fails', () => {
    const f = fixture();
    const submissionId = randomUUID();
    expect(() => createSubmissionAndTransition({
      submission: {
        id: submissionId,
        tenantId: f.tenantId,
        projectId: f.projectId,
        stage: 'review',
        actorId: f.userId,
        actorRole: 'valuer',
        assigneeId: f.reviewerId,
        solutionVersionId: f.solutionId,
        contentVersionIds: [],
        calculationHash: 'calculation-hash',
        reportHash: 'report-hash',
        packagePath: 'data/documents/package',
        extraction: {},
        preflight: { ok: true },
      },
      expectedState: 'review_returned',
      nextState: 'review_pending',
      eventType: 'submit_review',
    })).toThrow();
    expect(getSubmissionPackage(f.tenantId, submissionId)).toBeNull();
  });

  it('links one immutable review return artifact to its source submission', () => {
    const f = fixture();
    const source = createSubmissionAndTransition({
      submission: {
        tenantId: f.tenantId,
        projectId: f.projectId,
        stage: 'review',
        actorId: f.userId,
        actorRole: 'valuer',
        assigneeId: f.reviewerId,
        solutionVersionId: f.solutionId,
        contentVersionIds: [],
        calculationHash: 'base-calculation',
        reportHash: 'base-report',
        packagePath: 'data/documents/source',
        extraction: {},
        preflight: {},
      },
      expectedState: 'working',
      nextState: 'review_pending',
      eventType: 'submit_review',
    }).submission;
    const artifact = createReviewReturnArtifact({
      tenantId: f.tenantId,
      projectId: f.projectId,
      sourceSubmissionPackageId: source.id,
      stage: 'review',
      reviewerId: f.reviewerId,
      baseCalculationHash: source.calculationHash,
      baseReportHash: source.reportHash,
      reviewedCalculationHash: 'reviewed-calculation',
      reviewedReportHash: 'reviewed-report',
      manifestHash: 'manifest-hash',
      packagePath: 'data/documents/review-return',
      reviewedAt: '2026-07-28T00:00:00.000Z',
    });

    expect(getReviewReturnArtifactBySourceSubmission(f.tenantId, source.id)).toEqual(artifact);
    expect(listProjectReviewReturnArtifacts(f.tenantId, f.projectId)).toContainEqual(artifact);
    expect(() => createReviewReturnArtifact({
      tenantId: f.tenantId,
      projectId: f.projectId,
      sourceSubmissionPackageId: source.id,
      stage: 'review',
      reviewerId: f.reviewerId,
      baseCalculationHash: source.calculationHash,
      baseReportHash: source.reportHash,
      reviewedCalculationHash: 'other-calculation',
      reviewedReportHash: 'other-report',
      manifestHash: 'other-manifest',
      packagePath: 'data/documents/other-review-return',
    })).toThrow('already exists');
    expect(getSubmissionPackage(f.tenantId, source.id)).toEqual(source);
  });

  it('records the return artifact, issues, and workflow transition atomically', () => {
    const f = fixture();
    const source = createSubmissionAndTransition({
      submission: {
        tenantId: f.tenantId,
        projectId: f.projectId,
        stage: 'review',
        actorId: f.userId,
        actorRole: 'valuer',
        assigneeId: f.reviewerId,
        solutionVersionId: f.solutionId,
        contentVersionIds: [],
        calculationHash: 'base-calculation',
        reportHash: 'base-report',
        packagePath: 'data/documents/source',
        extraction: {},
        preflight: {},
      },
      expectedState: 'working',
      nextState: 'review_pending',
      eventType: 'submit_review',
    }).submission;
    const artifactId = randomUUID();

    const result = returnSubmissionWithArtifactAndCreateIssues({
      tenantId: f.tenantId,
      submissionPackageId: source.id,
      expectedState: 'review_pending',
      nextState: 'review_returned',
      actorId: f.reviewerId,
      actorRole: 'reviewer',
      artifact: {
        id: artifactId,
        baseCalculationHash: source.calculationHash,
        baseReportHash: source.reportHash,
        reviewedCalculationHash: 'reviewed-calculation',
        reviewedReportHash: 'reviewed-report',
        manifestHash: 'manifest-hash',
        packagePath: 'data/documents/review-return',
        reviewedAt: '2026-07-28T00:00:00.000Z',
      },
      issues: [{ targetType: 'general', message: 'Please revise the report.' }],
    });

    expect(result.submission.status).toBe('returned');
    expect(result.binding.workflowState).toBe('review_returned');
    expect(result.artifact.id).toBe(artifactId);
    expect(result.issues).toHaveLength(1);
  });

  it('allows same-tenant reviewers to read workflow but rejects cross-tenant access', () => {
    const first = fixture();
    const second = fixture();
    expect(() => assertProjectWorkflowAccess({
      tenantId: first.tenantId,
      projectId: first.projectId,
      userId: first.reviewerId,
      role: 'reviewer',
      access: 'read',
    })).not.toThrow();
    expect(() => assertProjectWorkflowAccess({
      tenantId: first.tenantId,
      projectId: second.projectId,
      userId: first.reviewerId,
      role: 'reviewer',
      access: 'read',
    })).toThrow();
  });

  it('reserves owner-only workflow actions for the project operator', () => {
    const f = fixture();
    expect(isProjectWorkflowOwner(f.tenantId, f.projectId, f.userId)).toBe(true);
    expect(isProjectWorkflowOwner(f.tenantId, f.projectId, f.managerId)).toBe(false);
    expect(() => assertProjectWorkflowAccess({
      tenantId: f.tenantId,
      projectId: f.projectId,
      userId: f.userId,
      role: 'valuer',
      access: 'owner_operate',
    })).not.toThrow();
    expect(() => assertProjectWorkflowAccess({
      tenantId: f.tenantId,
      projectId: f.projectId,
      userId: f.managerId,
      role: 'manager',
      access: 'owner_operate',
    })).toThrow();
  });
});
