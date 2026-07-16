'use client';

import React, { use, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowLeft, Building2, Download, FileText, Loader2, RefreshCw, Sparkles } from 'lucide-react';
import { toast } from 'sonner';

import { Button } from '@/components/ui/button';
import { DataSourcePanel } from '@/components/report/DataSourcePanel';
import { useSmartValStore } from '@/store';

interface TemplateDecision {
  needsDecision: boolean;
  reason: 'none' | 'mismatch' | 'unknown';
  currentTemplateType: string;
  reportTemplateType: string | null;
}

interface OnlyOfficeConfigResponse {
  documentServerUrl?: string;
  config?: Record<string, unknown>;
  templateDecision?: TemplateDecision;
}

declare global {
  interface Window {
    DocsAPI?: {
      DocEditor: new (placeholderId: string, config: Record<string, unknown>) => unknown;
    };
  }
}

function getTemplateTypeLabel(type: string | null): string {
  if (type === 'market-value') return '市场价值评估模板';
  if (type === 'rent-evaluation') return '租金评估模板';
  if (type === 'land-value-added-tax') return '土地增值税课税评估模板';
  return '未知模板';
}

function loadOnlyOfficeScript(documentServerUrl: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.DocsAPI?.DocEditor) {
      resolve();
      return;
    }

    const existing = document.querySelector<HTMLScriptElement>('script[data-onlyoffice-docs-api="true"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('ONLYOFFICE Docs API 加载失败')), { once: true });
      return;
    }

    const script = document.createElement('script');
    script.src = `${documentServerUrl}/web-apps/apps/api/documents/api.js`;
    script.async = true;
    script.dataset.onlyofficeDocsApi = 'true';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('ONLYOFFICE Docs API 加载失败'));
    document.body.appendChild(script);
  });
}

export default function ReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const project = useSmartValStore((s) => s.projects.find((p) => p.id === id));
  const editorHostRef = useRef<HTMLDivElement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [templateDecision, setTemplateDecision] = useState<TemplateDecision | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  const loadEditor = useCallback(async (forceOpen = false) => {
    setLoading(true);
    setError(null);
    setTemplateDecision(null);

    try {
      const url = forceOpen
        ? `/api/projects/${id}/onlyoffice/config?forceOpen=1`
        : `/api/projects/${id}/onlyoffice/config`;
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || '获取 ONLYOFFICE 配置失败');
      }

      const data = (await res.json()) as OnlyOfficeConfigResponse;
      if (data.templateDecision?.needsDecision) {
        setTemplateDecision(data.templateDecision);
        setLoading(false);
        return;
      }
      if (!data.documentServerUrl || !data.config) {
        throw new Error('ONLYOFFICE 配置不完整');
      }

      await loadOnlyOfficeScript(data.documentServerUrl);

      const host = editorHostRef.current;
      if (!host) throw new Error('ONLYOFFICE 编辑器容器不存在');

      host.innerHTML = '';
      const holder = document.createElement('div');
      holder.id = 'onlyoffice-report-editor';
      holder.className = 'h-full w-full bg-white';
      host.appendChild(holder);

      const onlyOfficeConfig = {
        ...data.config,
      };

      new window.DocsAPI!.DocEditor(
        'onlyoffice-report-editor',
        onlyOfficeConfig,
      );
      setLoading(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'ONLYOFFICE 编辑器加载失败';
      setError(message);
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadEditor();
  }, [loadEditor, reloadKey]);

  useEffect(() => {
    const main = document.querySelector('main');
    if (!main) return;
    const previousOverflow = main.style.overflow;
    main.style.overflow = 'hidden';
    return () => {
      main.style.overflow = previousOverflow;
    };
  }, []);

  const handleReload = () => {
    setReloadKey((value) => value + 1);
  };

  const handleForceOpenCurrentReport = () => {
    loadEditor(true);
  };

  const handleRegenerateMainReport = async () => {
    if (!confirm('确定要按当前业务类型重新生成报告主稿吗？系统会先备份当前 report.docx，然后覆盖主稿。')) return;

    setRegenerating(true);
    try {
      const res = await fetch(`/api/projects/${id}/onlyoffice/regenerate`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '重新生成报告失败');
      toast.success(data.message || '已重新生成报告主稿');
      setTemplateDecision(null);
      setReloadKey((value) => value + 1);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '重新生成报告失败');
    } finally {
      setRegenerating(false);
    }
  };

  const handleDownload = () => {
    window.open(`/api/projects/${id}/onlyoffice/file`, '_blank');
  };

  const handleGenerateDraft = async () => {
    try {
      const res = await fetch(`/api/projects/${id}/onlyoffice/generated`, { method: 'POST' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || '生成最新草稿失败');
      toast.success(data.message || '已生成最新数据草稿，主报告未被覆盖');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : '生成最新草稿失败');
    }
  };

  if (!project) {
    return (
      <div className="flex h-full flex-col items-center justify-center py-24">
        <div className="mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-red-50">
          <Building2 className="h-10 w-10 text-red-400" />
        </div>
        <h2 className="mb-2 text-xl font-semibold">项目未找到</h2>
        <p className="mb-6 text-muted-foreground">该项目不存在或已被删除</p>
        <Link href="/projects">
          <Button>
            <ArrowLeft className="mr-2 h-4 w-4" />
            返回项目列表
          </Button>
        </Link>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-slate-100 dark:bg-slate-950">
      <div className="flex h-12 shrink-0 items-center justify-between border-b bg-white px-4 dark:bg-slate-950">
        <div className="flex min-w-0 items-center gap-3">
          <Link href={`/projects/${id}`}>
            <Button variant="ghost" size="sm">
              <ArrowLeft className="mr-2 h-4 w-4" />
              返回项目
            </Button>
          </Link>
          <div className="h-5 w-px bg-border" />
          <FileText className="h-4 w-4 text-blue-600" />
          <div className="min-w-0">
            <h1 className="truncate text-sm font-semibold">估价报告 · ONLYOFFICE</h1>
            <p className="truncate text-xs text-muted-foreground">{project.name}.docx</p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={handleReload} disabled={loading}>
            <RefreshCw className="mr-2 h-4 w-4" />
            重新加载
          </Button>
          <Button variant="outline" size="sm" onClick={handleGenerateDraft}>
            <Sparkles className="mr-2 h-4 w-4" />
            生成最新草稿
          </Button>
          <Button variant="outline" size="sm" onClick={handleDownload}>
            <Download className="mr-2 h-4 w-4" />
            下载 Word
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="w-72 shrink-0 border-r bg-white dark:bg-slate-950">
          <DataSourcePanel project={project} />
        </div>
        <div className="relative min-h-0 flex-1">
          {loading && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-white/80 dark:bg-slate-950/80">
            <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
            <p className="text-sm text-muted-foreground">正在加载 ONLYOFFICE Docs 编辑器...</p>
          </div>
        )}

        {templateDecision && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-100 p-6 dark:bg-slate-950">
            <div className="max-w-lg rounded-lg border bg-white p-6 shadow-sm dark:bg-slate-900">
              <div className="mb-3 flex items-center gap-2">
                <AlertTriangle className="h-5 w-5 text-amber-500" />
                <h2 className="text-lg font-semibold">报告模板与业务类型不一致</h2>
              </div>
              <p className="mb-3 text-sm text-muted-foreground">
                当前项目业务类型对应：<strong>{getTemplateTypeLabel(templateDecision.currentTemplateType)}</strong>
              </p>
              <p className="mb-4 text-sm text-muted-foreground">
                {templateDecision.reason === 'unknown'
                  ? '当前报告缺少模板生成记录，可能是旧版本生成的主稿。'
                  : `当前 report.docx 是按 ${getTemplateTypeLabel(templateDecision.reportTemplateType)} 生成的。`}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button onClick={handleRegenerateMainReport} disabled={regenerating}>
                  {regenerating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
                  按当前业务类型重新生成
                </Button>
                <Button variant="outline" onClick={handleForceOpenCurrentReport} disabled={regenerating}>
                  继续打开当前报告
                </Button>
              </div>
              <p className="mt-4 text-xs text-muted-foreground">
                重新生成会先备份当前 report.docx，再用当前业务类型模板覆盖主稿。
              </p>
            </div>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-slate-100 p-6 dark:bg-slate-950">
            <div className="max-w-lg rounded-lg border bg-white p-6 shadow-sm dark:bg-slate-900">
              <h2 className="mb-2 text-lg font-semibold">ONLYOFFICE 加载失败</h2>
              <p className="mb-4 text-sm text-muted-foreground">{error}</p>
              <p className="mb-4 text-xs text-muted-foreground">
                请确认 ONLYOFFICE Docs 服务已启动，并设置 NEXT_PUBLIC_ONLYOFFICE_DOCS_URL。
              </p>
              <Button onClick={() => {
                toast.info('正在重新加载 ONLYOFFICE');
                handleReload();
              }}>
                <RefreshCw className="mr-2 h-4 w-4" />
                重试
              </Button>
            </div>
          </div>
        )}

          <div ref={editorHostRef} className="h-full w-full bg-white" />
        </div>
      </div>
    </div>
  );
}
