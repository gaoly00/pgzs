'use client';

import { useState, useMemo, useCallback, useEffect } from 'react';
import { useSmartValStore } from '@/store';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
    CheckCircle2,
    TrendingUp,
    Calculator,
    BarChart3,
    Save,
    Loader2,
    Landmark,
    MapPin,
} from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { VALUATION_METHODS, type ValuationMethodKey } from '@/types';
import { apiPatch, apiPost } from '@/lib/api-client';
import { toast } from 'sonner';

interface Props {
    projectId: string;
}

// 方法对应的图标和颜色
const METHOD_UI: Record<string, { icon: typeof BarChart3; color: string; gradient: string }> = {
    'sales-comp': { icon: BarChart3, color: 'text-blue-600', gradient: 'from-blue-500 to-cyan-500' },
    'cost-approach': { icon: Calculator, color: 'text-emerald-600', gradient: 'from-emerald-500 to-teal-500' },
    'income-approach': { icon: TrendingUp, color: 'text-amber-600', gradient: 'from-amber-500 to-yellow-500' },
    'hypothetical-dev': { icon: Landmark, color: 'text-pink-600', gradient: 'from-pink-500 to-rose-500' },
    'benchmark-land-price': { icon: MapPin, color: 'text-indigo-600', gradient: 'from-indigo-500 to-purple-500' },
    'residual-method': { icon: Calculator, color: 'text-rose-600', gradient: 'from-rose-500 to-red-500' },
    'land-sales-comp': { icon: BarChart3, color: 'text-blue-600', gradient: 'from-blue-500 to-cyan-500' },
    'land-income': { icon: TrendingUp, color: 'text-amber-600', gradient: 'from-amber-500 to-yellow-500' },
    'cost-approach-land': { icon: Calculator, color: 'text-emerald-600', gradient: 'from-emerald-500 to-teal-500' },
};

// 方法 key → localStorage :result key 映射
const METHOD_STORAGE_MAP: Record<string, string> = {
    'sales-comp': 'market-approach',
    'cost-approach': 'cost-approach',
    'income-approach': 'income-approach',
};

interface MethodResult {
    method: ValuationMethodKey;
    label: string;
    unitPrice: number | null;
    totalValue: number | null;
    hasData: boolean;
}

export function ConclusionDashboard({ projectId }: Props) {
    const project = useSmartValStore((s) => s.projects.find((p) => p.id === projectId));
    const updateConclusion = useSmartValStore((s) => s.updateConclusion);

    const [saving, setSaving] = useState(false);
    const [weights, setWeights] = useState<Record<string, string>>({});
    const [resultsMap, setResultsMap] = useState<Record<string, Record<string, unknown>>>({});

    // 从 localStorage 读取各方法结果
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const map: Record<string, any> = {};
        for (const [, storageSlug] of Object.entries(METHOD_STORAGE_MAP)) {
            try {
                const raw = localStorage.getItem(`smartval:${storageSlug}:${projectId}:result`);
                if (raw) map[storageSlug] = JSON.parse(raw);
            } catch { /* ignore */ }
        }
        setResultsMap(map);
    }, [projectId]);

    const gfa = project?.basicInfo?.certificate?.buildingArea ?? project?.gfa ?? 0;

    // 各方法结果汇总 — 从 localStorage 读取真实数据
    const methodResults = useMemo((): MethodResult[] => {
        if (!project) return [];
        const methods = project.valuationMethods || [];
        const results: MethodResult[] = [];

        for (const method of methods) {
            if (method === 'basic-info' || method === 'conclusion') continue;

            const label = VALUATION_METHODS[method] || method;
            const storageSlug = METHOD_STORAGE_MAP[method];
            const data = storageSlug ? resultsMap[storageSlug] : null;

            let unitPrice: number | null = null;
            let totalValue: number | null = null;
            let hasData = false;

            if (data) {
                if (method === 'income-approach') {
                    unitPrice = typeof data['收益法_估价对象单价'] === 'number' ? data['收益法_估价对象单价']
                        : typeof data.totalUnitPrice === 'number' ? data.totalUnitPrice : null;
                    totalValue = typeof data['收益法_估价对象总价'] === 'number' ? data['收益法_估价对象总价']
                        : typeof data.totalValue === 'number' ? data.totalValue : null;
                } else if (method === 'cost-approach') {
                    unitPrice = typeof data['成本法_重置成新单价'] === 'number' ? data['成本法_重置成新单价']
                        : typeof data.unitPrice === 'number' ? data.unitPrice : null;
                    totalValue = typeof data['成本法_重置成新总价'] === 'number' ? data['成本法_重置成新总价']
                        : typeof data.totalValue === 'number' ? data.totalValue : null;
                } else if (method === 'sales-comp') {
                    unitPrice = typeof data['比较法_最终单价'] === 'number' ? data['比较法_最终单价']
                        : typeof data.unitPrice === 'number' ? data.unitPrice : null;
                } else {
                    unitPrice = typeof data.unitPrice === 'number' ? data.unitPrice : null;
                    totalValue = typeof data.totalValue === 'number' ? data.totalValue : null;
                }

                // 如果只有单价没有总价，用建筑面积推算
                if (unitPrice !== null && totalValue === null && gfa > 0) {
                    totalValue = unitPrice * gfa;
                }
                // 如果只有总价没有单价
                if (totalValue !== null && unitPrice === null && gfa > 0) {
                    unitPrice = totalValue / gfa;
                }

                hasData = unitPrice !== null || totalValue !== null;
            }

            results.push({ method, label, unitPrice, totalValue, hasData });
        }
        return results;
    }, [project, resultsMap, gfa]);

    // 最终估价结果 — 加权平均
    const finalResult = useMemo(() => {
        let totalWeightedPrice = 0;
        let totalWeight = 0;

        for (const r of methodResults) {
            if (!r.hasData || r.unitPrice == null) continue;
            const w = parseFloat(weights[r.method]);
            if (isNaN(w) || w <= 0) continue;
            totalWeightedPrice += r.unitPrice * w;
            totalWeight += w;
        }

        if (totalWeight === 0) {
            // 无权重时取第一个有数据的方法
            const first = methodResults.find(r => r.hasData);
            return {
                unitPrice: first?.unitPrice ?? null,
                totalValue: first?.totalValue ?? null,
            };
        }

        const unitPrice = totalWeightedPrice / totalWeight;
        return {
            unitPrice,
            totalValue: unitPrice * gfa,
        };
    }, [methodResults, weights, gfa]);

    // 保存
    const handleSave = useCallback(async () => {
        if (!project) return;
        setSaving(true);
        try {
            // 保存结论数据到 localStorage 供报告系统使用
            localStorage.setItem(`smartval:conclusion:${projectId}`, JSON.stringify({
                weights,
                finalUnitPrice: finalResult.unitPrice,
                finalTotalValue: finalResult.totalValue,
                gfa,
            }));

            const result = await apiPatch(`/api/projects/${projectId}`, {
                salesResult: {
                    unitPrice: finalResult.unitPrice,
                    totalValue: finalResult.totalValue,
                    weights,
                    gfa,
                },
            });
            if (result.ok) {
                updateConclusion(projectId, {
                    salesResult: {
                        unitPrice: finalResult.unitPrice,
                        totalValue: finalResult.totalValue,
                    },
                });
                toast.success('已保存');
                const wParts: string[] = [];
                for (const [m, w] of Object.entries(weights)) {
                    const wv = parseFloat(w);
                    if (!isNaN(wv) && wv > 0) {
                        const lm: Record<string, string> = { 'sales-comp': '比较法', 'cost-approach': '成本法', 'income-approach': '收益法' };
                        wParts.push(`${lm[m] || m}${wv}%`);
                    }
                }
                apiPost(`/api/projects/${projectId}/audit-logs`, {
                    action: 'conclusion.save',
                    details: `估价结论 — 最终单价: ¥${(finalResult.unitPrice ?? 0).toFixed(0)}/㎡, 总价: ${((finalResult.totalValue ?? 0) / 10000).toFixed(2)} 万元${wParts.length > 0 ? ', 权重: ' + wParts.join('、') : ''}`,
                }).catch(() => {});
            } else {
                toast.error('保存失败');
            }
        } catch {
            toast.error('保存失败');
        } finally {
            setSaving(false);
        }
    }, [project, projectId, weights, finalResult, gfa]);

    // 格式化总价
    const fmtTotal = (v: number) => v >= 10000 ? `${(v / 10000).toFixed(2)}万` : formatCurrency(v);

    if (!project) {
        return (
            <div className="flex items-center justify-center h-full">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
        );
    }

    return (
        <div className="h-full overflow-auto bg-background">
            <div className="px-8 py-5 space-y-4">
                {/* 页面标题 */}
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground card-shadow">
                            <CheckCircle2 className="h-5 w-5" />
                        </div>
                        <div>
                            <h1 className="page-heading">估价结论</h1>
                            <p className="page-subheading">综合各方法结果，确定最终估价</p>
                        </div>
                    </div>
                    <Button
                        onClick={handleSave}
                        disabled={saving}
                        className="bg-primary hover:bg-primary/90 text-primary-foreground shadow-sm card-shadow"
                    >
                        {saving ? (
                            <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        ) : (
                            <Save className="h-4 w-4 mr-2" />
                        )}
                        保存结论
                    </Button>
                </div>

                {/* 各方法结果汇总 */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <BarChart3 className="h-4 w-4 text-blue-600" />
                            各估价方法结果汇总
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        {methodResults.length === 0 ? (
                            <p className="text-sm text-muted-foreground py-4 text-center">
                                暂无已启用的估价方法
                            </p>
                        ) : (
                            <div className="space-y-3">
                                {methodResults.map((result) => {
                                    const ui = METHOD_UI[result.method] || METHOD_UI['sales-comp'];
                                    const IconComp = ui.icon;
                                    return (
                                        <div
                                            key={result.method}
                                            className={`flex items-center justify-between p-4 rounded-lg border transition-colors ${
                                                result.hasData
                                                    ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                                                    : 'border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30'
                                            }`}
                                        >
                                            <div className="flex items-center gap-3 w-44 shrink-0">
                                                <div className={`flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br ${ui.gradient} text-white`}>
                                                    <IconComp className="h-4 w-4" />
                                                </div>
                                                <div>
                                                    <p className="text-sm font-medium">{result.label}</p>
                                                    <Badge
                                                        variant="outline"
                                                        className={`text-[10px] mt-0.5 ${
                                                            result.hasData
                                                                ? 'text-emerald-600 border-emerald-200 bg-emerald-50 dark:text-emerald-400 dark:border-emerald-800 dark:bg-emerald-950/50'
                                                                : 'text-slate-400 border-slate-200 dark:text-slate-500 dark:border-slate-700'
                                                        }`}
                                                    >
                                                        {result.hasData ? '有数据' : '未填写'}
                                                    </Badge>
                                                </div>
                                            </div>
                                            <div className="flex-1 grid grid-cols-3 items-center">
                                                <div className="text-center">
                                                    <p className="text-sm text-muted-foreground">单价</p>
                                                    <p className="text-base font-bold font-mono">
                                                        {result.hasData ? `¥${formatCurrency(result.unitPrice ?? 0)}` : '—'}
                                                        {result.hasData && <span className="text-xs text-muted-foreground font-normal ml-0.5">/㎡</span>}
                                                    </p>
                                                </div>
                                                <div className="text-center">
                                                    <p className="text-sm text-muted-foreground">总价</p>
                                                    <p className="text-base font-bold font-mono">
                                                        {result.hasData ? `¥${fmtTotal(result.totalValue ?? 0)}` : '—'}
                                                    </p>
                                                </div>
                                                <div className="text-center">
                                                    <p className="text-sm text-muted-foreground">权重</p>
                                                    <div className="flex items-center justify-center gap-1">
                                                        <input
                                                            value={weights[result.method] ?? ''}
                                                            onChange={e => setWeights(prev => ({ ...prev, [result.method]: e.target.value }))}
                                                            placeholder="—"
                                                            className="w-16 text-center font-mono text-base font-bold bg-transparent outline-none border-b border-dashed border-slate-300 focus:border-slate-500"
                                                        />
                                                        <span className="text-xs text-muted-foreground">%</span>
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* 最终估价结果 */}
                <Card className="border-2 border-primary/20 dark:border-primary/30 bg-gradient-to-br from-primary/5 to-primary/10 dark:from-primary/10 dark:to-primary/5 card-shadow">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2 text-primary">
                            <CheckCircle2 className="h-4 w-4" />
                            最终估价结果
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div className="p-4 rounded-lg bg-white/80 dark:bg-slate-900/50 border border-primary/10 dark:border-primary/20">
                                <p className="text-xs text-muted-foreground mb-1">估价单价</p>
                                <p className="text-2xl font-bold text-primary">
                                    {finalResult.unitPrice !== null
                                        ? `¥${formatCurrency(finalResult.unitPrice)}`
                                        : '—'}
                                </p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">元/㎡</p>
                            </div>
                            <div className="p-4 rounded-lg bg-white/80 dark:bg-slate-900/50 border border-primary/10 dark:border-primary/20">
                                <p className="text-xs text-muted-foreground mb-1">估价总价</p>
                                <p className="text-2xl font-bold text-primary">
                                    {finalResult.totalValue !== null
                                        ? `¥${fmtTotal(finalResult.totalValue)}`
                                        : '—'}
                                </p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">元</p>
                            </div>
                            <div className="p-4 rounded-lg bg-white/80 dark:bg-slate-900/50 border border-primary/10 dark:border-primary/20">
                                <p className="text-xs text-muted-foreground mb-1">建筑面积</p>
                                <p className="text-2xl font-bold">
                                    {gfa > 0
                                        ? gfa.toLocaleString('zh-CN')
                                        : '—'}
                                </p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">㎡</p>
                            </div>
                        </div>
                    </CardContent>
                </Card>

            </div>
        </div>
    );
}
