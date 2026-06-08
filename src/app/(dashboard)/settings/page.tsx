'use client';

import { useEffect, useState, useCallback, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ShieldCheck, UserCog, ArrowRight, User, LogOut, FileText, Upload, Trash2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import { apiGet, apiPost } from '@/lib/api-client';

const TEMPLATE_TYPES = [
    { key: 'market_value', label: '市场价值' },
    { key: 'market_rent', label: '市场租金' },
    { key: 'tax_assessment', label: '课税评估' },
] as const;

export default function SettingsPage() {
    const router = useRouter();
    const [user, setUser] = useState<{ username: string; role?: string } | null>(null);
    const [templateType, setTemplateType] = useState('market_value');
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
        <div className="h-full overflow-auto bg-background">
            <div className="px-8 py-5 space-y-4">
            <div>
                <h1 className="page-heading">设置</h1>
                <p className="page-subheading">个人设置与账号管理</p>
            </div>

            <div className="grid gap-6 md:grid-cols-2">
                {/* 账户信息 */}
                <Card className="md:col-span-2 shadow-sm border-slate-200 dark:border-slate-800">
                    <CardHeader>
                        <div className="flex items-center gap-3">
                            <div className="flex bg-slate-100 dark:bg-slate-800 p-2.5 rounded-full">
                                <User className="h-5 w-5 text-slate-600 dark:text-slate-400" />
                            </div>
                            <div>
                                <CardTitle className="text-lg">账号状态</CardTitle>
                                <CardDescription>查看当前登录账号，或退出系统</CardDescription>
                            </div>
                        </div>
                    </CardHeader>
                    <CardContent className="flex items-center justify-between">
                        <div>
                            <p className="text-sm font-medium">
                                当前登录用户: <span className="font-bold text-foreground text-base ml-1">{user?.username || '加载中...'}</span>
                            </p>
                            {user?.role && (
                                <p className="text-xs text-muted-foreground mt-0.5">
                                    角色: <code className="px-1 py-0.5 bg-slate-100 dark:bg-slate-800 rounded text-[10px] font-mono">{user.role}</code>
                                </p>
                            )}
                        </div>
                        <Button variant="outline" onClick={handleLogout} className="text-red-500 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30">
                            <LogOut className="h-4 w-4 mr-2" />退出登录
                        </Button>
                    </CardContent>
                </Card>

                {/* 密码安全 */}
                <Link href="/settings/security">
                    <Card className="hover:border-blue-500 hover:shadow-md transition-all cursor-pointer h-full group border-slate-200 dark:border-slate-800">
                        <CardHeader>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-950">
                                        <ShieldCheck className="h-6 w-6 text-blue-600" />
                                    </div>
                                    <div>
                                        <CardTitle className="text-lg group-hover:text-blue-600 transition-colors">安全设置</CardTitle>
                                        <CardDescription>修改登录密码</CardDescription>
                                    </div>
                                </div>
                                <ArrowRight className="h-5 w-5 text-muted-foreground group-hover:text-blue-600 group-hover:translate-x-1 transition-all" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <p className="text-sm text-muted-foreground">定期修改密码可以保护你的账号安全。</p>
                        </CardContent>
                    </Card>
                </Link>

                {/* 管理员工具 */}
                <Link href="/admin/users">
                    <Card className="hover:border-red-500 hover:shadow-md transition-all cursor-pointer h-full group border-slate-200 dark:border-slate-800">
                        <CardHeader>
                            <div className="flex items-center justify-between">
                                <div className="flex items-center gap-3">
                                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-red-50 dark:bg-red-950">
                                        <UserCog className="h-6 w-6 text-red-600" />
                                    </div>
                                    <div>
                                        <CardTitle className="text-lg group-hover:text-red-600 transition-colors">管理员工具</CardTitle>
                                        <CardDescription>重置用户密码</CardDescription>
                                    </div>
                                </div>
                                <ArrowRight className="h-5 w-5 text-muted-foreground group-hover:text-red-600 group-hover:translate-x-1 transition-all" />
                            </div>
                        </CardHeader>
                        <CardContent>
                            <p className="text-sm text-muted-foreground">仅限拥有管理员密钥的人员使用。</p>
                        </CardContent>
                    </Card>
                </Link>
            </div>

            {/* 报告模板管理 */}
            <Card className="shadow-sm border-slate-200 dark:border-slate-800">
                <CardHeader>
                    <div className="flex items-center gap-3">
                        <div className="flex bg-purple-100 dark:bg-purple-950 p-2.5 rounded-full">
                            <FileText className="h-5 w-5 text-purple-600" />
                        </div>
                        <div>
                            <CardTitle className="text-lg">报告模板管理</CardTitle>
                            <CardDescription>上传公司统一的 Word 报告模板，按业务类型分类。所有项目自动使用对应类型的模板。</CardDescription>
                        </div>
                    </div>
                </CardHeader>
                <CardContent className="space-y-4">
                    {/* 类型 Tab */}
                    <div className="flex gap-1 bg-slate-100 dark:bg-slate-800 p-1 rounded-lg">
                        {TEMPLATE_TYPES.map(t => (
                            <button
                                key={t.key}
                                onClick={() => setTemplateType(t.key)}
                                className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${
                                    templateType === t.key
                                        ? 'bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm'
                                        : 'text-slate-500 hover:text-slate-700'
                                }`}
                            >{t.label}</button>
                        ))}
                    </div>

                    {/* 模板列表 */}
                    <div className="space-y-2">
                        {filteredTemplates.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-4 text-center">暂无「{TEMPLATE_TYPES.find(t => t.key === templateType)?.label}」类型的模板</p>
                        ) : (
                            filteredTemplates.map((tpl: any) => (
                                <div key={tpl.id} className="flex items-center justify-between p-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                                    <div className="flex items-center gap-3">
                                        <FileText className="h-4 w-4 text-blue-500" />
                                        <div>
                                            <p className="text-sm font-medium">{tpl.name}</p>
                                            <p className="text-xs text-muted-foreground">
                                                {tpl.fileName} · {(tpl.fileSizeBytes / 1024).toFixed(1)}KB · {tpl.placeholders?.length || 0} 个占位符
                                            </p>
                                        </div>
                                    </div>
                                    <Button variant="ghost" size="icon" className="h-8 w-8 text-red-400 hover:text-red-600"
                                        onClick={() => handleDelete(tpl.id, tpl.name)}>
                                        <Trash2 className="h-4 w-4" />
                                    </Button>
                                </div>
                            ))
                        )}
                    </div>

                    {/* 上传 */}
                    <div className="flex items-center gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                        <input ref={fileRef} type="file" accept=".docx" className="text-sm text-slate-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border-0 file:text-sm file:font-medium file:bg-blue-50 file:text-blue-700 hover:file:bg-blue-100" />
                        <Button size="sm" onClick={handleUpload} disabled={uploading} className="gap-1.5">
                            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                            上传
                        </Button>
                    </div>
                </CardContent>
            </Card>
            </div>
        </div>
    );
}
