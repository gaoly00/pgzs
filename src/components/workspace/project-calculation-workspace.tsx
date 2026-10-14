'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Download,
  FileSpreadsheet,
  Loader2,
  ScanSearch,
  XCircle,
} from 'lucide-react';
import { toast } from 'sonner';

import { useCurrentUser } from '@/components/auth/require-role';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ProjectSolutionGate, type BindingResponse } from '@/components/workspace/project-solution-gate';
import { apiGet, apiPost } from '@/lib/api-client';
import { loadOnlyOfficeScript, type OnlyOfficeEditorInstance } from '@/lib/onlyoffice-client';
import { findAssignedReviewSubmission } from '@/lib/review-workspace-access';
import type { ProjectSolutionBinding, ReviewIssue, SubmissionPackage, WorkflowEvent } from '@/types/institution-workflow';

interface EditorConfig { documentServerUrl?: string; config?: Record<string, unknown>; error?: string }
interface ExtractionIssue { code?: string; message: string; severity?: 'error' | 'warning' }
interface ExtractionResult {
  sourceHash: string;
  extraction: { scalars: Record<string, unknown>; blocks: Record<string, unknown>; issues: ExtractionIssue[] };
  preflight: { ok: boolean; issues: ExtractionIssue[] };
}
interface WorkflowResponse {
  binding: ProjectSolutionBinding | null;
  isProjectOwner: boolean;
  currentHashes: { calculation?: string; report?: string } | null;
  approvalValid: boolean;
  submissions: SubmissionPackage[];
  issues: ReviewIssue[];
  events: WorkflowEvent[];
}

export function ProjectCalculationWorkspace({
  projectId,
  active,
}: {
  projectId: string;
  active: boolean;
}) {
  const { user, loading: userLoading } = useCurrentUser();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<OnlyOfficeEditorInstance | null>(null);
  const [binding, setBinding] = useState<BindingResponse | null>(null);
  const [workflow, setWorkflow] = useState<WorkflowResponse | null>(null);
  const [extraction, setExtraction] = useState<ExtractionResult | null>(null);
  const [editorLoading, setEditorLoading] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [workflowLoading, setWorkflowLoading] = useState(false);
  const [workflowError, setWorkflowError] = useState<string | null>(null);
  const [infoPanelOpen, setInfoPanelOpen] = useState(false);
  const [documentKey, setDocumentKey] = useState('');
  const [editorReady, setEditorReady] = useState(false);
  const workflowRequestRef = useRef(0);
  const activeReviewSubmission = findAssignedReviewSubmission({
    workflowState: workflow?.binding?.workflowState,
    submissions: workflow?.submissions ?? [],
    userId: user?.userId,
    role: user?.role,
    businessRoles: user?.businessRoles,
  });
  const activeReviewSubmissionId = activeReviewSubmission?.id ?? null;
  const workflowReady = workflow !== null;
  const workflowState = workflow?.binding?.workflowState ?? binding?.binding?.workflowState;
  const canOperate = Boolean(
    workflow?.isProjectOwner
    && (user?.businessRoles?.includes('valuer') || user?.role === 'valuer' || user?.role === 'admin'),
  );
  const isReviewWorkspace = Boolean(activeReviewSubmission);
  const canEditProjectCalculation = canOperate
    && ['working', 'review_returned', 'final_returned', 'invalidated']
      .includes(workflowState ?? '');

  const handleReady = useCallback((value: BindingResponse) => setBinding(value), []);
  const loadWorkflow = useCallback(async () => {
    const requestId = ++workflowRequestRef.current;
    setWorkflowLoading(true);
    setWorkflowError(null);
    const result = await apiGet<WorkflowResponse>(`/api/projects/${projectId}/workflow`);
    if (requestId !== workflowRequestRef.current) return;
    setWorkflowLoading(false);
    if (result.ok) setWorkflow(result.data);
    else setWorkflowError(result.error);
  }, [projectId]);

  useEffect(() => { if (binding && active) void loadWorkflow(); }, [active, binding, loadWorkflow]);

  useEffect(() => {
    setInfoPanelOpen(window.localStorage.getItem('smartval-calculation-info-panel') === 'open');
  }, []);

  useEffect(() => {
    window.localStorage.setItem('smartval-calculation-info-panel', infoPanelOpen ? 'open' : 'closed');
    const timer = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 0);
    return () => window.clearTimeout(timer);
  }, [infoPanelOpen]);

  useEffect(() => {
    if (workflowError) setInfoPanelOpen(true);
  }, [workflowError]);

  useEffect(() => {
    if (!active) return;
    const first = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 0);
    const second = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 160);
    return () => {
      window.clearTimeout(first);
      window.clearTimeout(second);
    };
  }, [active]);

  useEffect(() => {
    if (!binding || !workflowReady || userLoading) return;
    let cancelled = false;
    setEditorLoading(true);
    setEditorReady(false);
    setError(null);
    void (async () => {
      if (canEditProjectCalculation) {
        const repair = await apiPost<{ restoredCells: number }>(`/api/projects/${projectId}/onlyoffice/calculation/repair`);
        if (!repair.ok) throw new Error(repair.error);
      }
      const configUrl = activeReviewSubmissionId
        ? `/api/projects/${projectId}/onlyoffice/review/${activeReviewSubmissionId}/excel/config`
        : `/api/projects/${projectId}/onlyoffice/calculation/config`;
      const result = await apiGet<EditorConfig>(configUrl, { cache: 'no-store' });
      if (!result.ok) throw new Error(result.error);
      if (!result.data.documentServerUrl || !result.data.config) {
        throw new Error(result.data.error || '在线 Excel 配置不完整');
      }
      const documentConfig = result.data.config.document as { key?: unknown } | undefined;
      if (typeof documentConfig?.key !== 'string' || !documentConfig.key) {
        throw new Error('在线 Excel 文件标识缺失');
      }
      setDocumentKey(documentConfig.key);
      await loadOnlyOfficeScript(result.data.documentServerUrl);
      if (cancelled || !hostRef.current) return;
      editorRef.current?.destroyEditor?.();
      hostRef.current.innerHTML = '<div id="onlyoffice-calculation-editor" class="h-full w-full bg-white"></div>';
      editorRef.current = new window.DocsAPI!.DocEditor('onlyoffice-calculation-editor', result.data.config);
      setEditorReady(true);
    })().catch((reason) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : '在线 Excel 加载失败');
    }).finally(() => {
      if (!cancelled) setEditorLoading(false);
    });
    return () => {
      cancelled = true;
      editorRef.current?.destroyEditor?.();
      editorRef.current = null;
    };
  }, [activeReviewSubmissionId, binding, canEditProjectCalculation, projectId, reloadKey, userLoading, workflowReady, workflowState]);

  const extract = async () => {
    setExtracting(true);
    const result = await apiPost<ExtractionResult>(
      `/api/projects/${projectId}/workflow/extract`,
      { documentKey },
    );
    setExtracting(false);
    if (!result.ok) {
      setInfoPanelOpen(true);
      return toast.error('取数检查失败', { description: result.error });
    }
    setExtraction(result.data);
    if (!result.data.preflight.ok) setInfoPanelOpen(true);
    await loadWorkflow();
    toast[result.data.preflight.ok ? 'success' : 'error'](result.data.preflight.ok ? '取数与生成前检查通过' : '发现需要修复的问题');
  };

  if (!binding) return <ProjectSolutionGate projectId={projectId} onReady={handleReady} />;
  const issues: Array<{ code?: string; message: string }> = extraction
    ? [...extraction.extraction.issues, ...extraction.preflight.issues]
    : (workflow?.issues.filter((issue) => issue.status === 'open') ?? []);

  return <div className="flex h-full min-h-0 bg-muted/30">
    {!isReviewWorkspace && infoPanelOpen && <aside className="w-80 shrink-0 overflow-auto border-r bg-background p-4">
      <div className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-emerald-600" /><h1 className="font-semibold">综合测算</h1></div>
      <div className="mt-4 space-y-3 text-sm">
        <div className="rounded-lg border p-3"><p className="text-xs text-muted-foreground">机构方案</p><p className="mt-1 font-medium">{binding.solutionVersion?.name}</p><p className="text-xs text-muted-foreground">正式版本 {binding.solutionVersion?.versionNumber}</p></div>
        <div className="rounded-lg border p-3"><div className="flex justify-between"><span>calculation.xlsx</span><Badge variant="secondary">{isReviewWorkspace ? '审核副本' : '项目副本'}</Badge></div><p className="mt-2 break-all text-xs text-muted-foreground">{isReviewWorkspace && activeReviewSubmission ? `第 ${activeReviewSubmission.sequence} 版 · ${activeReviewSubmission.stage === 'review' ? '复审' : '终审'}` : workflow?.currentHashes?.calculation ? `文件指纹 ${workflow.currentHashes.calculation.slice(0, 12)}…` : '保存后刷新文件状态'}</p></div>
        {workflowLoading && <div className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在刷新流程状态...</div>}
        {workflowError && <div className="rounded-lg border border-destructive/40 p-3 text-xs text-destructive"><p>{workflowError}</p><Button className="mt-2" size="sm" variant="outline" onClick={loadWorkflow}>重试</Button></div>}
        {isReviewWorkspace && <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">当前打开的是本次任务的 Excel 审核副本，可直接检查和修改；提交原版保持冻结。</p>}
        {!isReviewWorkspace && !canOperate && <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">当前为只读模式：可查看和下载测算表，不能修改项目工作文件。</p>}
        {!isReviewWorkspace && canOperate && !canEditProjectCalculation && <p className="rounded-lg border bg-muted/40 p-3 text-xs text-muted-foreground">当前测算表已进入审核流程，只能查看和检查；退回作业状态后才能继续修改。</p>}
        {extraction && <div className={`rounded-lg border p-3 ${extraction.preflight.ok ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'}`}><div className="flex items-center gap-2 font-medium">{extraction.preflight.ok ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-red-600" />}{extraction.preflight.ok ? '检查通过' : '检查未通过'}</div><p className="mt-1 text-xs text-muted-foreground">已读取 {Object.keys(extraction.extraction.scalars).length} 个结果、{Object.keys(extraction.extraction.blocks).length} 个报告表格。</p></div>}
        {issues.length > 0 && <div className="space-y-2"><p className="font-medium">需要修复</p>{issues.map((issue, index) => <div key={`${issue.code}-${index}`} className="rounded-md border border-red-200 bg-red-50 p-2 text-xs text-red-800">{issue.message}</div>)}<p className="text-xs text-muted-foreground">请在 Excel 的 _SmartVal 页修复对应语义键，然后重新“提取并检查”。</p></div>}
      </div>
    </aside>}
    <section className="flex min-w-0 flex-1 flex-col">
      <div className="flex h-10 items-center justify-between border-b bg-background px-3">
        <div className="flex min-w-0 items-center gap-2">
          {!isReviewWorkspace && <Button className="h-8 px-2" size="sm" variant="ghost" onClick={() => setInfoPanelOpen((value) => !value)} aria-expanded={infoPanelOpen} title={infoPanelOpen ? '收起测算信息' : '展开测算信息'}>
            {infoPanelOpen ? <ChevronLeft className="mr-1 h-4 w-4" /> : <ChevronRight className="mr-1 h-4 w-4" />}
            测算信息
          </Button>}
          <span className="truncate text-sm font-medium">{isReviewWorkspace ? '审核编辑' : canEditProjectCalculation ? '在线编辑' : '在线查看'} calculation.xlsx</span>
        </div>
        <div className="flex gap-1.5">
          {canOperate && !isReviewWorkspace && <Button className="h-8 px-2.5" size="sm" onClick={extract} disabled={extracting || editorLoading || !documentKey}>{extracting ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <ScanSearch className="mr-1.5 h-4 w-4" />}提取并检查</Button>}
          {!isReviewWorkspace && <Button asChild className="h-8 px-2.5" size="sm" variant="outline"><a href={`/api/projects/${projectId}/onlyoffice/calculation/file`}><Download className="mr-1.5 h-4 w-4" />下载</a></Button>}
        </div>
      </div>
      <div className="relative min-h-0 flex-1 bg-white"><div ref={hostRef} className="h-full w-full" />{(editorLoading || userLoading || (workflowLoading && !editorReady)) && <div className="absolute inset-0 flex items-center justify-center gap-2 bg-background/80 text-sm text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" />正在加载在线 Excel…</div>}{error && <div className="absolute inset-0 flex items-center justify-center p-6"><div className="max-w-md rounded-lg border bg-background p-5"><h2 className="font-semibold">在线 Excel 加载失败</h2><p className="mt-2 text-sm text-muted-foreground">{error}</p><Button className="mt-4" onClick={() => { void loadWorkflow(); setReloadKey((value) => value + 1); }}>重试</Button></div></div>}</div>
    </section>
  </div>;
}
