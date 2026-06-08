'use client';

import '@/styles/report-print.css';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

import React, { use, useMemo, useState, useCallback, useEffect, useRef } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useSmartValStore } from '@/store';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { LivePlaceholder } from '@/components/report/LivePlaceholder';
import Underline from '@tiptap/extension-underline';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Placeholder from '@tiptap/extension-placeholder';
import { TextStyle } from '@tiptap/extension-text-style';
import Color from '@tiptap/extension-color';
import FontFamily from '@tiptap/extension-font-family';
import Superscript from '@tiptap/extension-superscript';
import Subscript from '@tiptap/extension-subscript';
import { FontSize } from '@/components/editor/extensions/FontSize';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableCell } from '@tiptap/extension-table-cell';
import { TableHeader } from '@tiptap/extension-table-header';
import { Button } from '@/components/ui/button';
import { toast } from 'sonner';
import {
    ArrowLeft,
    Building2,
    Save,
    Bold,
    Italic,
    UnderlineIcon,
    Strikethrough,
    Superscript as SupIcon,
    Subscript as SubIcon,
    List,
    ListOrdered,
    AlignLeft,
    AlignCenter,
    AlignRight,
    AlignJustify,
    Undo2,
    Redo2,
    Highlighter,
    Baseline,
    Minus,

    Loader2,
    AlertCircle,
    AlertTriangle,
    CheckCircle2,
    ShieldCheck,
    ExternalLink,
    Sparkles,
    TableIcon,
    Quote,
    Code,
    Copy,
    RotateCcw,
    Maximize2,
    Minimize2,
    PanelRightClose,
    PanelRightOpen,
    ChevronDown,
    FileDown,
    FileType,
} from 'lucide-react';
import { generateDefaultReportTemplate } from '@/lib/report-template';
import {
    replacePlaceholders,
    collectProjectData,
    exportToWord,
    exportToPdf,
} from '@/lib/template-engine';
import { apiPost } from '@/lib/api-client';
import { DataSourcePanel } from '@/components/report/DataSourcePanel';

// ============================================================
// 验证引擎
// ============================================================
type Severity = 'error' | 'warning' | 'info';

interface ValidationItem {
    id: string;
    severity: Severity;
    title: string;
    message: string;
    reason: string;
    actionLabel?: string;
    href?: string;
}

function hasValue(val: string | number | null | undefined): boolean {
    if (val === undefined || val === null) return false;
    if (typeof val === 'string' && val.trim() === '') return false;
    return true;
}

function runValidation(
    projectId: string,
    extracted: Record<string, string | number | null>,
): ValidationItem[] {
    const items: ValidationItem[] = [];

    const missingBasics: string[] = [];
    if (!hasValue(extracted['valuation_date'])) missingBasics.push('估价时点');
    if (!hasValue(extracted['property_address'])) missingBasics.push('坐落');

    if (missingBasics.length > 0) {
        items.push({
            id: 'missing-basics',
            severity: 'error',
            title: '缺少必填基础信息',
            message: missingBasics.join('、') + ' 未填写',
            reason: '报告合规性要求：估价时点和坐落为报告必填项。',
            actionLabel: '前往填写',
            href: `/projects/${projectId}/basic-info`,
        });
    }

    const hasUnitPrice = hasValue(extracted['subject_value_unit']);
    const hasTotalValue = hasValue(extracted['subject_value_total']);

    if (!hasUnitPrice && !hasTotalValue) {
        items.push({
            id: 'missing-result',
            severity: 'warning',
            title: '估价结果未提取',
            message: '单价和总价均未在提取指标中找到。',
            reason: '请确认工作表中的计算结果是否已通过字段管理器绑定。',
            actionLabel: '前往检查',
            href: `/projects/${projectId}/sales-comp`,
        });
    } else if (!hasUnitPrice || !hasTotalValue) {
        items.push({
            id: 'partial-result',
            severity: 'warning',
            title: '估价结果不完整',
            message: `${!hasUnitPrice ? '单价' : '总价'} 未提取`,
            reason: '建议同时绑定单价和总价字段以确保报告数据完整性。',
            actionLabel: '前往补充',
            href: `/projects/${projectId}/sales-comp`,
        });
    }

    const hasErrors = items.some((i) => i.severity === 'error');
    if (!hasErrors) {
        items.push({
            id: 'ready',
            severity: 'info',
            title: '已就绪，可导出报告',
            message: '所有必填字段均已填写，可以导出 PDF 报告。',
            reason: '导出将生成可下载的报告文件。',
        });
    }

    return items;
}

const SEVERITY_CONFIG: Record<
    Severity,
    {
        icon: typeof AlertCircle;
        bgClass: string;
        borderClass: string;
        iconClass: string;
        titleClass: string;
        badgeClass: string;
        badgeLabel: string;
    }
> = {
    error: {
        icon: AlertCircle,
        bgClass: 'bg-red-50 dark:bg-red-950/30',
        borderClass: 'border-red-200 dark:border-red-900',
        iconClass: 'text-red-500',
        titleClass: 'text-red-800 dark:text-red-300',
        badgeClass: 'bg-red-100 text-red-700 dark:bg-red-900/50 dark:text-red-300',
        badgeLabel: '阻断',
    },
    warning: {
        icon: AlertTriangle,
        bgClass: 'bg-amber-50 dark:bg-amber-950/30',
        borderClass: 'border-amber-200 dark:border-amber-900',
        iconClass: 'text-amber-500',
        titleClass: 'text-amber-800 dark:text-amber-300',
        badgeClass: 'bg-amber-100 text-amber-700 dark:bg-amber-900/50 dark:text-amber-300',
        badgeLabel: '警告',
    },
    info: {
        icon: CheckCircle2,
        bgClass: 'bg-emerald-50 dark:bg-emerald-950/30',
        borderClass: 'border-emerald-200 dark:border-emerald-900',
        iconClass: 'text-emerald-500',
        titleClass: 'text-emerald-800 dark:text-emerald-300',
        badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/50 dark:text-emerald-300',
        badgeLabel: '就绪',
    },
};

// ============================================================
// 页面组件
// ============================================================
export default function ReportPage({
    params,
}: {
    params: Promise<{ id: string }>;
}) {
    const { id } = use(params);
    const router = useRouter();
    const project = useSmartValStore((s) => s.projects.find((p) => p.id === id));
    const saveReportContent = useSmartValStore((s) => s.saveReportContent);

    const [isSaving, setIsSaving] = useState(false);
    const [lastSaved, setLastSaved] = useState<string | null>(null);
    const autoSaveTimerRef = useRef<NodeJS.Timeout | null>(null);

    // 沉浸式全屏 / 右侧面板状态
    const [isFullscreen, setIsFullscreen] = useState(false);
    const [rightPanelOpen, setRightPanelOpen] = useState(true);
    const [showPlaceholders, setShowPlaceholders] = useState(false);

    // 切换全屏时自动管理右面板
    const toggleFullscreen = useCallback(() => {
        setIsFullscreen(prev => {
            const next = !prev;
            // 进入全屏时隐藏右面板以获得更大编辑空间，退出时恢复
            setRightPanelOpen(!next);
            return next;
        });
    }, []);

    // 锁定外层 main 的滚动，让报告页内部自行管理滚动
    useEffect(() => {
        const main = document.querySelector('main');
        if (!main) return;
        const prev = main.style.overflow;
        main.style.overflow = 'hidden';
        return () => { if (main) main.style.overflow = prev; };
    }, []);

    // 全屏时锁定 body 滚动 + ESC 退出
    useEffect(() => {
        if (isFullscreen) {
            document.body.style.overflow = 'hidden';
            // 尝试浏览器原生全屏（失败则使用页面内全屏）
            try { document.documentElement.requestFullscreen?.(); } catch { }
        } else {
            document.body.style.overflow = '';
            try {
                if (document.fullscreenElement) document.exitFullscreen?.();
            } catch { }
        }

        const handleEsc = (e: KeyboardEvent) => {
            if (e.key === 'Escape' && isFullscreen) setIsFullscreen(false);
        };
        window.addEventListener('keydown', handleEsc);
        return () => {
            window.removeEventListener('keydown', handleEsc);
            document.body.style.overflow = '';
        };
    }, [isFullscreen]);

    // 监听浏览器退出全屏事件
    useEffect(() => {
        const handleFsChange = () => {
            if (!document.fullscreenElement && isFullscreen) setIsFullscreen(false);
        };
        document.addEventListener('fullscreenchange', handleFsChange);
        return () => document.removeEventListener('fullscreenchange', handleFsChange);
    }, [isFullscreen]);

    // 提取指标
    const extracted = useMemo(() => project?.extractedMetrics ?? {}, [project?.extractedMetrics]);

    // 读取各方法测算结果 + 结论数据（供占位符替换使用）
    const [extraData, setExtraData] = useState<Record<string, string | number | null>>({});

    useEffect(() => {
        if (typeof window === 'undefined') return;
        const data: Record<string, string | number | null> = {};

        // 各方法 :result — 直接合并所有中文键
        for (const slug of ['market-approach', 'cost-approach', 'income-approach']) {
            try {
                const raw = localStorage.getItem(`smartval:${slug}:${id}:result`);
                if (raw) {
                    const r = JSON.parse(raw);
                    // 跳过数组/对象类型的值（如 比较法_案例数据），后面单独处理
                    for (const [k, v] of Object.entries(r)) {
                        if (v !== null && v !== undefined && typeof v !== 'object') {
                            data[k] = v as string | number;
                        }
                    }
                }
            } catch { /* ignore */ }
        }

        // ── 块占位符：{{比较法案例表}} ──
        try {
            const raw = localStorage.getItem(`smartval:market-approach:${id}:result`);
            if (raw) {
                const r = JSON.parse(raw);
                if (r['比较法_案例数据'] && Array.isArray(r['比较法_案例数据'])) {
                    const cases = r['比较法_案例数据'] as Array<{ 案例名称: string; 成交单价: number; 修正后单价: number; 权重: number }>;
                    let html = '<table style="width:100%;border-collapse:collapse;margin:12px 0;"><thead><tr>';
                    html += '<th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;">案例名称</th>';
                    html += '<th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:right;">成交单价 (元/㎡)</th>';
                    html += '<th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:right;">修正后单价 (元/㎡)</th>';
                    html += '<th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:right;">权重</th>';
                    html += '</tr></thead><tbody>';
                    for (const c of cases) {
                        html += `<tr>
                            <td style="border:1px solid #e5e7eb;padding:8px 12px;">${c.案例名称}</td>
                            <td style="border:1px solid #e5e7eb;padding:8px 12px;text-align:right;font-family:monospace;">${(c.成交单价 ?? 0).toLocaleString('zh-CN')}</td>
                            <td style="border:1px solid #e5e7eb;padding:8px 12px;text-align:right;font-family:monospace;">${(c.修正后单价 ?? 0).toLocaleString('zh-CN')}</td>
                            <td style="border:1px solid #e5e7eb;padding:8px 12px;text-align:right;font-family:monospace;">${((c.权重 ?? 0) * 100).toFixed(1)}%</td>
                        </tr>`;
                    }
                    html += '</tbody></table>';
                    data['比较法案例表'] = html;
                }
            }
        } catch { /* ignore */ }

        // ── 块占位符：{{成本法测算表}} ──
        try {
            const raw = localStorage.getItem(`smartval:cost-approach:${id}:result`);
            if (raw) {
                const r = JSON.parse(raw);
                const v = (k: string) => (r[k] != null ? Number(r[k]).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
                const tr = (label: string, key: string, unit = '万元') =>
                    `<tr><td style="border:1px solid #e5e7eb;padding:6px 12px;">${label}</td><td style="border:1px solid #e5e7eb;padding:6px 12px;text-align:right;font-family:monospace;">${v(key)} ${unit}</td></tr>`;
                const section = (title: string, rows: string) =>
                    `<tr><td colspan="2" style="border:1px solid #e5e7eb;padding:6px 12px;background:#f9fafb;font-weight:600;">${title}</td></tr>${rows}`;

                let html = '<table style="width:100%;border-collapse:collapse;margin:12px 0;"><thead><tr><th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;width:60%;">项目</th><th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:right;">金额</th></tr></thead><tbody>';
                html += section('一、土地取得成本',
                    tr('土地取得费', '成本法_土地取得费') +
                    tr('契税', '成本法_契税') +
                    tr('土地取得成本小计', '成本法_土地小计'));
                html += section('二、开发成本',
                    tr('前期费用', '成本法_前期费用') +
                    tr('建安工程费', '成本法_建安总价') +
                    tr('基础设施建设费', '成本法_基础设施建设费') +
                    tr('公共配套设施费', '成本法_公共配套设施费') +
                    tr('其他工程费', '成本法_其他工程费') +
                    tr('开发期间税费', '成本法_开发期间税费') +
                    tr('开发成本小计', '成本法_开发成本小计'));
                html += section('三、总开发成本', tr('总开发成本合计', '成本法_总开发成本'));
                html += tr('四、管理费用', '成本法_管理费');
                html += tr('五、销售费用', '成本法_销售费用');
                html += tr('六、投资利息', '成本法_投资利息');
                html += tr('七、销售税费', '成本法_销售税费');
                html += tr('八、开发利润', '成本法_开发利润');
                html += tr('九、重置成本', '成本法_重置成本');
                html += tr('十、建筑物折旧', '成本法_折旧额');
                html += tr('十一、重置成新总价', '成本法_重置成新总价');
                html += tr('十二、重置成新单价', '成本法_重置成新单价', '元/㎡');
                html += '</tbody></table>';
                data['成本法测算表'] = html;
            }
        } catch { /* ignore */ }

        // ── 块占位符：{{收益法测算表}} ──
        try {
            const raw = localStorage.getItem(`smartval:income-approach:${id}:result`);
            if (raw) {
                const r = JSON.parse(raw);
                const v = (k: string) => (r[k] != null ? Number(r[k]).toLocaleString('zh-CN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
                const tr = (label: string, key: string, unit = '元') =>
                    `<tr><td style="border:1px solid #e5e7eb;padding:6px 12px;">${label}</td><td style="border:1px solid #e5e7eb;padding:6px 12px;text-align:right;font-family:monospace;">${v(key)} ${unit}</td></tr>`;
                const section = (title: string, rows: string) =>
                    `<tr><td colspan="2" style="border:1px solid #e5e7eb;padding:6px 12px;background:#f9fafb;font-weight:600;">${title}</td></tr>${rows}`;

                const n = r['收益法_收益期限'] ?? 5;

                let html = '<table style="width:100%;border-collapse:collapse;margin:12px 0;"><thead><tr><th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;width:60%;">项目</th><th style="border:1px solid #d1d5db;padding:8px 12px;background:#f3f4f6;text-align:right;">金额</th></tr></thead><tbody>';
                html += section('一、年有效毛收入',
                    tr('年潜在毛租金收入', '收益法_年潜在毛租金收入', '元/年') +
                    tr('空置和收租损失', '收益法_空置和收租损失', '元/年') +
                    tr('其他收入', '收益法_其他收入', '元/年') +
                    tr('年有效毛收入', '收益法_年有效毛收入', '元/年'));
                html += section('二、年运营费用',
                    tr('管理维修费', '收益法_管理维修费', '元/年') +
                    tr('物业管理费', '收益法_物业管理费', '元/年') +
                    tr('供暖费', '收益法_供暖费', '元/年') +
                    tr('租赁税费', '收益法_租赁税费', '元/年') +
                    tr('年运营费用合计', '收益法_年运营费用', '元/年'));
                html += tr('三、年净收益', '收益法_年净收益', '元/年');
                html += tr(`四、${n}年持有期价值`, '收益法_持有期价值', '元');
                html += section('五、转售收益折现',
                    tr('房地产价格', '收益法_房地产价格', '元/㎡') +
                    tr(`${n}年后转售价格`, '收益法_转售价格', '元/㎡') +
                    tr('转售成本', '收益法_转售成本', '元/㎡') +
                    tr('转售收益', '收益法_转售收益', '元/㎡') +
                    tr('折现到价值时点单价', '收益法_折现单价', '元/㎡') +
                    tr('转售收益折现价值', '收益法_转售收益折现价值', '元'));
                html += tr('六、估价对象总价', '收益法_估价对象总价', '元');
                html += tr('七、估价对象单价', '收益法_估价对象单价', '元/㎡');
                html += '</tbody></table>';
                data['收益法测算表'] = html;
            }
        } catch { /* ignore */ }

        // ── 结论数据 ──
        try {
            const raw = localStorage.getItem(`smartval:conclusion:${id}`);
            if (raw) {
                const c = JSON.parse(raw);
                data['最终估价单价'] = c.finalUnitPrice ?? null;
                data['最终估价总价'] = c.finalTotalValue ?? null;
                if (c.weights) {
                    const parts: string[] = [];
                    const labelMap: Record<string, string> = { 'sales-comp': '比较法', 'cost-approach': '成本法', 'income-approach': '收益法' };
                    for (const [method, w] of Object.entries(c.weights)) {
                        const wv = parseFloat(w as string);
                        if (!isNaN(wv) && wv > 0) {
                            parts.push(`${labelMap[method] || method} ${wv}%`);
                        }
                    }
                    if (parts.length > 0) data['方法权重汇总'] = parts.join('、');
                }
            }
        } catch { /* ignore */ }

        // 合并项目实时数据（基础信息变更后自动生效）
        const proj = useSmartValStore.getState().projects.find((p: any) => p.id === id);
        if (proj) {
            const bldArea = proj.basicInfo?.certificate?.buildingArea ?? proj.gfa ?? null;
            if (bldArea != null) data['建筑面积'] = bldArea;
            if (proj.name) data['项目名称'] = proj.name;
        }

        setExtraData(data);
    }, [id]);

    const validationItems = useMemo(() => runValidation(id, extracted), [id, extracted]);
    const errors = validationItems.filter((i) => i.severity === 'error');
    const warnings = validationItems.filter((i) => i.severity === 'warning');
    const infos = validationItems.filter((i) => i.severity === 'info');
    const canExport = errors.length === 0;

    // 模板管理 — 从服务端 API 获取
    const [templates, setTemplates] = useState<any[]>([]);
    const updateProjectTemplate = useSmartValStore((s) => s.updateProjectTemplate);

    // 加载模板列表
    useEffect(() => {
        let active = true;
        (async () => {
            try {
                const { apiGet } = await import('@/lib/api-client');
                const result = await apiGet<{ templates: any[] }>('/api/templates/word');
                if (active && result.ok) {
                    setTemplates(result.data.templates ?? []);
                }
            } catch (err) {
                console.warn('[Report] 加载 Word 模板失败:', err);
            }
        })();
        return () => { active = false; };
    }, []);

    const [templateHtml, setTemplateHtml] = useState<string | null>(null);

    // 找到项目绑定的模板（按类型匹配，默认 market_value）
    const activeTemplate = useMemo(() => {
        if (!project) return null;
        if (project.templateId) {
            return templates.find((t: any) => t.id === project.templateId) ?? null;
        }
        const tpl = templates.find((t: any) => t.templateType === 'market_value');
        if (tpl) return tpl;
        return templates.length > 0 ? templates[0] : null;
    }, [project, templates]);

    // 读取模板 HTML 内容
    useEffect(() => {
        if (!activeTemplate?.id) { setTemplateHtml(null); return; }
        let active = true;
        (async () => {
            try {
                const res = await fetch(`/api/templates/word/${activeTemplate.id}`);
                if (active && res.ok) {
                    const html = await res.text();
                    setTemplateHtml(html);
                }
            } catch { /* ignore */ }
        })();
        return () => { active = false; };
    }, [activeTemplate?.id]);

    // 生成初始内容：优先使用已保存内容 > 模板替换 > 默认模板
    const initialContent = useMemo(() => {
        if (project?.reportContent) return project.reportContent;
        if (!project) return '<h1>加载中...</h1>';

        // 如果有 Word 模板，使用模板 HTML 并替换占位符
        if (templateHtml) {
            // 保留 {{key}} 占位符，LivePlaceholder 扩展负责渲染值
            return templateHtml;
        }

        // 没有模板，使用内置默认模板
        return generateDefaultReportTemplate(project, extraData);
    }, [project?.reportContent, project, templateHtml, extraData]);

    // ============================================================
    // Tiptap 编辑器配置
    // ============================================================
    const editor = useEditor({
        immediatelyRender: false,
        extensions: [
            StarterKit.configure({
                heading: { levels: [1, 2, 3] },
            }),
            Underline,
            TextAlign.configure({
                types: ['heading', 'paragraph'],
            }),
            Highlight.configure({ multicolor: true }),
            Placeholder.configure({
                placeholder: '在此处编辑报告内容...',
            }),
            TextStyle,
            Color,
            FontFamily,
            FontSize,
            Superscript,
            Subscript,
            Table.configure({
                resizable: true,
            }),
            TableRow,
            TableCell,
            TableHeader,
            LivePlaceholder,
        ],
        content: initialContent,
        editorProps: {
            attributes: {
                class: 'prose prose-sm sm:prose-base max-w-none focus:outline-none min-h-[800px] px-2',
            },
        },
        onUpdate: ({ editor: ed }) => {
            // 自动保存 - debounce 3 秒
            if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
            autoSaveTimerRef.current = setTimeout(() => {
                saveReportContent(id, ed.getHTML());
                setLastSaved(new Date().toLocaleTimeString('zh-CN'));
            }, 3000);
        },
    });

    // extraData 变化 → 刷新 LivePlaceholder 显示值
    useEffect(() => {
        if (!editor) return;
        editor.commands.livePHResolve(extraData);
    }, [editor, extraData]);

    // 清理定时器
    useEffect(() => {
        return () => {
            if (autoSaveTimerRef.current) clearTimeout(autoSaveTimerRef.current);
        };
    }, []);

    // 开发期自检：确保 A4 白纸结构正确（防止断层回归）
    useEffect(() => {
        if (!editor) return;
        const timer = setTimeout(() => {
            const containers = document.querySelectorAll('.editor-container');
            const proseMirrors = document.querySelectorAll('.ProseMirror');
            if (containers.length !== 1) {
                console.error(`[Report 自检] .editor-container 数量应为 1，实际为 ${containers.length}`);
            }
            if (proseMirrors.length > 0 && !proseMirrors[0].closest('.editor-container')) {
                console.error('[Report 自检] ProseMirror 不在 .editor-container 内，会导致纸外断层');
            }
        }, 2000);
        return () => clearTimeout(timer);
    }, [editor]);

    // ============================================================
    // 手动保存
    // ============================================================
    const handleSave = useCallback(() => {
        if (!editor) return;
        setIsSaving(true);
        saveReportContent(id, editor.getHTML());
        setLastSaved(new Date().toLocaleTimeString('zh-CN'));
        setTimeout(() => {
            setIsSaving(false);
            toast.success('报告已保存');
            apiPost(`/api/projects/${id}/audit-logs`, { action: 'report.save', details: '报告内容已保存' }).catch(() => {});
        }, 300);
    }, [editor, id, saveReportContent]);

    // ============================================================
    // 重新生成报告（从模板重置内容）
    // ============================================================
    const handleRegenerate = useCallback(() => {
        if (!editor || !project) return;
        let newContent: string;

        if (templateHtml) {
            // 使用 Word 模板 + 最新数据重新生成
            const data = collectProjectData(project, extraData);
            newContent = replacePlaceholders(templateHtml, data);
            toast.success('已根据 Word 模板和最新数据重新生成报告');
        } else {
            newContent = generateDefaultReportTemplate(project, extraData);
            toast.success('已根据内置模板重新生成报告');
        }

        editor.commands.setContent(newContent);
        saveReportContent(id, newContent);
        apiPost(`/api/projects/${id}/audit-logs`, { action: 'report.generate', details: '报告重新生成' }).catch(() => {});
    }, [editor, project, id, saveReportContent, activeTemplate]);

    // ============================================================
    // 创建快照（导出前调用）
    // ============================================================
    const createExportSnapshot = useCallback(async (): Promise<string | null> => {
        const result = await apiPost<{ snapshot: { snapshotId: string } }>(`/api/projects/${id}/report/snapshot`);
        if (result.ok) {
            return result.data.snapshot.snapshotId;
        }
        console.error('创建快照失败:', !result.ok && result.error);
        return null;
    }, [id]);

    // ============================================================
    // 导出 PDF
    // ============================================================
    const handleExportPDF = useCallback(async () => {
        if (!editor) return;
        const html = editor.getHTML();
        const fileName = `${project?.name || '报告'}_${new Date().toLocaleDateString('zh-CN')}`;
        try {
            toast.info('正在生成 PDF，请稍候...');
            const snapshotId = await createExportSnapshot();
            if (!snapshotId) {
                toast.error('创建快照失败，无法导出');
                return;
            }
            await exportToPdf(html, fileName, snapshotId);
            toast.success('PDF 导出成功');
            apiPost(`/api/projects/${id}/audit-logs`, { action: 'report.export', details: 'PDF 导出成功' }).catch(() => {});
        } catch (err) {
            console.error('PDF 导出失败:', err);
            toast.error('PDF 导出失败，请重试');
        }
    }, [editor, project?.name, createExportSnapshot]);

    // ============================================================
    // 导出 Word
    // ============================================================
    const handleExportWord = useCallback(async () => {
        if (!editor) return;
        const html = editor.getHTML();
        const fileName = `${project?.name || '报告'}_${new Date().toLocaleDateString('zh-CN')}`;
        try {
            toast.info('正在生成 Word 文档，请稍候...');
            const snapshotId = await createExportSnapshot();
            if (!snapshotId) {
                toast.error('创建快照失败，无法导出');
                return;
            }
            await exportToWord(html, fileName, snapshotId);
            toast.success('Word 导出成功');
            apiPost(`/api/projects/${id}/audit-logs`, { action: 'report.export', details: 'Word 导出成功' }).catch(() => {});
        } catch (err) {
            console.error('Word 导出失败:', err);
            toast.error('Word 导出失败，请重试');
        }
    }, [editor, project?.name, createExportSnapshot]);

    // ============================================================
    // 导出比较法报告（Word 模板替换）
    // ============================================================
    const handleExportMarketReport = useCallback(async () => {
        try {
            // 1. 从 localStorage 读取比较法数据
            const storageKey = `smartval:market-approach:${id}`;
            const raw = localStorage.getItem(storageKey);
            if (!raw) {
                toast.error('未找到比较法数据，请先在比较法页面保存');
                return;
            }
            const consoleState = JSON.parse(raw);

            // 2. 获取 Word 模板列表，取第一个比较法模板
            const tmplRes = await fetch('/api/templates/word');
            if (!tmplRes.ok) { toast.error('获取模板列表失败'); return; }
            const tmplData = await tmplRes.json();
            const templates = tmplData.templates || tmplData;
            const tmpl = templates.find((t: { name: string }) => t.name.includes('比较法'));
            if (!tmpl) { toast.error('未找到比较法 Word 模板，请先上传'); return; }

            toast.info('正在生成比较法报告...');

            // 3. 调用 API 生成
            const res = await fetch(`/api/projects/${id}/market-report`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    consoleState,
                    templateId: tmpl.id,
                    buildingArea: 100,
                }),
            });

            if (!res.ok) {
                const err = await res.json().catch(() => ({}));
                toast.error(err.error || '报告生成失败');
                return;
            }

            // 4. 下载
            const blob = await res.blob();
            const url = URL.createObjectURL(blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = `${project?.name || '比较法报告'}_${new Date().toLocaleDateString('zh-CN')}.docx`;
            a.click();
            URL.revokeObjectURL(url);
            toast.success('比较法报告导出成功');
        } catch (err) {
            console.error('比较法报告导出失败:', err);
            toast.error('比较法报告导出失败');
        }
    }, [id, project?.name]);

    // ============================================================
    // 空状态
    // ============================================================
    if (!project) {
        return (
            <div className="flex flex-col items-center justify-center py-24">
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-red-50 mb-6">
                    <Building2 className="h-10 w-10 text-red-400" />
                </div>
                <h2 className="text-xl font-semibold mb-2">项目未找到</h2>
                <p className="text-muted-foreground mb-6">该项目不存在或已被删除</p>
                <Link href="/projects">
                    <Button>
                        <ArrowLeft className="mr-2 h-4 w-4" />
                        返回项目列表
                    </Button>
                </Link>
            </div>
        );
    }

    // ============================================================
    // 验证项卡片渲染
    // ============================================================
    const renderValidationCard = (item: ValidationItem) => {
        const config = SEVERITY_CONFIG[item.severity];
        const Icon = config.icon;

        return (
            <div
                key={item.id}
                className={`rounded-lg border p-3 transition-all ${config.bgClass} ${config.borderClass}`}
            >
                <div className="flex items-start gap-2">
                    <div className={`mt-0.5 shrink-0 ${config.iconClass}`}>
                        <Icon className="h-4 w-4" />
                    </div>
                    <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                            <span className={`font-semibold text-xs ${config.titleClass}`}>
                                {item.title}
                            </span>
                            <span className={`text-[9px] font-bold px-1 py-0.5 rounded uppercase tracking-wider ${config.badgeClass}`}>
                                {config.badgeLabel}
                            </span>
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                            {item.message}
                        </p>
                        {item.actionLabel && (
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-6 text-[10px] gap-1 mt-1.5"
                                onClick={() => item.href ? router.push(item.href) : null}
                            >
                                <ExternalLink className="h-2.5 w-2.5" />
                                {item.actionLabel}
                            </Button>
                        )}
                    </div>
                </div>
            </div>
        );
    };

    // ============================================================
    // 工具栏辅助组件
    // ============================================================
    const TBtn = ({
        onClick, active, disabled, children, title,
    }: {
        onClick: () => void; active?: boolean; disabled?: boolean;
        children: React.ReactNode; title?: string;
    }) => (
        <button
            type="button" onClick={onClick} disabled={disabled} title={title}
            className={`
                inline-flex items-center justify-center h-7 w-7 rounded text-xs transition-all
                ${active
                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/50 dark:text-blue-300 shadow-sm'
                    : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                }
                ${disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'}
            `}
        >
            {children}
        </button>
    );

    const TDiv = () => <div className="w-px h-5 bg-slate-200 dark:bg-slate-700 mx-0.5" />;

    // ============================================================
    // 主布局
    // ============================================================
    return (
        <div className={`flex flex-col w-full ${isFullscreen
            ? 'fixed inset-0 z-50 bg-slate-100 dark:bg-slate-950'
            : ''
            }`}
            style={isFullscreen ? {} : { height: 'calc(100vh - 56px)', overflow: 'hidden' }}>
            {/* ---- 顶部导航栏 ---- */}
            <div className="report-toolbar flex items-center gap-3 px-4 py-2 border-b bg-white dark:bg-slate-950 shrink-0 z-30">
                <Link href={`/projects/${id}`}>
                    <Button variant="ghost" size="icon" className="h-8 w-8">
                        <ArrowLeft className="h-4 w-4" />
                    </Button>
                </Link>
                <div className="flex-1 min-w-0">
                    <h1 className="text-sm font-bold tracking-tight truncate text-foreground">
                        报告编辑器
                    </h1>
                    <p className="text-[11px] text-muted-foreground truncate">
                        {project.name}
                        {lastSaved && (
                            <span className="ml-2 text-emerald-600">• 已保存 {lastSaved}</span>
                        )}
                    </p>
                </div>

                {/* 验证状态摘要 */}
                <div className="flex items-center gap-1.5 shrink-0">
                    {errors.length > 0 && (
                        <span className="flex items-center gap-1 text-[10px] font-medium text-red-600 bg-red-50 px-1.5 py-0.5 rounded border border-red-200">
                            <AlertCircle className="h-3 w-3" />
                            {errors.length}
                        </span>
                    )}
                    {warnings.length > 0 && (
                        <span className="flex items-center gap-1 text-[10px] font-medium text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded border border-amber-200">
                            <AlertTriangle className="h-3 w-3" />
                            {warnings.length}
                        </span>
                    )}
                    {errors.length === 0 && warnings.length === 0 && (
                        <span className="flex items-center gap-1 text-[10px] font-medium text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200">
                            <CheckCircle2 className="h-3 w-3" />
                            就绪
                        </span>
                    )}
                </div>

                {/* 操作按钮 */}
                <div className="flex items-center gap-1.5 shrink-0">
                    {/* 显示值 / 占位符 切换 */}
                    <button
                        type="button"
                        onClick={() => setShowPlaceholders(v => !v)}
                        className={`h-8 px-2.5 text-xs font-medium rounded-md border transition-colors ${
                            showPlaceholders
                                ? 'bg-amber-50 border-amber-300 text-amber-700'
                                : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'
                        }`}
                    >
                        {showPlaceholders ? '占位符' : '显示值'}
                    </button>
                    <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5"
                        onClick={handleRegenerate} title="根据最新提取数据重新生成报告模板">
                        <RotateCcw className="h-3.5 w-3.5" /> 重新生成
                    </Button>
                    <Button size="sm" variant="outline" className="h-8 text-xs gap-1.5"
                        onClick={handleSave} disabled={isSaving}>
                        {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
                        保存
                    </Button>
                    {/* 导出下拉菜单 */}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button size="sm"
                                className="h-8 bg-gradient-to-r from-orange-500 to-red-500 hover:from-orange-600 hover:to-red-600 text-white shadow-md shadow-orange-500/20 gap-1.5 text-xs">
                                <FileDown className="h-3.5 w-3.5" />
                                导出
                                <ChevronDown className="h-3 w-3 ml-0.5" />
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-[140px]">
                            <DropdownMenuItem onClick={handleExportWord} className="gap-2 text-xs cursor-pointer">
                                <FileType className="h-3.5 w-3.5" />
                                导出 Word
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={handleExportPDF} className="gap-2 text-xs cursor-pointer">
                                <FileDown className="h-3.5 w-3.5" />
                                导出 PDF
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={handleExportMarketReport} className="gap-2 text-xs cursor-pointer">
                                <FileType className="h-3.5 w-3.5" />
                                导出比较法报告
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                </div>
            </div>

            {/* ---- 格式化工具栏 ---- */}
            {editor && (
                <div className="report-toolbar flex flex-wrap items-center gap-x-1 gap-y-1 px-3 py-1.5 border-b bg-slate-50 dark:bg-slate-900 shrink-0 z-20 overflow-x-auto">

                    {/* 撤销/重做 */}
                    <TBtn onClick={() => editor.chain().focus().undo().run()} disabled={!editor.can().undo()} title="撤销 (Ctrl+Z)">
                        <Undo2 className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().redo().run()} disabled={!editor.can().redo()} title="重做 (Ctrl+Y)">
                        <Redo2 className="h-3.5 w-3.5" />
                    </TBtn>

                    <TDiv />

                    {/* 字体选择 */}
                    <select
                        className="h-7 border rounded px-1.5 text-[11px] bg-white dark:bg-slate-800 dark:border-slate-700 outline-none w-[100px] cursor-pointer"
                        onChange={(e) => editor.chain().focus().setFontFamily(e.target.value).run()}
                        value={editor.getAttributes('textStyle').fontFamily || ''}
                        title="字体"
                    >
                        <option value="">默认字体</option>
                        <option value="SimSun, STSong, serif">宋体</option>
                        <option value="SimHei, STHeiti, sans-serif">黑体</option>
                        <option value="FangSong, STFangsong, serif">仿宋</option>
                        <option value="KaiTi, STKaiti, serif">楷体</option>
                        <option value="'Microsoft YaHei', sans-serif">微软雅黑</option>
                        <option value="Arial, Helvetica, sans-serif">Arial</option>
                        <option value="'Times New Roman', serif">Times New Roman</option>
                    </select>

                    {/* 字号选择 */}
                    <select
                        className="h-7 border rounded px-1.5 text-[11px] bg-white dark:bg-slate-800 dark:border-slate-700 outline-none w-[90px] cursor-pointer"
                        onChange={(e) => e.target.value ? editor.chain().focus().setFontSize(e.target.value).run() : editor.chain().focus().unsetFontSize().run()}
                        value={editor.getAttributes('textStyle').fontSize || ''}
                        title="字号"
                    >
                        <option value="">默认字号</option>
                        <option value="26pt">一号 (26pt)</option>
                        <option value="22pt">二号 (22pt)</option>
                        <option value="16pt">三号 (16pt)</option>
                        <option value="14pt">四号 (14pt)</option>
                        <option value="12pt">小四 (12pt)</option>
                        <option value="10.5pt">五号 (10.5pt)</option>
                        <option value="9pt">小五 (9pt)</option>
                        <option value="7.5pt">六号 (7.5pt)</option>
                    </select>

                    <TDiv />

                    {/* 粗体 / 斜体 / 下划线 / 删除线 */}
                    <TBtn onClick={() => editor.chain().focus().toggleBold().run()} active={editor.isActive('bold')} title="粗体 (Ctrl+B)">
                        <Bold className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().toggleItalic().run()} active={editor.isActive('italic')} title="斜体 (Ctrl+I)">
                        <Italic className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().toggleUnderline().run()} active={editor.isActive('underline')} title="下划线 (Ctrl+U)">
                        <UnderlineIcon className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().toggleStrike().run()} active={editor.isActive('strike')} title="删除线">
                        <Strikethrough className="h-3.5 w-3.5" />
                    </TBtn>

                    <TDiv />

                    {/* 上标 / 下标 — 用于 m² m³ 等 */}
                    <TBtn onClick={() => editor.chain().focus().toggleSuperscript().run()} active={editor.isActive('superscript')} title="上标 (m²)">
                        <SupIcon className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().toggleSubscript().run()} active={editor.isActive('subscript')} title="下标">
                        <SubIcon className="h-3.5 w-3.5" />
                    </TBtn>

                    <TDiv />

                    {/* 文字颜色 + 高亮颜色 */}
                    <div className="inline-flex items-center gap-0.5" title="文字颜色">
                        <Baseline className="h-3.5 w-3.5 text-slate-500" />
                        <input type="color" className="w-5 h-5 p-0 border-0 rounded cursor-pointer"
                            onInput={e => editor.chain().focus().setColor((e.target as HTMLInputElement).value).run()}
                            value={editor.getAttributes('textStyle').color || '#000000'} />
                    </div>
                    <div className="inline-flex items-center gap-0.5" title="高亮颜色">
                        <Highlighter className="h-3.5 w-3.5 text-slate-500" />
                        <input type="color" className="w-5 h-5 p-0 border-0 rounded cursor-pointer"
                            onInput={e => editor.chain().focus().toggleHighlight({ color: (e.target as HTMLInputElement).value }).run()}
                            value={editor.isActive('highlight') ? (editor.getAttributes('highlight').color || '#fef08a') : '#fef08a'} />
                    </div>

                    <TDiv />

                    {/* 对齐 — 左/中/右/两端 */}
                    <TBtn onClick={() => editor.chain().focus().setTextAlign('left').run()} active={editor.isActive({ textAlign: 'left' })} title="左对齐">
                        <AlignLeft className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().setTextAlign('center').run()} active={editor.isActive({ textAlign: 'center' })} title="居中">
                        <AlignCenter className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().setTextAlign('right').run()} active={editor.isActive({ textAlign: 'right' })} title="右对齐">
                        <AlignRight className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().setTextAlign('justify').run()} active={editor.isActive({ textAlign: 'justify' })} title="两端对齐">
                        <AlignJustify className="h-3.5 w-3.5" />
                    </TBtn>

                    <TDiv />

                    {/* 列表 */}
                    <TBtn onClick={() => editor.chain().focus().toggleBulletList().run()} active={editor.isActive('bulletList')} title="无序列表">
                        <List className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().toggleOrderedList().run()} active={editor.isActive('orderedList')} title="有序列表">
                        <ListOrdered className="h-3.5 w-3.5" />
                    </TBtn>

                    <TDiv />

                    {/* 引用 / 代码 / 分割线 / 表格 */}
                    <TBtn onClick={() => editor.chain().focus().toggleBlockquote().run()} active={editor.isActive('blockquote')} title="引用">
                        <Quote className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().toggleCodeBlock().run()} active={editor.isActive('codeBlock')} title="代码块">
                        <Code className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().setHorizontalRule().run()} title="分割线">
                        <Minus className="h-3.5 w-3.5" />
                    </TBtn>
                    <TBtn onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()} title="插入表格">
                        <TableIcon className="h-3.5 w-3.5" />
                    </TBtn>
                </div>
            )}

            {/* ---- 双面板工作区 ---- */}
            <div className="flex-1 flex min-h-0 overflow-hidden relative">
                {/* ==== 左侧面板：数据源 ==== */}
                {rightPanelOpen && (
                    <div className="report-sidebar w-72 flex flex-col bg-white dark:bg-slate-950 border-r shrink-0 h-full">
                        <DataSourcePanel projectId={id} editor={editor} showPlaceholders={showPlaceholders} />
                    </div>
                )}

                {/* 悬浮操作按钮 */}
                <div className={`report-float-buttons absolute top-3 z-30 flex flex-col gap-1.5 ${rightPanelOpen ? 'left-[296px]' : 'left-3'
                    }`}>
                    <button type="button" onClick={toggleFullscreen}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md hover:shadow-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-all"
                        title={isFullscreen ? '退出沉浸模式 (ESC)' : '沉浸式编辑'}>
                        {isFullscreen
                            ? <Minimize2 className="h-4 w-4 text-blue-600" />
                            : <Maximize2 className="h-4 w-4 text-slate-500" />}
                    </button>
                    <button type="button" onClick={() => setRightPanelOpen(v => !v)}
                        className="h-8 w-8 inline-flex items-center justify-center rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-md hover:shadow-lg hover:bg-slate-50 dark:hover:bg-slate-700 transition-all"
                        title={rightPanelOpen ? '隐藏数据面板' : '显示数据面板'}>
                        {rightPanelOpen
                            ? <PanelRightClose className="h-4 w-4 text-slate-500" />
                            : <PanelRightOpen className="h-4 w-4 text-slate-500" />}
                    </button>
                </div>

                {/* ==== 编辑区域 ==== */}
                <div className={`print-area print-area-outer flex-1 min-w-0 overflow-y-auto overflow-x-hidden bg-slate-100 dark:bg-slate-900/50 ${isFullscreen ? 'p-3' : 'p-6'}`}>
                    {/* 仿 A4 纸张容器 */}
                    <div
                        className={`editor-container bg-white dark:bg-slate-950 w-full shadow-xl border border-slate-200 dark:border-slate-800 rounded-sm mx-auto ${isFullscreen ? 'max-w-[980px]' : 'max-w-[816px]'}`}
                        style={{
                            padding: isFullscreen ? '40px 56px' : '60px 72px',
                            fontFamily: '"SimSun", "Noto Serif SC", serif',
                            fontSize: isFullscreen ? '18px' : '14px',
                            lineHeight: '1.8',
                            minHeight: isFullscreen ? '80vh' : '1056px',
                        }}
                    >
                        <EditorContent editor={editor} />
                    </div>
                    {/* 底部留白 */}
                    <div className="h-12" />
                </div>
            </div>
        </div>
    );
}
