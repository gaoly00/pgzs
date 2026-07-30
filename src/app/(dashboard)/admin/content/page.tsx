'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Ban, BookOpen, Copy, Loader2, Plus, RefreshCw, Rocket, Save } from 'lucide-react';
import { toast } from 'sonner';

import { RequireRole, useCurrentUser } from '@/components/auth/require-role';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { apiGet, apiPatch, apiPost } from '@/lib/api-client';
import type { ContentCategory, ContentVersion, VersionStatus } from '@/types/institution-workflow';

const VERSION_STATUS_LABEL: Record<VersionStatus, string> = { draft: '草稿', published: '已发布', retired: '已停用' };
const CONTENT_CATEGORY_LABEL: Record<ContentCategory, string> = {
  fixed: '固定声明', regional: '区位分析', market: '市场分析', method: '方法说明', policy: '法规政策',
};

const CATEGORIES = Object.keys(CONTENT_CATEGORY_LABEL) as ContentCategory[];

function placeholder(contentKey: string): string {
  return `{{${contentKey}}}`;
}

function ContentLibrary() {
  const { user } = useCurrentUser();
  const canEdit = user?.role === 'admin' || user?.role === 'manager';
  const [contents, setContents] = useState<ContentVersion[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<'all' | ContentCategory>('all');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({ title: '', category: 'fixed' as ContentCategory, region: '', propertyType: '', effectiveFrom: '', effectiveTo: '', body: '' });

  const selected = useMemo(() => contents.find((item) => item.id === selectedId) ?? null, [contents, selectedId]);
  const filtered = useMemo(
    () => categoryFilter === 'all' ? contents : contents.filter((item) => item.category === categoryFilter),
    [categoryFilter, contents],
  );

  const load = useCallback(async (preferId?: string) => {
    setLoading(true);
    const result = await apiGet<{ contents: ContentVersion[] }>('/api/institution/content');
    if (result.ok) {
      setContents(result.data.contents);
      setSelectedId((current) => preferId ?? current ?? result.data.contents[0]?.id ?? null);
    } else {
      toast.error('加载内容库失败', { description: result.error });
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (!selected) return;
    setForm({
      title: selected.title,
      category: selected.category,
      region: selected.region ?? '',
      propertyType: selected.propertyType ?? '',
      effectiveFrom: selected.effectiveFrom?.slice(0, 10) ?? '',
      effectiveTo: selected.effectiveTo?.slice(0, 10) ?? '',
      body: selected.body,
    });
  }, [selected]);

  const createDraft = async () => {
    const title = window.prompt('请输入内容标题', '北京市住宅市场分析');
    if (!title?.trim()) return;
    const contentKey = window.prompt('请输入内容键（Word 中使用 {{内容键}}），例如 CONTENT_MARKET_ANALYSIS', 'CONTENT_MARKET_ANALYSIS');
    if (!contentKey?.trim()) return;
    const body = window.prompt('请输入初始正文，创建后仍可继续编辑', '待填写正文');
    if (!body?.trim()) return;
    setBusy(true);
    const result = await apiPost<{ content: ContentVersion }>('/api/institution/content', {
      title: title.trim(), contentKey: contentKey.trim(), category: categoryFilter === 'all' ? 'fixed' : categoryFilter, body: body.trim(),
    });
    setBusy(false);
    if (!result.ok) return toast.error('创建内容草稿失败', { description: result.error });
    toast.success('内容草稿已创建');
    await load(result.data.content.id);
  };

  const save = async () => {
    if (!selected) return;
    setBusy(true);
    const result = await apiPatch<{ content: ContentVersion }>(`/api/institution/content/${selected.id}`, {
      ...form,
      region: form.region || null,
      propertyType: form.propertyType || null,
      effectiveFrom: form.effectiveFrom || null,
      effectiveTo: form.effectiveTo || null,
    });
    setBusy(false);
    if (!result.ok) return toast.error('保存失败', { description: result.error });
    toast.success('内容草稿已保存');
    await load(selected.id);
  };

  const publish = async () => {
    if (!selected) return;
    setBusy(true);
    const result = await apiPost<{ content: ContentVersion }>(`/api/institution/content/${selected.id}/publish`);
    setBusy(false);
    if (!result.ok) return toast.error('发布失败', { description: result.error });
    toast.success('内容版本已发布，历史项目不会被自动覆盖');
    await load(selected.id);
  };

  const createNextVersion = async () => {
    if (!selected) return;
    setBusy(true);
    const result = await apiPost<{ content: ContentVersion }>('/api/institution/content', {
      contentKey: selected.contentKey,
      title: selected.title,
      category: selected.category,
      region: selected.region,
      propertyType: selected.propertyType,
      effectiveFrom: selected.effectiveFrom,
      effectiveTo: selected.effectiveTo,
      body: selected.body,
    });
    setBusy(false);
    if (!result.ok) return toast.error('新建后续版本失败', { description: result.error });
    toast.success('已创建同一内容的下一版草稿');
    await load(result.data.content.id);
  };

  const retire = async () => {
    if (!selected || selected.status !== 'published') return;
    if (!window.confirm('停用后，新项目不能再选择此内容；历史项目不受影响。确定停用吗？')) return;
    setBusy(true);
    const result = await apiPost<{ content: ContentVersion }>(`/api/institution/content/${selected.id}/retire`);
    setBusy(false);
    if (!result.ok) return toast.error('停用失败', { description: result.error });
    toast.success('内容版本已停用，历史项目仍保留原版本');
    await load(selected.id);
  };

  const copySelectedPlaceholder = async () => {
    if (!selected) return;
    await navigator.clipboard.writeText(placeholder(selected.contentKey));
    toast.success('Word 占位符已复制');
  };

  const editable = Boolean(canEdit && selected?.status === 'draft');

  return (
    <div className="mx-auto max-w-[1500px] space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild><Link href="/admin"><ArrowLeft className="h-4 w-4" /></Link></Button>
          <div><h1 className="text-xl font-semibold">报告内容库</h1><p className="text-sm text-muted-foreground">机构统一维护固定声明、区位、市场时段、方法说明和法规政策。</p></div>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => load()}><RefreshCw className="mr-2 h-4 w-4" />刷新</Button>
          {canEdit && <Button onClick={createDraft} disabled={busy}><Plus className="mr-2 h-4 w-4" />新建内容草稿</Button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant={categoryFilter === 'all' ? 'default' : 'outline'} onClick={() => setCategoryFilter('all')}>全部</Button>
        {CATEGORIES.map((category) => <Button key={category} size="sm" variant={categoryFilter === category ? 'default' : 'outline'} onClick={() => setCategoryFilter(category)}>{CONTENT_CATEGORY_LABEL[category]}</Button>)}
      </div>

      <div className="grid gap-5 lg:grid-cols-[360px_minmax(0,1fr)]">
        <Card>
          <CardHeader><CardTitle className="text-base">内容版本</CardTitle><CardDescription>按区域、物业类型和生效时间精确选择</CardDescription></CardHeader>
          <CardContent className="space-y-2">
            {loading && <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" />正在加载…</div>}
            {!loading && filtered.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">此分类暂无内容。</p>}
            {filtered.map((item) => (
              <button key={item.id} onClick={() => setSelectedId(item.id)} className={`w-full rounded-lg border p-3 text-left ${selectedId === item.id ? 'border-primary bg-primary/5' : 'hover:bg-muted/50'}`}>
                <div className="flex justify-between gap-2"><span className="text-sm font-medium">{item.title}</span><Badge variant={item.status === 'published' ? 'default' : 'secondary'}>{VERSION_STATUS_LABEL[item.status]}</Badge></div>
                <p className="mt-1 text-xs text-muted-foreground">{CONTENT_CATEGORY_LABEL[item.category]} · v{item.versionNumber}{item.region ? ` · ${item.region}` : ''}</p>
                {(item.effectiveFrom || item.effectiveTo) && <p className="mt-1 text-xs text-muted-foreground">有效期：{item.effectiveFrom?.slice(0, 10) || '不限'} 至 {item.effectiveTo?.slice(0, 10) || '不限'}</p>}
              </button>
            ))}
          </CardContent>
        </Card>

        {!selected ? <Card><CardContent className="py-24 text-center text-sm text-muted-foreground"><BookOpen className="mx-auto mb-3 h-8 w-8" />选择一条内容查看。</CardContent></Card> : (
          <Card>
            <CardHeader className="flex-row items-start justify-between gap-3"><div><CardTitle>{selected.title}</CardTitle><CardDescription>内容键：{selected.contentKey} · 版本 {selected.versionNumber}</CardDescription></div><Badge variant={selected.status === 'published' ? 'default' : 'secondary'}>{VERSION_STATUS_LABEL[selected.status]}</Badge></CardHeader>
            <CardContent className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border bg-muted/30 p-3">
                <div>
                  <p className="text-xs text-muted-foreground">Word 占位符</p>
                  <p className="font-mono text-sm">{placeholder(selected.contentKey)}</p>
                </div>
                <Button type="button" size="sm" variant="outline" onClick={copySelectedPlaceholder}>
                  <Copy className="mr-2 h-4 w-4" />复制
                </Button>
              </div>
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2"><Label>标题</Label><Input value={form.title} disabled={!editable} onChange={(e) => setForm((value) => ({ ...value, title: e.target.value }))} /></div>
                <div className="space-y-2"><Label>分类</Label><select className="h-9 w-full rounded-md border bg-background px-3 text-sm" value={form.category} disabled={!editable} onChange={(e) => setForm((value) => ({ ...value, category: e.target.value as ContentCategory }))}>{CATEGORIES.map((category) => <option key={category} value={category}>{CONTENT_CATEGORY_LABEL[category]}</option>)}</select></div>
                <div className="space-y-2"><Label>区域</Label><Input placeholder="例如：北京市 / 石景山区" value={form.region} disabled={!editable} onChange={(e) => setForm((value) => ({ ...value, region: e.target.value }))} /></div>
                <div className="space-y-2"><Label>物业类型</Label><Input placeholder="例如：住宅、办公、商业" value={form.propertyType} disabled={!editable} onChange={(e) => setForm((value) => ({ ...value, propertyType: e.target.value }))} /></div>
                <div className="space-y-2"><Label>生效日期</Label><Input type="date" value={form.effectiveFrom} disabled={!editable} onChange={(e) => setForm((value) => ({ ...value, effectiveFrom: e.target.value }))} /></div>
                <div className="space-y-2"><Label>失效日期</Label><Input type="date" value={form.effectiveTo} disabled={!editable} onChange={(e) => setForm((value) => ({ ...value, effectiveTo: e.target.value }))} /></div>
              </div>
              <div className="space-y-2"><Label>正文内容</Label><Textarea className="min-h-72 leading-7" placeholder="输入可复用的报告段落…" value={form.body} disabled={!editable} onChange={(e) => setForm((value) => ({ ...value, body: e.target.value }))} /></div>
              {editable && <div className="flex justify-end gap-2"><Button variant="outline" onClick={save} disabled={busy}><Save className="mr-2 h-4 w-4" />保存草稿</Button><Button onClick={publish} disabled={busy || !form.body.trim()}><Rocket className="mr-2 h-4 w-4" />发布此版本</Button></div>}
              {selected.status === 'published' && <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">已发布版本不可直接修改。后续更新应新建版本，已有项目继续绑定原版本。</p>}
              {selected.status !== 'draft' && canEdit && <div className="flex justify-end gap-2"><Button variant="outline" onClick={createNextVersion} disabled={busy}><Plus className="mr-2 h-4 w-4" />新建下一版草稿</Button>{selected.status === 'published' && <Button variant="destructive" onClick={retire} disabled={busy}><Ban className="mr-2 h-4 w-4" />停用此版本</Button>}</div>}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

export default function AdminContentPage() {
  return <RequireRole allowedRoles={['admin', 'manager', 'reviewer']}><ContentLibrary /></RequireRole>;
}
