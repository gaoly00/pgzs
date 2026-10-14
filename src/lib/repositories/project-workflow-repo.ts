import { v4 as uuidv4 } from 'uuid';
import { writeAuditLogStrict } from '@/lib/audit-logger';
import { getDb } from '@/lib/db/index';
import { isProjectEditableState } from '@/lib/project-workflow-domain';
import { getUserOrganizationUnitScope, hasBusinessRole } from '@/lib/organization-store';
import { getProjectById, getProjectForReadAccess } from './project-repo';
import { getContentVersionsByIds } from './content-version-repo';
import { getSolutionVersion } from './solution-version-repo';
import {
    SolutionContractValidationError,
    validateMethodSelection,
    type MethodKey,
} from '@/lib/solution-contract';
import {
    RepositoryConflictError,
    RepositoryNotFoundError,
    RepositoryValidationError,
} from './workflow-errors';
import type {
    ProjectSolutionBinding,
    ProjectWorkflowState,
    ProjectWorkflowSummary,
    ReviewArtifactStage,
    ReviewIssue,
    ReviewIssueTarget,
    ReviewReturnArtifact,
    SubmissionPackage,
    SubmissionStage,
    SubmissionStatus,
    CompletedWorkflowReviewTask,
    WorkflowAssignee,
    WorkflowEvent,
    WorkflowReviewTask,
} from '@/types/institution-workflow';

interface BindingRow {
    tenant_id: string;
    project_id: string;
    solution_version_id: string;
    content_selection: string;
    method_profile_id: string | null;
    method_selection: string;
    method_reason: string | null;
    workflow_state: ProjectWorkflowState;
    bound_by: string;
    bound_at: string;
    updated_at: string;
}

interface SubmissionRow {
    id: string;
    tenant_id: string;
    project_id: string;
    sequence: number;
    stage: SubmissionStage;
    status: SubmissionStatus;
    actor_id: string;
    actor_role: string;
    assignee_id: string | null;
    assigned_by: string | null;
    assigned_at: string | null;
    solution_version_id: string;
    content_selection: string;
    method_profile_id: string | null;
    method_selection: string;
    method_reason: string | null;
    calculation_hash: string;
    report_hash: string;
    base_calculation_hash: string | null;
    base_report_hash: string | null;
    package_path: string;
    extraction_json: string;
    preflight_json: string;
    review_metadata: string;
    created_at: string;
    updated_at: string;
}

interface ReviewIssueRow {
    id: string;
    tenant_id: string;
    project_id: string;
    submission_package_id: string;
    stage: SubmissionStage;
    target_type: ReviewIssueTarget;
    target_ref: string | null;
    message: string;
    status: 'open' | 'resolved';
    created_by: string;
    created_at: string;
    resolved_by: string | null;
    resolved_at: string | null;
}

interface ReviewReturnArtifactRow {
    id: string;
    tenant_id: string;
    project_id: string;
    source_submission_package_id: string;
    stage: ReviewArtifactStage;
    reviewer_id: string;
    base_calculation_hash: string;
    base_report_hash: string;
    reviewed_calculation_hash: string;
    reviewed_report_hash: string;
    manifest_hash: string;
    package_path: string;
    reviewed_at: string;
}

interface WorkflowEventRow {
    id: string;
    tenant_id: string;
    project_id: string;
    submission_package_id: string | null;
    event_type: string;
    from_state: string | null;
    to_state: string | null;
    actor_id: string;
    actor_role: string;
    details_json: string;
    created_at: string;
}

function parseJson<T>(value: string, fallback: T): T {
    try {
        return JSON.parse(value) as T;
    } catch {
        return fallback;
    }
}

function rowToBinding(row: BindingRow): ProjectSolutionBinding {
    return {
        tenantId: row.tenant_id,
        projectId: row.project_id,
        solutionVersionId: row.solution_version_id,
        contentVersionIds: parseJson<string[]>(row.content_selection, []),
        methodProfileId: row.method_profile_id,
        methodSelection: parseJson<MethodKey[]>(row.method_selection, []),
        methodReason: row.method_reason,
        workflowState: row.workflow_state,
        boundBy: row.bound_by,
        boundAt: row.bound_at,
        updatedAt: row.updated_at,
    };
}

function rowToSubmission(row: SubmissionRow): SubmissionPackage {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        projectId: row.project_id,
        sequence: row.sequence,
        stage: row.stage,
        status: row.status,
        actorId: row.actor_id,
        actorRole: row.actor_role,
        assigneeId: row.assignee_id,
        assignedBy: row.assigned_by,
        assignedAt: row.assigned_at,
        solutionVersionId: row.solution_version_id,
        contentVersionIds: parseJson<string[]>(row.content_selection, []),
        methodProfileId: row.method_profile_id,
        methodSelection: parseJson<MethodKey[]>(row.method_selection, []),
        methodReason: row.method_reason,
        calculationHash: row.calculation_hash,
        reportHash: row.report_hash,
        baseCalculationHash: row.base_calculation_hash,
        baseReportHash: row.base_report_hash,
        packagePath: row.package_path,
        extraction: parseJson<unknown>(row.extraction_json, {}),
        preflight: parseJson<unknown>(row.preflight_json, {}),
        reviewMetadata: parseJson<unknown>(row.review_metadata, {}),
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

function rowToIssue(row: ReviewIssueRow): ReviewIssue {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        projectId: row.project_id,
        submissionPackageId: row.submission_package_id,
        stage: row.stage,
        targetType: row.target_type,
        targetRef: row.target_ref,
        message: row.message,
        status: row.status,
        createdBy: row.created_by,
        createdAt: row.created_at,
        resolvedBy: row.resolved_by,
        resolvedAt: row.resolved_at,
    };
}

function rowToReviewReturnArtifact(row: ReviewReturnArtifactRow): ReviewReturnArtifact {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        projectId: row.project_id,
        sourceSubmissionPackageId: row.source_submission_package_id,
        stage: row.stage,
        reviewerId: row.reviewer_id,
        baseCalculationHash: row.base_calculation_hash,
        baseReportHash: row.base_report_hash,
        reviewedCalculationHash: row.reviewed_calculation_hash,
        reviewedReportHash: row.reviewed_report_hash,
        manifestHash: row.manifest_hash,
        packagePath: row.package_path,
        reviewedAt: row.reviewed_at,
    };
}

function rowToEvent(row: WorkflowEventRow): WorkflowEvent {
    return {
        id: row.id,
        tenantId: row.tenant_id,
        projectId: row.project_id,
        submissionPackageId: row.submission_package_id,
        eventType: row.event_type,
        fromState: row.from_state,
        toState: row.to_state,
        actorId: row.actor_id,
        actorRole: row.actor_role,
        details: parseJson<unknown>(row.details_json, {}),
        createdAt: row.created_at,
    };
}

function assertTenantUser(tenantId: string, userId: string): string {
    const user = getDb().prepare(
        'SELECT role FROM users WHERE id = ? AND tenant_id = ?',
    ).get(userId, tenantId) as { role: string } | undefined;
    if (!user) throw new RepositoryValidationError('用户不属于当前机构');
    return user.role;
}

function assertActorRole(tenantId: string, userId: string, actorRole: string): void {
    if (assertTenantUser(tenantId, userId) !== actorRole) {
        throw new RepositoryValidationError('角色信息与当前用户不一致');
    }
}

function eligibleAssigneeRole(stage: SubmissionStage): 'reviewer' | 'final_reviewer' | null {
    if (stage === 'review') return 'reviewer';
    if (stage === 'final_review') return 'final_reviewer';
    return null;
}

function assertEligibleAssignee(tenantId: string, projectId: string, assigneeId: string, stage: SubmissionStage): void {
    const expectedRole = eligibleAssigneeRole(stage);
    if (!expectedRole) throw new RepositoryValidationError('正式出具不需要指定审核人');
    assertTenantUser(tenantId, assigneeId);
    if (!hasBusinessRole(tenantId, assigneeId, expectedRole)) {
        throw new RepositoryValidationError(
            stage === 'review' ? '只能指定本机构复审人' : '只能指定本机构终审人',
        );
    }
    if (stage === 'review') {
        const project = getProjectById(tenantId, projectId);
        if (!project || !project.organizationUnitId
            || !getUserOrganizationUnitScope(tenantId, assigneeId).includes(project.organizationUnitId)) {
            throw new RepositoryValidationError('只能指定项目所属部门范围内的复审人');
        }
    }
}

export function listWorkflowAssignees(
    tenantId: string,
    stage: Extract<SubmissionStage, 'review' | 'final_review'>,
    projectId?: string,
): WorkflowAssignee[] {
    const role = eligibleAssigneeRole(stage)!;
    const legacyRole = role === 'reviewer' ? 'reviewer' : 'manager';
    const assignees = getDb().prepare(
        `SELECT
            u.id,
            u.username,
            COALESCE(NULLIF(TRIM(u.display_name), ''), u.username) AS displayName,
            u.role
         FROM users u
         WHERE u.tenant_id = ?
           AND (
             EXISTS (
               SELECT 1 FROM user_business_roles ubr
               WHERE ubr.tenant_id = u.tenant_id AND ubr.user_id = u.id AND ubr.role_key = ?
             )
             OR (
               NOT EXISTS (
                 SELECT 1 FROM user_business_roles ubr WHERE ubr.tenant_id = u.tenant_id AND ubr.user_id = u.id
               )
               AND u.role = ?
             )
           )
         ORDER BY username COLLATE NOCASE`,
    ).all(tenantId, role, legacyRole) as WorkflowAssignee[];
    if (stage !== 'review' || !projectId) return assignees;
    const project = getProjectById(tenantId, projectId);
    if (!project?.organizationUnitId) return [];
    const projectOrganizationUnitId = project.organizationUnitId;
    return assignees.filter((assignee) => getUserOrganizationUnitScope(tenantId, assignee.id)
        .includes(projectOrganizationUnitId));
}

export function assertSubmissionAssignedTo(submission: SubmissionPackage, userId: string): void {
    if (!submission.assigneeId) {
        throw new RepositoryConflictError('该审核任务尚未指定负责人');
    }
    if (submission.assigneeId !== userId) {
        throw new RepositoryNotFoundError('该审核任务未分配给您');
    }
}

function assertProjectInTenant(tenantId: string, projectId: string): void {
    const project = getDb().prepare(
        'SELECT 1 FROM projects WHERE id = ? AND tenant_id = ?',
    ).get(projectId, tenantId);
    if (!project) throw new RepositoryNotFoundError('项目不存在');
}

function assertUniqueContentKeys(contentVersions: ReturnType<typeof getContentVersionsByIds>): void {
    const seen = new Set<string>();
    const duplicates = new Set<string>();
    for (const content of contentVersions) {
        if (seen.has(content.contentKey)) duplicates.add(content.contentKey);
        seen.add(content.contentKey);
    }
    if (duplicates.size > 0) {
        throw new RepositoryValidationError(`同一个项目不能同时选择多个相同内容键的版本：${[...duplicates].join('、')}`);
    }
}

export type ProjectWorkflowAccess = 'read' | 'operate' | 'owner_operate' | 'review' | 'final_review' | 'issue';

export function isProjectWorkflowOwner(tenantId: string, projectId: string, userId: string): boolean {
    const project = getDb().prepare(
        'SELECT user_id FROM projects WHERE id = ? AND tenant_id = ?',
    ).get(projectId, tenantId) as { user_id: string | null } | undefined;
    if (!project) throw new RepositoryNotFoundError('项目不存在');
    return project.user_id === userId;
}

/**
 * Workflow-only project access. Do not reuse this for project edits or mutable file routes.
 * Valuers remain owner-scoped; reviewers and managers can access review data in their tenant.
 */
export function assertProjectWorkflowAccess(input: {
    tenantId: string;
    projectId: string;
    userId: string;
    role: string;
    access: ProjectWorkflowAccess;
}): void {
    assertActorRole(input.tenantId, input.userId, input.role);
    const isOwner = isProjectWorkflowOwner(input.tenantId, input.projectId, input.userId);
    const readable = Boolean(getProjectForReadAccess(
        input.tenantId,
        input.projectId,
        input.userId,
        input.role,
    ));
    const assignedStage = getDb().prepare(
        `SELECT stage FROM submission_packages
         WHERE tenant_id = ? AND project_id = ? AND assignee_id = ? AND status = 'submitted'
         ORDER BY created_at DESC LIMIT 1`,
    ).get(input.tenantId, input.projectId, input.userId) as { stage: SubmissionStage } | undefined;
    const allowed = input.access === 'read'
        ? readable
        : input.access === 'owner_operate'
            ? isOwner
        : input.access === 'operate'
            ? isOwner
            : input.access === 'review'
                ? assignedStage?.stage === 'review' && hasBusinessRole(input.tenantId, input.userId, 'reviewer')
                : input.access === 'final_review'
                    ? assignedStage?.stage === 'final_review' && hasBusinessRole(input.tenantId, input.userId, 'final_reviewer')
                    : input.role === 'admin' || hasBusinessRole(input.tenantId, input.userId, 'final_reviewer');
    if (!allowed) throw new RepositoryNotFoundError('项目不存在');
}

function appendWorkflowEvent(input: {
    tenantId: string;
    projectId: string;
    submissionPackageId?: string | null;
    eventType: string;
    fromState?: string | null;
    toState?: string | null;
    actorId: string;
    actorRole: string;
    details?: unknown;
    createdAt?: string;
}): WorkflowEvent {
    const id = uuidv4();
    const createdAt = input.createdAt ?? new Date().toISOString();
    getDb().prepare(
        `INSERT INTO workflow_events (
            id, tenant_id, project_id, submission_package_id, event_type,
            from_state, to_state, actor_id, actor_role, details_json, created_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
        id,
        input.tenantId,
        input.projectId,
        input.submissionPackageId ?? null,
        input.eventType,
        input.fromState ?? null,
        input.toState ?? null,
        input.actorId,
        input.actorRole,
        JSON.stringify(input.details ?? {}),
        createdAt,
    );
    const actor = getDb().prepare(
        'SELECT username FROM users WHERE tenant_id = ? AND id = ?',
    ).get(input.tenantId, input.actorId) as { username: string } | undefined;
    if (!actor) throw new RepositoryValidationError('工作流操作人不存在');
    writeAuditLogStrict({
        action: `workflow.${input.eventType}`,
        userId: input.actorId,
        username: actor.username,
        tenantId: input.tenantId,
        targetId: input.projectId,
        targetType: 'project-workflow',
        details: JSON.stringify({
            workflowEventId: id,
            submissionPackageId: input.submissionPackageId ?? null,
            fromState: input.fromState ?? null,
            toState: input.toState ?? null,
            details: input.details ?? {},
        }),
    });
    return getWorkflowEvent(input.tenantId, id)!;
}

export function getProjectSolutionBinding(
    tenantId: string,
    projectId: string,
): ProjectSolutionBinding | null {
    const row = getDb().prepare(
        `SELECT * FROM project_solution_bindings
         WHERE tenant_id = ? AND project_id = ?`,
    ).get(tenantId, projectId) as BindingRow | undefined;
    return row ? rowToBinding(row) : null;
}

export function listProjectWorkflowSummaries(
    tenantId: string,
    projectIds: string[],
): Map<string, ProjectWorkflowSummary> {
    if (projectIds.length === 0) return new Map();
    const placeholders = projectIds.map(() => '?').join(', ');
    const rows = getDb().prepare(
        `SELECT
            binding.project_id,
            binding.workflow_state,
            EXISTS (
                SELECT 1
                FROM submission_packages submission
                WHERE submission.tenant_id = binding.tenant_id
                  AND submission.project_id = binding.project_id
                  AND submission.stage = 'review'
                  AND submission.status = 'approved'
            ) AS has_approved_review
         FROM project_solution_bindings binding
         WHERE binding.tenant_id = ?
           AND binding.project_id IN (${placeholders})`,
    ).all(tenantId, ...projectIds) as Array<{
        project_id: string;
        workflow_state: ProjectWorkflowState;
        has_approved_review: number;
    }>;
    return new Map(rows.map((row) => [row.project_id, {
        workflowState: row.workflow_state,
        hasApprovedReview: row.has_approved_review === 1,
    }]));
}

export function removeInitialProjectSolutionBinding(input: {
    tenantId: string;
    projectId: string;
    removedBy: string;
}): boolean {
    const db = getDb();
    return db.transaction(() => {
        const project = db.prepare(
            'SELECT user_id FROM projects WHERE id = ? AND tenant_id = ?',
        ).get(input.projectId, input.tenantId) as { user_id: string | null } | undefined;
        if (!project) throw new RepositoryNotFoundError('项目不存在');
        const actorRole = assertTenantUser(input.tenantId, input.removedBy);
        const canRemove = actorRole === 'admin'
            || actorRole === 'manager'
            || (actorRole === 'valuer' && project.user_id === input.removedBy);
        if (!canRemove) throw new RepositoryNotFoundError('项目不存在');
        const submissions = db.prepare(
            'SELECT 1 FROM submission_packages WHERE tenant_id = ? AND project_id = ? LIMIT 1',
        ).get(input.tenantId, input.projectId);
        if (submissions) throw new RepositoryConflictError('已有提交包，不能移除项目方案绑定');
        const result = db.prepare(
            `DELETE FROM project_solution_bindings
             WHERE tenant_id = ? AND project_id = ? AND workflow_state = 'working'`,
        ).run(input.tenantId, input.projectId);
        if (result.changes === 1) {
            db.prepare(
                `UPDATE projects SET valuation_methods = '[]', updated_at = ?
                 WHERE tenant_id = ? AND id = ?`,
            ).run(new Date().toISOString(), input.tenantId, input.projectId);
        }
        return result.changes === 1;
    })();
}

export function bindProjectSolution(input: {
    tenantId: string;
    projectId: string;
    projectOwnerId?: string;
    solutionVersionId?: string;
    contentVersionIds: string[];
    selectedMethods?: readonly unknown[];
    methodReason?: unknown;
    boundBy: string;
}): ProjectSolutionBinding {
    const db = getDb();
    const bind = db.transaction(() => {
        const project = db.prepare(
            `SELECT user_id FROM projects
             WHERE id = ? AND tenant_id = ?`,
        ).get(input.projectId, input.tenantId) as { user_id: string | null } | undefined;
        if (!project) throw new RepositoryNotFoundError('项目不存在');
        assertTenantUser(input.tenantId, input.boundBy);
        const canBind = project.user_id === input.boundBy
            && hasBusinessRole(input.tenantId, input.boundBy, 'valuer');
        if (!canBind) throw new RepositoryNotFoundError('项目不存在');

        const existing = getProjectSolutionBinding(input.tenantId, input.projectId);
        const solutionVersionId = input.solutionVersionId ?? existing?.solutionVersionId;
        if (!solutionVersionId) {
            throw new RepositoryValidationError('首次绑定项目时必须选择机构方案版本');
        }
        const solution = getSolutionVersion(input.tenantId, solutionVersionId);
        if (!solution || solution.status !== 'published') {
            throw new RepositoryValidationError('项目只能绑定当前机构已发布的方案版本');
        }
        let methodSelection;
        try {
            methodSelection = validateMethodSelection(
                solution.contract,
                input.selectedMethods ?? existing?.methodSelection ?? [],
                input.methodReason ?? existing?.methodReason,
            );
        } catch (error) {
            if (error instanceof SolutionContractValidationError) {
                throw new RepositoryValidationError(error.message);
            }
            throw error;
        }
        const contentVersionIds = [...new Set(input.contentVersionIds)];
        const contentVersions = getContentVersionsByIds(input.tenantId, contentVersionIds);
        if (contentVersions.length !== contentVersionIds.length
            || contentVersions.some((content) => content.status !== 'published')) {
            throw new RepositoryValidationError('项目只能绑定当前机构已发布的内容版本');
        }

        assertUniqueContentKeys(contentVersions);

        const submissions = db.prepare(
            `SELECT COUNT(*) AS count FROM submission_packages
             WHERE tenant_id = ? AND project_id = ?`,
        ).get(input.tenantId, input.projectId) as { count: number };
        if (submissions.count > 0) {
            throw new RepositoryConflictError('项目已有正式提交包，不能重新绑定方案或内容版本');
        }

        if (existing && !isProjectEditableState(existing.workflowState)) {
            throw new RepositoryConflictError('项目当前不在可修改状态，不能重新绑定方案');
        }
        const now = new Date().toISOString();
        db.prepare(
            `INSERT INTO project_solution_bindings (
                tenant_id, project_id, solution_version_id, content_selection,
                method_profile_id, method_selection, method_reason,
                workflow_state, bound_by, bound_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, 'working', ?, ?, ?)
             ON CONFLICT(project_id) DO UPDATE SET
                solution_version_id = excluded.solution_version_id,
                content_selection = excluded.content_selection,
                method_profile_id = excluded.method_profile_id,
                method_selection = excluded.method_selection,
                method_reason = excluded.method_reason,
                bound_by = excluded.bound_by,
                bound_at = excluded.bound_at,
                updated_at = excluded.updated_at
             WHERE project_solution_bindings.tenant_id = excluded.tenant_id`,
        ).run(
            input.tenantId,
            input.projectId,
            solutionVersionId,
            JSON.stringify(contentVersionIds),
            methodSelection?.methodProfileId ?? null,
            JSON.stringify(methodSelection?.selectedMethods ?? []),
            methodSelection?.methodReason ?? null,
            input.boundBy,
            now,
            now,
        );
        if (methodSelection) {
            db.prepare(
                `UPDATE projects SET valuation_methods = ?, updated_at = ?
                 WHERE tenant_id = ? AND id = ?`,
            ).run(
                JSON.stringify(methodSelection.selectedMethods),
                now,
                input.tenantId,
                input.projectId,
            );
        }
    });
    bind();
    return getProjectSolutionBinding(input.tenantId, input.projectId)!;
}

export function updateProjectContentSelection(input: {
    tenantId: string;
    projectId: string;
    contentVersionIds: string[];
    updatedBy: string;
}): ProjectSolutionBinding {
    const db = getDb();
    db.transaction(() => {
        const project = db.prepare(
            'SELECT user_id FROM projects WHERE id = ? AND tenant_id = ?',
        ).get(input.projectId, input.tenantId) as { user_id: string | null } | undefined;
        if (!project) throw new RepositoryNotFoundError('项目不存在');
        assertTenantUser(input.tenantId, input.updatedBy);
        const canOperate = project.user_id === input.updatedBy
            && hasBusinessRole(input.tenantId, input.updatedBy, 'valuer');
        if (!canOperate) throw new RepositoryNotFoundError('项目不存在');

        const binding = getProjectSolutionBinding(input.tenantId, input.projectId);
        if (!binding) throw new RepositoryConflictError('项目尚未绑定机构方案');
        if (!isProjectEditableState(binding.workflowState)) {
            throw new RepositoryConflictError('当前审核状态不允许更新内容版本');
        }

        const contentVersionIds = [...new Set(input.contentVersionIds)];
        const contentVersions = getContentVersionsByIds(input.tenantId, contentVersionIds);
        if (contentVersions.length !== contentVersionIds.length
            || contentVersions.some((content) => content.status !== 'published')) {
            throw new RepositoryValidationError('项目只能选择当前机构已发布的内容版本');
        }
        assertUniqueContentKeys(contentVersions);

        const result = db.prepare(
            `UPDATE project_solution_bindings
             SET content_selection = ?, updated_at = ?
             WHERE tenant_id = ? AND project_id = ? AND workflow_state = ?`,
        ).run(
            JSON.stringify(contentVersionIds),
            new Date().toISOString(),
            input.tenantId,
            input.projectId,
            binding.workflowState,
        );
        if (result.changes !== 1) {
            throw new RepositoryConflictError('项目流程状态已变化，请刷新后重试');
        }
    })();
    return getProjectSolutionBinding(input.tenantId, input.projectId)!;
}

export function transitionProjectWorkflow(input: {
    tenantId: string;
    projectId: string;
    expectedState: ProjectWorkflowState;
    nextState: ProjectWorkflowState;
    actorId: string;
    actorRole: string;
    eventType: string;
    submissionPackageId?: string | null;
    details?: unknown;
}): ProjectSolutionBinding {
    assertActorRole(input.tenantId, input.actorId, input.actorRole);
    const db = getDb();
    const transition = db.transaction(() => {
        const now = new Date().toISOString();
        const result = db.prepare(
            `UPDATE project_solution_bindings SET workflow_state = ?, updated_at = ?
             WHERE tenant_id = ? AND project_id = ? AND workflow_state = ?`,
        ).run(
            input.nextState,
            now,
            input.tenantId,
            input.projectId,
            input.expectedState,
        );
        if (result.changes !== 1) {
            throw new RepositoryConflictError('项目流程状态已变化，请刷新后重试');
        }
        appendWorkflowEvent({
            tenantId: input.tenantId,
            projectId: input.projectId,
            submissionPackageId: input.submissionPackageId,
            eventType: input.eventType,
            fromState: input.expectedState,
            toState: input.nextState,
            actorId: input.actorId,
            actorRole: input.actorRole,
            details: input.details,
            createdAt: now,
        });
    });
    transition();
    return getProjectSolutionBinding(input.tenantId, input.projectId)!;
}

export interface CreateSubmissionPackageInput {
    id?: string;
    tenantId: string;
    projectId: string;
    stage: SubmissionStage;
    status?: SubmissionStatus;
    actorId: string;
    actorRole: string;
    assigneeId?: string | null;
    assignedBy?: string | null;
    solutionVersionId: string;
    contentVersionIds: string[];
    calculationHash: string;
    reportHash: string;
    baseCalculationHash?: string | null;
    baseReportHash?: string | null;
    packagePath: string;
    extraction: unknown;
    preflight: unknown;
    reviewMetadata?: unknown;
}

export function createSubmissionPackage(input: CreateSubmissionPackageInput): SubmissionPackage {
    if (!input.calculationHash || !input.reportHash || !input.packagePath) {
        throw new RepositoryValidationError('提交包必须包含文件哈希和归档路径');
    }
    assertActorRole(input.tenantId, input.actorId, input.actorRole);
    const status = input.status ?? 'submitted';
    const requiresAssignee = status === 'submitted' && eligibleAssigneeRole(input.stage) !== null;
    if (requiresAssignee && !input.assigneeId) {
        throw new RepositoryValidationError(input.stage === 'review' ? '请选择复审人' : '请选择终审人');
    }
    if (input.assigneeId) {
        assertEligibleAssignee(input.tenantId, input.projectId, input.assigneeId, input.stage);
        if (input.assigneeId === input.actorId) {
            throw new RepositoryValidationError('提交人不能审核自己提交的项目');
        }
    }
    if (input.assignedBy) assertTenantUser(input.tenantId, input.assignedBy);
    const db = getDb();
    const id = input.id ?? uuidv4();
    const create = db.transaction(() => {
        assertProjectInTenant(input.tenantId, input.projectId);
        const binding = getProjectSolutionBinding(input.tenantId, input.projectId);
        if (!binding) throw new RepositoryValidationError('项目尚未绑定机构方案');
        const contentIds = [...new Set(input.contentVersionIds)];
        if (binding.solutionVersionId !== input.solutionVersionId
            || JSON.stringify(binding.contentVersionIds) !== JSON.stringify(contentIds)) {
            throw new RepositoryConflictError('提交包版本与项目当前绑定不一致');
        }

        const sequenceRow = db.prepare(
            `SELECT COALESCE(MAX(sequence), 0) + 1 AS next_sequence
             FROM submission_packages WHERE tenant_id = ? AND project_id = ?`,
        ).get(input.tenantId, input.projectId) as { next_sequence: number };
        const now = new Date().toISOString();
        db.prepare(
            `INSERT INTO submission_packages (
                id, tenant_id, project_id, sequence, stage, status, actor_id, actor_role,
                assignee_id, assigned_by, assigned_at,
                solution_version_id, content_selection, method_profile_id, method_selection,
                method_reason, calculation_hash, report_hash,
                base_calculation_hash, base_report_hash, package_path, extraction_json,
                preflight_json, review_metadata, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
            id,
            input.tenantId,
            input.projectId,
            sequenceRow.next_sequence,
            input.stage,
            status,
            input.actorId,
            input.actorRole,
            input.assigneeId ?? null,
            input.assigneeId ? (input.assignedBy ?? input.actorId) : null,
            input.assigneeId ? now : null,
            input.solutionVersionId,
            JSON.stringify(contentIds),
            binding.methodProfileId,
            JSON.stringify(binding.methodSelection),
            binding.methodReason,
            input.calculationHash,
            input.reportHash,
            input.baseCalculationHash ?? null,
            input.baseReportHash ?? null,
            input.packagePath,
            JSON.stringify(input.extraction ?? {}),
            JSON.stringify(input.preflight ?? {}),
            JSON.stringify(input.reviewMetadata ?? {}),
            now,
            now,
        );
        appendWorkflowEvent({
            tenantId: input.tenantId,
            projectId: input.projectId,
            submissionPackageId: id,
            eventType: 'submission_created',
            actorId: input.actorId,
            actorRole: input.actorRole,
            details: {
                stage: input.stage,
                sequence: sequenceRow.next_sequence,
                assigneeId: input.assigneeId ?? null,
            },
            createdAt: now,
        });
    });
    create();
    return getSubmissionPackage(input.tenantId, id)!;
}

export function createSubmissionAndTransition(input: {
    submission: CreateSubmissionPackageInput;
    expectedState: ProjectWorkflowState;
    nextState: ProjectWorkflowState;
    eventType: string;
    details?: unknown;
}): { submission: SubmissionPackage; binding: ProjectSolutionBinding } {
    const id = input.submission.id ?? uuidv4();
    const db = getDb();
    db.transaction(() => {
        createSubmissionPackage({ ...input.submission, id });
        transitionProjectWorkflow({
            tenantId: input.submission.tenantId,
            projectId: input.submission.projectId,
            expectedState: input.expectedState,
            nextState: input.nextState,
            actorId: input.submission.actorId,
            actorRole: input.submission.actorRole,
            eventType: input.eventType,
            submissionPackageId: id,
            details: input.details,
        });
    })();
    return {
        submission: getSubmissionPackage(input.submission.tenantId, id)!,
        binding: getProjectSolutionBinding(input.submission.tenantId, input.submission.projectId)!,
    };
}

export function approveReviewAndCreateFinalSubmission(input: {
    tenantId: string;
    reviewSubmissionPackageId: string;
    finalSubmission: CreateSubmissionPackageInput;
    actorId: string;
    actorRole: string;
    details?: unknown;
}): {
    reviewSubmission: SubmissionPackage;
    submission: SubmissionPackage;
    binding: ProjectSolutionBinding;
} {
    const source = getSubmissionPackage(input.tenantId, input.reviewSubmissionPackageId);
    if (!source) throw new RepositoryNotFoundError('复审提交包不存在');
    if (source.stage !== 'review' || source.status !== 'submitted') {
        throw new RepositoryConflictError('只有待复审提交包可以直接移交终审');
    }
    assertSubmissionAssignedTo(source, input.actorId);
    if (
        input.finalSubmission.tenantId !== input.tenantId
        || input.finalSubmission.projectId !== source.projectId
        || input.finalSubmission.stage !== 'final_review'
        || input.finalSubmission.actorId !== input.actorId
        || input.finalSubmission.actorRole !== input.actorRole
    ) {
        throw new RepositoryValidationError('终审提交包与复审移交信息不一致');
    }
    if (
        input.finalSubmission.baseCalculationHash !== source.calculationHash
        || input.finalSubmission.baseReportHash !== source.reportHash
    ) {
        throw new RepositoryConflictError('终审提交包必须以本次复审通过版本为基础');
    }

    const finalSubmissionId = input.finalSubmission.id ?? uuidv4();
    getDb().transaction(() => {
        updateSubmissionStatus({
            tenantId: input.tenantId,
            id: source.id,
            expectedStatus: 'submitted',
            nextStatus: 'approved',
            actorId: input.actorId,
            actorRole: input.actorRole,
            eventType: 'approve_submission',
            details: input.details,
        });
        createSubmissionPackage({
            ...input.finalSubmission,
            id: finalSubmissionId,
            status: 'submitted',
        });
        transitionProjectWorkflow({
            tenantId: input.tenantId,
            projectId: source.projectId,
            expectedState: 'review_pending',
            nextState: 'final_pending',
            actorId: input.actorId,
            actorRole: input.actorRole,
            eventType: 'approve',
            submissionPackageId: finalSubmissionId,
            details: input.details,
        });
    })();

    return {
        reviewSubmission: getSubmissionPackage(input.tenantId, source.id)!,
        submission: getSubmissionPackage(input.tenantId, finalSubmissionId)!,
        binding: getProjectSolutionBinding(input.tenantId, source.projectId)!,
    };
}

export function getSubmissionPackage(tenantId: string, id: string): SubmissionPackage | null {
    const row = getDb().prepare(
        'SELECT * FROM submission_packages WHERE tenant_id = ? AND id = ?',
    ).get(tenantId, id) as SubmissionRow | undefined;
    return row ? rowToSubmission(row) : null;
}

export function listProjectSubmissionPackages(tenantId: string, projectId: string): SubmissionPackage[] {
    const rows = getDb().prepare(
        `SELECT * FROM submission_packages
         WHERE tenant_id = ? AND project_id = ? ORDER BY sequence DESC`,
    ).all(tenantId, projectId) as SubmissionRow[];
    return rows.map(rowToSubmission);
}

export function createReviewReturnArtifact(input: {
    id?: string;
    tenantId: string;
    projectId: string;
    sourceSubmissionPackageId: string;
    stage: ReviewArtifactStage;
    reviewerId: string;
    baseCalculationHash: string;
    baseReportHash: string;
    reviewedCalculationHash: string;
    reviewedReportHash: string;
    manifestHash: string;
    packagePath: string;
    reviewedAt?: string;
}): ReviewReturnArtifact {
    const hashes = [
        input.baseCalculationHash,
        input.baseReportHash,
        input.reviewedCalculationHash,
        input.reviewedReportHash,
        input.manifestHash,
    ];
    if (hashes.some((value) => !value) || !input.packagePath) {
        throw new RepositoryValidationError('Review return artifact must include file hashes and a package path');
    }

    const source = getSubmissionPackage(input.tenantId, input.sourceSubmissionPackageId);
    if (!source || source.projectId !== input.projectId) {
        throw new RepositoryNotFoundError('Source submission package does not exist');
    }
    if (source.stage !== input.stage) {
        throw new RepositoryValidationError('Review return stage does not match the source submission');
    }
    if (source.status !== 'submitted') {
        throw new RepositoryConflictError('Only a pending submission can create a review return artifact');
    }
    assertEligibleAssignee(input.tenantId, source.projectId, input.reviewerId, input.stage);
    assertSubmissionAssignedTo(source, input.reviewerId);
    if (source.calculationHash !== input.baseCalculationHash || source.reportHash !== input.baseReportHash) {
        throw new RepositoryConflictError('Review return base hashes do not match the source submission');
    }
    if (getReviewReturnArtifactBySourceSubmission(input.tenantId, source.id)) {
        throw new RepositoryConflictError('A review return artifact already exists for this submission');
    }

    const id = input.id ?? uuidv4();
    const reviewedAt = input.reviewedAt ?? new Date().toISOString();
    getDb().prepare(
        `INSERT INTO review_return_artifacts (
            id, tenant_id, project_id, source_submission_package_id, stage, reviewer_id,
            base_calculation_hash, base_report_hash, reviewed_calculation_hash,
            reviewed_report_hash, manifest_hash, package_path, reviewed_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
        id,
        input.tenantId,
        input.projectId,
        source.id,
        input.stage,
        input.reviewerId,
        input.baseCalculationHash,
        input.baseReportHash,
        input.reviewedCalculationHash,
        input.reviewedReportHash,
        input.manifestHash,
        input.packagePath,
        reviewedAt,
    );
    return getReviewReturnArtifact(input.tenantId, id)!;
}

export function getReviewReturnArtifact(tenantId: string, id: string): ReviewReturnArtifact | null {
    const row = getDb().prepare(
        'SELECT * FROM review_return_artifacts WHERE tenant_id = ? AND id = ?',
    ).get(tenantId, id) as ReviewReturnArtifactRow | undefined;
    return row ? rowToReviewReturnArtifact(row) : null;
}

export function getReviewReturnArtifactBySourceSubmission(
    tenantId: string,
    sourceSubmissionPackageId: string,
): ReviewReturnArtifact | null {
    const row = getDb().prepare(
        `SELECT * FROM review_return_artifacts
         WHERE tenant_id = ? AND source_submission_package_id = ?`,
    ).get(tenantId, sourceSubmissionPackageId) as ReviewReturnArtifactRow | undefined;
    return row ? rowToReviewReturnArtifact(row) : null;
}

export function listProjectReviewReturnArtifacts(
    tenantId: string,
    projectId: string,
): ReviewReturnArtifact[] {
    const rows = getDb().prepare(
        `SELECT * FROM review_return_artifacts
         WHERE tenant_id = ? AND project_id = ?
         ORDER BY reviewed_at DESC, id DESC`,
    ).all(tenantId, projectId) as ReviewReturnArtifactRow[];
    return rows.map(rowToReviewReturnArtifact);
}

export function assignSubmissionPackage(input: {
    tenantId: string;
    submissionPackageId: string;
    assigneeId: string;
    assignedBy: string;
    assignedByRole: string;
}): SubmissionPackage {
    assertActorRole(input.tenantId, input.assignedBy, input.assignedByRole);
    const existing = getSubmissionPackage(input.tenantId, input.submissionPackageId);
    if (!existing) throw new RepositoryNotFoundError('提交包不存在');
    if (existing.status !== 'submitted' || !eligibleAssigneeRole(existing.stage)) {
        throw new RepositoryConflictError('只能为当前待审核任务指定负责人');
    }
    assertEligibleAssignee(input.tenantId, existing.projectId, input.assigneeId, existing.stage);
    if (input.assigneeId === existing.actorId) {
        throw new RepositoryValidationError('提交人不能审核自己提交的项目');
    }
    const canAssignUnassigned = !existing.assigneeId
        && (existing.actorId === input.assignedBy || input.assignedByRole === 'admin');
    const canReassign = existing.assigneeId !== null && input.assignedByRole === 'admin';
    if (!canAssignUnassigned && !canReassign) {
        throw new RepositoryNotFoundError('没有权限修改该审核负责人');
    }
    if (existing.assigneeId === input.assigneeId) return existing;

    const now = new Date().toISOString();
    getDb().transaction(() => {
        const result = getDb().prepare(
            `UPDATE submission_packages
             SET assignee_id = ?, assigned_by = ?, assigned_at = ?, updated_at = ?
             WHERE tenant_id = ? AND id = ? AND status = 'submitted'`,
        ).run(
            input.assigneeId,
            input.assignedBy,
            now,
            now,
            input.tenantId,
            input.submissionPackageId,
        );
        if (result.changes !== 1) throw new RepositoryConflictError('审核任务状态已变化，请刷新后重试');
        appendWorkflowEvent({
            tenantId: input.tenantId,
            projectId: existing.projectId,
            submissionPackageId: existing.id,
            eventType: existing.assigneeId ? 'submission_reassigned' : 'submission_assigned',
            actorId: input.assignedBy,
            actorRole: input.assignedByRole,
            details: { fromAssigneeId: existing.assigneeId, toAssigneeId: input.assigneeId },
            createdAt: now,
        });
    })();
    return getSubmissionPackage(input.tenantId, input.submissionPackageId)!;
}

export function listWorkflowReviewTasks(input: {
    tenantId: string;
    userId: string;
    role: string;
}): WorkflowReviewTask[] {
    assertActorRole(input.tenantId, input.userId, input.role);
    const stages = [
        ...(hasBusinessRole(input.tenantId, input.userId, 'reviewer') ? ['review'] : []),
        ...(hasBusinessRole(input.tenantId, input.userId, 'final_reviewer') ? ['final_review'] : []),
    ];
    if (input.role !== 'admin' && stages.length === 0) return [];
    const scope = input.role === 'admin'
        ? `sp.stage IN ('review', 'final_review')`
        : `sp.stage IN (${stages.map(() => '?').join(', ')}) AND sp.assignee_id = ?`;
    const params = input.role === 'admin'
        ? [input.tenantId]
        : [input.tenantId, ...stages, input.userId];
    const rows = getDb().prepare(
        `SELECT
            sp.id AS submission_package_id,
            sp.project_id,
            p.name AS project_name,
            p.project_number,
            sp.stage,
            sp.actor_id AS submitted_by_id,
            submitter.username AS submitted_by_username,
            COALESCE(NULLIF(TRIM(submitter.display_name), ''), submitter.username) AS submitted_by_display_name,
            sp.assignee_id,
            assignee.username AS assignee_username,
            COALESCE(NULLIF(TRIM(assignee.display_name), ''), assignee.username) AS assignee_display_name,
            sp.created_at AS submitted_at
         FROM submission_packages sp
         JOIN projects p ON p.id = sp.project_id AND p.tenant_id = sp.tenant_id
         JOIN users submitter ON submitter.id = sp.actor_id
         LEFT JOIN users assignee ON assignee.id = sp.assignee_id
         WHERE sp.tenant_id = ? AND sp.status = 'submitted' AND ${scope}
         ORDER BY sp.created_at ASC`,
    ).all(...params) as Array<{
        submission_package_id: string;
        project_id: string;
        project_name: string;
        project_number: string | null;
        stage: 'review' | 'final_review';
        submitted_by_id: string;
        submitted_by_username: string;
        submitted_by_display_name: string;
        assignee_id: string | null;
        assignee_username: string | null;
        assignee_display_name: string | null;
        submitted_at: string;
    }>;
    return rows.map((row) => ({
        submissionPackageId: row.submission_package_id,
        projectId: row.project_id,
        projectName: row.project_name,
        projectNumber: row.project_number,
        stage: row.stage,
        submittedById: row.submitted_by_id,
        submittedByUsername: row.submitted_by_username,
        submittedByDisplayName: row.submitted_by_display_name,
        assigneeId: row.assignee_id,
        assigneeUsername: row.assignee_username,
        assigneeDisplayName: row.assignee_display_name,
        submittedAt: row.submitted_at,
    }));
}

export function listCompletedWorkflowReviewTasks(input: {
    tenantId: string;
    userId: string;
    role: string;
}): CompletedWorkflowReviewTask[] {
    assertActorRole(input.tenantId, input.userId, input.role);
    const stages = [
        ...(hasBusinessRole(input.tenantId, input.userId, 'reviewer') ? ['review'] : []),
        ...(hasBusinessRole(input.tenantId, input.userId, 'final_reviewer') ? ['final_review'] : []),
    ];
    if (input.role !== 'admin' && stages.length === 0) return [];
    const taskScope = input.role === 'admin'
        ? `sp.stage IN ('review', 'final_review')`
        : `sp.assignee_id = ? AND sp.stage IN (${stages.map(() => '?').join(', ')})`;
    const params = input.role === 'admin'
        ? [input.tenantId]
        : [input.tenantId, input.userId, ...stages];
    const rows = getDb().prepare(
        `WITH completed_tasks AS (
            SELECT
                sp.id AS submission_package_id,
                sp.project_id,
                p.name AS project_name,
                p.project_number,
                sp.stage,
                sp.status,
                sp.actor_id AS submitted_by_id,
                submitter.username AS submitted_by_username,
                COALESCE(NULLIF(TRIM(submitter.display_name), ''), submitter.username) AS submitted_by_display_name,
                sp.assignee_id,
                assignee.username AS assignee_username,
                COALESCE(NULLIF(TRIM(assignee.display_name), ''), assignee.username) AS assignee_display_name,
                sp.created_at AS submitted_at,
                sp.updated_at AS completed_at,
                ROW_NUMBER() OVER (
                    PARTITION BY sp.project_id, sp.assignee_id
                    ORDER BY sp.updated_at DESC, sp.sequence DESC
                ) AS task_rank
            FROM submission_packages sp
            JOIN projects p ON p.id = sp.project_id AND p.tenant_id = sp.tenant_id
            JOIN users submitter ON submitter.id = sp.actor_id
            JOIN users assignee ON assignee.id = sp.assignee_id
            WHERE sp.tenant_id = ?
              AND ${taskScope}
              AND sp.status IN ('returned', 'approved')
         )
         SELECT * FROM completed_tasks
         WHERE task_rank = 1
         ORDER BY completed_at DESC`,
    ).all(...params) as Array<{
        submission_package_id: string;
        project_id: string;
        project_name: string;
        project_number: string | null;
        stage: 'review' | 'final_review';
        status: 'returned' | 'approved';
        submitted_by_id: string;
        submitted_by_username: string;
        submitted_by_display_name: string;
        assignee_id: string;
        assignee_username: string;
        assignee_display_name: string;
        submitted_at: string;
        completed_at: string;
    }>;
    return rows.map((row) => ({
        submissionPackageId: row.submission_package_id,
        projectId: row.project_id,
        projectName: row.project_name,
        projectNumber: row.project_number,
        stage: row.stage,
        status: row.status,
        submittedById: row.submitted_by_id,
        submittedByUsername: row.submitted_by_username,
        submittedByDisplayName: row.submitted_by_display_name,
        assigneeId: row.assignee_id,
        assigneeUsername: row.assignee_username,
        assigneeDisplayName: row.assignee_display_name,
        submittedAt: row.submitted_at,
        completedAt: row.completed_at,
    }));
}

export function updateSubmissionStatus(input: {
    tenantId: string;
    id: string;
    expectedStatus: SubmissionStatus;
    nextStatus: SubmissionStatus;
    actorId: string;
    actorRole: string;
    eventType: string;
    details?: unknown;
}): SubmissionPackage {
    assertActorRole(input.tenantId, input.actorId, input.actorRole);
    const db = getDb();
    const update = db.transaction(() => {
        const existing = getSubmissionPackage(input.tenantId, input.id);
        if (!existing) throw new RepositoryNotFoundError('提交包不存在');
        const now = new Date().toISOString();
        const result = db.prepare(
            `UPDATE submission_packages SET status = ?, updated_at = ?
             WHERE tenant_id = ? AND id = ? AND status = ?`,
        ).run(input.nextStatus, now, input.tenantId, input.id, input.expectedStatus);
        if (result.changes !== 1) {
            throw new RepositoryConflictError('提交包状态已变化，请刷新后重试');
        }
        appendWorkflowEvent({
            tenantId: input.tenantId,
            projectId: existing.projectId,
            submissionPackageId: existing.id,
            eventType: input.eventType,
            fromState: input.expectedStatus,
            toState: input.nextStatus,
            actorId: input.actorId,
            actorRole: input.actorRole,
            details: input.details,
            createdAt: now,
        });
    });
    update();
    return getSubmissionPackage(input.tenantId, input.id)!;
}

export function updateSubmissionAndTransition(input: {
    tenantId: string;
    submissionPackageId: string;
    expectedStatus: SubmissionStatus;
    nextStatus: SubmissionStatus;
    expectedState: ProjectWorkflowState;
    nextState: ProjectWorkflowState;
    actorId: string;
    actorRole: string;
    eventType: string;
    details?: unknown;
}): { submission: SubmissionPackage; binding: ProjectSolutionBinding } {
    const existing = getSubmissionPackage(input.tenantId, input.submissionPackageId);
    if (!existing) throw new RepositoryNotFoundError('提交包不存在');
    const db = getDb();
    db.transaction(() => {
        updateSubmissionStatus({
            tenantId: input.tenantId,
            id: input.submissionPackageId,
            expectedStatus: input.expectedStatus,
            nextStatus: input.nextStatus,
            actorId: input.actorId,
            actorRole: input.actorRole,
            eventType: `${input.eventType}_submission`,
            details: input.details,
        });
        transitionProjectWorkflow({
            tenantId: input.tenantId,
            projectId: existing.projectId,
            expectedState: input.expectedState,
            nextState: input.nextState,
            actorId: input.actorId,
            actorRole: input.actorRole,
            eventType: input.eventType,
            submissionPackageId: input.submissionPackageId,
            details: input.details,
        });
    })();
    return {
        submission: getSubmissionPackage(input.tenantId, input.submissionPackageId)!,
        binding: getProjectSolutionBinding(input.tenantId, existing.projectId)!,
    };
}

export function returnSubmissionAndCreateIssues(input: {
    tenantId: string;
    submissionPackageId: string;
    expectedState: ProjectWorkflowState;
    nextState: ProjectWorkflowState;
    actorId: string;
    actorRole: string;
    details?: unknown;
    issues: Array<{
        targetType: ReviewIssueTarget;
        targetRef?: string | null;
        message: string;
    }>;
}): { submission: SubmissionPackage; binding: ProjectSolutionBinding; issues: ReviewIssue[] } {
    const submission = getSubmissionPackage(input.tenantId, input.submissionPackageId);
    if (!submission) throw new RepositoryNotFoundError('提交包不存在');

    const issueIds: string[] = [];
    const db = getDb();
    db.transaction(() => {
        updateSubmissionAndTransition({
            tenantId: input.tenantId,
            submissionPackageId: submission.id,
            expectedStatus: 'submitted',
            nextStatus: 'returned',
            expectedState: input.expectedState,
            nextState: input.nextState,
            actorId: input.actorId,
            actorRole: input.actorRole,
            eventType: 'return',
            details: input.details,
        });
        for (const issue of input.issues) {
            const created = createReviewIssue({
                tenantId: input.tenantId,
                projectId: submission.projectId,
                submissionPackageId: submission.id,
                stage: submission.stage,
                createdBy: input.actorId,
                ...issue,
            });
            issueIds.push(created.id);
        }
    })();

    return {
        submission: getSubmissionPackage(input.tenantId, submission.id)!,
        binding: getProjectSolutionBinding(input.tenantId, submission.projectId)!,
        issues: issueIds.map((id) => getReviewIssue(input.tenantId, id)!),
    };
}

export function returnSubmissionWithArtifactAndCreateIssues(input: {
    tenantId: string;
    submissionPackageId: string;
    expectedState: ProjectWorkflowState;
    nextState: ProjectWorkflowState;
    actorId: string;
    actorRole: string;
    details?: unknown;
    artifact: {
        id: string;
        baseCalculationHash: string;
        baseReportHash: string;
        reviewedCalculationHash: string;
        reviewedReportHash: string;
        manifestHash: string;
        packagePath: string;
        reviewedAt: string;
    };
    issues: Array<{
        targetType: ReviewIssueTarget;
        targetRef?: string | null;
        message: string;
    }>;
}): {
    submission: SubmissionPackage;
    binding: ProjectSolutionBinding;
    artifact: ReviewReturnArtifact;
    issues: ReviewIssue[];
} {
    const source = getSubmissionPackage(input.tenantId, input.submissionPackageId);
    if (!source) throw new RepositoryNotFoundError('Source submission package does not exist');
    if (source.stage !== 'review' && source.stage !== 'final_review') {
        throw new RepositoryValidationError('Issuance submissions cannot create review return artifacts');
    }
    const stage: ReviewArtifactStage = source.stage;

    let result: ReturnType<typeof returnSubmissionAndCreateIssues> | null = null;
    getDb().transaction(() => {
        createReviewReturnArtifact({
            ...input.artifact,
            tenantId: input.tenantId,
            projectId: source.projectId,
            sourceSubmissionPackageId: source.id,
            stage,
            reviewerId: input.actorId,
        });
        result = returnSubmissionAndCreateIssues({
            tenantId: input.tenantId,
            submissionPackageId: source.id,
            expectedState: input.expectedState,
            nextState: input.nextState,
            actorId: input.actorId,
            actorRole: input.actorRole,
            details: input.details,
            issues: input.issues,
        });
    })();

    return {
        ...result!,
        artifact: getReviewReturnArtifact(input.tenantId, input.artifact.id)!,
    };
}

export function createReviewIssue(input: {
    tenantId: string;
    projectId: string;
    submissionPackageId: string;
    stage: SubmissionStage;
    targetType: ReviewIssueTarget;
    targetRef?: string | null;
    message: string;
    createdBy: string;
}): ReviewIssue {
    if (!input.message.trim()) throw new RepositoryValidationError('审核意见不能为空');
    const actorRole = assertTenantUser(input.tenantId, input.createdBy);
    const submission = getSubmissionPackage(input.tenantId, input.submissionPackageId);
    if (!submission || submission.projectId !== input.projectId) {
        throw new RepositoryNotFoundError('提交包不存在');
    }
    if (submission.stage !== input.stage) {
        throw new RepositoryValidationError('审核意见阶段与提交包不一致');
    }
    const id = uuidv4();
    const now = new Date().toISOString();
    const db = getDb();
    db.transaction(() => {
        db.prepare(
            `INSERT INTO review_issues (
                id, tenant_id, project_id, submission_package_id, stage, target_type,
                target_ref, message, status, created_by, created_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
        ).run(
            id,
            input.tenantId,
            input.projectId,
            input.submissionPackageId,
            input.stage,
            input.targetType,
            input.targetRef ?? null,
            input.message.trim(),
            input.createdBy,
            now,
        );
        appendWorkflowEvent({
            tenantId: input.tenantId,
            projectId: input.projectId,
            submissionPackageId: input.submissionPackageId,
            eventType: 'review_issue_created',
            actorId: input.createdBy,
            actorRole,
            details: { issueId: id, targetType: input.targetType, targetRef: input.targetRef ?? null },
            createdAt: now,
        });
    })();
    return getReviewIssue(input.tenantId, id)!;
}

export function getReviewIssue(tenantId: string, id: string): ReviewIssue | null {
    const row = getDb().prepare(
        'SELECT * FROM review_issues WHERE tenant_id = ? AND id = ?',
    ).get(tenantId, id) as ReviewIssueRow | undefined;
    return row ? rowToIssue(row) : null;
}

export function listReviewIssues(tenantId: string, submissionPackageId: string): ReviewIssue[] {
    const rows = getDb().prepare(
        `SELECT * FROM review_issues
         WHERE tenant_id = ? AND submission_package_id = ? ORDER BY created_at ASC`,
    ).all(tenantId, submissionPackageId) as ReviewIssueRow[];
    return rows.map(rowToIssue);
}

export function resolveReviewIssue(tenantId: string, id: string, resolvedBy: string): ReviewIssue {
    const actorRole = assertTenantUser(tenantId, resolvedBy);
    const existing = getReviewIssue(tenantId, id);
    if (!existing) throw new RepositoryNotFoundError('审核意见不存在');
    const now = new Date().toISOString();
    const db = getDb();
    db.transaction(() => {
        const result = db.prepare(
            `UPDATE review_issues SET status = 'resolved', resolved_by = ?, resolved_at = ?
             WHERE tenant_id = ? AND id = ? AND status = 'open'`,
        ).run(resolvedBy, now, tenantId, id);
        if (result.changes !== 1) throw new RepositoryConflictError('审核意见已经处理');
        appendWorkflowEvent({
            tenantId,
            projectId: existing.projectId,
            submissionPackageId: existing.submissionPackageId,
            eventType: 'review_issue_resolved',
            actorId: resolvedBy,
            actorRole,
            details: { issueId: id },
            createdAt: now,
        });
    })();
    return getReviewIssue(tenantId, id)!;
}

export function getWorkflowEvent(tenantId: string, id: string): WorkflowEvent | null {
    const row = getDb().prepare(
        'SELECT * FROM workflow_events WHERE tenant_id = ? AND id = ?',
    ).get(tenantId, id) as WorkflowEventRow | undefined;
    return row ? rowToEvent(row) : null;
}

export function listProjectWorkflowEvents(tenantId: string, projectId: string): WorkflowEvent[] {
    const rows = getDb().prepare(
        `SELECT * FROM workflow_events
         WHERE tenant_id = ? AND project_id = ? ORDER BY created_at ASC`,
    ).all(tenantId, projectId) as WorkflowEventRow[];
    return rows.map(rowToEvent);
}
