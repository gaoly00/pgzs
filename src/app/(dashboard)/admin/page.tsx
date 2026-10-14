'use client';

/**
 * /admin — 系统管理主页
 * 仅 admin/manager/reviewer 可见
 */

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { Card, CardHeader, CardTitle, CardDescription, CardContent } from '@/components/ui/card';
import {
    Shield,
    FileSpreadsheet,
    Users,
    ArrowRight,
    FileText,
    Building2,
    FileCheck2,
    Activity,
    BarChart3,
    Loader2,
    TrendingUp,
    Clock,
    Library,
} from 'lucide-react';
import { RequireRole, useCurrentUser } from '@/components/auth/require-role';
import { apiGet } from '@/lib/api-client';
import { PageShell, StatCard, StatusBadge } from '@/components/layout/page-shell';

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

/* ── Phase bar color (semantic) ── */
const PHASE_BAR: Record<string, string> = {
    slate: 'bg-muted-foreground',
    blue: 'bg-info',
    amber: 'bg-warning',
    emerald: 'bg-success',
    gray: 'bg-muted-foreground',
};

const WORKFLOW_PHASES = [
    { key: 'unbound', label: '未绑定', color: 'gray' },
    { key: 'working', label: '作业中', color: 'blue' },
    { key: 'review_pending', label: '待复审', color: 'amber' },
    { key: 'review_returned', label: '复审退回', color: 'slate' },
    { key: 'final_pending', label: '待终审', color: 'amber' },
    { key: 'final_returned', label: '终审退回', color: 'slate' },
    { key: 'approved', label: '已批准', color: 'emerald' },
    { key: 'issued', label: '已出具', color: 'emerald' },
    { key: 'invalidated', label: '审批失效', color: 'gray' },
];

/* ── Admin entry cards — all use semantic tokens ── */
const ADMIN_CARDS = [
    {
        href: '/admin/templates',
        title: '机构方案',
        description: '管理 Excel、Word、_SmartVal 契约与方案发布版本',
        icon: FileSpreadsheet,
        tone: 'info' as const,
    },
    {
        href: '/admin/content',
        title: '报告内容库',
        description: '维护区位、市场时段、方法说明和法规政策版本',
        icon: Library,
        tone: 'success' as const,
    },
    {
        href: '/admin/organization',
        title: '组织与人员',
        description: '维护部门架构、员工账号、岗位角色与安全管理',
        icon: Building2,
        tone: 'primary' as const,
    },
    {
        href: '/admin/contracts',
        title: '合同模板与规则',
        description: '维护业务委托合同模板与合同编号自动生成规则',
        icon: FileCheck2,
        tone: 'warning' as const,
    },
    {
        href: '/admin/audit-logs',
        title: '审计日志',
        description: '查看系统操作审计日志记录',
        icon: FileText,
        tone: 'success' as const,
    },
];

function AdminHubContent() {
    const { user } = useCurrentUser();
    const isAdminOrManager = user?.role === 'admin' || user?.role === 'manager';

    const [stats, setStats] = useState<StatsData | null>(null);
    const [statsLoading, setStatsLoading] = useState(true);
    const [renderedAt] = useState(() => Date.now());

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
            // silent
        } finally {
            setStatsLoading(false);
        }
    }, [isAdminOrManager]);

    useEffect(() => {
        fetchStats();
    }, [fetchStats]);

    const formatRelativeTime = (iso: string) => {
        const diff = renderedAt - new Date(iso).getTime();
        const minutes = Math.floor(diff / 60000);
        if (minutes < 1) return '刚刚';
        if (minutes < 60) return `${minutes} 分钟前`;
        const hours = Math.floor(minutes / 60);
        if (hours < 24) return `${hours} 小时前`;
        const days = Math.floor(hours / 24);
        return `${days} 天前`;
    };

    const completedCount = stats ? (stats.projects.byPhase['approved'] || 0) + (stats.projects.byPhase['issued'] || 0) : 0;
    const completionRate = stats && stats.projects.total > 0 ? Math.round((completedCount / stats.projects.total) * 100) : 0;

    return (
        <PageShell
            title="系统管理"
            subtitle={
                <>
                    管理系统模板、用户和权限 · 当前角色: <StatusBadge tone="info" className="ml-1">{user?.role || '...'}</StatusBadge>
                </>
            }
            icon={Shield}
        >
            {/* Stats overview — admin/manager only */}
            {isAdminOrManager && (
                <>
                    {statsLoading ? (
                        <div className="flex items-center justify-center py-8">
                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                            <span className="ml-2 text-sm text-muted-foreground">加载统计数据...</span>
                        </div>
                    ) : stats && (
                        <>
                            {/* Stat cards — white card + left semantic bar */}
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                                <StatCard
                                    label="项目总数"
                                    value={stats.projects.total}
                                    tone="info"
                                    icon={Building2}
                                    trend={
                                        <span className="text-muted-foreground">
                                            {stats.projects.byType['real-estate'] != null && `房产 ${stats.projects.byType['real-estate'] || 0} · `}
                                            {stats.projects.byType['land'] != null && `土地 ${stats.projects.byType['land'] || 0}`}
                                        </span>
                                    }
                                />
                                <StatCard
                                    label="用户总数"
                                    value={stats.users.total}
                                    tone="success"
                                    icon={Users}
                                    trend={
                                        <span className="text-muted-foreground">
                                            {Object.entries(stats.users.byRole).map(([role, count]) => `${role} ${count}`).join(' · ')}
                                        </span>
                                    }
                                />
                                <StatCard
                                    label="近 7 天操作"
                                    value={stats.activity.recentWeekCount}
                                    unit="条"
                                    tone="warning"
                                    icon={Activity}
                                />
                                <StatCard
                                    label="已完成项目"
                                    value={completedCount}
                                    tone="primary"
                                    icon={TrendingUp}
                                    trend={<span className="text-muted-foreground">{completionRate}% 完成率</span>}
                                />
                            </div>

                            {/* Phase distribution + recent activity */}
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                <Card>
                                    <CardHeader className="pb-3">
                                        <CardTitle className="text-sm flex items-center gap-2">
                                            <BarChart3 className="h-4 w-4 text-primary" />
                                            项目阶段分布
                                        </CardTitle>
                                    </CardHeader>
                                    <CardContent className="space-y-2">
                                        {WORKFLOW_PHASES.map((phase) => {
                                            const count = stats.projects.byPhase[phase.key] || 0;
                                            const percent = stats.projects.total > 0 ? (count / stats.projects.total * 100) : 0;
                                            const barColor = PHASE_BAR[phase.color] || 'bg-muted-foreground';
                                            return (
                                                <div key={phase.key} className="flex items-center gap-3">
                                                    <span className="text-xs text-muted-foreground w-16 shrink-0">{phase.label}</span>
                                                    <div className="flex-1 h-2 bg-muted rounded-full overflow-hidden">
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

                                <Card>
                                    <CardHeader className="pb-3">
                                        <CardTitle className="text-sm flex items-center gap-2">
                                            <Clock className="h-4 w-4 text-success" />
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
                                                        <div className="w-1.5 h-1.5 rounded-full bg-primary mt-1.5 shrink-0" />
                                                        <div className="flex-1 min-w-0">
                                                            <div className="flex items-center gap-2">
                                                                <span className="text-xs font-medium">{act.username}</span>
                                                                <StatusBadge tone="neutral" className="text-[10px] px-1.5 py-0">
                                                                    {ACTION_LABELS[act.action] || act.action}
                                                                </StatusBadge>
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
                </>
            )}

            {/* Admin entry cards */}
            <div className="grid gap-4 md:grid-cols-2">
                {ADMIN_CARDS.map((card) => {
                    const toneColor = {
                        info: 'text-info',
                        primary: 'text-primary',
                        success: 'text-success',
                        warning: 'text-warning',
                    }[card.tone];
                    const toneBg = {
                        info: 'bg-info-soft',
                        primary: 'bg-accent',
                        success: 'bg-success-soft',
                        warning: 'bg-warning-soft',
                    }[card.tone];
                    const toneHover = {
                        info: 'group-hover:text-info',
                        primary: 'group-hover:text-primary',
                        success: 'group-hover:text-success',
                        warning: 'group-hover:text-warning',
                    }[card.tone];
                    return (
                        <Link key={card.href} href={card.href}>
                            <Card className="hover:shadow-md hover:border-primary/40 transition-all cursor-pointer h-full group">
                                <CardHeader>
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-3">
                                            <div className={`flex h-12 w-12 items-center justify-center rounded-xl ${toneBg}`}>
                                                <card.icon className={`h-6 w-6 ${toneColor}`} />
                                            </div>
                                            <div>
                                                <CardTitle className={`text-base ${toneHover} transition-colors`}>{card.title}</CardTitle>
                                                <CardDescription>{card.description}</CardDescription>
                                            </div>
                                        </div>
                                        <ArrowRight className={`h-5 w-5 text-muted-foreground ${toneHover} group-hover:translate-x-1 transition-all`} />
                                    </div>
                                </CardHeader>
                            </Card>
                        </Link>
                    );
                })}
            </div>
        </PageShell>
    );
}

export default function AdminPage() {
    return (
        <RequireRole allowedRoles={['admin', 'manager', 'reviewer']}>
            <AdminHubContent />
        </RequireRole>
    );
}
