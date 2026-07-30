import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db/index';
import { getProjectForReadAccess } from '../project-repo';
import {
    createContentVersion,
    publishContentVersion,
    updateDraftContentVersion,
} from '../content-version-repo';
import {
    assertProjectWorkflowAccess,
    assertSubmissionAssignedTo,
    assignSubmissionPackage,
    bindProjectSolution,
    createSubmissionAndTransition,
    createSubmissionPackage,
    getProjectSolutionBinding,
    getSubmissionPackage,
    listReviewIssues,
    listProjectSubmissionPackages,
    listWorkflowAssignees,
    listWorkflowReviewTasks,
    returnSubmissionAndCreateIssues,
    updateProjectContentSelection,
    updateSubmissionAndTransition,
} from '../project-workflow-repo';
import {
    createSolutionVersion,
    publishSolutionVersion,
    updateDraftSolutionVersion,
} from '../solution-version-repo';
import { ImmutableVersionError, RepositoryNotFoundError, RepositoryValidationError } from '../workflow-errors';

const tenantA = 'wf-test-tenant-a';
const tenantB = 'wf-test-tenant-b';
const ownerA = 'wf-test-owner-a';
const otherA = 'wf-test-other-a';
const reviewerA = 'wf-test-reviewer-a';
const reviewerB = 'wf-test-reviewer-b';
const managerA = 'wf-test-manager-a';
const adminA = 'wf-test-admin-a';
const ownerB = 'wf-test-owner-b';
const projectA = 'wf-test-project-a';

function cleanup(): void {
    const db = getDb();
    db.prepare("DELETE FROM workflow_events WHERE id LIKE 'wf-test-%' OR tenant_id IN (?, ?)").run(tenantA, tenantB);
    db.prepare('DELETE FROM review_issues WHERE tenant_id IN (?, ?)').run(tenantA, tenantB);
    db.prepare('DELETE FROM submission_packages WHERE tenant_id IN (?, ?)').run(tenantA, tenantB);
    db.prepare('DELETE FROM project_solution_bindings WHERE tenant_id IN (?, ?)').run(tenantA, tenantB);
    db.prepare('DELETE FROM projects WHERE tenant_id IN (?, ?)').run(tenantA, tenantB);
    db.prepare('DELETE FROM content_versions WHERE tenant_id IN (?, ?)').run(tenantA, tenantB);
    db.prepare('DELETE FROM solution_versions WHERE tenant_id IN (?, ?)').run(tenantA, tenantB);
    db.prepare('DELETE FROM users WHERE tenant_id IN (?, ?)').run(tenantA, tenantB);
    db.prepare('DELETE FROM tenants WHERE id IN (?, ?)').run(tenantA, tenantB);
}

function insertUser(id: string, tenantId: string, role: string, displayName: string | null = null): void {
    getDb().prepare(
        `INSERT INTO users (id, username, display_name, password_hash, role, tenant_id, created_at)
         VALUES (?, ?, ?, 'hash', ?, ?, ?)`,
    ).run(id, id, displayName, role, tenantId, new Date().toISOString());
}

function publishedSolution(tenantId: string, actorId: string, suffix: string) {
    const draft = createSolutionVersion(tenantId, { name: `方案 ${suffix}`, createdBy: actorId });
    return publishSolutionVersion(tenantId, draft.id, actorId, {
        excel: { fileName: 'calculation.xlsx', storagePath: `wf-test/${suffix}.xlsx`, sha256: `excel-${suffix}`, size: 10 },
        word: { fileName: 'report.docx', storagePath: `wf-test/${suffix}.docx`, sha256: `word-${suffix}`, size: 10 },
        contract: { version: 1 },
        preflightRules: [],
    });
}

function publishedContent(tenantId: string, actorId: string, suffix: string) {
    const draft = createContentVersion(tenantId, {
        title: `市场分析 ${suffix}`,
        contentKey: `CONTENT_${suffix.toUpperCase().replace(/[^A-Z0-9]+/g, '_')}`,
        category: 'market',
        body: `正文 ${suffix}`,
        createdBy: actorId,
    });
    return publishContentVersion(tenantId, draft.id, actorId);
}

describe('institution workflow repositories', () => {
    beforeEach(() => {
        cleanup();
        const db = getDb();
        const now = new Date().toISOString();
        db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantA, '机构 A', now);
        db.prepare('INSERT INTO tenants (id, name, created_at) VALUES (?, ?, ?)').run(tenantB, '机构 B', now);
        insertUser(ownerA, tenantA, 'valuer', '作业员甲');
        insertUser(otherA, tenantA, 'valuer');
        insertUser(reviewerA, tenantA, 'reviewer', '复审员甲');
        insertUser(reviewerB, tenantA, 'reviewer');
        insertUser(managerA, tenantA, 'manager', '终审员甲');
        insertUser(adminA, tenantA, 'admin');
        insertUser(ownerB, tenantB, 'valuer');
        db.prepare(
            `INSERT INTO projects (id, tenant_id, user_id, name, valuation_date, created_by, created_at, updated_at)
             VALUES (?, ?, ?, '测试项目', '2026-07-18', ?, ?, ?)`,
        ).run(projectA, tenantA, ownerA, ownerA, now, now);
    });

    afterEach(cleanup);

    it('keeps published solution and content versions immutable', () => {
        const solution = publishedSolution(tenantA, managerA, 'immutable');
        const content = publishedContent(tenantA, managerA, 'immutable');

        expect(() => updateDraftSolutionVersion(tenantA, solution.id, { name: '被修改' }))
            .toThrow(ImmutableVersionError);
        expect(() => updateDraftContentVersion(tenantA, content.id, { body: '被修改' }))
            .toThrow(ImmutableVersionError);
    });

    it('requires explicit Word-safe content keys for new content', () => {
        expect(() => createContentVersion(tenantA, {
            title: 'Missing key',
            category: 'market',
            body: 'Body',
            createdBy: managerA,
        })).toThrow(RepositoryValidationError);
        expect(() => createContentVersion(tenantA, {
            contentKey: 'content-market',
            title: 'Invalid key',
            category: 'market',
            body: 'Body',
            createdBy: managerA,
        })).toThrow(RepositoryValidationError);
        expect(createContentVersion(tenantA, {
            contentKey: 'CONTENT_MARKET',
            title: 'Valid key',
            category: 'market',
            body: 'Body',
            createdBy: managerA,
        }).contentKey).toBe('CONTENT_MARKET');
    });

    it('only binds published versions from the project tenant and keeps content-only updates scheme-stable', () => {
        const solutionA = publishedSolution(tenantA, managerA, 'tenant-a');
        const contentA = publishedContent(tenantA, managerA, 'tenant-a');
        const solutionB = publishedSolution(tenantB, ownerB, 'tenant-b');

        expect(() => bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            projectOwnerId: ownerA,
            solutionVersionId: solutionB.id,
            contentVersionIds: [contentA.id],
            boundBy: ownerA,
        })).toThrow(RepositoryValidationError);

        const binding = bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            projectOwnerId: ownerA,
            solutionVersionId: solutionA.id,
            contentVersionIds: [contentA.id],
            boundBy: ownerA,
        });
        expect(binding.solutionVersionId).toBe(solutionA.id);

        const secondContent = publishedContent(tenantA, managerA, 'tenant-a-2');
        expect(updateProjectContentSelection({
            tenantId: tenantA,
            projectId: projectA,
            contentVersionIds: [secondContent.id],
            updatedBy: ownerA,
        }).contentVersionIds).toEqual([secondContent.id]);

        createSubmissionPackage({
            tenantId: tenantA,
            projectId: projectA,
            stage: 'review',
            actorId: ownerA,
            actorRole: 'valuer',
            assigneeId: reviewerA,
            solutionVersionId: solutionA.id,
            contentVersionIds: [secondContent.id],
            calculationHash: 'calc-1',
            reportHash: 'report-1',
            packagePath: 'wf-test/package-1',
            extraction: {},
            preflight: { ok: true },
        });
        const contentOnlyUpdate = updateProjectContentSelection({
            tenantId: tenantA,
            projectId: projectA,
            contentVersionIds: [contentA.id],
            updatedBy: ownerA,
        });
        expect(contentOnlyUpdate.contentVersionIds).toEqual([contentA.id]);
        expect(contentOnlyUpdate.solutionVersionId).toBe(solutionA.id);

        getDb().prepare("UPDATE project_solution_bindings SET workflow_state = 'review_pending' WHERE project_id = ?")
            .run(projectA);
        expect(() => updateProjectContentSelection({
            tenantId: tenantA,
            projectId: projectA,
            contentVersionIds: [secondContent.id],
            updatedBy: ownerA,
        })).toThrow();
    });

    it('rejects selecting two versions with the same content key for one project', () => {
        const solution = publishedSolution(tenantA, managerA, 'duplicate-content-key');
        const firstDraft = createContentVersion(tenantA, {
            contentKey: 'CONTENT_MARKET_ANALYSIS',
            title: 'Market analysis v1',
            category: 'market',
            body: 'Market body v1',
            createdBy: managerA,
        });
        const first = publishContentVersion(tenantA, firstDraft.id, managerA);
        const secondDraft = createContentVersion(tenantA, {
            contentKey: 'CONTENT_MARKET_ANALYSIS',
            title: 'Market analysis v2',
            category: 'market',
            body: 'Market body v2',
            createdBy: managerA,
        });
        const second = publishContentVersion(tenantA, secondDraft.id, managerA);

        expect(() => bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            projectOwnerId: ownerA,
            solutionVersionId: solution.id,
            contentVersionIds: [first.id, second.id],
            boundBy: ownerA,
        })).toThrow(RepositoryValidationError);
    });

    it('allows tenant reviewers to read review data while keeping operators owner-scoped', () => {
        expect(getProjectForReadAccess(tenantA, projectA, reviewerA, 'reviewer')?.id).toBe(projectA);
        expect(getProjectForReadAccess(tenantA, projectA, otherA, 'valuer')).toBeNull();
        expect(getProjectForReadAccess(tenantB, projectA, ownerB, 'reviewer')).toBeNull();
        expect(() => assertProjectWorkflowAccess({
            tenantId: tenantA, projectId: projectA, userId: reviewerA, role: 'reviewer', access: 'review',
        })).not.toThrow();
        expect(() => assertProjectWorkflowAccess({
            tenantId: tenantA, projectId: projectA, userId: otherA, role: 'valuer', access: 'read',
        })).toThrow(RepositoryNotFoundError);
        expect(() => assertProjectWorkflowAccess({
            tenantId: tenantB, projectId: projectA, userId: ownerB, role: 'valuer', access: 'read',
        })).toThrow(RepositoryNotFoundError);
        expect(() => assertProjectWorkflowAccess({
            tenantId: tenantA, projectId: projectA, userId: reviewerA, role: 'reviewer', access: 'operate',
        })).toThrow(RepositoryNotFoundError);
    });

    it('allows tenant managers and admins to bind non-owned projects but rejects reviewers and other valuers', () => {
        const solution = publishedSolution(tenantA, managerA, 'manager-binding');
        const content = publishedContent(tenantA, managerA, 'manager-binding');

        expect(() => bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            solutionVersionId: solution.id,
            contentVersionIds: [content.id],
            boundBy: reviewerA,
        })).toThrow(RepositoryNotFoundError);
        expect(() => bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            solutionVersionId: solution.id,
            contentVersionIds: [content.id],
            boundBy: otherA,
        })).toThrow(RepositoryNotFoundError);

        expect(bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            solutionVersionId: solution.id,
            contentVersionIds: [content.id],
            boundBy: managerA,
        }).boundBy).toBe(managerA);
        expect(bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            solutionVersionId: solution.id,
            contentVersionIds: [content.id],
            boundBy: adminA,
        }).boundBy).toBe(adminA);
    });

    it('updates only content selection in returned or invalidated states with operate authorization', () => {
        const solution = publishedSolution(tenantA, managerA, 'content-update');
        const initial = publishedContent(tenantA, managerA, 'content-initial');
        const managerContent = publishedContent(tenantA, managerA, 'content-manager');
        const ownerContent = publishedContent(tenantA, managerA, 'content-owner');
        const adminContent = publishedContent(tenantA, managerA, 'content-admin');
        const original = bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            solutionVersionId: solution.id,
            contentVersionIds: [initial.id],
            boundBy: ownerA,
        });
        const db = getDb();

        db.prepare("UPDATE project_solution_bindings SET workflow_state = 'review_returned' WHERE project_id = ?")
            .run(projectA);
        const managed = updateProjectContentSelection({
            tenantId: tenantA,
            projectId: projectA,
            contentVersionIds: [managerContent.id],
            updatedBy: managerA,
        });
        expect(managed.solutionVersionId).toBe(solution.id);
        expect(managed.boundBy).toBe(original.boundBy);
        expect(managed.boundAt).toBe(original.boundAt);

        db.prepare("UPDATE project_solution_bindings SET workflow_state = 'final_returned' WHERE project_id = ?")
            .run(projectA);
        expect(updateProjectContentSelection({
            tenantId: tenantA,
            projectId: projectA,
            contentVersionIds: [ownerContent.id],
            updatedBy: ownerA,
        }).solutionVersionId).toBe(solution.id);

        db.prepare("UPDATE project_solution_bindings SET workflow_state = 'invalidated' WHERE project_id = ?")
            .run(projectA);
        expect(updateProjectContentSelection({
            tenantId: tenantA,
            projectId: projectA,
            contentVersionIds: [adminContent.id],
            updatedBy: adminA,
        }).contentVersionIds).toEqual([adminContent.id]);
        expect(() => updateProjectContentSelection({
            tenantId: tenantA,
            projectId: projectA,
            contentVersionIds: [initial.id],
            updatedBy: reviewerA,
        })).toThrow(RepositoryNotFoundError);
        expect(() => updateProjectContentSelection({
            tenantId: tenantA,
            projectId: projectA,
            contentVersionIds: [initial.id],
            updatedBy: otherA,
        })).toThrow(RepositoryNotFoundError);
    });

    it('rejects duplicate content keys during content-only updates and preserves the solution', () => {
        const solution = publishedSolution(tenantA, managerA, 'content-duplicate-update');
        const initial = publishedContent(tenantA, managerA, 'content-duplicate-initial');
        const firstDraft = createContentVersion(tenantA, {
            contentKey: 'CONTENT_DUPLICATE_UPDATE', title: 'First', category: 'market', body: 'First', createdBy: managerA,
        });
        const secondDraft = createContentVersion(tenantA, {
            contentKey: 'CONTENT_DUPLICATE_UPDATE', title: 'Second', category: 'market', body: 'Second', createdBy: managerA,
        });
        const first = publishContentVersion(tenantA, firstDraft.id, managerA);
        const second = publishContentVersion(tenantA, secondDraft.id, managerA);
        bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            solutionVersionId: solution.id,
            contentVersionIds: [initial.id],
            boundBy: ownerA,
        });

        expect(() => updateProjectContentSelection({
            tenantId: tenantA,
            projectId: projectA,
            contentVersionIds: [first.id, second.id],
            updatedBy: managerA,
        })).toThrow(RepositoryValidationError);
        const unchanged = getProjectSolutionBinding(tenantA, projectA)!;
        expect(unchanged.solutionVersionId).toBe(solution.id);
        expect(unchanged.contentVersionIds).toEqual([initial.id]);
    });

    it('rolls submission metadata and workflow state back together on conflicts', () => {
        const solution = publishedSolution(tenantA, managerA, 'atomic');
        const content = publishedContent(tenantA, managerA, 'atomic');
        bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            projectOwnerId: ownerA,
            solutionVersionId: solution.id,
            contentVersionIds: [content.id],
            boundBy: ownerA,
        });
        const submission = {
            tenantId: tenantA,
            projectId: projectA,
            stage: 'review' as const,
            actorId: ownerA,
            actorRole: 'valuer',
            assigneeId: reviewerA,
            solutionVersionId: solution.id,
            contentVersionIds: [content.id],
            calculationHash: 'calc-atomic',
            reportHash: 'report-atomic',
            packagePath: 'wf-test/package-atomic',
            extraction: {},
            preflight: { ok: true },
        };

        expect(() => createSubmissionAndTransition({
            submission,
            expectedState: 'review_returned',
            nextState: 'review_pending',
            eventType: 'review_submitted',
        })).toThrow();
        expect(listProjectSubmissionPackages(tenantA, projectA)).toHaveLength(0);
        expect(getProjectSolutionBinding(tenantA, projectA)?.workflowState).toBe('working');

        const created = createSubmissionAndTransition({
            submission,
            expectedState: 'working',
            nextState: 'review_pending',
            eventType: 'review_submitted',
        });
        expect(created.binding.workflowState).toBe('review_pending');

        expect(() => updateSubmissionAndTransition({
            tenantId: tenantA,
            submissionPackageId: created.submission.id,
            expectedStatus: 'submitted',
            nextStatus: 'approved',
            expectedState: 'final_pending',
            nextState: 'working',
            actorId: reviewerA,
            actorRole: 'reviewer',
            eventType: 'review_approved',
        })).toThrow();
        expect(getSubmissionPackage(tenantA, created.submission.id)?.status).toBe('submitted');
        expect(getProjectSolutionBinding(tenantA, projectA)?.workflowState).toBe('review_pending');

        expect(() => returnSubmissionAndCreateIssues({
            tenantId: tenantA,
            submissionPackageId: created.submission.id,
            expectedState: 'review_pending',
            nextState: 'review_returned',
            actorId: reviewerA,
            actorRole: 'reviewer',
            issues: [
                { targetType: 'general', message: '先写入的意见' },
                { targetType: 'invalid' as 'general', message: '触发数据库约束' },
            ],
        })).toThrow();
        expect(getSubmissionPackage(tenantA, created.submission.id)?.status).toBe('submitted');
        expect(getProjectSolutionBinding(tenantA, projectA)?.workflowState).toBe('review_pending');
        expect(listReviewIssues(tenantA, created.submission.id)).toHaveLength(0);
    });

    it('assigns review tasks explicitly and limits work to the selected reviewer', () => {
        const solution = publishedSolution(tenantA, managerA, 'assignment');
        bindProjectSolution({
            tenantId: tenantA,
            projectId: projectA,
            solutionVersionId: solution.id,
            contentVersionIds: [],
            boundBy: ownerA,
        });
        const created = createSubmissionAndTransition({
            submission: {
                tenantId: tenantA,
                projectId: projectA,
                stage: 'review',
                actorId: ownerA,
                actorRole: 'valuer',
                assigneeId: reviewerA,
                solutionVersionId: solution.id,
                contentVersionIds: [],
                calculationHash: 'calc-assignment',
                reportHash: 'report-assignment',
                packagePath: 'wf-test/package-assignment',
                extraction: {},
                preflight: { ok: true },
            },
            expectedState: 'working',
            nextState: 'review_pending',
            eventType: 'submit_review',
        });

        expect(created.submission).toMatchObject({
            assigneeId: reviewerA,
            assignedBy: ownerA,
        });
        expect(() => assertSubmissionAssignedTo(created.submission, reviewerA)).not.toThrow();
        expect(() => assertSubmissionAssignedTo(created.submission, reviewerB)).toThrow();
        expect(listWorkflowReviewTasks({ tenantId: tenantA, userId: reviewerA, role: 'reviewer' }))
            .toEqual([expect.objectContaining({
                submittedByUsername: ownerA,
                submittedByDisplayName: '作业员甲',
                assigneeUsername: reviewerA,
                assigneeDisplayName: '复审员甲',
            })]);
        expect(listWorkflowReviewTasks({ tenantId: tenantA, userId: reviewerB, role: 'reviewer' }))
            .toHaveLength(0);
        expect(listWorkflowReviewTasks({ tenantId: tenantA, userId: adminA, role: 'admin' }))
            .toHaveLength(1);
        expect(listWorkflowAssignees(tenantA, 'review').map((user) => user.id))
            .toEqual([reviewerA, reviewerB]);
        expect(listWorkflowAssignees(tenantA, 'review')).toEqual([
            expect.objectContaining({ id: reviewerA, username: reviewerA, displayName: '复审员甲' }),
            expect.objectContaining({ id: reviewerB, username: reviewerB, displayName: reviewerB }),
        ]);
        expect(listWorkflowAssignees(tenantA, 'final_review').map((user) => user.id))
            .toEqual([managerA]);

        expect(() => assignSubmissionPackage({
            tenantId: tenantA,
            submissionPackageId: created.submission.id,
            assigneeId: reviewerB,
            assignedBy: ownerA,
            assignedByRole: 'valuer',
        })).toThrow();
        expect(assignSubmissionPackage({
            tenantId: tenantA,
            submissionPackageId: created.submission.id,
            assigneeId: reviewerB,
            assignedBy: adminA,
            assignedByRole: 'admin',
        }).assigneeId).toBe(reviewerB);

        getDb().prepare(
            'UPDATE submission_packages SET assignee_id = NULL, assigned_by = NULL, assigned_at = NULL WHERE id = ?',
        ).run(created.submission.id);
        expect(assignSubmissionPackage({
            tenantId: tenantA,
            submissionPackageId: created.submission.id,
            assigneeId: reviewerA,
            assignedBy: ownerA,
            assignedByRole: 'valuer',
        }).assigneeId).toBe(reviewerA);
    });
});
