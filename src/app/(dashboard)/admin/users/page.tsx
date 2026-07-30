'use client';

/**
 * /admin/users — 用户管理
 * admin 可修改角色，manager 只读
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from '@/components/ui/dialog';
import { toast } from 'sonner';
import { apiGet, apiPatch, apiPost } from '@/lib/api-client';
import { validateDisplayName } from '@/lib/auth/validators';
import {
    ArrowLeft,
    Users,
    Shield,
    Loader2,
    Crown,
    Briefcase,
    Search as SearchIcon,
    User as UserIcon,
    UserPlus,
    KeyRound,
    ArrowRightLeft,
} from 'lucide-react';
import { RequireRole, useCurrentUser, type UserRole } from '@/components/auth/require-role';

// 角色配置
const ROLE_CONFIG: Record<UserRole, { label: string; color: string; bgColor: string; icon: React.ComponentType<{ className?: string }> }> = {
    admin: { label: '系统管理员', color: 'text-red-700 dark:text-red-300', bgColor: 'bg-red-100 dark:bg-red-900/50', icon: Crown },
    manager: { label: '终审负责人', color: 'text-purple-700 dark:text-purple-300', bgColor: 'bg-purple-100 dark:bg-purple-900/50', icon: Briefcase },
    reviewer: { label: '审核人员', color: 'text-blue-700 dark:text-blue-300', bgColor: 'bg-blue-100 dark:bg-blue-900/50', icon: SearchIcon },
    valuer: { label: '估价师', color: 'text-slate-700 dark:text-slate-300', bgColor: 'bg-slate-100 dark:bg-slate-800', icon: UserIcon },
};

const ALL_ROLES: UserRole[] = ['admin', 'manager', 'reviewer', 'valuer'];
const ASSIGNABLE_ROLES: UserRole[] = ['manager', 'reviewer', 'valuer'];

interface UserItem {
    id: string;
    username: string;
    displayName: string;
    role: UserRole;
    createdAt: string;
}

function UserManagementContent() {
    const { user: currentUser } = useCurrentUser();
    const isAdmin = currentUser?.role === 'admin';

    const [users, setUsers] = useState<UserItem[]>([]);
    const [institutionName, setInstitutionName] = useState('');
    const [loading, setLoading] = useState(true);
    const [updatingId, setUpdatingId] = useState<string | null>(null);
    const [createOpen, setCreateOpen] = useState(false);
    const [newDisplayName, setNewDisplayName] = useState('');
    const [newDisplayNameError, setNewDisplayNameError] = useState('');
    const [newUsername, setNewUsername] = useState('');
    const [newPassword, setNewPassword] = useState('');
    const [newRole, setNewRole] = useState<UserRole>('valuer');
    const [creating, setCreating] = useState(false);
    const [resetTarget, setResetTarget] = useState<UserItem | null>(null);
    const [resetPassword, setResetPassword] = useState('');
    const [resetConfirm, setResetConfirm] = useState('');
    const [resetting, setResetting] = useState(false);

    // 加载用户列表
    const fetchUsers = useCallback(async () => {
        setLoading(true);
        try {
            const result = await apiGet<{
                users: UserItem[];
                institution: { id: string; name: string } | null;
            }>('/api/admin/users');
            if (!result.ok) throw new Error(result.error);
            setUsers(result.data.users || []);
            setInstitutionName(result.data.institution?.name || '');
        } catch {
            toast.error('获取用户列表失败');
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchUsers();
    }, [fetchUsers]);

    // 修改角色
    const handleChangeRole = async (userId: string, newRole: UserRole) => {
        if (!isAdmin) {
            toast.error('仅 admin 可修改用户角色');
            return;
        }
        if (userId === currentUser?.userId) {
            toast.error('不能修改自己的角色');
            return;
        }

        setUpdatingId(userId);
        try {
            const result = await apiPatch<{ message: string }>('/api/admin/users', { userId, role: newRole });
            if (!result.ok) {
                toast.error(result.error || '修改失败');
                return;
            }
            toast.success(result.data.message);
            // 更新本地状态
            setUsers(prev => prev.map(u => u.id === userId ? { ...u, role: newRole } : u));
        } catch {
            toast.error('网络错误');
        } finally {
            setUpdatingId(null);
        }
    };

    const handleCreateEmployee = async () => {
        const validation = validateDisplayName(newDisplayName);
        if (!validation.valid) {
            setNewDisplayNameError(validation.error || '姓名格式不正确');
            return;
        }

        setCreating(true);
        const result = await apiPost<{ message: string }>('/api/admin/users', {
            action: 'create_employee',
            displayName: newDisplayName.trim(),
            username: newUsername.trim(),
            password: newPassword,
            role: newRole,
        });
        setCreating(false);
        if (!result.ok) {
            toast.error('创建员工失败', { description: result.error });
            return;
        }
        toast.success(result.data.message);
        setCreateOpen(false);
        setNewDisplayName('');
        setNewDisplayNameError('');
        setNewUsername('');
        setNewPassword('');
        setNewRole('valuer');
        await fetchUsers();
    };

    const handleTransferAdmin = async (target: UserItem) => {
        if (!window.confirm(`确认将机构管理员转让给 ${target.username}？转让后你的角色将变为估价师。`)) return;
        setUpdatingId(target.id);
        const result = await apiPost<{ message: string }>('/api/admin/users', {
            action: 'transfer_admin',
            targetUserId: target.id,
        });
        setUpdatingId(null);
        if (!result.ok) {
            toast.error('转让管理员失败', { description: result.error });
            return;
        }
        toast.success(result.data.message);
        window.location.href = '/projects';
    };

    const closeResetDialog = () => {
        if (resetting) return;
        setResetTarget(null);
        setResetPassword('');
        setResetConfirm('');
    };

    const handleResetPassword = async () => {
        if (!resetTarget) return;
        setResetting(true);
        const result = await apiPost<{ message: string }>('/api/admin/users', {
            action: 'reset_password',
            targetUserId: resetTarget.id,
            newPassword: resetPassword,
        });
        setResetting(false);
        if (!result.ok) {
            toast.error('重置密码失败', { description: result.error });
            return;
        }
        toast.success(result.data.message, { description: '该员工需要使用新密码重新登录。' });
        closeResetDialog();
    };

    const formatDate = (iso: string) => {
        return new Date(iso).toLocaleDateString('zh-CN', {
            year: 'numeric', month: '2-digit', day: '2-digit',
        });
    };

    return (
        <div className="space-y-6">
            {/* 标题 */}
            <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <Link href="/admin">
                        <Button variant="ghost" size="icon" className="h-8 w-8">
                            <ArrowLeft className="h-4 w-4" />
                        </Button>
                    </Link>
                    <div>
                        <h1 className="text-xl font-bold tracking-tight flex items-center gap-2">
                            <Users className="h-5 w-5 text-blue-600" />
                            用户管理
                        </h1>
                        <p className="text-xs text-muted-foreground">
                            {institutionName ? `${institutionName} · ` : ''}共 {users.length} 个用户 · {isAdmin ? '可编辑角色' : '只读模式'}
                        </p>
                    </div>
                </div>
                {isAdmin && (
                    <Button onClick={() => setCreateOpen(true)}>
                        <UserPlus className="mr-2 h-4 w-4" />
                        新建员工
                    </Button>
                )}
            </div>

            <Dialog open={createOpen} onOpenChange={setCreateOpen}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>新建员工</DialogTitle>
                        <DialogDescription>新账号将直接加入当前机构。</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="employee-display-name">姓名</Label>
                            <Input
                                id="employee-display-name"
                                value={newDisplayName}
                                onChange={(event) => {
                                    setNewDisplayName(event.target.value);
                                    setNewDisplayNameError('');
                                }}
                                autoComplete="name"
                            />
                            {newDisplayNameError && <p className="text-xs text-destructive">{newDisplayNameError}</p>}
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="employee-username">用户名</Label>
                            <Input
                                id="employee-username"
                                value={newUsername}
                                onChange={(event) => setNewUsername(event.target.value)}
                                autoComplete="off"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="employee-password">初始密码</Label>
                            <Input
                                id="employee-password"
                                type="password"
                                value={newPassword}
                                onChange={(event) => setNewPassword(event.target.value)}
                                autoComplete="new-password"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="employee-role">角色</Label>
                            <select
                                id="employee-role"
                                value={newRole}
                                onChange={(event) => setNewRole(event.target.value as UserRole)}
                                className="h-10 w-full rounded-md border bg-background px-3 text-sm"
                            >
                                {ASSIGNABLE_ROLES.map((role) => (
                                    <option key={role} value={role}>{ROLE_CONFIG[role].label}</option>
                                ))}
                            </select>
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={() => setCreateOpen(false)} disabled={creating}>取消</Button>
                        <Button onClick={handleCreateEmployee} disabled={creating || !newDisplayName.trim() || !newUsername.trim() || !newPassword}>
                            {creating && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            创建
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            <Dialog open={resetTarget !== null} onOpenChange={(open) => { if (!open) closeResetDialog(); }}>
                <DialogContent>
                    <DialogHeader>
                        <DialogTitle>重置 {resetTarget?.username} 的密码</DialogTitle>
                        <DialogDescription>保存后，该员工当前已登录的设备会退出，需要使用新密码重新登录。</DialogDescription>
                    </DialogHeader>
                    <div className="space-y-4">
                        <div className="space-y-2">
                            <Label htmlFor="reset-password">新密码</Label>
                            <Input
                                id="reset-password"
                                type="password"
                                value={resetPassword}
                                onChange={(event) => setResetPassword(event.target.value)}
                                autoComplete="new-password"
                                placeholder="至少 6 个字符"
                            />
                        </div>
                        <div className="space-y-2">
                            <Label htmlFor="reset-password-confirm">确认新密码</Label>
                            <Input
                                id="reset-password-confirm"
                                type="password"
                                value={resetConfirm}
                                onChange={(event) => setResetConfirm(event.target.value)}
                                autoComplete="new-password"
                                placeholder="再次输入新密码"
                            />
                            {resetConfirm && resetPassword !== resetConfirm && (
                                <p className="text-xs text-destructive">两次输入的密码不一致</p>
                            )}
                        </div>
                    </div>
                    <DialogFooter>
                        <Button variant="outline" onClick={closeResetDialog} disabled={resetting}>取消</Button>
                        <Button
                            onClick={handleResetPassword}
                            disabled={resetting || resetPassword.length < 6 || resetPassword !== resetConfirm}
                        >
                            {resetting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                            确认重置
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>

            {/* 角色说明 */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                {ALL_ROLES.map((role) => {
                    const config = ROLE_CONFIG[role];
                    const count = users.filter(u => u.role === role).length;
                    return (
                        <div key={role} className={`flex items-center gap-2 px-3 py-2 rounded-lg ${config.bgColor}`}>
                            <config.icon className={`h-4 w-4 ${config.color}`} />
                            <div className="min-w-0">
                                <p className={`text-xs font-semibold ${config.color}`}>{config.label}</p>
                                <p className="text-[10px] text-muted-foreground">{count} 人</p>
                            </div>
                        </div>
                    );
                })}
            </div>

            {/* 用户列表 */}
            {loading ? (
                <div className="flex items-center justify-center py-16">
                    <Loader2 className="h-6 w-6 animate-spin text-blue-600" />
                    <span className="ml-2 text-sm text-muted-foreground">加载中...</span>
                </div>
            ) : (
                <div className="bg-white dark:bg-slate-900 rounded-2xl shadow-lg border border-slate-200 dark:border-slate-800 overflow-hidden">
                    <div className="h-1 bg-gradient-to-r from-blue-500 via-cyan-500 to-teal-500" />

                    {/* 表头 */}
                    <div className="grid grid-cols-[1fr_160px_100px_140px] gap-3 px-5 py-3 bg-slate-50 dark:bg-slate-800/50 border-b text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                        <span>姓名 / 账号</span>
                        <span>角色</span>
                        <span>注册时间</span>
                        <span className="text-center">操作</span>
                    </div>

                    {/* 用户行 */}
                    {users.map((u) => {
                        const config = ROLE_CONFIG[u.role] || ROLE_CONFIG.valuer;
                        const isSelf = u.id === currentUser?.userId;
                        const isUpdating = updatingId === u.id;

                        return (
                            <div key={u.id} className="grid grid-cols-[1fr_160px_100px_140px] gap-3 px-5 py-3 border-b last:border-b-0 items-center hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors">
                                {/* 姓名与账号 */}
                                <div className="flex items-center gap-2 min-w-0">
                                    <div className={`flex h-8 w-8 items-center justify-center rounded-full ${config.bgColor} shrink-0`}>
                                        <config.icon className={`h-4 w-4 ${config.color}`} />
                                    </div>
                                    <div className="min-w-0">
                                        <p className="text-sm font-semibold truncate">
                                            {u.displayName || u.username}
                                            {isSelf && <span className="text-[10px] ml-1 text-blue-500">(我)</span>}
                                        </p>
                                        <p className="truncate text-xs text-muted-foreground">账号: {u.username}</p>
                                    </div>
                                </div>

                                {/* 角色选择 */}
                                <div>
                                    {isAdmin && !isSelf ? (
                                        <select
                                            value={u.role}
                                            onChange={(e) => handleChangeRole(u.id, e.target.value as UserRole)}
                                            disabled={isUpdating}
                                            className={`w-full text-xs px-2 py-1.5 rounded-lg border ${config.bgColor} ${config.color} font-semibold cursor-pointer disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-blue-500`}
                                        >
                                            {ASSIGNABLE_ROLES.map((r) => (
                                                <option key={r} value={r}>{ROLE_CONFIG[r].label}</option>
                                            ))}
                                        </select>
                                    ) : (
                                        <span className={`inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg ${config.bgColor} ${config.color} font-semibold`}>
                                            {config.label}
                                        </span>
                                    )}
                                </div>

                                {/* 注册时间 */}
                                <span className="text-xs text-muted-foreground">{formatDate(u.createdAt)}</span>

                                {/* 状态 */}
                                <div className="text-center">
                                    {isUpdating ? (
                                        <Loader2 className="h-4 w-4 animate-spin text-blue-600 mx-auto" />
                                    ) : isSelf ? (
                                        <span className="text-[10px] text-muted-foreground">当前用户</span>
                                    ) : isAdmin ? (
                                        <div className="flex items-center justify-center gap-1">
                                            <Button
                                                size="icon"
                                                variant="ghost"
                                                title={`重置 ${u.username} 的密码`}
                                                onClick={() => setResetTarget(u)}
                                            >
                                                <KeyRound className="h-4 w-4" />
                                                <span className="sr-only">重置密码</span>
                                            </Button>
                                            <Button
                                                size="icon"
                                                variant="ghost"
                                                title={`将管理员转让给 ${u.username}`}
                                                onClick={() => handleTransferAdmin(u)}
                                            >
                                                <ArrowRightLeft className="h-4 w-4" />
                                                <span className="sr-only">转让管理员</span>
                                            </Button>
                                        </div>
                                    ) : (
                                        <span className="text-[10px] text-muted-foreground">只读</span>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
}

export default function AdminUsersPage() {
    return (
        <RequireRole allowedRoles={['admin', 'manager']}>
            <UserManagementContent />
        </RequireRole>
    );
}
