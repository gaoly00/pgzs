/**
 * 项目 API
 * GET  /api/projects — 获取当前租户的项目列表
 * POST /api/projects — 创建新项目
 */

import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { v4 as uuidv4 } from 'uuid';
import {
    listProjects,
    type ServerProject,
} from '@/lib/repositories/project-repo';
import { writeAuditLog, AuditAction } from '@/lib/audit-logger';
import {
    parseProjectCreateInput,
    ProjectCreateInputError,
} from '@/lib/project-create-input';
import { getSolutionVersion } from '@/lib/repositories/solution-version-repo';
import {
    SolutionContractValidationError,
    validateMethodSelection,
} from '@/lib/solution-contract';
import { createProjectFromSolutionProfile } from '@/lib/project-solution-initializer';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { listProjectWorkflowSummaries } from '@/lib/repositories/project-workflow-repo';
import { hasBusinessRole } from '@/lib/organization-store';

function attachWorkflowSummaries(tenantId: string, projects: ServerProject[]) {
    const summaries = listProjectWorkflowSummaries(tenantId, projects.map((project) => project.id));
    return projects.map((project) => {
        const summary = summaries.get(project.id);
        return {
            ...project,
            workflowState: summary?.workflowState,
            hasApprovedReview: summary?.hasApprovedReview ?? false,
        };
    });
}

/** GET — 获取项目列表（支持分页 ?page=1&pageSize=20） */
export const GET = withAuth(async (request, session) => {
    const { searchParams } = new URL(request.url);
    const page = parseInt(searchParams.get('page') || '1', 10);
    const pageSize = parseInt(searchParams.get('pageSize') || '0', 10);

    // pageSize=0 表示不分页，返回全量（兼容工作台大盘）
    if (pageSize <= 0) {
        const all = listProjects(session.tenantId, session.userId, 1, 10_000, session.role);
        return NextResponse.json({
            projects: attachWorkflowSummaries(session.tenantId, all.projects),
            total: all.total,
        });
    }

    const result = listProjects(session.tenantId, session.userId, page, pageSize, session.role);
    return NextResponse.json({
        projects: attachWorkflowSummaries(session.tenantId, result.projects),
        total: result.total,
        page,
        pageSize,
        totalPages: Math.ceil(result.total / pageSize),
    });
});

/** POST — 创建新项目 */
export const POST = withAuth(async (request: NextRequest, session) => {
    if (!hasBusinessRole(session.tenantId, session.userId, 'valuer')) {
        return NextResponse.json({ error: '当前账号没有创建项目的作业权限' }, { status: 403 });
    }
    const body = await request.json();
    let input;
    try {
        input = parseProjectCreateInput(body);
    } catch (error) {
        if (error instanceof ProjectCreateInputError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }
        throw error;
    }

    const solutionVersionId = typeof body.solutionVersionId === 'string' ? body.solutionVersionId : '';
    if (!solutionVersionId) {
        return NextResponse.json({ error: '创建项目时必须选择机构方案版本' }, { status: 400 });
    }
    const solution = getSolutionVersion(session.tenantId, solutionVersionId);
    if (!solution?.excel || !solution.word || solution.status !== 'published') {
        return NextResponse.json({ error: '只能使用本机构已发布且文件完整的方案版本' }, { status: 422 });
    }
    let methodSelection;
    try {
        methodSelection = validateMethodSelection(
            solution.contract,
            Array.isArray(body.selectedMethods) ? body.selectedMethods : [],
            body.methodReason,
        );
    } catch (error) {
        if (error instanceof SolutionContractValidationError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }
        throw error;
    }
    const profileAssets = methodSelection?.profile.compiled;
    if (methodSelection && !profileAssets) {
        return NextResponse.json({ error: '所选方法组合尚未完成编译，不能创建项目' }, { status: 422 });
    }

    const now = new Date().toISOString();
    const project: ServerProject = {
        id: uuidv4(),
        tenantId: session.tenantId,
        userId: session.userId,
        name: input.name,
        projectNumber: input.projectNumber,
        projectType: input.projectType,
        valuationDate: input.valuationDate,
        propertyType: input.propertyType,
        gfa: input.gfa ?? null,
        address: input.address,
        valuationMethods: methodSelection?.selectedMethods ?? input.valuationMethods ?? [],
        salesAnchors: {},
        salesResult: { unitPrice: null, totalValue: null },
        valuationConclusion: {
            methodWeights: {},
            finalUnitPrice: null,
            finalTotalPrice: null,
            finalTotalPriceWan: null,
            buildingArea: null,
            activeMethods: [],
        },
        extractedMetrics: {},
        customFields: [],
        status: {
            isDirty: false,
            reportGeneratedAt: null,
        },
        basicInfo: input.basicInfo,
        createdBy: session.userId,
        createdAt: now,
        updatedAt: now,
    };

    try {
        const binding = createProjectFromSolutionProfile({
            tenantId: session.tenantId,
            userId: session.userId,
            project,
            solutionVersionId,
            contentVersionIds: [],
            selectedMethods: methodSelection?.selectedMethods,
            methodReason: methodSelection?.methodReason,
            excel: profileAssets?.excel ?? solution.excel,
            word: profileAssets?.word ?? solution.word,
        });
        writeAuditLog({
            action: AuditAction.PROJECT_CREATE,
            userId: session.userId,
            username: session.username,
            tenantId: session.tenantId,
            targetId: project.id,
            targetType: 'project',
            details: `创建项目: ${project.name}`,
        });
        return NextResponse.json({ ok: true, project, binding }, { status: 201 });
    } catch (error) {
        return workflowApiError(error);
    }
});
