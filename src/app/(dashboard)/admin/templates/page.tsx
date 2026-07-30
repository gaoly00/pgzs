'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Ban,
  Download,
  FileSpreadsheet,
  FileText,
  Loader2,
  PackagePlus,
  RefreshCw,
  Rocket,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { toast } from 'sonner';

import { RequireRole, useCurrentUser } from '@/components/auth/require-role';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiDelete, apiGet, apiPatch, apiPost, apiPostForm } from '@/lib/api-client';
import { METHOD_LABELS, type MethodKey } from '@/lib/solution-contract';
import type { SolutionVersion, VersionStatus } from '@/types/institution-workflow';

const VERSION_STATUS_LABEL: Record<VersionStatus, string> = {
  draft: '草稿',
  published: '已发布',
  retired: '已停用',
};

interface MethodProfileInspection {
  ok: boolean;
  excelMethods: MethodKey[];
  wordMethods: MethodKey[];
  profiles: Array<{ id: string; label: string; selectedMethods: MethodKey[] }>;
  issues: string[];
  warnings?: string[];
  wordProfileBlockCount?: number;
  wordMethodValueTokenCount?: number;
}

function formatSize(size?: number) {
  if (!size) return '-';
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / 1024 / 1024).toFixed(2)} MB`;
}

function businessMethodText(methods: MethodKey[]) {
  return methods.length ? methods.map((method) => METHOD_LABELS[method]).join('、') : '未识别到估价方法';
}

function readableMethodIssue(issue: string) {
  return issue
    .replace(/^Excel：/, '测算母版：')
    .replace(/^Word：/, '报告模板：')
    .replace('Excel 与 Word 声明的估价方法不一致，请保持两边方法相同。', '测算母版和报告模板包含的方法不一致，请让两份模板的方法保持一致。')
    .replace(/_SmartValMethods/g, '方法配置表')
    .replace(/_SmartVal/g, '输出数据表');
}

function readableMethodWarning(warning: string) {
  return readableMethodIssue(warning)
    .replace('Word：', '报告模板：')
    .replace('方法结论变量', '结论段变量');
}

function SolutionManagement() {
  const { user } = useCurrentUser();
  const canEdit = user?.role === 'admin' || user?.role === 'manager';
  const [solutions, setSolutions] = useState<SolutionVersion[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [methodInspection, setMethodInspection] = useState<MethodProfileInspection | null>(null);
  const [methodInspectionLoading, setMethodInspectionLoading] = useState(false);

  const selected = useMemo(
    () => solutions.find((solution) => solution.id === selectedId) ?? null,
    [solutions, selectedId],
  );

  const loadSolutions = useCallback(async (preferId?: string) => {
    setLoading(true);
    const result = await apiGet<{ solutions: SolutionVersion[] }>('/api/institution/solutions');
    if (result.ok) {
      setSolutions(result.data.solutions);
      setSelectedId((current) => {
        if (preferId && result.data.solutions.some((solution) => solution.id === preferId)) return preferId;
        if (current && result.data.solutions.some((solution) => solution.id === current)) return current;
        return result.data.solutions[0]?.id ?? null;
      });
    } else {
      toast.error('加载机构方案失败', { description: result.error });
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void loadSolutions();
  }, [loadSolutions]);

  useEffect(() => {
    if (!selected) return;
    setName(selected.name);
    setDescription(selected.description ?? '');
  }, [selected]);

  useEffect(() => {
    if (!selected?.excel && !selected?.word) {
      setMethodInspection(null);
      return;
    }
    let cancelled = false;
    setMethodInspectionLoading(true);
    apiGet<MethodProfileInspection>(`/api/institution/solutions/${selected.id}/method-profiles`).then((result) => {
      if (cancelled) return;
      setMethodInspectionLoading(false);
      if (result.ok) setMethodInspection(result.data);
      else setMethodInspection({ ok: false, excelMethods: [], wordMethods: [], profiles: [], issues: [result.error] });
    });
    return () => { cancelled = true; };
  }, [selected?.excel, selected?.id, selected?.word]);

  const createDraft = async () => {
    const draftName = window.prompt('请输入机构方案名称', '房地产估价通用方案');
    if (!draftName?.trim()) return;
    setBusy(true);
    const result = await apiPost<{ solution: SolutionVersion }>('/api/institution/solutions', {
      name: draftName.trim(),
    });
    setBusy(false);
    if (!result.ok) return toast.error('创建方案草稿失败', { description: result.error });
    toast.success('方案草稿已创建');
    await loadSolutions(result.data.solution.id);
  };

  const createNextVersion = async () => {
    if (!selected) return;
    setBusy(true);
    const result = await apiPost<{ solution: SolutionVersion }>('/api/institution/solutions', {
      solutionKey: selected.solutionKey,
      name: selected.name,
      description: selected.description,
    });
    setBusy(false);
    if (!result.ok) return toast.error('新建后续版本失败', { description: result.error });
    toast.success('已创建同一方案的下一版草稿');
    await loadSolutions(result.data.solution.id);
  };

  const saveDraft = async () => {
    if (!selected || selected.status !== 'draft') return;
    setBusy(true);
    const result = await apiPatch<{ solution: SolutionVersion }>(
      `/api/institution/solutions/${selected.id}`,
      { name, description },
    );
    setBusy(false);
    if (!result.ok) return toast.error('保存失败', { description: result.error });
    toast.success('方案配置已保存');
    await loadSolutions(selected.id);
  };

  const uploadFiles = async (event: React.ChangeEvent<HTMLInputElement>) => {
    if (!selected) return;
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    const form = new FormData();
    for (const file of files) {
      if (file.name.toLowerCase().endsWith('.xlsx')) form.set('excel', file);
      if (file.name.toLowerCase().endsWith('.docx')) form.set('word', file);
    }
    if (!form.has('excel') && !form.has('word')) {
      toast.error('请选择 .xlsx 测算表或 .docx 报告模板');
      return;
    }
    setBusy(true);
    const result = await apiPostForm<{ solution: SolutionVersion }>(
      `/api/institution/solutions/${selected.id}/files`,
      form,
    );
    setBusy(false);
    event.target.value = '';
    if (!result.ok) return toast.error('文件上传失败', { description: result.error });
    toast.success('方案文件已上传');
    await loadSolutions(selected.id);
  };

  const deleteFile = async (kind: 'excel' | 'word') => {
    if (!selected || selected.status !== 'draft' || !canEdit) return;
    const file = kind === 'excel' ? selected.excel : selected.word;
    if (!file) return;
    const label = kind === 'excel' ? 'Excel 测算母版' : 'Word 报告模板';
    if (!window.confirm(`确定从当前草稿中删除 ${label}「${file.fileName}」吗？`)) return;

    setBusy(true);
    const result = await apiDelete<{ solution: SolutionVersion }>(
      `/api/institution/solutions/${selected.id}/files/${kind}`,
    );
    setBusy(false);
    if (!result.ok) return toast.error(`删除${label}失败`, { description: result.error });
    toast.success(`${label}已删除`);
    await loadSolutions(selected.id);
  };

  const deleteDraft = async () => {
    if (!selected || selected.status !== 'draft' || !canEdit) return;
    if (!window.confirm(`确定删除“${selected.name} · 版本 ${selected.versionNumber}”吗？\n草稿和已上传文件都会删除。`)) return;

    setBusy(true);
    const result = await apiDelete<{ cleanupPending?: boolean }>(
      `/api/institution/solutions/${selected.id}`,
    );
    setBusy(false);
    if (!result.ok) return toast.error('删除方案草稿失败', { description: result.error });
    toast.success('方案草稿已删除', {
      description: result.data.cleanupPending ? '记录已删除，部分临时文件稍后清理。' : undefined,
    });
    setSelectedId(null);
    await loadSolutions();
  };

  const publish = async () => {
    if (!selected) return;
    const toastId = toast.loading('正在检查并发布版本，请稍等', {
      description: '系统正在生成不同方法组合的测算表和报告预览文件。',
    });
    setBusy(true);
    const result = await apiPost<{ solution: SolutionVersion; preflight?: { ok: boolean; issues?: Array<{ message: string }> } }>(
      `/api/institution/solutions/${selected.id}/publish`,
    );
    setBusy(false);
    if (!result.ok) {
      toast.error('发布检查未通过', { id: toastId, description: result.error });
      return;
    }
    toast.success('机构方案已发布', {
      id: toastId,
      description: result.data.preflight?.ok ? 'Excel、Word 与 _SmartVal 契约检查通过' : undefined,
    });
    await loadSolutions(selected.id);
  };

  const retire = async () => {
    if (!selected || selected.status !== 'published') return;
    if (!window.confirm('停用后，新项目不能再选择此版本；已绑定项目不受影响。确定停用吗？')) return;
    setBusy(true);
    const result = await apiPost<{ solution: SolutionVersion }>(`/api/institution/solutions/${selected.id}/retire`);
    setBusy(false);
    if (!result.ok) return toast.error('停用失败', { description: result.error });
    toast.success('方案版本已停用，历史项目仍保留原绑定');
    await loadSolutions(selected.id);
  };

  const previewUrl = (profile: { selectedMethods: MethodKey[] }, kind: 'excel' | 'word') => {
    const methods = encodeURIComponent(profile.selectedMethods.join(','));
    return `/api/institution/solutions/${selected?.id}/method-profiles/preview?kind=${kind}&methods=${methods}`;
  };

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/admin"><ArrowLeft className="h-4 w-4" /></Link>
          </Button>
          <div>
            <h1 className="text-xl font-semibold">机构方案</h1>
            <p className="text-sm text-muted-foreground">一份正式版本包含测算母版、报告结构模板和方法组合检查。</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => loadSolutions()} disabled={loading}>
            <RefreshCw className="mr-2 h-4 w-4" />刷新
          </Button>
          {canEdit && (
            <Button onClick={createDraft} disabled={busy}>
              <PackagePlus className="mr-2 h-4 w-4" />新建方案草稿
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[330px_minmax(0,1fr)]">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">方案版本</CardTitle>
            <CardDescription>项目只能选择“已发布”版本</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {loading && (
              <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />正在加载...
              </div>
            )}
            {!loading && solutions.length === 0 && (
              <p className="py-8 text-center text-sm text-muted-foreground">还没有机构方案，请先新建草稿。</p>
            )}
            {solutions.map((solution) => (
              <button
                key={solution.id}
                onClick={() => setSelectedId(solution.id)}
                className={`w-full rounded-lg border p-3 text-left transition ${selectedId === solution.id ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-sm font-medium">{solution.name}</span>
                  <Badge variant={solution.status === 'published' ? 'default' : 'secondary'}>{VERSION_STATUS_LABEL[solution.status]}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">版本 {solution.versionNumber} · {new Date(solution.updatedAt).toLocaleDateString('zh-CN')}</p>
              </button>
            ))}
          </CardContent>
        </Card>

        {!selected ? (
          <Card>
            <CardContent className="py-24 text-center text-sm text-muted-foreground">选择一个方案版本查看配置。</CardContent>
          </Card>
        ) : (
          <div className="space-y-5">
            <Card>
              <CardHeader className="flex-row items-start justify-between gap-4">
                <div>
                  <CardTitle>{selected.name}</CardTitle>
                  <CardDescription>方案 ID：{selected.solutionKey} · 版本 {selected.versionNumber}</CardDescription>
                </div>
                <Badge variant={selected.status === 'published' ? 'default' : 'secondary'}>{VERSION_STATUS_LABEL[selected.status]}</Badge>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid gap-4 md:grid-cols-2">
                  <div className="space-y-2">
                    <Label>方案名称</Label>
                    <Input value={name} onChange={(event) => setName(event.target.value)} disabled={selected.status !== 'draft' || !canEdit} />
                  </div>
                  <div className="space-y-2">
                    <Label>说明</Label>
                    <Input value={description} onChange={(event) => setDescription(event.target.value)} disabled={selected.status !== 'draft' || !canEdit} placeholder="适用业务范围、物业类型等" />
                  </div>
                </div>
                <div className="grid gap-3 md:grid-cols-2">
                  <div className="rounded-lg border p-4">
                    <div className="flex items-center gap-2"><FileSpreadsheet className="h-5 w-5 text-success" /><span className="font-medium">测算母版</span></div>
                    <p className="mt-2 text-sm">{selected.excel?.fileName ?? '尚未上传 .xlsx'}</p>
                    <p className="text-xs text-muted-foreground">{formatSize(selected.excel?.size)}{selected.excel?.sha256 ? ` · ${selected.excel.sha256.slice(0, 10)}...` : ''}</p>
                    {selected.excel && (
                      <div className="mt-1 flex items-center gap-1">
                        <Button asChild size="sm" variant="link" className="h-auto p-0"><a href={`/api/institution/solutions/${selected.id}/files/excel`}>下载查看</a></Button>
                        {selected.status === 'draft' && canEdit && (
                          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-destructive" disabled={busy} aria-label="删除 Excel 测算母版" title="删除 Excel 测算母版" onClick={() => deleteFile('excel')}><Trash2 className="h-4 w-4" /></Button>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg border p-4">
                    <div className="flex items-center gap-2"><FileText className="h-5 w-5 text-info" /><span className="font-medium">报告结构模板</span></div>
                    <p className="mt-2 text-sm">{selected.word?.fileName ?? '尚未上传 .docx'}</p>
                    <p className="text-xs text-muted-foreground">{formatSize(selected.word?.size)}{selected.word?.sha256 ? ` · ${selected.word.sha256.slice(0, 10)}...` : ''}</p>
                    {selected.word && (
                      <div className="mt-1 flex items-center gap-1">
                        <Button asChild size="sm" variant="link" className="h-auto p-0"><a href={`/api/institution/solutions/${selected.id}/files/word`}>下载查看</a></Button>
                        {selected.status === 'draft' && canEdit && (
                          <Button type="button" size="icon" variant="ghost" className="h-8 w-8 text-muted-foreground hover:text-destructive" disabled={busy} aria-label="删除 Word 报告模板" title="删除 Word 报告模板" onClick={() => deleteFile('word')}><Trash2 className="h-4 w-4" /></Button>
                        )}
                      </div>
                    )}
                  </div>
                </div>
                {selected.status === 'draft' && canEdit && (
                  <label className="inline-flex">
                    <input type="file" multiple accept=".xlsx,.docx" className="hidden" onChange={uploadFiles} disabled={busy} />
                    <Button asChild variant="outline"><span><Upload className="mr-2 h-4 w-4" />上传或替换 Excel / Word</span></Button>
                  </label>
                )}
              </CardContent>
            </Card>

            {(selected.excel || selected.word) && (
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">估价方法检查</CardTitle>
                  <CardDescription>确认测算母版和报告模板包含的方法一致，再下载不同组合的试生成文件。</CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  {methodInspectionLoading ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Loader2 className="h-4 w-4 animate-spin" />正在检查模板包含的估价方法...
                    </div>
                  ) : methodInspection ? (
                    <>
                      <div className="grid gap-3 md:grid-cols-2">
                        <div className="rounded-lg border p-3">
                          <p className="text-xs text-muted-foreground">测算母版包含</p>
                          <p className="mt-1 text-sm font-medium">{businessMethodText(methodInspection.excelMethods)}</p>
                        </div>
                        <div className="rounded-lg border p-3">
                          <p className="text-xs text-muted-foreground">报告模板包含</p>
                          <p className="mt-1 text-sm font-medium">{businessMethodText(methodInspection.wordMethods)}</p>
                        </div>
                      </div>
                      {methodInspection.issues.length > 0 && (
                        <div className="space-y-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
                          <div className="flex items-center gap-2 font-medium">
                            <AlertCircle className="h-4 w-4" />需要处理后才能发布
                          </div>
                          {methodInspection.issues.map((issue, index) => <p key={index}>{readableMethodIssue(issue)}</p>)}
                        </div>
                      )}
                      {methodInspection.ok && methodInspection.warnings && methodInspection.warnings.length > 0 && (
                        <div className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900 dark:border-amber-700/70 dark:bg-amber-950/30 dark:text-amber-100">
                          <div className="flex items-center gap-2 font-medium text-amber-800 dark:text-amber-200">
                            <AlertCircle className="h-4 w-4" />建议完善模板
                          </div>
                          {methodInspection.warnings.map((warning, index) => <p key={index}>{readableMethodWarning(warning)}</p>)}
                        </div>
                      )}
                      {methodInspection.ok && (
                        <div className="space-y-2">
                          <div className="rounded-lg border border-success/30 bg-success/5 p-3">
                            <p className="text-sm font-medium text-success">检查通过，可生成 {methodInspection.profiles.length} 种项目方法组合</p>
                            <p className="mt-1 text-xs text-muted-foreground">
                              已识别 {methodInspection.wordProfileBlockCount ?? 0} 个组合专属段、{methodInspection.wordMethodValueTokenCount ?? 0} 个结论段变量。下面的预览文件只用于检查模板裁剪效果，不会影响正式方案。
                            </p>
                          </div>
                          <div className="grid gap-2 md:grid-cols-2">
                            {methodInspection.profiles.map((profile) => (
                              <div key={profile.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                                <span className="text-sm">{profile.label}</span>
                                <div className="flex shrink-0 gap-1">
                                  <Button asChild size="sm" variant="outline"><a href={previewUrl(profile, 'excel')}><Download className="mr-1 h-3.5 w-3.5" />测算表</a></Button>
                                  <Button asChild size="sm" variant="outline"><a href={previewUrl(profile, 'word')}><Download className="mr-1 h-3.5 w-3.5" />报告</a></Button>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <p className="text-sm text-muted-foreground">上传 Excel 和 Word 后显示方法识别结果。</p>
                  )}
                </CardContent>
              </Card>
            )}

            {selected.status === 'draft' && canEdit && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Button variant="destructive" onClick={deleteDraft} disabled={busy}><Trash2 className="mr-2 h-4 w-4" />删除此草稿</Button>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" onClick={saveDraft} disabled={busy}><Save className="mr-2 h-4 w-4" />保存草稿</Button>
                  <Button onClick={publish} disabled={busy || !selected.excel || !selected.word}><Rocket className="mr-2 h-4 w-4" />检查并发布版本</Button>
                </div>
              </div>
            )}
            {selected.status !== 'draft' && canEdit && (
              <div className="flex flex-wrap justify-end gap-2">
                <Button variant="outline" onClick={createNextVersion} disabled={busy}><PackagePlus className="mr-2 h-4 w-4" />新建下一版草稿</Button>
                {selected.status === 'published' && <Button variant="destructive" onClick={retire} disabled={busy}><Ban className="mr-2 h-4 w-4" />停用此版本</Button>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export default function AdminTemplatesPage() {
  return (
    <RequireRole allowedRoles={['admin', 'manager', 'reviewer']}>
      <SolutionManagement />
    </RequireRole>
  );
}
