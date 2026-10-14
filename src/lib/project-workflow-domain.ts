export type ProjectWorkflowState =
  | 'working'
  | 'review_pending'
  | 'review_returned'
  | 'final_pending'
  | 'final_returned'
  | 'approved'
  | 'issued'
  | 'invalidated';

export type WorkflowAction = 'submit_review' | 'submit_final' | 'approve' | 'return' | 'issue' | 'invalidate';

export const EDITABLE_PROJECT_WORKFLOW_STATES: readonly ProjectWorkflowState[] = [
  'working',
  'review_returned',
  'final_returned',
];

export function isProjectEditableState(state: ProjectWorkflowState | undefined): boolean {
  return state !== undefined && EDITABLE_PROJECT_WORKFLOW_STATES.includes(state);
}

export interface WorkflowContext {
  state: ProjectWorkflowState;
  reviewStage?: 'review' | 'final_review';
  hasApprovedReview?: boolean;
  currentHashes?: { calculation: string; report: string };
  approvedHashes?: { calculation: string; report: string };
}

export interface WorkflowDecision {
  nextState: ProjectWorkflowState;
  submissionStage?: 'review' | 'final_review' | 'issuance';
}

export class InvalidWorkflowTransitionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidWorkflowTransitionError';
  }
}

export function decideWorkflowTransition(context: WorkflowContext, action: WorkflowAction): WorkflowDecision {
  const { state } = context;
  if (action === 'submit_review' && isProjectEditableState(state)) {
    return { nextState: 'review_pending', submissionStage: 'review' };
  }
  if (action === 'submit_final' && (state === 'working' || state === 'final_returned')) {
    if (!context.hasApprovedReview) throw new InvalidWorkflowTransitionError('尚无有效的复审通过版本，不能提交终审');
    return { nextState: 'final_pending', submissionStage: 'final_review' };
  }
  if (action === 'approve' && state === 'review_pending' && context.reviewStage === 'review') {
    return { nextState: 'final_pending', submissionStage: 'final_review' };
  }
  if (action === 'approve' && state === 'final_pending' && context.reviewStage === 'final_review') {
    return { nextState: 'approved' };
  }
  if (action === 'return' && state === 'review_pending' && context.reviewStage === 'review') {
    return { nextState: 'review_returned' };
  }
  if (action === 'return' && state === 'final_pending' && context.reviewStage === 'final_review') {
    return { nextState: 'final_returned' };
  }
  if (action === 'issue' && state === 'approved') {
    assertApprovalStillValid(context);
    return { nextState: 'issued', submissionStage: 'issuance' };
  }
  if (action === 'invalidate' && (state === 'approved' || state === 'issued')) {
    return { nextState: 'invalidated' };
  }
  throw new InvalidWorkflowTransitionError(`状态 ${state} 不允许执行 ${action}`);
}

export function approvalStillValid(context: WorkflowContext): boolean {
  if (!context.currentHashes || !context.approvedHashes) return false;
  return context.currentHashes.calculation === context.approvedHashes.calculation
    && context.currentHashes.report === context.approvedHashes.report;
}

export function assertApprovalStillValid(context: WorkflowContext): void {
  if (!approvalStillValid(context)) {
    throw new InvalidWorkflowTransitionError('审批绑定的文件已经变化，原审批已失效，必须重新提交');
  }
}

export function canMutateReportDraft(state: ProjectWorkflowState): boolean {
  return isProjectEditableState(state);
}
