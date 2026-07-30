import { findUserById } from '@/lib/auth/store';
import {
  getProjectSolutionBinding,
  transitionProjectWorkflow,
} from '@/lib/repositories/project-workflow-repo';

export function invalidateApprovalAfterFileChange(input: {
  tenantId: string;
  projectId: string;
  actorId: string;
  document: 'calculation' | 'report';
}): void {
  const actor = findUserById(input.actorId);
  if (!actor || actor.tenantId !== input.tenantId) return;

  const binding = getProjectSolutionBinding(input.tenantId, input.projectId);
  if (!binding || (binding.workflowState !== 'approved' && binding.workflowState !== 'issued')) return;

  try {
    transitionProjectWorkflow({
      tenantId: input.tenantId,
      projectId: input.projectId,
      expectedState: binding.workflowState,
      nextState: 'invalidated',
      actorId: actor.id,
      actorRole: actor.role,
      eventType: 'file_changed_after_approval',
      details: { document: input.document },
    });
  } catch (error) {
    const current = getProjectSolutionBinding(input.tenantId, input.projectId);
    if (current?.workflowState === 'approved' || current?.workflowState === 'issued') throw error;
  }
}
