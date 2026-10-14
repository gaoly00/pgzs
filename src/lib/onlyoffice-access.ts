import { findUserById, type UserRole } from '@/lib/auth/store';
import { hasBusinessRole } from '@/lib/organization-store';
import { getProjectForReadAccess, type ServerProject } from '@/lib/repositories/project-repo';
import { getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import { isProjectEditableState, type ProjectWorkflowState } from '@/lib/project-workflow-domain';

export interface OnlyOfficeProjectAccess {
  project: ServerProject;
  role: UserRole;
  canEditReport: boolean;
  canEditCalculation: boolean;
  canReviewReport: boolean;
}

export function getOnlyOfficeEditAccess(input: {
  role: UserRole;
  workflowState?: ProjectWorkflowState;
  isProjectOwner: boolean;
  canOperateProject?: boolean;
}): Pick<OnlyOfficeProjectAccess, 'canEditReport' | 'canEditCalculation' | 'canReviewReport'> {
  const hasValuerCapability = input.canOperateProject
    ?? (input.role === 'valuer' || input.role === 'admin');
  const canOperate = input.isProjectOwner && hasValuerCapability;
  const editable = isProjectEditableState(input.workflowState);
  const canEdit = canOperate && editable;
  const canReviewReturnedReport = canEdit
    && (input.workflowState === 'review_returned' || input.workflowState === 'final_returned');

  return {
    canEditReport: canEdit,
    canEditCalculation: canEdit,
    canReviewReport: canReviewReturnedReport,
  };
}

export function getOnlyOfficeEditorAccess(canEdit: boolean, canReview = false) {
  return {
    permissions: {
      edit: canEdit,
      review: canReview,
      comment: canEdit,
    },
    mode: canEdit ? 'edit' as const : 'view' as const,
  };
}

export function isOnlyOfficeMutation(status?: number, url?: string): boolean {
  return (status === 2 || status === 6) && Boolean(url);
}

export function resolveOnlyOfficeProjectAccess(
  tenantId: string,
  projectId: string,
  actorId: string,
): OnlyOfficeProjectAccess | null {
  const actor = findUserById(actorId);
  if (!actor || actor.tenantId !== tenantId) return null;
  const project = getProjectForReadAccess(tenantId, projectId, actor.id, actor.role);
  if (!project) return null;

  const binding = getProjectSolutionBinding(tenantId, projectId);
  const editAccess = getOnlyOfficeEditAccess({
    role: actor.role,
    workflowState: binding?.workflowState,
    isProjectOwner: project.userId === actor.id,
    canOperateProject: hasBusinessRole(tenantId, actor.id, 'valuer'),
  });

  return {
    project,
    role: actor.role,
    ...editAccess,
  };
}
