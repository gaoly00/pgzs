'use client';

/**
 * /admin — 系统管理主页
 * 仅 admin/manager/reviewer 可见
 *
 * 顶部：系统统计概览（项目分布、用户分布、近期活动）
 * 下方：功能入口卡片
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import {
    Shield,
    FileSpreadsheet,
    Users,
    ArrowRight,
    Database,
    FileText,
    Building2,
    Activity,
    BarChart3,
    Loader2,
    TrendingUp,
    Clock,
} from 'lucide-react';
import { RequireRole, useCurrentUser } from '@/components/auth/require-role';
import { apiGet } from '@/lib/api-client';
import { PROJECT_PHASES } from '@/types';

interface StatsData {
    projects: {
        total: number;
        byType: Record<string, number>;
        byPhase: Record<string, number>;
    };
    users: {
        total: number;
        byRole: Record<string, number>;
    };
    activity: {
        recentWeekCount: number;
        recent: { timestamp: string; action: string; username: string; detail?: string }[];
    };
}

// 审计操作的中文标签
const ACTION_LABELS: Record<string, string> = {
    'user.login': '登录',
    'user.logout': '登出',
    'user.register': '注册',
    'user.password_change': '修改密码',
    'user.password_reset': '重置密码',
    'user.role_change': '角色变更',
    'project.create': '创建项目',
    'project.update': '更新项目',
    'project.delete': '删除项目',
    'project.phase_change': '阶段变更',
    'template.upload': '上传模板',
    'template.delete': '删除模板',
    'report.export': '导出报告',
    'snapshot.create': '创建快照',
};

function AdminHubContent() {
    const { user } = useCurrentUser();
    const isAdminOrManager = user?.role === 'admin' || user?.role === 'manager';

    const [stats, setStats] = useState<StatsData | null>(null);
    const [statsLoading, setStatsLoading] = useState(true);

    // 加载统计数据
    const fetchStats = useCallback(async () => {
        if (!isAdminOrManager) {
            setStatsLoading(false);
            return;
        }
        try {
            const result = await apiGet<StatsData>('/api/admin/stats');
            if (result.ok) {
                setStats(result.data);
            }
        } catch {
            // 静默失败，不影响页面
        } finally {
            setStatsLoading(false);
        }
    }, [isAdminOrManager]);

    useEffect(() => {
        fetchStats();
    }, [fetchStats]);

    const adminCards = [
        {
            href: '/admin/templates',
            title: '模板管理',
            description: '管理 Excel 工作簿模板和 Word 报告模板',
            icon: FileSpreadsheet,
            gradient: 'from-purple-500 to-pink-500',
            hoverBorder: 'hover:border-purple-500',
            iconBg: 'bg-purple-50 dark:bg-purple-950',
            iconColor: 'text-purple-600',
            hoverText: 'group-hover:text-purple-600',
        },
        {
            href: '/admin/users',
            title: '用户管理',
            description: '查看所有用户、分配角色权限',
            icon: Users,
            gradient: 'from-blue-500 to-cyan-500',
            hoverBorder: 'hover:border-blue-500',
            iconBg: 'bg-blue-50 dark:bg-blue-950',
            iconColor: 'text-blue-600',
            hoverText: 'group-hover:text-blue-600',
        },
        {
            href: '/admin/audit-logs',
            title: '审计日志',
            description: '查看系统操作审计日志记录',
            icon: FileText,
            gradient: 'from-emerald-500 to-teal-500',
            hoverBorder: 'hover:border-emerald-500',
            iconBg: 'bg-emerald-50 dark:bg-emerald-950',
            iconColor: 'text-emerald-600',
            hoverText: 'group-hover:text-emerald-600',
        },
        {
            href: '/admin/migrate',
            title: '数据迁移',
            description: '一键将本地缓存项目迁移至服务端',
            icon: Database,
            gradient: 'from-orange-500 to-amber-500',
            hoverBorder: 'hover:border-orange-500',
            iconBg: 'bg-orange-50 dark:bg-orange-950',
            iconColor: 'text-orange-600',
            hoverText: 'group-hover:text-orange-600',
        },
    ];

    // 时间格式化
    const formatRelativeTime = (iso: string) => {
        const diff = Date.now() - new Date(iso).getTime();
        const minutes = Math.floor(diff / 60000);
        if (minutes < 1) return '刚刚';
        if (minutes < 60) return `${minutes} 分钟前`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours} 小时前`;
        const days = Math.floor(hours / 24);
        return `${days} 天前`;
    };

    return (
        <div className="space-y-6">
            {/* 标题 */}
            <div>
                <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
                    <Shield className="h-6 w-6 text-blue-600" />
                    系统管理
                </h1>
                <p className="text-muted-foreground text-sm mt-1">
                    管理系统模板、用户和权限 · 当前角色: <code className="px-1.5 py-0.5 bg-slate-100 dark:bg-slate-800 rounded text-[10px] font-mono">{user?.role || '...'}</code>
                </p>
            </div>

            {/* 统计概览 — 仅 admin/manager 可见 */}
            {isAdminOrManager && (
                <div className="space-y-4">
                    {statsLoading ? (
                        <div className="flex items-center justify-center py-8">
                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                            <span className="ml-2 text-sm text-muted-foreground">加载统计数据...</span>
                        </div>
                    ) : stats && (
                        <>
                            {/* 顶部统计卡片 */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <Card className="border-blue-100 dark:border-blue-900 bg-gradient-to-br from-blue-50/80 to-white dark:from-blue-950/20 dark:to-slate-900">
                                    <CardContent className="pt-4 pb-3 px-4">
                                        <div className="flex items-center gap-2 mb-1">
                                            <Building2 className="h-4 w-4 text-blue-600" />
                                            <span className="text-xs text-muted-foreground">项目总数</span>
                                        </div>
                                        <p className="text-2xl font-bold text-blue-700 dark:text-blue-400">{stats.projects.total}</p>
                                        <div className="flex gap-2 mt-1">
                                            {stats.projects.byType['real-estate'] != null && (
                                                <span className="text-[10px] text-muted-foreground">
                                                    房产 {stats.projects.byType['real-estate'] || 0}
                                                </span>
                                            )}
                                            {stats.projects.byType['land'] != null && (
                                                <span className="text-[10px] text-muted-foreground">
                                                    土地 {stats.projects.byType['land'] || 0}
                                                </span>
                                            )}
                                        </div>
                                    </CardContent>
                                </Card>

                                <Card className="border-emerald-100 dark:border-emerald-900 bg-gradient-to-br from-emerald-50/80 to-white dark:from-emerald-950/20 dark:to-slate-900">
                                    <CardContent className="pt-4 pb-3 px-4">
                                        <div className="flex items-center gap-2 mb-1">
                                            <Users className="h-4 w-4 text-emerald-600" />
                                            <span className="text-xs text-muted-foreground">用户总数</span>
                                        </div>
                                        <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-400">{stats.users.total}</p>
                                        <div className="flex gap-2 mt-1 flex-wrap">
                                            {Object.entries(stats.users.byRole).map(([role, count]) => (
                                                <span key={role} className="text-[10px] text-muted-foreground">
                                                    {role} {count}
                                                </span>
                                            ))}
                                        </div>
                                    </CardContent>
                                </Card>

                                <Card className="border-amber-100 dark:border-amber-900 bg-gradient-to-br from-amber-50/80 to-white dark:from-amber-950/20 dark:to-slate-900">
                                    <CardContent className="pt-4 pb-3 px-4">
                                        <div className="flex items-center gap-2 mb-1">
                                            <Activity className="h-4 w-4 text-amber-600" />
                                            <span className="text-xs text-muted-foreground">近 7 天操作</span>
                                        </div>
                                        <p className="text-2xl font-bold text-amber-700 dark:text-amber-400">{stats.activity.recentWeekCount}</p>
                                        <span className="text-[10px] text-muted-foreground">条审计记录</span>
                                    </CardContent>
                                </Card>

                                <Card className="border-violet-100 dark:border-violet-900 bg-gradient-to-br from-violet-50/80 to-white dark:from-violet-950/20 dark:to-slate-900">
                                    <CardContent className="pt-4 pb-3 px-4">
                                        <div className="flex items-center gap-2 mb-1">
                                            <TrendingUp className="h-4 w-4 text-violet-600" />
                                            <span className="text-xs text-muted-foreground">已完成项目</span>
                                        </div>
                                        <p className="text-2xl font-bold text-violet-700 dark:text-violet-400">
                                            {(stats.projects.byPhase['completed'] || 0) + (stats.projects.byPhase['archived'] || 0)}
                                        </p>
                                        <span className="text-[10px] text-muted-foreground">
                                            {stats.projects.total > 0 ?
                                                `${Math.round(((stats.projects.byPhase['completed'] || 0) + (stats.projects.byPhase['archived'] || 0)) / stats.projects.total * 100)}% 完成率`
                                                : '暂无数据'}
                                        </span>
                                    </CardContent>
                                </Card>
                            </div>

                            {/* 项目阶段分布 + 近期活动 */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                {/* 项目阶段分布 */}
                                <Card>
                                    <CardHeader className="pb-3">
                                        <CardTitle className="text-sm flex items-center gap-2">
                                            <BarChart3 className="h-4 w-4 text-blue-600" />
                                            项目阶段分布
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent className="space-y-2">
                                        {PROJECT_PHASES.map((phase) => {
                                            const count = stats.projects.byPhase[phase.key] || 0;
                                            const percent = stats.projects.total > 0 ? (count / stats.projects.total * 100) : 0;
                                            const colorMap: Record<string, string> = {
                                                slate: 'bg-slate-500',
                                                blue: 'bg-blue-500',
                                                amber: 'bg-amber-500',
                                                emerald: 'bg-emerald-500',
                                                gray: 'bg-gray-400',
                                            };
                                            const barColor = colorMap[phase.color] || 'bg-slate-500';
                                            return (
                                                <div key={phase.key} className="flex items-center gap-3">
                                                    <span className="text-xs text-muted-foreground w-16 shrink-0">{phase.label}</span>
                                                    <div className="flex-1 h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                                                        <div
                                                            className={`h-full ${barColor} rounded-full transition-all duration-500`}
                                                            style={{ width: `${Math.max(percent, count > 0 ? 4 : 0)}%` }}
                                                        />
                                                    </div>
                                                    <span className="text-xs font-medium w-8 text-right">{count}</span>
                                                </div>
                                            );
                                        })}
                                    </CardContent>
                                </Card>

                                {/* 近期活动 */}
                                <Card>
                                    <CardHeader className="pb-3">
                                        <CardTitle className="text-sm flex items-center gap-2">
                                            <Clock className="h-4 w-4 text-emerald-600" />
                                            近期活动
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent>
                                        {stats.activity.recent.length === 0 ? (
                                            <p className="text-sm text-muted-foreground text-center py-4">暂无近期活动</p>
                                        ) : (
                                            <div className="space-y-3">
                                                {stats.activity.recent.map((act, i) => (
                                                    <div key={i} className="flex items-start gap-3">
                                                        <div className="w-1.5 h-1.5 rounded-full bg-blue-500 mt-1.5 shrink-0" />
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-xs font-medium">{act.username}</span>
                                                                <Badge variant="outline" className="text-[10px] px-1.5 py-0">
                                                                    {ACTION_LABELS[act.action] || act.action}
                                                                </Badge>
                                                            </div>
                                                            {act.detail && (
                                                                <p className="text-[11px] text-muted-foreground mt-0.5 truncate">{act.detail}</p>
                                                            )}
                                                            <p className="text-[10px] text-muted-foreground/60 mt-0.5">{formatRelativeTime(act.timestamp)}</p>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </CardContent>
                                </Card>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* 功能卡片 */}
            <div className="grid gap-6 md:grid-cols-2">
                {adminCards.map((card) => (
                    <Link key={card.href} href={card.href}>
                        <Card className={`${card.hoverBorder} hover:shadow-lg transition-all cursor-pointer h-full group border-slate-200 dark:border-slate-800`}>
                            <CardHeader>
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-3">
                                        <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${card.iconBg}`}>
                                            <card.icon className={`h-6 w-6 ${card.iconColor}`} />
                                        </div>
                                        <div>
                                            <CardTitle className={`text-lg ${card.hoverText} transition-colors`}>{card.title}</CardTitle>
                                            <CardDescription>{card.description}</CardDescription>
                                        </div>
                                    </div>
                                    <ArrowRight className={`h-5 w-5 text-muted-foreground ${card.hoverText} group-hover:translate-x-1 transition-all`} />
                                </div>
                            </CardHeader>
                        </Card>
                    </Link>
                ))}
            </div>
        </div>
    );
}

export default function AdminPage() {
    return (
        <RequireRole allowedRoles={['admin', 'manager', 'reviewer']}>
            <AdminHubContent />
        </RequireRole>
    );
}
