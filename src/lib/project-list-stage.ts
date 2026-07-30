import type { ProjectWorkflowState } from '@/types/institution-workflow';

export type ProjectListStage =
  | 'draft'
  | 'data-entry'
  | 'pending-review'
  | 'completed'
  | 'archived'
  | 'review_pending'
  | 'review_returned'
  | 'review_approved'
  | 'final_pending'
  | 'final_returned'
  | 'approved'
  | 'issued'
  | 'invalidated';

type BadgeVariant = 'default' | 'secondary' | 'destructive' | 'outline';

export const PROJECT_LIST_STAGE_CONFIG: Record<ProjectListStage, {
  label: string;
  progress: number;
  badgeVariant: BadgeVariant;
}> = {
  draft: { label: '草稿', progress: 10, badgeVariant: 'secondary' },
  'data-entry': { label: '数据录入', progress: 35, badgeVariant: 'default' },
  'pending-review': { label: '待审核', progress: 50, badgeVariant: 'default' },
  completed: { label: '已完成', progress: 100, badgeVariant: 'outline' },
  archived: { label: '已归档', progress: 100, badgeVariant: 'secondary' },
  review_pending: { label: '待复审', progress: 50, badgeVariant: 'default' },
  review_returned: { label: '复审退回', progress: 45, badgeVariant: 'destructive' },
  review_approved: { label: '复审通过', progress: 65, badgeVariant: 'outline' },
  final_pending: { label: '待终审', progress: 80, badgeVariant: 'default' },
  final_returned: { label: '终审退回', progress: 75, badgeVariant: 'destructive' },
  approved: { label: '终审通过', progress: 95, badgeVariant: 'outline' },
  issued: { label: '已出具', progress: 100, badgeVariant: 'outline' },
  invalidated: { label: '审批已失效', progress: 85, badgeVariant: 'destructive' },
};

export const PROJECT_LIST_STAGE_OPTIONS: ProjectListStage[] = [
  'draft',
  'review_pending',
  'review_returned',
  'review_approved',
  'final_pending',
  'final_returned',
  'approved',
  'issued',
  'invalidated',
  'data-entry',
  'pending-review',
  'completed',
  'archived',
];

export function resolveProjectListStage(project: {
  workflowState?: ProjectWorkflowState;
  hasApprovedReview?: boolean;
  status?: { phase?: string };
}): ProjectListStage {
  if (project.workflowState === 'working') {
    return project.hasApprovedReview ? 'review_approved' : 'draft';
  }
  if (project.workflowState) return project.workflowState;
  const legacyPhase = project.status?.phase;
  return legacyPhase && legacyPhase in PROJECT_LIST_STAGE_CONFIG
    ? legacyPhase as ProjectListStage
    : 'draft';
}
