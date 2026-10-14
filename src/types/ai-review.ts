export type AiServiceScope = 'institution' | 'personal';
export type AiServiceProvider = 'openai' | 'deepseek';
export type AiReviewFindingSource = 'local' | 'ai';
export type AiReviewFindingSeverity = 'error' | 'review' | 'advice';
export type AiReviewTargetType = 'report' | 'calculation' | 'cross_check' | 'general';
export type AiReviewHandlingStatus = 'resolved' | 'retained';
export type AiReviewTopic = 'foundation' | 'rights' | 'cross_check' | 'sales' | 'income' | 'cost' | 'special';

export interface AiReviewSnippet {
  location: string;
  text: string;
}

export interface AiReviewPacket {
  id: string;
  topic: AiReviewTopic;
  title: string;
  focus: string;
  reportSnippets: AiReviewSnippet[];
  workbookSnippets: AiReviewSnippet[];
}

export interface AiReviewFinding {
  id: string;
  source: AiReviewFindingSource;
  severity: AiReviewFindingSeverity;
  targetType: AiReviewTargetType;
  title: string;
  location: string | null;
  evidence: string;
  message: string;
  suggestion: string;
  ruleRef: string | null;
}

export interface AiReviewHandling {
  status: AiReviewHandlingStatus;
  explanation: string | null;
  updatedAt: string;
  updatedBy: string;
}

export interface AiReviewRun {
  id: string;
  tenantId: string;
  projectId: string;
  requestedBy: string;
  calculationHash: string;
  reportHash: string;
  status: 'running' | 'completed' | 'failed';
  serviceScope: AiServiceScope | null;
  provider: string | null;
  model: string | null;
  localFindings: AiReviewFinding[];
  aiFindings: AiReviewFinding[];
  handling: Record<string, AiReviewHandling>;
  errorMessage: string | null;
  usage: { inputTokens: number | null; outputTokens: number | null; totalTokens: number | null };
  rulesVersion: string;
  startedAt: string;
  completedAt: string | null;
}

export interface AiServiceSummary {
  scope: AiServiceScope;
  provider: AiServiceProvider;
  baseUrl: string;
  model: string;
  enabled: boolean;
  configured: boolean;
  maskedKey: string | null;
}

export interface AiReviewPolicy {
  requireBeforeReview: boolean;
  allowPersonalService: boolean;
}
