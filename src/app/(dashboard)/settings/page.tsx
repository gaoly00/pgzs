'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { ShieldCheck, UserCog, ArrowRight, User, LogOut, Loader2, Settings as SettingsIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { apiGet, apiPatch, apiPost } from '@/lib/api-client';
import { validateDisplayName } from '@/lib/auth/validators';
import { PageShell, StatusBadge } from '@/components/layout/page-shell';

export default function SettingsPage() {
    const router = useRouter();
    const [user, setUser] = useState<{ username: string; displayName: string; role?: string } | null>(null);
    const [displayName, setDisplayName] = useState('');
    const [displayNameError, setDisplayNameError] = useState('');
    const [savingDisplayName, setSavingDisplayName] = useState(false);

    useEffect(() => {
        apiGet<{ username: string; displayName: string; role?: string }>('/api/auth/me')
            .then(result => {
                if (result.ok) {
                    setUser(result.data);
                    setDisplayName(result.data.displayName);
                }
            })
            .catch((err) => { console.error(err); });
    }, [router]);

    async function handleSaveDisplayName() {
        const validation = validateDisplayName(displayName);
        if (!validation.valid) {
            setDisplayNameError(validation.error || '姓名格式不正确');
            return;
        }

        const trimmedDisplayName = displayName.trim();
        setSavingDisplayName(true);
        const result = await apiPatch<{ displayName?: string; message?: string }>('/api/auth/me', {
            displayName: trimmedDisplayName,
        });
        setSavingDisplayName(false);
        if (!result.ok) {
            toast.error('姓名保存失败', { description: result.error });
            return;
        }

        const savedDisplayName = result.data.displayName || trimmedDisplayName;
        setUser(current => current ? { ...current, displayName: savedDisplayName } : current);
        setDisplayName(savedDisplayName);
        toast.success('姓名已更新');
    }

    async function handleLogout() {
        try {
            const result = await apiPost('/api/auth/logout');
            if (result.ok) { toast.success('已安全退出'); router.push('/login'); router.refresh(); }
            else toast.error('退出失败');
        } catch { toast.error('网络错误，请重试'); }
    }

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
                    <CardContent className="space-y-4">
                        <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
                            <div>
                                <p className="text-sm font-medium">
                                    姓名: <span className="ml-1 text-base font-semibold text-foreground">{user?.displayName || '加载中...'}</span>
                                </p>
                                <p className="mt-1 text-xs text-muted-foreground">
                                    登录账号: <span className="ml-1 font-medium text-foreground">{user?.username || '加载中...'}</span>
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
                        </div>
                        <div className="border-t pt-4">
                            <Label htmlFor="settings-display-name">姓名</Label>
                            <div className="mt-2 flex max-w-md flex-col gap-2 sm:flex-row">
                                <Input
                                    id="settings-display-name"
                                    value={displayName}
                                    onChange={(event) => {
                                        setDisplayName(event.target.value);
                                        setDisplayNameError('');
                                    }}
                                    autoComplete="name"
                                />
                                <Button
                                    onClick={handleSaveDisplayName}
                                    disabled={savingDisplayName || !user || displayName.trim() === user.displayName}
                                >
                                    {savingDisplayName && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                                    保存姓名
                                </Button>
                            </div>
                            {displayNameError && <p className="mt-1 text-xs text-destructive">{displayNameError}</p>}
                        </div>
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
                {user?.role === 'admin' && (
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
                                            <CardDescription>管理机构用户</CardDescription>
                                        </div>
                                    </div>
                                    <ArrowRight className="h-5 w-5 text-muted-foreground group-hover:text-destructive group-hover:translate-x-1 transition-all" />
                                </div>
                            </CardHeader>
                            <CardContent>
                                <p className="text-sm text-muted-foreground">新建员工、分配角色、重置密码或转让管理员。</p>
                            </CardContent>
                        </Card>
                    </Link>
                )}
            </div>

        </PageShell>
    );
}
