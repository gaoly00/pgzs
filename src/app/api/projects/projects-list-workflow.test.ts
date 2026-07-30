import { randomUUID } from 'crypto';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

import { verifySession } from '@/lib/auth/session';
import { getDb } from '@/lib/db/index';
import { createProject } from '@/lib/repositories/project-repo';
import {
  bindProjectSolution,
  createSubmissionAndTransition,
  updateSubmissionAndTransition,
} from '@/lib/repositories/project-workflow-repo';
import { POST as workflowAction } from './[id]/workflow/actions/route';
import { GET as listProjectsRoute } from './route';

vi.mock('@/lib/auth/session', () => ({ verifySession: vi.fn() }));

describe('project list workflow status', () => {
  const suffix = randomUUID();
  const tenantId = `list-tenant-${suffix}`;
  const valuerId = `list-valuer-${suffix}`;
  const reviewerId = `list-reviewer-${suffix}`;
  const projectId = `list-project-${suffix}`;
  const solutionId = `list-solution-${suffix}`;

  beforeAll(() => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)')
      .run(tenantId, '项目列表测试机构', now);
    const insertUser = db.prepare(
      `INSERT INTO users (id, tenant_id, username, password_hash, role, created_at)
       VALUES (?, ?, ?, 'hash', ?, ?)`,
    );
    insertUser.run(valuerId, tenantId, valuerId, 'valuer', now);
    insertUser.run(reviewerId, tenantId, reviewerId, 'reviewer', now);
    createProject(tenantId, valuerId, {
      id: projectId,
      tenantId,
      userId: valuerId,
      name: '已通过复审项目',
      projectType: 'market-value',
      valuationDate: '2026-07-28',
      propertyType: '住宅',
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
      createdBy: valuerId,
      createdAt: now,
      updatedAt: now,
    });
    db.prepare(
      `INSERT INTO solution_versions (
        id, tenant_id, solution_key, name, description, version_number, status,
        excel_metadata, word_metadata, contract_json, preflight_json,
        created_by, created_at, updated_at, published_by, published_at
       ) VALUES (?, ?, ?, '列表测试方案', '', 1, 'published', 'null', 'null', '{}', '[]', ?, ?, ?, ?, ?)`,
    ).run(solutionId, tenantId, solutionId, valuerId, now, now, valuerId, now);
    bindProjectSolution({
      tenantId,
      projectId,
      projectOwnerId: valuerId,
      solutionVersionId: solutionId,
      contentVersionIds: [],
      boundBy: valuerId,
    });
    const submitted = createSubmissionAndTransition({
      submission: {
        tenantId,
        projectId,
        stage: 'review',
        actorId: valuerId,
        actorRole: 'valuer',
        assigneeId: reviewerId,
        solutionVersionId: solutionId,
        contentVersionIds: [],
        calculationHash: 'calculation-hash',
        reportHash: 'report-hash',
        packagePath: 'data/documents/list-api-package',
        extraction: {},
        preflight: { ok: true },
      },
      expectedState: 'working',
      nextState: 'review_pending',
      eventType: 'submit_review',
    });
    updateSubmissionAndTransition({
      tenantId,
      submissionPackageId: submitted.submission.id,
      expectedStatus: 'submitted',
      nextStatus: 'approved',
      expectedState: 'review_pending',
      nextState: 'working',
      actorId: reviewerId,
      actorRole: 'reviewer',
      eventType: 'approve',
    });
    vi.mocked(verifySession).mockResolvedValue({
      userId: valuerId,
      username: valuerId,
      role: 'valuer',
      tenantId,
    } as never);
  });

  it('returns the workflow state and approved-review marker with each project', async () => {
    const response = await listProjectsRoute(
      new NextRequest('http://localhost/api/projects?page=1&pageSize=15'),
    );
    expect(response.status).toBe(200);
    const body = await response.json() as {
      projects: Array<{ id: string; workflowState?: string; hasApprovedReview?: boolean }>;
    };
    expect(body.projects.find((project) => project.id === projectId)).toMatchObject({
      workflowState: 'working',
      hasApprovedReview: true,
    });
  });

  it('does not let the operator perform the legacy first handoff to final review', async () => {
    const response = await workflowAction(
      new NextRequest(`http://localhost/api/projects/${projectId}/workflow/actions`, {
        method: 'POST',
        body: JSON.stringify({ action: 'submit_final', assigneeId: 'unused-manager-id' }),
      }),
      { params: Promise.resolve({ id: projectId }) },
    );
    expect(response.status).toBe(404);
    expect((await response.json()).error).toBe('该审核任务未分配给您');
  });
});
