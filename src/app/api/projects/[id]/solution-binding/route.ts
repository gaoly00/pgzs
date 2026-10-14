import { NextRequest, NextResponse } from 'next/server';
import { withAuth } from '@/lib/auth/with-auth';
import { getProjectForReadAccess } from '@/lib/repositories/project-repo';
import { getContentVersionsByIds } from '@/lib/repositories/content-version-repo';
import {
    assertProjectWorkflowAccess,
    bindProjectSolution,
    getProjectSolutionBinding,
    removeInitialProjectSolutionBinding,
} from '@/lib/repositories/project-workflow-repo';
import { getSolutionVersion } from '@/lib/repositories/solution-version-repo';
import { workflowApiError } from '@/lib/api/workflow-api-errors';
import { getProjectFileHashes } from '@/lib/project-document-files';
import {
    hasCalculationWorkbook,
    readCalculationWorkbook,
    writeCalculationWorkbook,
} from '@/lib/onlyoffice-calculation-store';
import { hasOnlyOfficeMainReport, writeOnlyOfficeReport } from '@/lib/onlyoffice-document-store';
import { initializeProjectFilesFromSolution, readStoredAsset } from '@/lib/solution-file-store';
import { removeProjectDocumentFiles } from '@/lib/project-document-files';
import {
    SolutionContractValidationError,
    validateMethodSelection,
} from '@/lib/solution-contract';
import { compileXlsxMethodProfile } from '@/lib/xlsx-method-profile';
import { hasBusinessRole } from '@/lib/organization-store';
import { isProjectEditableState } from '@/lib/project-workflow-domain';

export const GET = withAuth(async (
    _request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    const { id: projectId } = await params;
    const project = getProjectForReadAccess(session.tenantId, projectId, session.userId, session.role);
    if (!project) return NextResponse.json({ error: '项目不存在' }, { status: 404 });

    const binding = getProjectSolutionBinding(session.tenantId, projectId);
    const isProjectOwner = project.userId === session.userId;
    const canEditProjectData = isProjectOwner
        && hasBusinessRole(session.tenantId, session.userId, 'valuer')
        && (!binding || isProjectEditableState(binding.workflowState));
    if (!binding) {
        return NextResponse.json({ binding: null, solutionVersion: null, contentVersions: [], isProjectOwner, canEditProjectData });
    }
    const solutionVersion = getSolutionVersion(session.tenantId, binding.solutionVersionId);
    const contentVersions = getContentVersionsByIds(session.tenantId, binding.contentVersionIds);
    let files: ReturnType<typeof getProjectFileHashes>;
    try {
        files = getProjectFileHashes(session.tenantId, projectId);
    } catch {
        return NextResponse.json({
            error: '项目方案文件缺失，请重新提交当前方案绑定以恢复文件',
            code: 'PROJECT_SOLUTION_FILES_MISSING',
            recoverable: true,
        }, { status: 409 });
    }
    return NextResponse.json({
        binding,
        solutionVersion,
        contentVersions,
        files,
        isProjectOwner,
        canEditProjectData,
    });
});

export const POST = withAuth(async (
    request: NextRequest,
    session,
    { params }: { params: Promise<{ id: string }> },
) => {
    const { id: projectId } = await params;
    try {
        assertProjectWorkflowAccess({
            tenantId: session.tenantId,
            projectId,
            userId: session.userId,
            role: session.role,
            access: 'operate',
        });
    } catch (error) {
        return workflowApiError(error);
    }

    const body = (await request.json().catch(() => ({}))) as {
        solutionVersionId?: unknown;
        contentVersionIds?: unknown;
        selectedMethods?: unknown;
        methodReason?: unknown;
    };
    const solutionVersionId = typeof body.solutionVersionId === 'string' ? body.solutionVersionId : undefined;
    const contentVersionIds = Array.isArray(body.contentVersionIds)
        ? body.contentVersionIds.filter((id): id is string => typeof id === 'string')
        : [];
    const existing = getProjectSolutionBinding(session.tenantId, projectId);
    const targetSolutionId = solutionVersionId ?? existing?.solutionVersionId;
    if (!targetSolutionId) {
        return NextResponse.json({ error: '首次绑定项目时必须选择机构方案版本' }, { status: 400 });
    }
    const solution = getSolutionVersion(session.tenantId, targetSolutionId);
    if (!solution?.excel || !solution.word || solution.status !== 'published') {
        return NextResponse.json({ error: '只能绑定本机构已发布且文件完整的方案版本' }, { status: 422 });
    }

    let methodSelection;
    try {
        methodSelection = validateMethodSelection(
            solution.contract,
            Array.isArray(body.selectedMethods) ? body.selectedMethods : existing?.methodSelection ?? [],
            body.methodReason ?? existing?.methodReason,
        );
    } catch (error) {
        if (error instanceof SolutionContractValidationError) {
            return NextResponse.json({ error: error.message }, { status: 400 });
        }
        throw error;
    }
    const profileAssets = methodSelection?.profile.compiled;
    if (methodSelection && !profileAssets) {
        return NextResponse.json({ error: '所选方法组合尚未完成编译，不能初始化项目' }, { status: 422 });
    }
    if (existing && existing.solutionVersionId !== targetSolutionId) {
        return NextResponse.json({
            error: '已绑定项目不能直接切换机构方案版本，请新建项目后选择新的方案版本',
        }, { status: 409 });
    }

    const hasCalculationBeforeBind = hasCalculationWorkbook(session.tenantId, projectId);
    const hasReportBeforeBind = hasOnlyOfficeMainReport(session.tenantId, projectId);
    const methodChangedBeforeBind = Boolean(existing && existing.methodProfileId !== (methodSelection?.methodProfileId ?? null));
    const updatedCalculationBytes = existing && methodChangedBeforeBind && hasCalculationBeforeBind && methodSelection
        ? compileXlsxMethodProfile({
            templateBytes: readCalculationWorkbook(session.tenantId, projectId),
            selectedMethods: methodSelection.selectedMethods,
        }).bytes
        : null;

    let initialBindingCreated = false;
    try {
        const binding = bindProjectSolution({
            tenantId: session.tenantId,
            projectId,
            solutionVersionId: targetSolutionId,
            contentVersionIds,
            selectedMethods: methodSelection?.selectedMethods,
            methodReason: methodSelection?.methodReason,
            boundBy: session.userId,
        });
        initialBindingCreated = !existing;
        if (!existing || !hasCalculationBeforeBind) {
            initializeProjectFilesFromSolution({
                tenantId: session.tenantId,
                projectId,
                solutionVersionId: targetSolutionId,
                excel: profileAssets?.excel ?? solution.excel,
                word: profileAssets?.word ?? solution.word,
            });
        } else if (updatedCalculationBytes) {
            writeCalculationWorkbook(session.tenantId, projectId, updatedCalculationBytes);
            if (!hasReportBeforeBind) {
                writeOnlyOfficeReport(session.tenantId, projectId, readStoredAsset(profileAssets!.word));
            }
        } else if (!hasReportBeforeBind) {
            writeOnlyOfficeReport(session.tenantId, projectId, readStoredAsset(profileAssets?.word ?? solution.word));
        }
        const contentVersions = getContentVersionsByIds(session.tenantId, binding.contentVersionIds);
        return NextResponse.json({
            binding,
            solutionVersion: solution,
            contentVersions,
            files: getProjectFileHashes(session.tenantId, projectId),
        });
    } catch (error) {
        if (initialBindingCreated) {
            try { removeProjectDocumentFiles(session.tenantId, projectId); } catch { /* preserve original error */ }
            try {
                removeInitialProjectSolutionBinding({
                    tenantId: session.tenantId,
                    projectId,
                    removedBy: session.userId,
                });
            } catch { /* preserve original error */ }
        } else if (existing && methodChangedBeforeBind) {
            try {
                bindProjectSolution({
                    tenantId: session.tenantId,
                    projectId,
                    solutionVersionId: existing.solutionVersionId,
                    contentVersionIds: existing.contentVersionIds,
                    selectedMethods: existing.methodSelection,
                    methodReason: existing.methodReason,
                    boundBy: session.userId,
                });
            } catch { /* preserve original error */ }
        }
        return workflowApiError(error);
    }
});
