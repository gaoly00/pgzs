import { findUserById, type UserRole } from '@/lib/auth/store';
import { getProjectForReadAccess, type ServerProject } from '@/lib/repositories/project-repo';
import { getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import type { ProjectWorkflowState } from '@/types/institution-workflow';

export interface OnlyOfficeProjectAccess {
  project: ServerProject;
  role: UserRole;
  canEditReport: boolean;
  canEditCalculation: boolean;
  canReviewReport: boolean;
}

const EDITABLE_STATES: ProjectWorkflowState[] = [
  'working',
  'review_returned',
  'final_returned',
  'invalidated',
];

export function getOnlyOfficeEditAccess(input: {
  role: UserRole;
  workflowState?: ProjectWorkflowState;
  isProjectOwner: boolean;
}): Pick<OnlyOfficeProjectAccess, 'canEditReport' | 'canEditCalculation' | 'canReviewReport'> {
  const canOperate = input.role === 'admin'
    || input.role === 'manager'
    || (input.role === 'valuer' && input.isProjectOwner);
  const editable = Boolean(input.workflowState && EDITABLE_STATES.includes(input.workflowState));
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
  });

  return {
    project,
    role: actor.role,
    ...editAccess,
  };
}
