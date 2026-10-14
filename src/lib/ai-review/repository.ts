import { randomUUID } from 'crypto';

import { getDb } from '@/lib/db';
import type {
  AiReviewFinding,
  AiReviewHandling,
  AiReviewPolicy,
  AiReviewRun,
  AiServiceProvider,
  AiServiceScope,
  AiServiceSummary,
} from '@/types/ai-review';
import { decryptApiKey, encryptApiKey, maskApiKey } from './credential';

type ServiceRow = {
  id: string; tenant_id: string; scope: AiServiceScope; user_id: string | null;
  provider: AiServiceProvider; base_url: string; model: string; encrypted_api_key: string; enabled: number;
};

type RunRow = {
  id: string; tenant_id: string; project_id: string; requested_by: string;
  calculation_hash: string; report_hash: string; status: AiReviewRun['status'];
  service_scope: AiServiceScope | null; provider: string | null; model: string | null;
  local_findings_json: string; ai_findings_json: string; handling_json: string;
  error_message: string | null; rules_version: string; started_at: string; completed_at: string | null;
  usage_json: string;
};

function parseJson<T>(value: string, fallback: T): T {
  try { return JSON.parse(value) as T; } catch { return fallback; }
}

function mapRun(row: RunRow): AiReviewRun {
  return {
    id: row.id, tenantId: row.tenant_id, projectId: row.project_id, requestedBy: row.requested_by,
    calculationHash: row.calculation_hash, reportHash: row.report_hash, status: row.status,
    serviceScope: row.service_scope, provider: row.provider, model: row.model,
    localFindings: parseJson<AiReviewFinding[]>(row.local_findings_json, []),
    aiFindings: parseJson<AiReviewFinding[]>(row.ai_findings_json, []),
    handling: parseJson<Record<string, AiReviewHandling>>(row.handling_json, {}),
    errorMessage: row.error_message, rulesVersion: row.rules_version,
    usage: parseJson(row.usage_json, { inputTokens: null, outputTokens: null, totalTokens: null }),
    startedAt: row.started_at, completedAt: row.completed_at,
  };
}

export function getAiReviewPolicy(tenantId: string): AiReviewPolicy {
  const row = getDb().prepare(
    'SELECT require_before_review, allow_personal_service FROM ai_review_policies WHERE tenant_id = ?',
  ).get(tenantId) as { require_before_review: number; allow_personal_service: number } | undefined;
  return {
    requireBeforeReview: row ? Boolean(row.require_before_review) : false,
    allowPersonalService: row ? Boolean(row.allow_personal_service) : true,
  };
}

export function saveAiReviewPolicy(input: AiReviewPolicy & { tenantId: string; updatedBy: string }): AiReviewPolicy {
  getDb().prepare(`
    INSERT INTO ai_review_policies (tenant_id, require_before_review, allow_personal_service, updated_by, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(tenant_id) DO UPDATE SET
      require_before_review = excluded.require_before_review,
      allow_personal_service = excluded.allow_personal_service,
      updated_by = excluded.updated_by,
      updated_at = excluded.updated_at
  `).run(input.tenantId, Number(input.requireBeforeReview), Number(input.allowPersonalService), input.updatedBy, new Date().toISOString());
  return getAiReviewPolicy(input.tenantId);
}

function getServiceRow(tenantId: string, scope: AiServiceScope, userId?: string): ServiceRow | undefined {
  return getDb().prepare(`
    SELECT * FROM ai_service_settings
    WHERE tenant_id = ? AND scope = ? AND ${scope === 'personal' ? 'user_id = ?' : 'user_id IS NULL'}
  `).get(...(scope === 'personal' ? [tenantId, scope, userId] : [tenantId, scope])) as ServiceRow | undefined;
}

export function getAiServiceSummary(tenantId: string, scope: AiServiceScope, userId?: string): AiServiceSummary {
  const row = getServiceRow(tenantId, scope, userId);
  if (!row) return { scope, provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: '', enabled: false, configured: false, maskedKey: null };
  let maskedKey = 'configured';
  try { maskedKey = maskApiKey(decryptApiKey(row.encrypted_api_key)); } catch { /* never expose decryption errors */ }
  return { scope, provider: row.provider, baseUrl: row.base_url, model: row.model, enabled: Boolean(row.enabled), configured: true, maskedKey };
}

export function saveAiService(input: {
  tenantId: string; scope: AiServiceScope; userId?: string; provider: AiServiceProvider; baseUrl: string; model: string; apiKey?: string; enabled: boolean;
}): AiServiceSummary {
  const existing = getServiceRow(input.tenantId, input.scope, input.userId);
  if (existing && existing.provider !== input.provider && !input.apiKey) {
    throw new Error('切换 AI 服务商时必须填写新的 API Key');
  }
  const encryptedKey = input.apiKey ? encryptApiKey(input.apiKey) : existing?.encrypted_api_key;
  if (!encryptedKey) throw new Error('API Key is required');
  const now = new Date().toISOString();
  getDb().prepare(`
    INSERT INTO ai_service_settings
      (id, tenant_id, scope, user_id, provider, base_url, model, encrypted_api_key, enabled, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT DO UPDATE SET provider = excluded.provider, base_url = excluded.base_url, model = excluded.model,
      encrypted_api_key = excluded.encrypted_api_key, enabled = excluded.enabled, updated_at = excluded.updated_at
  `).run(existing?.id ?? randomUUID(), input.tenantId, input.scope, input.scope === 'personal' ? input.userId : null,
    input.provider, input.baseUrl, input.model, encryptedKey, Number(input.enabled), existing ? now : now, now);
  return getAiServiceSummary(input.tenantId, input.scope, input.userId);
}

export function deleteAiService(tenantId: string, scope: AiServiceScope, userId?: string): void {
  getDb().prepare(`DELETE FROM ai_service_settings WHERE tenant_id = ? AND scope = ? AND ${scope === 'personal' ? 'user_id = ?' : 'user_id IS NULL'}`)
    .run(...(scope === 'personal' ? [tenantId, scope, userId] : [tenantId, scope]));
}

export function resolveAiService(tenantId: string, userId: string, preferred?: AiServiceScope) {
  const policy = getAiReviewPolicy(tenantId);
  const personal = policy.allowPersonalService ? getServiceRow(tenantId, 'personal', userId) : undefined;
  const institution = getServiceRow(tenantId, 'institution');
  const candidates = preferred === 'institution' ? [institution] : preferred === 'personal' ? [personal] : [personal, institution];
  const row = candidates.find((candidate) => candidate?.enabled);
  if (!row) return null;
  return { scope: row.scope, provider: row.provider, baseUrl: row.base_url, model: row.model, apiKey: decryptApiKey(row.encrypted_api_key) };
}

export function createAiReviewRun(input: Omit<AiReviewRun, 'id'>): AiReviewRun {
  const id = randomUUID();
  getDb().prepare(`
    INSERT INTO ai_review_runs (id, tenant_id, project_id, requested_by, calculation_hash, report_hash,
      status, service_scope, provider, model, local_findings_json, ai_findings_json, handling_json,
      error_message, usage_json, rules_version, started_at, completed_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, input.tenantId, input.projectId, input.requestedBy, input.calculationHash, input.reportHash,
    input.status, input.serviceScope, input.provider, input.model, JSON.stringify(input.localFindings),
    JSON.stringify(input.aiFindings), JSON.stringify(input.handling), input.errorMessage,
    JSON.stringify(input.usage), input.rulesVersion, input.startedAt, input.completedAt);
  return getAiReviewRun(input.tenantId, id)!;
}

export function getAiReviewRun(tenantId: string, id: string): AiReviewRun | undefined {
  const row = getDb().prepare('SELECT * FROM ai_review_runs WHERE tenant_id = ? AND id = ?').get(tenantId, id) as RunRow | undefined;
  return row ? mapRun(row) : undefined;
}

export function getLatestAiReviewRun(tenantId: string, projectId: string): AiReviewRun | undefined {
  const row = getDb().prepare('SELECT * FROM ai_review_runs WHERE tenant_id = ? AND project_id = ? ORDER BY started_at DESC LIMIT 1')
    .get(tenantId, projectId) as RunRow | undefined;
  return row ? mapRun(row) : undefined;
}

export function saveAiReviewHandling(tenantId: string, runId: string, findingId: string, handling: AiReviewHandling): AiReviewRun {
  const run = getAiReviewRun(tenantId, runId);
  if (!run) throw new Error('AI review run not found');
  const findingExists = [...run.localFindings, ...run.aiFindings].some((finding) => finding.id === findingId);
  if (!findingExists) throw new Error('AI review finding not found');
  const next = { ...run.handling, [findingId]: handling };
  getDb().prepare('UPDATE ai_review_runs SET handling_json = ? WHERE tenant_id = ? AND id = ?')
    .run(JSON.stringify(next), tenantId, runId);
  return { ...run, handling: next };
}
