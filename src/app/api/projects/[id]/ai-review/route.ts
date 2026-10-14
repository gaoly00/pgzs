import { NextResponse } from 'next/server';

import { withAuth } from '@/lib/auth/with-auth';
import { getCalculationDocumentKey, readCalculationWorkbook } from '@/lib/onlyoffice-calculation-store';
import { getOnlyOfficeDocumentKey } from '@/lib/onlyoffice-document-store';
import { forceSaveOnlyOfficeDocument } from '@/lib/onlyoffice-force-save';
import { getProjectFileHashes, readProjectReport } from '@/lib/project-document-files';
import { assertProjectWorkflowAccess, getProjectSolutionBinding } from '@/lib/repositories/project-workflow-repo';
import { createAiReviewRun, getAiReviewPolicy, getAiServiceSummary, getLatestAiReviewRun, resolveAiService } from '@/lib/ai-review/repository';
import { extractReportText, inspectReportArithmetic, inspectWorkbook } from '@/lib/ai-review/local-review';
import { AI_REVIEW_RULES_VERSION, buildTopicReviewKnowledge } from '@/lib/ai-review/knowledge';
import { buildAiReviewPackets } from '@/lib/ai-review/materials';
import { runOpenAiReview } from '@/lib/ai-review/openai-review';
import { runDeepSeekReview } from '@/lib/ai-review/deepseek-review';
import type { AiReviewFinding, AiServiceScope } from '@/types/ai-review';

async function bestEffortForceSave(keys: string[]): Promise<void> {
  await Promise.all(keys.map(async (key) => {
    try { await forceSaveOnlyOfficeDocument({ key, timeoutMs: 12_000 }); } catch { /* no active editor uses the stored file */ }
  }));
}

function addTokenUsage(values: Array<number | null>): number | null {
  const reported = values.filter((value): value is number => value !== null);
  return reported.length > 0 ? reported.reduce((sum, value) => sum + value, 0) : null;
}

function deduplicateFindings(findings: AiReviewFinding[]): AiReviewFinding[] {
  const seen = new Set<string>();
  return findings.filter((finding) => {
    const key = [finding.targetType, finding.title, finding.location ?? '', finding.evidence]
      .join('|').replace(/\s+/g, '').toLowerCase();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const GET = withAuth(async (_request, session, context) => {
  const { id: projectId } = await context.params;
  try {
    assertProjectWorkflowAccess({ tenantId: session.tenantId, projectId, userId: session.userId, role: session.role, access: 'read' });
    const latest = getLatestAiReviewRun(session.tenantId, projectId);
    const hashes = getProjectFileHashes(session.tenantId, projectId);
    const policy = getAiReviewPolicy(session.tenantId);
    const personal = getAiServiceSummary(session.tenantId, 'personal', session.userId);
    const institution = getAiServiceSummary(session.tenantId, 'institution');
    return NextResponse.json({
      latest,
      current: Boolean(latest && latest.status === 'completed' && latest.calculationHash === hashes.calculation && latest.reportHash === hashes.report),
      policy,
      services: {
        personal: policy.allowPersonalService && personal.configured && personal.enabled
          ? { available: true, model: personal.model } : { available: false, model: null },
        institution: institution.configured && institution.enabled
          ? { available: true, model: institution.model } : { available: false, model: null },
      },
    });
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'AI 审核记录读取失败' }, { status: 400 });
  }
});

export const POST = withAuth(async (request, session, context) => {
  const { id: projectId } = await context.params;
  try {
    assertProjectWorkflowAccess({ tenantId: session.tenantId, projectId, userId: session.userId, role: session.role, access: 'operate' });
    const binding = getProjectSolutionBinding(session.tenantId, projectId);
    if (!binding) return NextResponse.json({ error: '项目尚未绑定机构方案' }, { status: 409 });
    if (!['working', 'review_returned', 'invalidated'].includes(binding.workflowState)) {
      return NextResponse.json({ error: '当前流程状态不能运行提交前 AI 审核' }, { status: 409 });
    }
    const body = await request.json().catch(() => ({})) as { serviceScope?: unknown };
    const preferred = body.serviceScope === 'institution' || body.serviceScope === 'personal'
      ? body.serviceScope as AiServiceScope : undefined;
    const service = resolveAiService(session.tenantId, session.userId, preferred);
    if (!service) return NextResponse.json({ error: '没有可用的 AI 服务，请先配置个人 AI 服务或联系机构管理员' }, { status: 409 });

    await bestEffortForceSave([
      getCalculationDocumentKey(session.tenantId, projectId),
      getOnlyOfficeDocumentKey(session.tenantId, projectId),
    ]);
    const hashes = getProjectFileHashes(session.tenantId, projectId);
    const calculationBytes = readCalculationWorkbook(session.tenantId, projectId);
    const reportBytes = readProjectReport(session.tenantId, projectId);
    const workbook = inspectWorkbook(calculationBytes);
    const reportText = await extractReportText(reportBytes);
    const localFindings = [...workbook.findings, ...inspectReportArithmetic(reportText)];
    const startedAt = new Date().toISOString();
    const packets = buildAiReviewPackets({
      reportText,
      workbookBytes: calculationBytes,
      methods: binding.methodSelection,
    });
    if (packets.length === 0) {
      const errorMessage = '当前 Word 和 Excel 中没有筛选出可供专业审核的必要片段';
      const run = createAiReviewRun({
        tenantId: session.tenantId, projectId, requestedBy: session.userId,
        calculationHash: hashes.calculation, reportHash: hashes.report, status: 'failed',
        serviceScope: service.scope, provider: service.provider, model: service.model,
        localFindings, aiFindings: [], handling: {}, errorMessage,
        usage: { inputTokens: null, outputTokens: null, totalTokens: null },
        rulesVersion: AI_REVIEW_RULES_VERSION, startedAt, completedAt: new Date().toISOString(),
      });
      return NextResponse.json({ error: 'AI 专业审核未完成，本地检查结果已保留', run }, { status: 422 });
    }
    try {
      const runProviderReview = service.provider === 'deepseek' ? runDeepSeekReview : runOpenAiReview;
      const results = [];
      for (const packet of packets) {
        try {
          results.push(await runProviderReview({
            ...service,
            packet,
            knowledge: buildTopicReviewKnowledge(packet),
          }));
        } catch (error) {
          const detail = error instanceof Error ? error.message : '服务商返回异常';
          throw new Error(`${packet.title}审核未完成：${detail}`);
        }
      }
      const usage = {
        inputTokens: addTokenUsage(results.map((result) => result.usage.inputTokens)),
        outputTokens: addTokenUsage(results.map((result) => result.usage.outputTokens)),
        totalTokens: addTokenUsage(results.map((result) => result.usage.totalTokens)),
      };
      const run = createAiReviewRun({
        tenantId: session.tenantId, projectId, requestedBy: session.userId,
        calculationHash: hashes.calculation, reportHash: hashes.report, status: 'completed',
        serviceScope: service.scope, provider: service.provider, model: service.model,
        localFindings, aiFindings: deduplicateFindings(results.flatMap((result) => result.findings)), handling: {}, errorMessage: null, usage,
        rulesVersion: AI_REVIEW_RULES_VERSION, startedAt, completedAt: new Date().toISOString(),
      });
      return NextResponse.json({ run, current: true }, { status: 201 });
    } catch (error) {
      const run = createAiReviewRun({
        tenantId: session.tenantId, projectId, requestedBy: session.userId,
        calculationHash: hashes.calculation, reportHash: hashes.report, status: 'failed',
        serviceScope: service.scope, provider: service.provider, model: service.model,
        localFindings, aiFindings: [], handling: {},
        errorMessage: error instanceof Error ? error.message : 'AI 专业审核失败',
        usage: { inputTokens: null, outputTokens: null, totalTokens: null },
        rulesVersion: AI_REVIEW_RULES_VERSION, startedAt, completedAt: new Date().toISOString(),
      });
      return NextResponse.json({ error: 'AI 专业审核未完成，本地检查结果已保留', run }, { status: 502 });
    }
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'AI 审核执行失败' }, { status: 400 });
  }
});
