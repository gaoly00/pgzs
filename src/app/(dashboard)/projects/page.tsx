'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSmartValStore } from '@/store';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import {
    Plus,
    Building2,
    Search,
    ChevronDown,
    ChevronUp,
    ChevronRight,
    FileText,
    Trash2,
} from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { apiGet } from '@/lib/api-client';
import { type ProjectValuationType, PROJECT_PHASES, type Project } from '@/types';
import {
    Dialog,
    DialogContent,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from '@/components/ui/dialog';

/* ── Phase badge 颜色映射 ── */
const PHASE_BADGE_STYLES: Record<string, string> = {
    slate: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
    blue: 'bg-blue-100 text-blue-600 dark:bg-blue-900 dark:text-blue-300',
    amber: 'bg-amber-100 text-amber-600 dark:bg-amber-900 dark:text-amber-300',
    emerald: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900 dark:text-emerald-300',
    gray: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
};

function PhaseBadge({ phase }: { phase: string }) {
    const p = PROJECT_PHASES.find((x) => x.key === phase) ?? PROJECT_PHASES[0];
    return (
        <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${PHASE_BADGE_STYLES[p.color] ?? PHASE_BADGE_STYLES.slate}`}
        >
            {p.label}
        </span>
    );
}

/* ── 格式化日期 ── */
function fmtDate(iso: string) {
    if (!iso) return '—';
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/* ── 审计动作中文映射 ── */
const ACTION_LABELS: Record<string, string> = {
    'project.create': '创建项目',
    'project.update': '更新项目',
    'project.delete': '删除项目',
    'report.export': '导出报告',
    'report.generate': '生成报告',
    'report.save': '保存报告',
    'snapshot.create': '创建快照',
    'template.upload': '上传模板',
    'template.delete': '删除模板',
    'cost.calculate': '成本法测算',
    'income.calculate': '收益法测算',
    'sales-comp.calculate': '比较法测算',
    'conclusion.save': '估价结论',
    'user.login': '用户登录',
    'user.logout': '用户退出',
};

interface AuditLog {
    timestamp: string;
    action: string;
    username: string;
    details?: string;
}

/* ── 展开面板 ── */
function ExpandedPanel({ project }: { project: Project }) {
    const deleteProject = useSmartValStore((s) => s.deleteProjectViaAPI);
    const basicInfo = project.basicInfo;
    const salesResult = project.salesResult;
    const gfa = basicInfo?.certificate?.buildingArea ?? project.gfa ?? null;
    const unitPrice = salesResult?.unitPrice ?? null;
    const totalValue = salesResult?.totalValue ?? null;

    const [logs, setLogs] = useState<AuditLog[]>([]);
    const [logLoading, setLogLoading] = useState(false);
    const [dialogOpen, setDialogOpen] = useState(false);
    const [deleting, setDeleting] = useState(false);

    const handleDelete = async () => {
        if (!confirm(`确定要删除项目「${project.name}」吗？\n\n此操作无法撤销，删除后项目及所有关联数据将永久丢失。`)) return;
        setDeleting(true);
        try { await deleteProject(project.id); } catch { alert('删除失败，请重试'); }
        setDeleting(false);
    };

    const fmtVal = (v: number | null) => v != null ? v.toLocaleString('zh-CN') : '暂无';
    const fmtPrice = (v: number | null) => v != null ? `¥ ${v.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}` : '暂无';

    const loadLogs = useCallback(async () => {
        setLogLoading(true);
        const res = await apiGet<{ logs: AuditLog[] }>(`/api/projects/${project.id}/audit-logs`);
        if (res.ok) setLogs(res.data.logs);
        setLogLoading(false);
    }, [project.id]);

    useEffect(() => {
        if (dialogOpen) loadLogs();
    }, [dialogOpen, loadLogs]);

    return (
        <div className="grid grid-cols-12 border-b border-gray-100 dark:border-gray-800">
            <div className="col-span-12 bg-blue-50/30 dark:bg-blue-950/10 px-6 py-5">
                <div className="flex items-start justify-between gap-8">
                    {/* 左侧数据区 */}
                    <div className="flex-1 grid grid-cols-2 gap-x-12 gap-y-3">
                        <div className="space-y-2.5">
                            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">基础信息</h4>
                            <div className="flex items-baseline gap-3">
                                <span className="text-muted-foreground text-sm w-20 shrink-0">项目编号</span>
                                <span className="text-foreground text-sm font-mono">{project.projectNumber || '—'}</span>
                            </div>
                            <div className="flex items-baseline gap-3">
                                <span className="text-muted-foreground text-sm w-20 shrink-0">估价时点</span>
                                <span className="text-foreground text-sm">{project.valuationDate || '—'}</span>
                            </div>
                            <div className="flex items-baseline gap-3">
                                <span className="text-muted-foreground text-sm w-20 shrink-0">坐落</span>
                                <span className="text-foreground text-sm truncate">{project.address || '—'}</span>
                            </div>
                            <div className="flex items-baseline gap-3">
                                <span className="text-muted-foreground text-sm w-20 shrink-0">建筑面积</span>
                                <span className="text-foreground text-sm">{gfa != null ? `${gfa.toLocaleString('zh-CN')} ㎡` : '—'}</span>
                            </div>
                        </div>
                        <div className="space-y-2.5">
                            <h4 className="text-xs font-semibold text-muted-foreground uppercase tracking-wider mb-2">估价结果</h4>
                            <div className="flex items-baseline gap-3">
                                <span className="text-muted-foreground text-sm w-20 shrink-0">评估单价</span>
                                <span className="text-foreground text-sm font-mono font-semibold">
                                    {unitPrice != null ? `¥ ${unitPrice.toLocaleString('zh-CN', { minimumFractionDigits: 2 })} /㎡` : '—'}
                                </span>
                            </div>
                            <div className="flex items-baseline gap-3">
                                <span className="text-muted-foreground text-sm w-20 shrink-0">评估总价</span>
                                <span className="font-bold text-primary text-lg">
                                    {totalValue != null ? `¥ ${totalValue.toLocaleString('zh-CN', { minimumFractionDigits: 2 })}` : '—'}
                                </span>
                            </div>
                        </div>
                    </div>
                    {/* 右侧操作区 */}
                    <div className="flex flex-col gap-3 shrink-0 pt-6">
                        <Link href={`/projects/${project.id}`}>
                            <Button className="w-full arco-btn-primary">
                                进入工作台
                                <ChevronRight className="ml-1.5 h-4 w-4" />
                            </Button>
                        </Link>
                        <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
                            <DialogTrigger asChild>
                                <Button variant="outline" className="arco-btn-outline">
                                    <FileText className="mr-1.5 h-4 w-4" />
                                    项目日志
                                </Button>
                            </DialogTrigger>
                            <DialogContent className="max-w-lg max-h-[70vh] overflow-hidden flex flex-col">
                                <DialogHeader>
                                    <DialogTitle>项目日志 — {project.name}</DialogTitle>
                                </DialogHeader>
                                <div className="flex-1 overflow-y-auto -mx-6 px-6">
                                    {logLoading ? (
                                        <p className="text-sm text-gray-400 py-8 text-center">加载中...</p>
                                    ) : logs.length === 0 ? (
                                        <p className="text-sm text-gray-400 py-8 text-center">暂无日志记录</p>
                                    ) : (
                                        <div className="space-y-0">
                                            {logs.map((log, i) => (
                                                <div key={i} className="flex items-start gap-3 py-3 border-b border-gray-100 dark:border-gray-800 last:border-0">
                                                    <div className="mt-1.5 h-2 w-2 rounded-full bg-blue-400 shrink-0" />
                                                    <div className="flex-1 min-w-0">
                                                        <div className="flex items-center justify-between gap-2">
                                                            <span className="text-sm font-medium text-gray-800 dark:text-gray-200">
                                                                {ACTION_LABELS[log.action] ?? log.action}
                                                            </span>
                                                            <span className="text-xs text-gray-400 shrink-0">
                                                                {fmtDate(log.timestamp)}
                                                            </span>
                                                        </div>
                                                        <p className="text-xs text-gray-400 mt-0.5">
                                                            操作人: {log.username}
                                                            {log.details && ` · ${log.details}`}
                                                        </p>
                                                    </div>
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </DialogContent>
                        </Dialog>
                        <Button
                            variant="outline"
                            disabled={deleting}
                            onClick={handleDelete}
                            className="border-destructive/30 text-destructive hover:bg-destructive/5"
                        >
                            <Trash2 className="mr-2 h-4 w-4" />
                            {deleting ? '删除中...' : '删除项目'}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
}

/* ── 主页面 ── */
export default function ProjectsPage() {
    const projects = useSmartValStore((s) => s.projects);

    const [search, setSearch] = useState('');
    const [typeFilter, setTypeFilter] = useState<'all' | ProjectValuationType>('all');
    const [phaseFilter, setPhaseFilter] = useState<string>('all');
    const [expandedId, setExpandedId] = useState<string | null>(null);

    const filteredProjects = useMemo(() => {
        let result = [...projects];
        if (search.trim()) {
            const q = search.trim().toLowerCase();
            result = result.filter(
                (p) =>
                    p.name.toLowerCase().includes(q) ||
                    (p.projectNumber ?? '').toLowerCase().includes(q) ||
                    p.address.toLowerCase().includes(q),
            );
        }
        if (typeFilter !== 'all') {
            result = result.filter((p) => p.projectType === typeFilter);
        }
        if (phaseFilter !== 'all') {
            result = result.filter((p) => (p.status?.phase || 'draft') === phaseFilter);
        }
        result.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
        return result;
    }, [projects, search, typeFilter, phaseFilter]);

    const toggle = (id: string) => setExpandedId((prev) => (prev === id ? null : id));

    return (
        <div className="h-full overflow-auto bg-background">
            <div className="px-8 py-5 space-y-4">
            <div className="arco-page-header">
                <div>
                    <h1 className="arco-page-title">项目管理</h1>
                    <p className="arco-page-desc">共 {projects.length} 个项目</p>
                </div>
                <Link href="/projects/new">
                    <Button className="arco-btn-primary">
                        <Plus className="mr-1.5 h-4 w-4" />
                        新建项目
                    </Button>
                </Link>
            </div>

            {/* 工具栏 */}
            {projects.length > 0 && (
                <div className="flex items-center gap-3">
                    <div className="relative flex-1 max-w-sm">
                        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                        <Input placeholder="搜索项目名称、编号..." value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            className="pl-9 arco-input bg-muted" />
                    </div>
                    <Select value={typeFilter} onValueChange={(v) => setTypeFilter(v as 'all' | ProjectValuationType)}>
                        <SelectTrigger className="w-[130px] arco-input bg-muted">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">全部类型</SelectItem>
                            <SelectItem value="real-estate">房地产</SelectItem>
                            <SelectItem value="land">土地</SelectItem>
                        </SelectContent>
                    </Select>
                    <Select value={phaseFilter} onValueChange={setPhaseFilter}>
                        <SelectTrigger className="w-[130px] arco-input bg-muted">
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="all">全部阶段</SelectItem>
                            {PROJECT_PHASES.map((p) => (
                                <SelectItem key={p.key} value={p.key}>{p.label}</SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </div>
            )}

            {/* 空状态 */}
            {projects.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-24">
                    <div className="flex h-16 w-16 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-950 mb-4">
                        <Building2 className="h-8 w-8 text-blue-600" />
                    </div>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100 mb-1">暂无项目</h3>
                    <p className="text-gray-400 text-sm mb-4">创建你的第一个估价项目</p>
                    <Link href="/projects/new">
                        <Button variant="outline"><Plus className="mr-2 h-4 w-4" />新建项目</Button>
                    </Link>
                </div>
            ) : filteredProjects.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-16">
                    <Search className="h-8 w-8 text-gray-300 mb-3" />
                    <p className="text-gray-400 text-sm">没有找到匹配的项目</p>
                    <Button variant="ghost" size="sm" className="mt-2" onClick={() => { setSearch(''); setTypeFilter('all'); setPhaseFilter('all'); }}>
                        清除筛选
                    </Button>
                </div>
            ) : (
                <div className="arco-card">
                    <div className="grid grid-cols-12 items-center bg-muted rounded-t-md px-4 py-2.5">
                        <div className="col-span-2 text-muted-foreground font-bold uppercase tracking-wider text-xs">项目编号</div>
                        <div className="col-span-4 text-muted-foreground font-bold uppercase tracking-wider text-xs">项目名称</div>
                        <div className="col-span-2 text-muted-foreground font-bold uppercase tracking-wider text-xs">当前状态</div>
                        <div className="col-span-2 text-muted-foreground font-bold uppercase tracking-wider text-xs text-center">更新时间</div>
                        <div className="col-span-2 text-muted-foreground font-bold uppercase tracking-wider text-xs text-center">操作</div>
                    </div>
                    <div className="border-x border-b border-border rounded-b-md overflow-hidden">
                        {filteredProjects.map((project) => {
                            const isExpanded = expandedId === project.id;
                            return (
                                <div key={project.id}>
                                    <div
                                        className={`grid grid-cols-12 items-center px-4 py-3 cursor-pointer transition-colors border-b border-border ${isExpanded ? 'bg-accent/30' : 'hover:bg-muted'}`}
                                        onClick={() => toggle(project.id)}
                                    >
                                        <div className="col-span-2 text-sm text-gray-500 dark:text-gray-400 font-mono">
                                            {project.projectNumber || '—'}
                                        </div>
                                        <div className="col-span-4 font-bold text-gray-800 dark:text-gray-100 text-sm truncate pr-4">
                                            {project.name}
                                        </div>
                                        <div className="col-span-2">
                                            <PhaseBadge phase={project.status?.phase || 'draft'} />
                                        </div>
                                        <div className="col-span-2 text-sm text-gray-500 dark:text-gray-400 text-center">
                                            {fmtDate(project.updatedAt)}
                                        </div>
                                        <div className="col-span-2 flex justify-center">
                                            <button className="p-1 rounded hover:bg-gray-200 dark:hover:bg-gray-700 transition-colors">
                                                {isExpanded
                                                    ? <ChevronUp className="h-4 w-4 text-gray-400" />
                                                    : <ChevronDown className="h-4 w-4 text-gray-400" />
                                                }
                                            </button>
                                        </div>
                                    </div>
                                    {isExpanded && <ExpandedPanel project={project} />}
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            {/* 底部统计 */}
            {filteredProjects.length > 0 && filteredProjects.length !== projects.length && (
                <p className="text-sm text-gray-400 text-center py-4">
                    显示 {filteredProjects.length} / {projects.length} 个项目
                </p>
            )}
            </div>
        </div>
    );
}
