'use client';

import { useState, useMemo, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSmartValStore } from '@/store';
import { Button } from '@/components/ui/button';
import { Input as ArcoInput } from '@arco-design/web-react';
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
    slate: 'bg-muted text-muted-foreground',
    blue: 'bg-accent text-accent-foreground',
    amber: 'bg-amber-50 text-amber-600 dark:bg-amber-950 dark:text-amber-400',
    emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950 dark:text-emerald-400',
    gray: 'bg-muted text-muted-foreground',
};

function PhaseBadge({ phase }: { phase: string }) {
    const p = PROJECT_PHASES.find((x) => x.key === phase) ?? PROJECT_PHASES[0];
    return (
        <span
            className={`inline-flex items-center rounded-md px-2.5 py-0.5 text-[11px] font-semibold ${PHASE_BADGE_STYLES[p.color] ?? PHASE_BADGE_STYLES.slate}`}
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
        <div className="grid grid-cols-12">
            <div className="col-span-12 bg-accent/30 dark:bg-accent/10 px-6 py-5">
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
                            className="border-destructive/20 text-destructive hover:bg-destructive/5 hover:border-destructive/40 transition-all duration-150"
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
                    <h1 className="arco-page-title" style={{ fontSize: 14 }}>项目管理</h1>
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
                    <div className="flex-1 max-w-sm">
                        <ArcoInput.Search
                            placeholder="搜索项目名称、编号..."
                            value={search}
                            onChange={(v) => setSearch(v)}
                            style={{ width: '100%' }}
                            allowClear
                        />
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
                <div className="flex flex-col items-center justify-center py-32">
                    <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-accent mb-5">
                        <Building2 className="h-8 w-8 text-primary" />
                    </div>
                    <h3 className="text-[17px] font-semibold text-foreground mb-1.5">暂无项目</h3>
                    <p className="text-muted-foreground text-[13px] mb-5">创建你的第一个估价项目，开始评估之旅</p>
                    <Link href="/projects/new">
                        <Button><Plus className="mr-2 h-4 w-4" />新建项目</Button>
                    </Link>
                </div>
            ) : filteredProjects.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-20">
                    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-muted mb-4">
                        <Search className="h-5 w-5 text-muted-foreground" />
                    </div>
                    <p className="text-muted-foreground text-[13px] mb-4">没有找到匹配的项目</p>
                    <Button variant="ghost" size="sm" onClick={() => { setSearch(''); setTypeFilter('all'); setPhaseFilter('all'); }}>
                        清除筛选
                    </Button>
                </div>
            ) : (
                <div className="arco-card">
                    <div className="grid grid-cols-12 items-center bg-muted/60 rounded-t-xl px-5 py-3">
                        <div className="col-span-2 text-muted-foreground font-semibold text-[11px] uppercase tracking-wider">项目编号</div>
                        <div className="col-span-4 text-muted-foreground font-semibold text-[11px] uppercase tracking-wider">项目名称</div>
                        <div className="col-span-2 text-muted-foreground font-semibold text-[11px] uppercase tracking-wider">当前状态</div>
                        <div className="col-span-2 text-muted-foreground font-semibold text-[11px] uppercase tracking-wider text-center">更新时间</div>
                        <div className="col-span-2 text-muted-foreground font-semibold text-[11px] uppercase tracking-wider text-center">操作</div>
                    </div>
                    <div className="border-x border-b border-border/40 rounded-b-xl overflow-hidden">
                        {filteredProjects.map((project, idx) => {
                            const isExpanded = expandedId === project.id;
                            return (
                                <div key={project.id}>
                                    <div
                                        className={`grid grid-cols-12 items-center px-5 py-3.5 cursor-pointer transition-all duration-150 border-b border-border/30 last:border-b-0 ${isExpanded ? 'bg-accent/20' : 'hover:bg-muted/60'}`}
                                        onClick={() => toggle(project.id)}
                                    >
                                        <div className="col-span-2 text-[13px] text-muted-foreground font-mono tracking-tight">
                                            {project.projectNumber || '—'}
                                        </div>
                                        <div className="col-span-4 font-semibold text-foreground text-[13px] truncate pr-4">
                                            {project.name}
                                        </div>
                                        <div className="col-span-2">
                                            <PhaseBadge phase={project.status?.phase || 'draft'} />
                                        </div>
                                        <div className="col-span-2 text-[13px] text-muted-foreground text-center">
                                            {fmtDate(project.updatedAt)}
                                        </div>
                                        <div className="col-span-2 flex justify-center">
                                            <button className="p-1.5 rounded-lg hover:bg-muted transition-colors duration-150">
                                                {isExpanded
                                                    ? <ChevronUp className="h-4 w-4 text-muted-foreground" />
                                                    : <ChevronDown className="h-4 w-4 text-muted-foreground" />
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
                <p className="text-[13px] text-muted-foreground text-center py-4">
                    显示 {filteredProjects.length} / {projects.length} 个项目
                </p>
            )}
            </div>
        </div>
    );
}
