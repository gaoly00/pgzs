'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ShieldCheck, UserCog, ArrowRight, User, LogOut, FileText, Upload, Trash2, Loader2, Settings as SettingsIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { apiGet, apiPost } from '@/lib/api-client';
import { PageShell, StatusBadge } from '@/components/layout/page-shell';

const TEMPLATE_TYPES = [
    { key: 'market-value', label: '市场价值评估模板' },
    { key: 'rent-evaluation', label: '租金评估模板' },
    { key: 'land-value-added-tax', label: '土地增值税课税评估模板' },
] as const;

export default function SettingsPage() {
    const router = useRouter();
    const [user, setUser] = useState<{ username: string; role?: string } | null>(null);
    const [templateType, setTemplateType] = useState('market-value');
    const [templates, setTemplates] = useState<any[]>([]);
    const [uploading, setUploading] = useState(false);
    const fileRef = useRef<HTMLInputElement>(null);

    useEffect(() => {
        apiGet<{ username: string; role?: string }>('/api/auth/me')
            .then(result => { if (result.ok) setUser(result.data); })
            .catch((err) => { console.error(err); });
    }, [router]);

    const loadTemplates = useCallback(async () => {
        const res = await apiGet<{ templates: any[] }>('/api/templates/word');
        if (res.ok) setTemplates(res.data.templates ?? []);
    }, []);

    useEffect(() => { loadTemplates(); }, [loadTemplates]);

    async function handleLogout() {
        try {
            const result = await apiPost('/api/auth/logout');
            if (result.ok) { toast.success('已安全退出'); router.push('/login'); router.refresh(); }
            else toast.error('退出失败');
        } catch { toast.error('网络错误，请重试'); }
    }

    async function handleUpload() {
        const file = fileRef.current?.files?.[0];
        if (!file) return;
        setUploading(true);
        try {
            const fd = new FormData();
            fd.append('file', file);
            fd.append('templateType', templateType);
            const res = await fetch('/api/templates/word', { method: 'POST', body: fd });
            if (res.ok) {
                toast.success(`模板「${file.name}」上传成功`);
                fileRef.current!.value = '';
                loadTemplates();
            } else {
                const err = await res.json().catch(() => ({}));
                toast.error(err.error || '上传失败');
            }
        } catch { toast.error('上传失败'); }
        finally { setUploading(false); }
    }

    async function handleDelete(id: string, name: string) {
        if (!confirm(`确定要删除模板「${name}」吗？`)) return;
        try {
            const res = await fetch(`/api/templates/word/${id}`, { method: 'DELETE' });
            if (res.ok) { toast.success('已删除'); loadTemplates(); }
            else toast.error('删除失败');
        } catch { toast.error('删除失败'); }
    }

    const filteredTemplates = templates.filter((t: any) => t.templateType === templateType);

    return (
        <PageShell
            title="设置"
            subtitle="个人设置与账号管理"
            icon={SettingsIcon}
        >
            <div className="grid gap-4 md:grid-cols-2">
                {/* Account info */}
                <Card className="md:col-span-2">
                    <CardHeader>
                        <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-muted">
                                <User className="h-5 w-5 text-muted-foreground" />
                            </div>
                            <div>
                                <CardTitle>账号状态</CardTitle>
                                <CardDescription>查看当前登录账号，或退出系统</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent className="flex items-center justify-between">
                        <div>
                            <p className="text-sm font-medium">
                                当前登录用户: <span className="font-semibold text-foreground text-base ml-1">{user?.username || '加载中...'}</span>
                            </p>
                            {user?.role && (
                                <p className="text-xs text-muted-foreground mt-1">
                                    角色: <StatusBadge tone="info" className="ml-1">{user.role}</StatusBadge>
                                </p>
                            )}
                        </div>
                        <Button variant="outline" onClick={handleLogout} className="text-destructive hover:text-destructive hover:bg-destructive/5">
                            <LogOut className="h-4 w-4 mr-2" />退出登录
                        </Button>
                    </CardContent>
                </Card>

                {/* Security */}
                <Link href="/settings/security">
                    <Card className="hover:border-primary hover:shadow-md transition-all cursor-pointer h-full group">
                        <CardHeader>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-accent">
                                        <ShieldCheck className="h-5 w-5 text-primary" />
                                    </div>
                                    <div>
                                        <CardTitle className="group-hover:text-primary transition-colors">安全设置</CardTitle>
                                        <CardDescription>修改登录密码</CardDescription>
                                    </div>
                                </div>
                                <ArrowRight className="h-5 w-5 text-muted-foreground group-hover:text-primary group-hover:translate-x-1 transition-all" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <p className="text-sm text-muted-foreground">定期修改密码可以保护你的账号安全。</p>
                        </CardContent>
                    </Card>
                </Link>

                {/* Admin tools */}
                <Link href="/admin/users">
                    <Card className="hover:border-destructive/40 hover:shadow-md transition-all cursor-pointer h-full group">
                        <CardHeader>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-error-soft">
                                        <UserCog className="h-5 w-5 text-error" />
                                    </div>
                                    <div>
                                        <CardTitle className="group-hover:text-destructive transition-colors">管理员工具</CardTitle>
                                        <CardDescription>重置用户密码</CardDescription>
                                    </div>
                                </div>
                                <ArrowRight className="h-5 w-5 text-muted-foreground group-hover:text-destructive group-hover:translate-x-1 transition-all" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <p className="text-sm text-muted-foreground">仅限拥有管理员密钥的人员使用。</p>
                        </CardContent>
                    </Card>
                </Link>
            </div>

            {/* Report templates */}
            <Card>
                <CardHeader>
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-full bg-info-soft">
                            <FileText className="h-5 w-5 text-info" />
                        </div>
                        <div>
                            <CardTitle>报告模板管理</CardTitle>
                            <CardDescription>上传公司统一的 Word 报告模板，按业务类型分类。所有项目自动使用对应类型的模板。</CardDescription>
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="space-y-4">
                    {/* Type tabs */}
                    <div className="flex gap-1 bg-muted p-1 rounded-lg w-fit">
                        {TEMPLATE_TYPES.map(t => (
                            <button
                                key={t.key}
                                onClick={() => setTemplateType(t.key)}
                                className={`px-4 py-1.5 text-sm font-medium rounded-md transition-colors ${
                                    templateType === t.key
                                        ? 'bg-card text-foreground shadow-sm'
                                        : 'text-muted-foreground hover:text-foreground'
                                }`}
                            >{t.label}</button>
                        ))}
                    </div>

                    {/* Template list */}
                    <div className="space-y-2">
                        {filteredTemplates.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-4 text-center">暂无「{TEMPLATE_TYPES.find(t => t.key === templateType)?.label}」类型的模板</p>
                        ) : (
                            filteredTemplates.map((tpl: any) => (
                                <div key={tpl.id} className="flex items-center justify-between p-3 rounded-lg border border-border bg-card">
                                    <div className="flex items-center gap-3">
                                        <FileText className="h-4 w-4 text-info" />
                                        <div>
                                            <p className="text-sm font-medium">{tpl.name}</p>
                                            <p className="text-xs text-muted-foreground">
                                                {tpl.fileName} · {(tpl.fileSizeBytes / 1024).toFixed(1)}KB · {tpl.placeholders?.length || 0} 个占位符
                                            </p>
                                        </div>
                                    </div>
                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:text-destructive"
                                        onClick={() => handleDelete(tpl.id, tpl.name)}>
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </div>
                            ))
                        )}
                    </div>

                    {/* Upload */}
                    <div className="flex items-center gap-3 pt-2 border-t border-border">
                        <input ref={fileRef} type="file" accept=".docx" className="text-sm text-muted-foreground file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-accent file:text-primary hover:file:bg-accent/80" />
                        <Button size="sm" onClick={handleUpload} disabled={uploading}>
                            {uploading ? <Loader2 className="h-4 w-4 mr-1.5 animate-spin" /> : <Upload className="h-4 w-4 mr-1.5" />}
                            上传
                        </Button>
                    </div>
                </CardContent>
            </Card>
        </PageShell>
    );
}
