'use client';

import { use, useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  FileText,
  Loader2,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { toast } from 'sonner';

import { useCurrentUser } from '@/components/auth/require-role';
import { ProjectSolutionGate, type BindingResponse } from '@/components/workspace/project-solution-gate';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { apiGet, apiPost } from '@/lib/api-client';
import { loadOnlyOfficeScript, type OnlyOfficeEditorInstance } from '@/lib/onlyoffice-client';
import { findAssignedReviewSubmission } from '@/lib/review-workspace-access';
import { useSmartValStore } from '@/store';
import type {
  ContentCategory,
  ContentVersion,
  ProjectSolutionBinding,
  SubmissionPackage,
} from '@/types/institution-workflow';

interface EditorConfig {
  documentServerUrl?: string;
  config?: Record<string, unknown>;
  error?: string;
}

interface ReportStatusResponse {
  status: 'template' | 'managed';
}

interface WorkflowResponse {
  binding: ProjectSolutionBinding | null;
  submissions: SubmissionPackage[];
  isProjectOwner: boolean;
}

const CONTENT_CATEGORY_LABEL: Record<ContentCategory, string> = {
  fixed: '固定声明',
  regional: '区位分析',
  market: '市场分析',
  method: '方法说明',
  policy: '法规政策',
};

function placeholder(contentKey: string): string {
  return `{{${contentKey}}}`;
}

function uniqueByContentKey(contents: ContentVersion[]): ContentVersion[] {
  const seen = new Set<string>();
  return contents.filter((content) => {
    if (seen.has(content.contentKey)) return false;
    seen.add(content.contentKey);
    return true;
  });
}

export function ProjectReportWorkspace({
  projectId: id,
  active,
}: {
  projectId: string;
  active: boolean;
}) {
  const { user, loading: userLoading } = useCurrentUser();
  const project = useSmartValStore((state) => state.projects.find((item) => item.id === id));
  const hostRef = useRef<HTMLDivElement | null>(null);
  const editorRef = useRef<OnlyOfficeEditorInstance | null>(null);

  const [binding, setBinding] = useState<BindingResponse | null>(null);
  const [contents, setContents] = useState<ContentVersion[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [reportStatus, setReportStatus] = useState<'template' | 'managed'>('template');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [metadataLoading, setMetadataLoading] = useState(false);
  const [metadataError, setMetadataError] = useState<string | null>(null);
  const [metadataReloadKey, setMetadataReloadKey] = useState(0);
  const [infoPanelOpen, setInfoPanelOpen] = useState(false);
  const [documentDirty, setDocumentDirty] = useState(false);
  const [workflow, setWorkflow] = useState<WorkflowResponse | null>(null);
  const [workflowLoading, setWorkflowLoading] = useState(false);
  const [editorReady, setEditorReady] = useState(false);

  const handleReady = useCallback((value: BindingResponse) => {
    setBinding(value);
    setSelectedIds(value.binding?.contentVersionIds ?? []);
  }, []);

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
  const editableState = workflowState === 'working'
    || workflowState === 'review_returned'
    || workflowState === 'final_returned'
    || workflowState === 'invalidated';
  const isReviewWorkspace = Boolean(activeReviewSubmission);
  const isReturnedReport = !isReviewWorkspace
    && (workflowState === 'review_returned' || workflowState === 'final_returned');
  const canCompose = Boolean(
    workflow?.isProjectOwner
    && (user?.businessRoles?.includes('valuer') || user?.role === 'valuer' || user?.role === 'admin'),
  );
  const canChangeReport = !isReviewWorkspace && canCompose && editableState;

  const loadWorkflow = useCallback(async () => {
    setWorkflowLoading(true);
    const result = await apiGet<WorkflowResponse>(`/api/projects/${id}/workflow`, { cache: 'no-store' });
    setWorkflowLoading(false);
    if (result.ok) {
      setWorkflow(result.data);
      return;
    }
    setError(result.error);
  }, [id]);

  useEffect(() => {
    if (binding && active) void loadWorkflow();
  }, [active, binding, loadWorkflow]);

  useEffect(() => {
    setInfoPanelOpen(window.localStorage.getItem('smartval-report-info-panel') === 'open');
  }, []);

  useEffect(() => {
    window.localStorage.setItem('smartval-report-info-panel', infoPanelOpen ? 'open' : 'closed');
    const timer = window.setTimeout(() => window.dispatchEvent(new Event('resize')), 0);
    return () => window.clearTimeout(timer);
  }, [infoPanelOpen]);

  useEffect(() => {
    if (!isReviewWorkspace && (metadataError || error)) setInfoPanelOpen(true);
  }, [error, isReviewWorkspace, metadataError]);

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
    if (!binding || !workflowReady || userLoading || isReviewWorkspace) return;
    let cancelled = false;
    setMetadataLoading(true);
    setMetadataError(null);

    void Promise.all([
      apiGet<{ contents: ContentVersion[] }>('/api/institution/content?status=published'),
      apiGet<ReportStatusResponse>(`/api/projects/${id}/workflow/report`, { cache: 'no-store' }),
    ]).then(([contentResult, statusResult]) => {
      if (cancelled) return;
      if (contentResult.ok) {
        setContents(contentResult.data.contents);
        if ((binding.binding?.contentVersionIds?.length ?? 0) === 0) {
          const recommended = contentResult.data.contents.filter((content) => {
            const regionMatches = !content.region || Boolean(project?.address?.includes(content.region));
            const propertyMatches = !content.propertyType || content.propertyType === project?.propertyType;
            const date = project?.valuationDate;
            const dateMatches = !date
              || ((!content.effectiveFrom || content.effectiveFrom <= date)
                && (!content.effectiveTo || content.effectiveTo >= date));
            return regionMatches && propertyMatches && dateMatches;
          });
          setSelectedIds(uniqueByContentKey(recommended).map((content) => content.id));
        }
      } else {
        setMetadataError(contentResult.error);
      }
      if (statusResult.ok) setReportStatus(statusResult.data.status);
      else setMetadataError(statusResult.error);
      setMetadataLoading(false);
    });

    return () => { cancelled = true; };
  }, [binding, id, isReviewWorkspace, metadataReloadKey, project?.address, project?.propertyType, project?.valuationDate, userLoading, workflowReady]);

  useEffect(() => {
    if (!binding || !workflowReady || userLoading) return;
    let cancelled = false;
    setLoading(true);
    setEditorReady(false);
    setError(null);
    setDocumentDirty(false);

    void (async () => {
      const configUrl = activeReviewSubmissionId
        ? `/api/projects/${id}/onlyoffice/review/${activeReviewSubmissionId}/word/config`
        : `/api/projects/${id}/onlyoffice/config?forceOpen=1`;
      const result = await apiGet<EditorConfig>(configUrl, { cache: 'no-store' });
      if (!result.ok) throw new Error(result.error);
      if (!result.data.documentServerUrl || !result.data.config) {
        throw new Error(result.data.error || '在线 Word 配置不完整');
      }
      await loadOnlyOfficeScript(result.data.documentServerUrl);
      if (cancelled || !hostRef.current) return;
      editorRef.current?.destroyEditor?.();
      hostRef.current.innerHTML = '<div id="onlyoffice-report-editor" class="h-full w-full bg-white"></div>';
      const existingEvents = (result.data.config.events ?? {}) as Record<string, unknown>;
      const config = {
        ...result.data.config,
        events: {
          ...existingEvents,
          onDocumentStateChange: (event: { data?: boolean }) => setDocumentDirty(Boolean(event.data)),
        },
      };
      editorRef.current = new window.DocsAPI!.DocEditor('onlyoffice-report-editor', config);
      setEditorReady(true);
    })().catch((reason) => {
      if (!cancelled) setError(reason instanceof Error ? reason.message : '在线 Word 加载失败');
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => {
      cancelled = true;
      editorRef.current?.destroyEditor?.();
      editorRef.current = null;
    };
  }, [activeReviewSubmissionId, binding, id, reloadKey, userLoading, workflowReady, workflowState]);

  const toggleContent = (content: ContentVersion) => {
    setSelectedIds((value) => {
      if (value.includes(content.id)) return value.filter((item) => item !== content.id);
      const sameKeyIds = contents
        .filter((item) => item.contentKey === content.contentKey)
        .map((item) => item.id);
      return [...value.filter((item) => !sameKeyIds.includes(item)), content.id];
    });
  };

  const updateReport = async (mode: 'refresh' | 'reapply') => {
    if (documentDirty) {
      return toast.info('Word 正在自动保存，请稍等几秒后再操作');
    }
    if (mode === 'reapply' && reportStatus === 'managed') {
      const confirmed = window.confirm('重新套用模板会重建整份报告。当前报告会自动备份，但手工修改不会合并到新报告中。确定继续吗？');
      if (!confirmed) return;
    }

    setBusy(true);
    editorRef.current?.destroyEditor?.();
    editorRef.current = null;
    const result = await apiPost<{ reportHash: string; status: 'managed'; mode: string }>(
      `/api/projects/${id}/workflow/report`,
      { mode, contentVersionIds: selectedIds },
    );
    setBusy(false);
    if (!result.ok) {
      setInfoPanelOpen(true);
      setReloadKey((value) => value + 1);
      return toast.error(mode === 'refresh' ? '刷新报告数据失败' : '生成报告失败', {
        description: result.error,
      });
    }

    setReportStatus('managed');
    setDocumentDirty(false);
    setReloadKey((value) => value + 1);
    setMetadataReloadKey((value) => value + 1);
    toast.success(mode === 'refresh' ? '报告数据已刷新，其他手工修改已保留' : '报告已生成并打开');
  };

  if (!binding) return <ProjectSolutionGate projectId={id} onReady={handleReady} />;

  const primaryMode = reportStatus === 'managed' ? 'refresh' : 'reapply';
  const primaryLabel = reportStatus === 'managed' ? '刷新报告数据' : '生成报告';

  return (
    <div className="flex h-full min-h-0 bg-muted/30">
      {!isReviewWorkspace && infoPanelOpen && (
        <aside className="w-80 shrink-0 overflow-auto border-r bg-background p-4">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-blue-600" />
            <h1 className="font-semibold">报告信息</h1>
          </div>

          <div className="mt-4 rounded-lg border p-3 text-sm">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">当前状态</p>
              <Badge variant={reportStatus === 'managed' ? 'default' : 'secondary'}>
                {reportStatus === 'managed' ? '已生成报告' : '待生成'}
              </Badge>
            </div>
            <p className="mt-2 font-medium">{binding.solutionVersion?.name}</p>
            <p className="text-xs text-muted-foreground">方案正式版本 {binding.solutionVersion?.versionNumber}</p>
          </div>

          <p className="mt-4 text-sm font-medium">选择本项目采用的内容版本</p>
          {metadataLoading && (
            <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />正在加载报告信息...
            </div>
          )}
          {metadataError && (
            <div className="mt-3 rounded-lg border border-destructive/40 p-3 text-xs text-destructive">
              <p>{metadataError}</p>
              <Button className="mt-2" size="sm" variant="outline" onClick={() => setMetadataReloadKey((value) => value + 1)}>
                重试
              </Button>
            </div>
          )}

          <div className="mt-2 space-y-2">
            {contents.map((content) => {
              const checked = selectedIds.includes(content.id);
              return (
                <button
                  key={content.id}
                  disabled={!canChangeReport}
                  onClick={() => toggleContent(content)}
                  className={`w-full rounded-lg border p-3 text-left disabled:cursor-default ${checked ? 'border-primary bg-primary/5' : ''}`}
                >
                  <div className="flex items-start gap-2">
                    <span className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border ${checked ? 'border-primary bg-primary text-primary-foreground' : ''}`}>
                      {checked && <Check className="h-3 w-3" />}
                    </span>
                    <div>
                      <p className="text-sm font-medium">{content.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {CONTENT_CATEGORY_LABEL[content.category]} · v{content.versionNumber}
                        {content.region ? ` · ${content.region}` : ''}
                      </p>
                      <p className="mt-1 font-mono text-xs text-muted-foreground">填入：{placeholder(content.contentKey)}</p>
                    </div>
                  </div>
                </button>
              );
            })}
            {!metadataLoading && !metadataError && contents.length === 0 && (
              <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                内容库暂无已发布内容，也可以仅使用 Excel 数据与 Word 模板生成报告。
              </p>
            )}
          </div>

          {reportStatus === 'managed' && canChangeReport && (
            <div className="mt-5 border-t pt-4">
              <Button variant="outline" className="w-full" disabled={busy || documentDirty} onClick={() => updateReport('reapply')}>
                <RotateCcw className="mr-2 h-4 w-4" />重新套用模板
              </Button>
              <p className="mt-2 text-xs text-muted-foreground">
                仅在需要彻底重建报告时使用。系统会先备份当前报告，但不会合并手工修改。
              </p>
            </div>
          )}
        </aside>
      )}

      <section className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-10 items-center justify-between border-b bg-background px-3">
          <div className="flex min-w-0 items-center gap-2">
            {!isReviewWorkspace && (
              <Button
                className="h-8 px-2"
                size="sm"
                variant="ghost"
                onClick={() => setInfoPanelOpen((value) => !value)}
                aria-expanded={infoPanelOpen}
                title={infoPanelOpen ? '收起报告信息' : '展开报告信息'}
              >
                {infoPanelOpen ? <ChevronLeft className="mr-1 h-4 w-4" /> : <ChevronRight className="mr-1 h-4 w-4" />}
                报告信息
              </Button>
            )}
            <span className="truncate text-sm font-medium">
              {isReviewWorkspace ? '修订/批注' : canChangeReport ? '在线编辑' : '在线查看'} report.docx
            </span>
            {documentDirty && <span className="text-xs text-amber-700">正在保存...</span>}
          </div>
          <div className="flex gap-1.5">
            {canChangeReport && (
              <Button className="h-8 px-2.5" size="sm" onClick={() => updateReport(primaryMode)} disabled={busy || documentDirty || metadataLoading}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                {primaryLabel}
              </Button>
            )}
            {!isReviewWorkspace && <div className="group relative" tabIndex={-1}>
              <Button className="h-8 px-2.5" size="sm" variant="outline" disabled={documentDirty} aria-haspopup="menu">
                <Download className="mr-2 h-4 w-4" />下载<ChevronDown className="ml-1 h-3.5 w-3.5" />
              </Button>
              <div className="invisible absolute right-0 top-full z-50 min-w-40 pt-1 opacity-0 transition group-hover:visible group-hover:opacity-100 group-focus-within:visible group-focus-within:opacity-100">
                <div className="rounded-md border bg-popover p-1 text-popover-foreground shadow-md">
                  <a
                    href={documentDirty ? undefined : `/api/projects/${id}/onlyoffice/file`}
                    className={`flex items-center rounded-sm px-2 py-2 text-sm hover:bg-accent hover:text-accent-foreground ${documentDirty ? 'pointer-events-none opacity-50' : ''}`}
                  >
                    <FileText className="mr-2 h-4 w-4" />下载 Word
                  </a>
                  <a
                    href={documentDirty ? undefined : `/api/projects/${id}/onlyoffice/pdf`}
                    className={`flex items-center rounded-sm px-2 py-2 text-sm hover:bg-accent hover:text-accent-foreground ${documentDirty ? 'pointer-events-none opacity-50' : ''}`}
                  >
                    <Download className="mr-2 h-4 w-4" />下载 PDF
                  </a>
                </div>
              </div>
            </div>}
          </div>
        </div>
        {isReturnedReport && (
          <div className="border-b border-warning/40 bg-warning-soft px-3 py-2 text-xs text-warning">
            这是复审退回版本，修订标记和批注已保留。请先关闭“跟踪修订”，再按条处理并接受或拒绝修订，同时处理对应批注。
          </div>
        )}
        <div className="relative min-h-0 flex-1 bg-white">
          <div ref={hostRef} className="h-full w-full" />
          {(loading || userLoading || (workflowLoading && !editorReady)) && (
            <div className="absolute inset-0 flex items-center justify-center gap-2 bg-background/80 text-sm text-muted-foreground">
              <Loader2 className="h-5 w-5 animate-spin" />正在加载在线 Word…
            </div>
          )}
          {error && (
            <div className="absolute inset-0 flex items-center justify-center p-6">
              <div className="max-w-md rounded-lg border bg-background p-5">
                <h2 className="font-semibold">在线 Word 加载失败</h2>
                <p className="mt-2 text-sm text-muted-foreground">{error}</p>
                <Button className="mt-4" onClick={() => { void loadWorkflow(); setReloadKey((value) => value + 1); }}>重试</Button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

export default function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <ProjectReportWorkspace projectId={id} active />;
}
