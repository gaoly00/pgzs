'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent } from '@/components/ui/card';
import { toast } from 'sonner';
import { ArrowLeft, Loader2, ShieldCheck, Lock, Eye, EyeOff, Check } from 'lucide-react';
import { apiPost } from '@/lib/api-client';
import { PageShell } from '@/components/layout/page-shell';

export default function ChangePasswordPage() {
    const [oldPassword, setOldPassword] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [confirmPassword, setConfirmPassword] = useState('');
    const [loading, setLoading] = useState(false);
    const [showOld, setShowOld] = useState(false);
    const [showNew, setShowNew] = useState(false);
    const [errors, setErrors] = useState<{ old?: string; new?: string; confirm?: string }>({});

    function validate(): boolean {
        const e: typeof errors = {};
        if (!oldPassword) e.old = '请输入当前密码';
        if (!newPassword || newPassword.length < 6) e.new = '新密码至少 6 个字符';
        if (newPassword && oldPassword && newPassword === oldPassword) e.new = '新密码不能与当前密码相同';
        if (newPassword !== confirmPassword) e.confirm = '两次输入的密码不一致';
        setErrors(e);
        return Object.keys(e).length === 0;
    }

    async function handleSubmit(ev: React.FormEvent) {
        ev.preventDefault();
        if (!validate()) return;

        setLoading(true);
        try {
            const result = await apiPost<{ error?: string }>('/api/auth/change-password', { oldPassword, newPassword });

            if (!result.ok) {
                toast.error('修改失败', { description: result.error });
                return;
            }

            toast.success('密码修改成功', { description: '下次登录请使用新密码。' });
            setOldPassword('');
            setNewPassword('');
            setConfirmPassword('');
        } catch {
            toast.error('网络错误', { description: '请检查网络连接' });
        } finally {
            setLoading(false);
        }
    }

    return (
        <PageShell
            title="安全设置"
            subtitle="修改登录密码"
            icon={ShieldCheck}
            actions={
                <Link href="/settings">
                    <Button variant="ghost" size="sm">
                        <ArrowLeft className="h-4 w-4 mr-1.5" />
                        返回设置
                    </Button>
                </Link>
            }
        >
            <div className="max-w-lg">
                <Card>
                    <CardContent className="pt-6">
                        <div className="flex items-center gap-3 mb-6">
                            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-accent">
                                <ShieldCheck className="h-5 w-5 text-primary" />
                            </div>
                            <div>
                                <h2 className="text-base font-semibold">修改密码</h2>
                                <p className="text-xs text-muted-foreground">修改后需使用新密码登录</p>
                            </div>
                        </div>

                        <form onSubmit={handleSubmit} className="space-y-5">
                            {/* Current password */}
                            <div className="space-y-2">
                                <Label htmlFor="oldPassword">当前密码</Label>
                                <div className="relative">
                                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        id="oldPassword"
                                        type={showOld ? 'text' : 'password'}
                                        value={oldPassword}
                                        onChange={(e) => { setOldPassword(e.target.value); setErrors((p) => ({ ...p, old: undefined })); }}
                                        placeholder="输入当前密码"
                                        className="pl-10 pr-10"
                                        autoComplete="current-password"
                                    />
                                    <button type="button" onClick={() => setShowOld(!showOld)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                                        {showOld ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                                {errors.old && <p className="text-xs text-destructive">{errors.old}</p>}
                            </div>

                            <hr className="border-dashed border-border" />

                            {/* New password */}
                            <div className="space-y-2">
                                <Label htmlFor="newPassword">新密码</Label>
                                <div className="relative">
                                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        id="newPassword"
                                        type={showNew ? 'text' : 'password'}
                                        value={newPassword}
                                        onChange={(e) => { setNewPassword(e.target.value); setErrors((p) => ({ ...p, new: undefined })); }}
                                        placeholder="至少 6 个字符"
                                        className="pl-10 pr-10"
                                        autoComplete="new-password"
                                    />
                                    <button type="button" onClick={() => setShowNew(!showNew)} className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground">
                                        {showNew ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                                    </button>
                                </div>
                                {errors.new && <p className="text-xs text-destructive">{errors.new}</p>}
                                {newPassword && newPassword.length >= 6 && !errors.new && (
                                    <p className="text-xs text-success flex items-center gap-1">
                                        <Check className="h-3 w-3" /> 密码长度符合要求
                                    </p>
                                )}
                            </div>

                            {/* Confirm password */}
                            <div className="space-y-2">
                                <Label htmlFor="confirmPassword">确认新密码</Label>
                                <div className="relative">
                                    <Lock className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                                    <Input
                                        id="confirmPassword"
                                        type="password"
                                        value={confirmPassword}
                                        onChange={(e) => { setConfirmPassword(e.target.value); setErrors((p) => ({ ...p, confirm: undefined })); }}
                                        placeholder="再次输入新密码"
                                        className="pl-10"
                                        autoComplete="new-password"
                                    />
                                </div>
                                {errors.confirm && <p className="text-xs text-destructive">{errors.confirm}</p>}
                                {confirmPassword && confirmPassword === newPassword && newPassword.length >= 6 && (
                                    <p className="text-xs text-success flex items-center gap-1">
                                        <Check className="h-3 w-3" /> 两次密码一致
                                    </p>
                                )}
                            </div>

                            <Button type="submit" className="w-full h-10" disabled={loading}>
                                {loading ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <ShieldCheck className="h-4 w-4 mr-2" />}
                                确认修改
                            </Button>
                        </form>
                    </CardContent>
                </Card>
            </div>
        </PageShell>
    );
}
