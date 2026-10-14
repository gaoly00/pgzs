'use client';

import { useEffect, useState } from 'react';
import { KeyRound, Loader2, Trash2 } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { apiDelete, apiGet, apiPut } from '@/lib/api-client';
import type { AiReviewPolicy, AiServiceProvider, AiServiceScope, AiServiceSummary } from '@/types/ai-review';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export function AiServiceForm({ scope }: { scope: AiServiceScope }) {
  const institution = scope === 'institution';
  const [service, setService] = useState<AiServiceSummary | null>(null);
  const [policy, setPolicy] = useState<AiReviewPolicy>({ requireBeforeReview: false, allowPersonalService: true });
  const [baseUrl, setBaseUrl] = useState('https://api.openai.com/v1');
  const [provider, setProvider] = useState<AiServiceProvider>('openai');
  const [model, setModel] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiGet<{ service: AiServiceSummary; policy: AiReviewPolicy }>(`/api/settings/ai?scope=${scope}`).then((result) => {
      if (!result.ok) return toast.error('AI 服务配置加载失败', { description: result.error });
      setService(result.data.service); setPolicy(result.data.policy);
      setProvider(result.data.service.provider); setBaseUrl(result.data.service.baseUrl); setModel(result.data.service.model);
    });
  }, [scope]);

  async function save() {
    setBusy(true);
    const result = await apiPut<{ service: AiServiceSummary; policy: AiReviewPolicy }>(`/api/settings/ai?scope=${scope}`, {
      provider, baseUrl, model, apiKey: apiKey || undefined, enabled: true,
      policy: institution ? policy : undefined,
    });
    setBusy(false);
    if (!result.ok) return toast.error('AI 服务配置保存失败', { description: result.error });
    setService(result.data.service); setPolicy(result.data.policy); setApiKey('');
    toast.success(institution ? '机构 AI 服务已保存' : '个人 AI 服务已保存');
  }

  async function remove() {
    setBusy(true);
    const result = await apiDelete(`/api/settings/ai?scope=${scope}`);
    setBusy(false);
    if (!result.ok) return toast.error('AI 服务删除失败', { description: result.error });
    setService(null); setApiKey(''); setModel('');
    toast.success('AI 服务已删除');
  }

  return (
    <Card className="max-w-3xl">
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><KeyRound className="h-5 w-5" />{institution ? '机构 AI 服务' : '个人 AI 服务'}</CardTitle>
        <CardDescription>
          {institution
            ? '由机构承担调用费用。只有在此处配置的密钥才会供机构成员使用。'
            : '仅你本人可以使用，其他成员包括机构管理员都无法读取或调用。'}
          {' '}运行审核时，只向所选服务商发送在本机按审核主题筛选并脱敏后的必要片段，不发送 Word、Excel 原文件或全文。
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {service?.configured && <div className="rounded-md border bg-muted/40 px-3 py-2 text-sm">已配置密钥：{service.maskedKey}</div>}
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Label>服务商</Label><Select value={provider} onValueChange={(value) => {
            const next = value as AiServiceProvider;
            setProvider(next);
            setBaseUrl(next === 'deepseek' ? 'https://api.deepseek.com' : 'https://api.openai.com/v1');
            setModel(next === 'deepseek' ? 'deepseek-chat' : '');
          }}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="openai">OpenAI</SelectItem><SelectItem value="deepseek">DeepSeek</SelectItem></SelectContent></Select></div>
          <div className="space-y-2">
            <Label htmlFor={`${scope}-model`}>模型名称</Label>
            {provider === 'deepseek' ? (
              <Select value={model || 'deepseek-chat'} onValueChange={setModel}>
                <SelectTrigger id={`${scope}-model`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="deepseek-chat">deepseek-chat</SelectItem>
                </SelectContent>
              </Select>
            ) : (
              <Input id={`${scope}-model`} value={model} onChange={(event) => setModel(event.target.value)} placeholder="例如：gpt-5" />
            )}
          </div>
          <div className="space-y-2 sm:col-span-2"><Label htmlFor={`${scope}-url`}>接口地址</Label><Input id={`${scope}-url`} value={baseUrl} readOnly /></div>
          <div className="space-y-2 sm:col-span-2"><Label htmlFor={`${scope}-key`}>API Key</Label><Input id={`${scope}-key`} type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder={service?.configured ? '留空表示不更换' : '输入 API Key'} autoComplete="new-password" /></div>
        </div>
        {institution && (
          <div className="space-y-3 border-t pt-4">
            <label className="flex items-start gap-3 text-sm"><input className="mt-1 h-4 w-4" type="checkbox" checked={policy.requireBeforeReview} onChange={(event) => setPolicy((value) => ({ ...value, requireBeforeReview: event.target.checked }))} /><span><strong className="block font-medium">提交复审前必须完成 AI 审核</strong><span className="text-muted-foreground">审核须对应当前 Word 和 Excel，重要问题必须处理或说明。</span></span></label>
            <label className="flex items-start gap-3 text-sm"><input className="mt-1 h-4 w-4" type="checkbox" checked={policy.allowPersonalService} onChange={(event) => setPolicy((value) => ({ ...value, allowPersonalService: event.target.checked }))} /><span><strong className="block font-medium">允许成员使用个人 AI 服务</strong><span className="text-muted-foreground">个人密钥仅本人使用，费用由个人承担。</span></span></label>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button onClick={save} disabled={busy || !baseUrl || !model || (!service?.configured && !apiKey)}>{busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}保存</Button>
          {service?.configured && <Button variant="outline" onClick={remove} disabled={busy}><Trash2 className="mr-2 h-4 w-4" />删除配置</Button>}
        </div>
      </CardContent>
    </Card>
  );
}
