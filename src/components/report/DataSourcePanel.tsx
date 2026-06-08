'use client';

import { useState, useMemo, useEffect } from 'react';
import { ChevronDown, ChevronRight, Copy, Plus } from 'lucide-react';
import { useSmartValStore } from '@/store';
import type { Editor } from '@tiptap/react';

interface DataItem {
    key: string;
    label: string;
    value: string | number | null;
    isBlock?: boolean;
}

interface DataGroup {
    name: string;
    items: DataItem[];
}

interface Props {
    projectId: string;
    editor: Editor | null;
    showPlaceholders?: boolean;
}

/** 占位符 key → 显示标签映射 */
const LABEL_MAP: Record<string, string> = {
    项目名称: '项目名称',
    建筑面积: '建筑面积 (㎡)',
    成本法_土地取得费: '土地取得费 (万元)',
    成本法_契税: '契税 (万元)',
    成本法_土地小计: '土地成本小计 (万元)',
    成本法_建安单价: '建安单价 (元/㎡)',
    成本法_建安总价: '建安总价 (万元)',
    成本法_前期费用: '前期费用 (万元)',
    成本法_基础设施建设费: '基础设施建设费 (万元)',
    成本法_公共配套设施费: '公共配套设施费 (万元)',
    成本法_其他工程费: '其他工程费 (万元)',
    成本法_开发期间税费: '开发期间税费 (万元)',
    成本法_开发成本小计: '开发成本小计 (万元)',
    成本法_总开发成本: '总开发成本 (万元)',
    成本法_管理费: '管理费 (万元)',
    成本法_销售费用: '销售费用 (万元)',
    成本法_投资利息: '投资利息 (万元)',
    成本法_销售税费: '销售税费 (万元)',
    成本法_开发利润: '开发利润 (万元)',
    成本法_重置成本: '重置成本 (万元)',
    成本法_折旧额: '折旧额 (万元)',
    成本法_成新度: '成新度 (%)',
    成本法_重置成新总价: '重置成新总价 (万元)',
    成本法_重置成新单价: '重置成新单价 (元/㎡)',
    成本法_土地基准地价单价: '土地基准地价单价 (元/㎡)',
    成本法_土地基准地价总价: '土地基准地价总价 (万元)',
    成本法_土地市场比较单价: '土地市场比较单价 (元/㎡)',
    成本法_土地市场比较总价: '土地市场比较总价 (万元)',
    成本法_建筑综合成新度: '建筑综合成新度 (%)',
    收益法_月租金: '月租金 (元/月/㎡)',
    收益法_建筑面积: '建筑面积 (㎡)',
    收益法_年潜在毛租金收入: '年潜在毛租金收入 (元/年)',
    收益法_空置和收租损失: '空置和收租损失 (元/年)',
    收益法_其他收入: '其他收入 (元/年)',
    收益法_年有效毛收入: '年有效毛收入 (元/年)',
    收益法_管理维修费: '管理维修费 (元/年)',
    收益法_物业管理费: '物业管理费 (元/年)',
    收益法_供暖费: '供暖费 (元/年)',
    收益法_租赁税费: '租赁税费 (元/年)',
    收益法_年运营费用: '年运营费用 (元/年)',
    收益法_年净收益: '年净收益 (元/年)',
    收益法_收益期限: '收益期限 (年)',
    收益法_持有期价值: '持有期价值 (元)',
    收益法_房地产价格: '房地产价格 (元/㎡)',
    收益法_转售价格: '转售价格 (元/㎡)',
    收益法_转售成本: '转售成本 (元/㎡)',
    收益法_转售收益: '转售收益 (元/㎡)',
    收益法_折现单价: '折现单价 (元/㎡)',
    收益法_转售收益折现价值: '转售收益折现价值 (元)',
    收益法_估价对象总价: '估价对象总价 (元)',
    收益法_估价对象单价: '估价对象单价 (元/㎡)',
    比较法_最终单价: '比较法最终单价 (元/㎡)',
    比较法_最终总价: '比较法最终总价 (元)',
    比较法_案例数量: '案例数量',
最终估价单价: '最终评估单价 (元/㎡)',
    最终估价总价: '最终评估总价 (元)',
    方法权重汇总: '方法权重汇总',
    成本法测算表: '成本法测算表 (完整表格)',
    收益法测算表: '收益法测算表 (完整表格)',
    比较法案例表: '比较法案例表',
    比较法因素描述表: '比较因素条件说明表',
    比较法因素指数表: '比较因素条件指数表',
    比较法修正系数表: '比较因素修正系数表',
};

/** 分组定义 */
function buildGroups(data: Record<string, string | number | null>): DataGroup[] {
    const groups: DataGroup[] = [
        { name: '基础信息', items: [] },
        { name: '成本法', items: [] },
        { name: '收益法', items: [] },
        { name: '比较法', items: [] },
        { name: '估价结论', items: [] },
    ];

    const groupMap: Record<string, number> = {
        '建筑面积': 0,
        '项目名称': 0,
    };

    // 动态标签生成
    function makeLabel(key: string): string {
        if (LABEL_MAP[key]) return LABEL_MAP[key];
        // 案例N_字段 → 案例N 字段
        const caseMatch = key.match(/^比较法_案例(\d+)_(.+)$/);
        if (caseMatch) {
            const fieldMap: Record<string, string> = { '名称': '名称', '成交单价': '成交单价 (元/㎡)', '修正后单价': '修正后单价 (元/㎡)', '权重': '权重 (%)' };
            return `案例${caseMatch[1]} ${fieldMap[caseMatch[2]] || caseMatch[2]}`;
        }
        return key;
    }

    for (const key of Object.keys(data)) {
        let group = -1;
        if (key.startsWith('成本法_') || (key.startsWith('成本法') && key.endsWith('表'))) group = 1;
        else if (key.startsWith('收益法_') || (key.startsWith('收益法') && key.endsWith('表'))) group = 2;
        else if (key.startsWith('比较法')) group = 3;
        else if (key === '最终估价单价' || key === '最终估价总价' || key === '方法权重汇总') group = 4;
        else if (key === '建筑面积') group = 0;
        else if (groupMap[key] !== undefined) group = groupMap[key];

        if (group >= 0 && group < groups.length) {
            const isBlock = key.endsWith('表');
            const label = makeLabel(key);
            const val = isBlock ? '📊 表格' : data[key];
            groups[group].items.push({ key, label, value: val, isBlock });
        }
    }

    return groups.filter(g => g.items.length > 0);
}

/** 格式化数值预览 */
function fmtPreview(v: string | number | null): string {
    if (v === null || v === undefined || v === '') return '—';
    const n = typeof v === 'number' ? v : parseFloat(String(v));
    if (isNaN(n)) return String(v);
    if (n >= 10000 && !String(v).includes('.')) return (n / 10000).toFixed(2) + '万';
    return n.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

export function DataSourcePanel({ projectId, editor, showPlaceholders }: Props) {
    const [expanded, setExpanded] = useState<Record<string, boolean>>({});
    const [copied, setCopied] = useState<string | null>(null);
    const [refreshTick, setRefreshTick] = useState(0);
    const [search, setSearch] = useState('');

    // 从项目 store 读取实时基础信息
    const project = useSmartValStore((s) => s.projects.find((p) => p.id === projectId));
    const liveGfa = project?.basicInfo?.certificate?.buildingArea ?? project?.gfa ?? null;
    const liveProjectName = project?.name ?? null;

    // 定时刷新 + 挂载时读取
    useEffect(() => {
        const timer = setInterval(() => setRefreshTick(t => t + 1), 2000);
        return () => clearInterval(timer);
    }, []);

    // 每次渲染读取最新 localStorage 数据
    const data = useMemo(() => {
        if (typeof window === 'undefined') return {};
        const all: Record<string, string | number | null> = {};

        for (const slug of ['market-approach', 'cost-approach', 'income-approach']) {
            try {
                const raw = localStorage.getItem(`smartval:${slug}:${projectId}:result`);
                if (raw) {
                    const r = JSON.parse(raw);
                    for (const [k, v] of Object.entries(r)) {
                        if (v !== null && v !== undefined && typeof v !== 'object') {
                            all[k] = v as string | number;
                        }
                    }
                    if (r['比较法案例表']) all['比较法案例表'] = '表格';
                    if (r['比较法因素描述表']) all['比较法因素描述表'] = '表格';
                    if (r['比较法因素指数表']) all['比较法因素指数表'] = '表格';
                    if (r['比较法修正系数表']) all['比较法修正系数表'] = '表格';
                }
            } catch { /* ignore */ }
        }

        if (all['成本法_土地取得费'] != null) all['成本法测算表'] = '表格';
        if (all['收益法_月租金'] != null) all['收益法测算表'] = '表格';

        try {
            const raw = localStorage.getItem(`smartval:conclusion:${projectId}`);
            if (raw) {
                const c = JSON.parse(raw);
                if (c.finalUnitPrice != null) all['最终估价单价'] = c.finalUnitPrice;
                if (c.finalTotalValue != null) all['最终估价总价'] = c.finalTotalValue;
                if (c.weights) {
                    const parts: string[] = [];
                    const m: Record<string, string> = { 'sales-comp': '比较法', 'cost-approach': '成本法', 'income-approach': '收益法' };
                    for (const [method, w] of Object.entries(c.weights)) {
                        const wv = parseFloat(w as string);
                        if (!isNaN(wv) && wv > 0) parts.push(`${m[method] || method} ${wv}%`);
                    }
                    if (parts.length > 0) all['方法权重汇总'] = parts.join('、');
                }
            }
        } catch { /* ignore */ }

        // 合并项目实时数据（始终是最新的）
    if (liveProjectName != null) all['项目名称'] = liveProjectName;
    if (liveGfa != null) all['建筑面积'] = liveGfa;

    return all;
    // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [projectId, refreshTick, liveGfa, liveProjectName]);

    const groups = useMemo(() => {
        const all = buildGroups(data);
        if (!search.trim()) return all;
        const q = search.trim().toLowerCase();
        return all.map(g => ({
            ...g,
            items: g.items.filter(i =>
                i.label.toLowerCase().includes(q) ||
                i.key.toLowerCase().includes(q)
            ),
        })).filter(g => g.items.length > 0);
    }, [data, search]);

    const onInsert = (item: DataItem) => {
        if (!editor) return;
        const placeholder = `{{${item.key}}}`;

        // 始终插 {{key}}，显示值模式下同一链中立即解析为值
        editor.chain().focus()
            .insertContent(item.isBlock ? `<p>${placeholder}</p>` : placeholder)
            .run();

        if (!showPlaceholders) {
            // 显示值模式：即刻把 {{key}} 替换为值，无跳转
            editor.commands.livePHResolve();
        }
    };

    const handleCopy = (text: string) => {
        navigator.clipboard.writeText(`{{${text}}}`);
        setCopied(text);
        setTimeout(() => setCopied(null), 1500);
    };

    const toggleExpand = (name: string) => {
        setExpanded(prev => ({ ...prev, [name]: !prev[name] }));
    };

    const allGroups = useMemo(() => buildGroups(data), [data]);
    const hasData = allGroups.length > 0;

    return (
        <div className="flex flex-col h-full">
            {/* 顶部提示 */}
            <div className="px-4 py-3 border-b shrink-0">
                <div className="flex items-center gap-2 mb-1">
                    <Copy className="h-4 w-4 text-blue-600" />
                    <h3 className="text-sm font-bold text-slate-700">数据源</h3>
                </div>
                <p className="text-xs text-muted-foreground">
                    点击字段插入到编辑器光标位置
                </p>
            </div>

            {!hasData ? (
                <div className="flex-1 flex items-center justify-center p-4">
                    <div className="text-center">
                        <p className="text-xs text-slate-400">尚无测算数据。</p>
                        <p className="text-[10px] text-slate-400 mt-1">请在各估价方法页面保存测算结果。</p>
                    </div>
                </div>
            ) : (
                <>
                    {/* 搜索框 */}
                    <div className="px-3 py-2 border-b shrink-0">
                        <input
                            type="text"
                            value={search}
                            onChange={e => setSearch(e.target.value)}
                            placeholder="搜索字段..."
                            className="w-full h-8 text-xs px-2.5 rounded-md border border-slate-200 bg-slate-50 outline-none focus:border-blue-400 focus:bg-white transition-colors"
                        />
                    </div>

                    {/* 数据列表 */}
                    <div className="flex-1 overflow-y-auto">
                        {groups.length === 0 ? (
                            <div className="p-6 text-center">
                                <p className="text-xs text-slate-400">无匹配结果</p>
                                <p className="text-[10px] text-slate-400 mt-1">换个关键词试试</p>
                            </div>
                        ) : (
                            groups.map(group => {
                                const isExp = search.trim() ? true : expanded[group.name] === true;
                                return (
                                    <div key={group.name} className="border-b border-slate-100 last:border-b-0">
                                        <button
                                            type="button"
                                            onClick={() => toggleExpand(group.name)}
                                            className="flex items-center gap-1.5 w-full px-4 py-2.5 text-left hover:bg-slate-50 transition-colors"
                                        >
                                            {isExp ? <ChevronDown className="h-3.5 w-3.5 text-slate-400" /> : <ChevronRight className="h-3.5 w-3.5 text-slate-400" />}
                                            <span className="text-sm font-semibold text-slate-600">{group.name}</span>
                                            <span className="text-xs text-slate-400 ml-auto">{group.items.length} 项</span>
                                        </button>
                                        {isExp && (
                                            <div className="pb-1">
                                                {group.items.map(item => (
                                                    <div
                                                        key={item.key}
                                                        className="group flex items-center justify-between px-4 py-1.5 hover:bg-blue-50/50 cursor-pointer transition-colors"
                                                        onClick={() => onInsert(item)}
                                                        title={showPlaceholders ? `插入: {{${item.key}}}` : `插入: ${String(item.value ?? '')}`}
                                                    >
                                                        <div className="flex-1 min-w-0 mr-2">
                                                            <p className="text-xs font-medium text-slate-700 truncate">{item.label}</p>
                                                            <p className="text-[11px] font-mono text-slate-400 truncate">
                                                                {item.isBlock ? '📊 表格块' : fmtPreview(item.value)}
                                                            </p>
                                                        </div>
                                                        <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity shrink-0">
                                                            <button type="button" onClick={(e) => { e.stopPropagation(); handleCopy(item.key); }}
                                                                className="p-1 rounded hover:bg-blue-100 text-slate-400 hover:text-blue-600 transition-colors" title="复制占位符">
                                                                {copied === item.key ? <span className="text-[9px] text-emerald-500">✓</span> : <Copy className="h-3 w-3" />}
                                                            </button>
                                                            <button type="button" onClick={(e) => { e.stopPropagation(); onInsert(item); }}
                                                                className="p-1 rounded hover:bg-blue-100 text-slate-400 hover:text-blue-600 transition-colors" title="插入到编辑器">
                                                                <Plus className="h-3 w-3" />
                                                            </button>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </div>
                                );
                            })
                        )}
                    </div>

                    {/* 底部提示 */}
                    <div className="px-4 py-2.5 border-t bg-slate-50 shrink-0">
                        <p className="text-[10px] text-muted-foreground">
                            点击字段直接插入数值，长按/右键可复制占位符
                        </p>
                    </div>
                </>
            )}
        </div>
    );
}
