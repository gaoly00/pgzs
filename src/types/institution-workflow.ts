import type { MethodKey } from '@/lib/solution-contract';

export type VersionStatus = 'draft' | 'published' | 'retired';

export interface SolutionFileDescriptor {
    fileName: string;
    storagePath: string;
    sha256: string;
    size: number;
}

export interface SolutionVersion {
    id: string;
    tenantId: string;
    solutionKey: string;
    name: string;
    description: string;
    versionNumber: number;
    status: VersionStatus;
    excel: SolutionFileDescriptor | null;
    word: SolutionFileDescriptor | null;
    contract: unknown;
    preflightRules: unknown;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
    publishedBy: string | null;
    publishedAt: string | null;
    retiredAt: string | null;
}

export type ContentCategory = 'fixed' | 'regional' | 'market' | 'method' | 'policy';

export interface ContentVersion {
    id: string;
    tenantId: string;
    contentKey: string;
    title: string;
    category: ContentCategory;
    region: string | null;
    propertyType: string | null;
    effectiveFrom: string | null;
    effectiveTo: string | null;
    body: string;
    versionNumber: number;
    status: VersionStatus;
    createdBy: string;
    createdAt: string;
    updatedAt: string;
    publishedBy: string | null;
    publishedAt: string | null;
    retiredAt: string | null;
}

export type ProjectWorkflowState =
    | 'working'
    | 'review_pending'
    | 'review_returned'
    | 'final_pending'
    | 'final_returned'
    | 'approved'
    | 'issued'
    | 'invalidated';

export interface ProjectWorkflowSummary {
    workflowState: ProjectWorkflowState;
    hasApprovedReview: boolean;
}

export interface ProjectSolutionBinding {
    tenantId: string;
    projectId: string;
    solutionVersionId: string;
    contentVersionIds: string[];
    methodProfileId: string | null;
    methodSelection: MethodKey[];
    methodReason: string | null;
    workflowState: ProjectWorkflowState;
    boundBy: string;
    boundAt: string;
    updatedAt: string;
}

export type SubmissionStage = 'review' | 'final_review' | 'issuance';
export type SubmissionStatus = 'submitted' | 'returned' | 'approved' | 'issued' | 'invalidated';

export interface SubmissionPackage {
    id: string;
    tenantId: string;
    projectId: string;
    sequence: number;
    stage: SubmissionStage;
    status: SubmissionStatus;
    actorId: string;
    actorRole: string;
    assigneeId: string | null;
    assignedBy: string | null;
    assignedAt: string | null;
    solutionVersionId: string;
    contentVersionIds: string[];
    methodProfileId: string | null;
    methodSelection: MethodKey[];
    methodReason: string | null;
    calculationHash: string;
    reportHash: string;
    baseCalculationHash: string | null;
    baseReportHash: string | null;
    packagePath: string;
    extraction: unknown;
    preflight: unknown;
    reviewMetadata: unknown;
    createdAt: string;
    updatedAt: string;
}

export type ReviewArtifactStage = 'review' | 'final_review';

export interface ReviewReturnArtifact {
    id: string;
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
    reviewedAt: string;
}

export interface WorkflowAssignee {
    id: string;
    username: string;
    displayName: string;
    role: 'reviewer' | 'manager';
}

export interface WorkflowReviewTask {
    submissionPackageId: string;
    projectId: string;
    projectName: string;
    projectNumber: string | null;
    stage: 'review' | 'final_review';
    submittedById: string;
    submittedByUsername: string;
    submittedByDisplayName: string;
    assigneeId: string | null;
    assigneeUsername: string | null;
    assigneeDisplayName: string | null;
    submittedAt: string;
}

export interface CompletedWorkflowReviewTask extends WorkflowReviewTask {
    status: 'returned' | 'approved';
    completedAt: string;
}

export type ReviewIssueStatus = 'open' | 'resolved';
export type ReviewIssueTarget = 'report' | 'calculation' | 'general';

export interface ReviewIssue {
    id: string;
    tenantId: string;
    projectId: string;
    submissionPackageId: string;
    stage: SubmissionStage;
    targetType: ReviewIssueTarget;
    targetRef: string | null;
    message: string;
    status: ReviewIssueStatus;
    createdBy: string;
    createdAt: string;
    resolvedBy: string | null;
    resolvedAt: string | null;
}

export interface WorkflowEvent {
    id: string;
    tenantId: string;
    projectId: string;
    submissionPackageId: string | null;
    eventType: string;
    fromState: string | null;
    toState: string | null;
    actorId: string;
    actorRole: string;
    details: unknown;
    createdAt: string;
}
