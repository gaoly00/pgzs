'use client';

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, Loader2, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { apiGet, apiPatch, apiPost } from '@/lib/api-client';
import type { AiReviewFinding, AiReviewPolicy, AiReviewRun, AiServiceScope } from '@/types/ai-review';

type ReviewResponse = {
  latest: AiReviewRun | null;
  current: boolean;
  policy: AiReviewPolicy;
  services: Record<AiServiceScope, { available: boolean; model: string | null }>;
};

const severity = {
  error: { label: '明确错误', className: 'border-destructive/40 text-destructive' },
  review: { label: '重点核对', className: 'border-warning/40 text-warning' },
  advice: { label: '建议完善', className: 'border-info/40 text-info' },
};

function FindingItem({ projectId, run, finding, onUpdated }: {
  projectId: string; run: AiReviewRun; finding: AiReviewFinding; onUpdated: (run: AiReviewRun) => void;
}) {
  const current = run.handling[finding.id];
  const [explanation, setExplanation] = useState(current?.explanation ?? '');
  const [busy, setBusy] = useState(false);
  async function handle(status: 'resolved' | 'retained') {
    setBusy(true);
    const result = await apiPatch<{ run: AiReviewRun }>(`/api/projects/${projectId}/ai-review/findings/${finding.id}`, { status, explanation });
    setBusy(false);
    if (!result.ok) return toast.error('问题状态保存失败', { description: result.error });
    onUpdated(result.data.run);
  }
  return (
    <div className="space-y-3 border-b py-4 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><p className="font-medium">{finding.title}</p>{finding.location && <p className="mt-1 text-xs text-muted-foreground">位置：{finding.location}</p>}</div>
        <div className="flex gap-2"><Badge variant="outline" className={severity[finding.severity].className}>{severity[finding.severity].label}</Badge><Badge variant="secondary">{finding.source === 'local' ? '程序检查' : 'AI 审阅'}</Badge></div>
      </div>
      <p className="text-sm">{finding.message}</p>
      <div className="rounded-md bg-muted/50 p-3 text-xs"><p className="font-medium">发现依据</p><p className="mt-1 whitespace-pre-wrap text-muted-foreground">{finding.evidence}</p></div>
      <p className="text-sm text-muted-foreground">建议：{finding.suggestion}</p>
      {finding.severity !== 'advice' && (
        <div className="space-y-2">
          <Textarea value={explanation} onChange={(event) => setExplanation(event.target.value)} placeholder="选择保留时，请说明本项目为何不修改" />
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={current?.status === 'resolved' ? 'default' : 'outline'} disabled={busy} onClick={() => void handle('resolved')}><CheckCircle2 className="mr-2 h-4 w-4" />已处理</Button>
            <Button size="sm" variant={current?.status === 'retained' ? 'default' : 'outline'} disabled={busy || !explanation.trim()} onClick={() => void handle('retained')}>保留并说明</Button>
          </div>
        </div>
      )}
    </div>
  );
}

export function ProjectAiReview({ projectId, enabled }: { projectId: string; enabled: boolean }) {
  const [data, setData] = useState<ReviewResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [scope, setScope] = useState<AiServiceScope>('personal');
  const load = useCallback(async () => {
    const result = await apiGet<ReviewResponse>(`/api/projects/${projectId}/ai-review`);
    if (!result.ok) { setLoadError(result.error); return; }
    setLoadError(null);
    setData(result.data);
    if (!result.data.services.personal.available && result.data.services.institution.available) setScope('institution');
  }, [projectId]);
  useEffect(() => {
    if (!enabled) return;
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [enabled, load]);
  const findings = data?.latest ? [...data.latest.localFindings, ...data.latest.aiFindings] : [];
  const unresolved = findings.filter((finding) => finding.severity !== 'advice' && !data?.latest?.handling[finding.id]).length;
  if (!enabled) return null;
  async function run() {
    setBusy(true);
    const result = await apiPost<{ run: AiReviewRun; current: boolean }>(`/api/projects/${projectId}/ai-review`, { serviceScope: scope });
    setBusy(false);
    if (!result.ok) { toast.error('AI 审核未完成', { description: result.error }); await load(); return; }
    toast.success('AI 审核已完成'); await load();
  }
  const available = data?.services[scope]?.available;
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4"><div><CardTitle className="flex items-center gap-2"><Bot className="h-5 w-5" />AI 提交前审核</CardTitle><CardDescription>检查当前 Word 和 Excel。文件修改后需重新运行。</CardDescription></div>{data?.current ? <Badge className="bg-success text-success-foreground">当前版本已审核</Badge> : <Badge variant="outline">未完成或已过期</Badge>}</CardHeader>
      <CardContent className="space-y-4">
        {loadError && <div className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">AI 审核配置读取失败：{loadError}</div>}
        <div className="flex flex-wrap items-end gap-3">
          <div className="min-w-56 space-y-2"><p className="text-sm font-medium">本次费用来源</p><Select value={scope} onValueChange={(value) => setScope(value as AiServiceScope)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{data?.services.personal.available && <SelectItem value="personal">个人 AI 服务（个人承担）</SelectItem>}{data?.services.institution.available && <SelectItem value="institution">机构 AI 服务（机构承担）</SelectItem>}</SelectContent></Select></div>
          <Button onClick={() => void run()} disabled={busy || !available}>{busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}运行 AI 审核</Button>
        </div>
        {data && !data.services.personal.available && !data.services.institution.available && <div className="rounded-md border border-warning/40 bg-warning-soft p-3 text-sm text-warning"><AlertTriangle className="mr-2 inline h-4 w-4" />没有可用的 AI 服务，请在个人设置中配置，或联系机构管理员。</div>}
        {data?.latest?.status === 'failed' && <div className="rounded-md border border-destructive/40 p-3 text-sm text-destructive">AI 专业审核失败：{data.latest.errorMessage}</div>}
        {data?.latest?.status === 'completed' && (
          <div><div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3"><p className="text-sm">发现 {findings.length} 项问题，其中 {unresolved} 项尚未处理</p><p className="text-xs text-muted-foreground">{data.latest.serviceScope === 'personal' ? '个人服务' : '机构服务'} · {data.latest.model}{data.latest.usage.totalTokens ? ` · ${data.latest.usage.totalTokens.toLocaleString()} Token` : ''}</p></div>{findings.length === 0 ? <div className="py-8 text-center text-sm text-muted-foreground">本次审核未发现有证据的问题</div> : findings.map((finding) => <FindingItem key={finding.id} projectId={projectId} run={data.latest!} finding={finding} onUpdated={(run) => setData((value) => value ? { ...value, latest: run } : value)} />)}</div>
        )}
      </CardContent>
    </Card>
  );
}
