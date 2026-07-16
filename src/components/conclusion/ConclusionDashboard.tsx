'use client';

import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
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

const WEIGHT_TOLERANCE = 0.01;
const METHOD_WEIGHT_LABELS: Record<string, string> = {
    'sales-comp': '比较法',
    'cost-approach': '成本法',
    'income-approach': '收益法',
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
    const [weightsTouched, setWeightsTouched] = useState(false);
    const [resultsMap, setResultsMap] = useState<Record<string, Record<string, unknown>>>({});
    const weightInitKeyRef = useRef('');

    // 从 localStorage 读取各方法结果
    useEffect(() => {
        if (typeof window === 'undefined') return;
        const map: Record<string, any> = {};
        for (const [method, storageSlug] of Object.entries(METHOD_STORAGE_MAP)) {
            try {
                const keys = method === 'sales-comp'
                    ? [
                        `smartval:${storageSlug}:${projectId}:result`,
                        `smartval:${storageSlug}:v4:${projectId}:result`,
                    ]
                    : [`smartval:${storageSlug}:${projectId}:result`];
                const raw = keys.map((key) => localStorage.getItem(key)).find(Boolean);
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
            const persistedSalesResult = project.salesResult;

            let unitPrice: number | null = null;
            let totalValue: number | null = null;
            let hasData = false;

            if (
                method === 'sales-comp'
                && persistedSalesResult?.method === 'sales-comp'
                && (
                    typeof persistedSalesResult.unitPrice === 'number'
                    || typeof persistedSalesResult.totalValue === 'number'
                )
            ) {
                unitPrice = typeof persistedSalesResult.unitPrice === 'number'
                    ? persistedSalesResult.unitPrice
                    : null;
                totalValue = typeof persistedSalesResult.totalValue === 'number'
                    ? persistedSalesResult.totalValue
                    : null;

                const salesArea = typeof persistedSalesResult.buildingArea === 'number' && persistedSalesResult.buildingArea > 0
                    ? persistedSalesResult.buildingArea
                    : gfa;
                if (unitPrice !== null && totalValue === null && salesArea > 0) {
                    totalValue = unitPrice * salesArea;
                }
                if (totalValue !== null && unitPrice === null && salesArea > 0) {
                    unitPrice = totalValue / salesArea;
                }

                hasData = unitPrice !== null || totalValue !== null;
            } else if (data) {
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

    const activeMethodResults = useMemo(
        () => methodResults.filter((r) => r.hasData && r.unitPrice !== null),
        [methodResults],
    );

    const hasSavedWeights = useMemo(() => {
        const savedWeights = project?.valuationConclusion?.methodWeights ?? {};
        return Object.keys(savedWeights).length > 0;
    }, [project?.valuationConclusion?.methodWeights]);

    const buildDefaultWeights = useCallback((activeResults: MethodResult[]) => {
        if (activeResults.length === 0) return {};
        if (activeResults.length === 1) {
            return { [activeResults[0].method]: '100' };
        }

        const base = Math.floor((100 / activeResults.length) * 100) / 100;
        let used = 0;
        return activeResults.reduce<Record<string, string>>((acc, result, index) => {
            const value = index === activeResults.length - 1
                ? Number((100 - used).toFixed(2))
                : base;
            used += value;
            acc[result.method] = value.toFixed(2).replace(/\.?0+$/, '');
            return acc;
        }, {});
    }, []);

    useEffect(() => {
        if (!project) return;
        const activeKey = activeMethodResults.map((r) => r.method).join('|');
        const savedUpdatedAt = project.valuationConclusion?.updatedAt ?? '';
        const initKey = `${projectId}:${activeKey}:${savedUpdatedAt}:${hasSavedWeights ? 'saved' : 'default'}`;
        if (weightInitKeyRef.current === initKey) return;

        if (hasSavedWeights) {
            const savedWeights = project.valuationConclusion?.methodWeights ?? {};
            setWeights(Object.fromEntries(
                Object.entries(savedWeights).map(([method, value]) => [method, String(value)]),
            ));
        } else {
            setWeights(buildDefaultWeights(activeMethodResults));
        }
        setWeightsTouched(false);
        weightInitKeyRef.current = initKey;
    }, [project, projectId, activeMethodResults, hasSavedWeights, buildDefaultWeights]);

    const weightSummary = useMemo(() => {
        const parsedWeights = activeMethodResults.reduce<Record<string, number>>((acc, result) => {
            const value = Number(weights[result.method]);
            acc[result.method] = Number.isFinite(value) ? value : 0;
            return acc;
        }, {});
        const totalWeight = Object.values(parsedWeights).reduce((sum, value) => sum + value, 0);
        return {
            parsedWeights,
            totalWeight,
            isValid: Math.abs(totalWeight - 100) < WEIGHT_TOLERANCE,
        };
    }, [activeMethodResults, weights]);

    const useDefaultEqualCalculation = !weightsTouched
        && (!hasSavedWeights || project?.valuationConclusion?.weightMode === 'default-equal');

    const validatedFinalResult = useMemo(() => {
        if (activeMethodResults.length === 0) {
            return { unitPrice: null, totalValue: null, totalValueWan: null };
        }

        const unitPrice = useDefaultEqualCalculation
            ? activeMethodResults.reduce((sum, result) => sum + (result.unitPrice ?? 0), 0) / activeMethodResults.length
            : weightSummary.isValid
                ? activeMethodResults.reduce((sum, result) => {
                    const weight = weightSummary.parsedWeights[result.method] ?? 0;
                    return sum + (result.unitPrice ?? 0) * weight / 100;
                }, 0)
                : null;

        const totalValue = unitPrice !== null && gfa > 0 ? unitPrice * gfa : null;
        return {
            unitPrice,
            totalValue,
            totalValueWan: totalValue !== null ? totalValue / 10000 : null,
        };
    }, [activeMethodResults, useDefaultEqualCalculation, weightSummary, gfa]);

    // 保存
    const handleSave = useCallback(async () => {
        if (!project) return;
        if (activeMethodResults.length === 0) {
            toast.error('暂无有效估价方法结果，无法保存结论');
            return;
        }
        if (!weightSummary.isValid) {
            toast.error(`当前有效估价方法权重合计为 ${weightSummary.totalWeight.toFixed(2).replace(/\.?0+$/, '')}%，请调整为 100% 后再保存结论。`);
            return;
        }
        if (validatedFinalResult.unitPrice === null || validatedFinalResult.totalValue === null) {
            toast.error(gfa > 0 ? '最终估价结果待补充' : '建筑面积待补充，无法保存结论');
            return;
        }
        setSaving(true);
        try {
            const methodWeights = activeMethodResults.reduce<Record<string, number>>((acc, result) => {
                acc[result.method] = weightSummary.parsedWeights[result.method] ?? 0;
                return acc;
            }, {});
            const valuationConclusion = {
                methodWeights,
                finalUnitPrice: validatedFinalResult.unitPrice,
                finalTotalPrice: validatedFinalResult.totalValue,
                finalTotalPriceWan: validatedFinalResult.totalValueWan,
                buildingArea: gfa > 0 ? gfa : null,
                activeMethods: activeMethodResults.map((result) => result.method),
                weightMode: useDefaultEqualCalculation ? 'default-equal' as const : 'manual' as const,
                updatedAt: new Date().toISOString(),
            };
            const result = await apiPatch(`/api/projects/${projectId}`, {
                valuationConclusion,
            });
            if (result.ok) {
                updateConclusion(projectId, valuationConclusion);
                toast.success('已保存');
                const wParts: string[] = [];
                for (const [method, weight] of Object.entries(methodWeights)) {
                    if (weight > 0) {
                        wParts.push(`${METHOD_WEIGHT_LABELS[method] || method}${weight}%`);
                    }
                }
                apiPost(`/api/projects/${projectId}/audit-logs`, {
                    action: 'conclusion.save',
                    details: `估价结论 - 最终单价: ${(validatedFinalResult.unitPrice ?? 0).toFixed(2)} 元/㎡, 总价: ${(validatedFinalResult.totalValueWan ?? 0).toFixed(2)} 万元${wParts.length > 0 ? ', 权重: ' + wParts.join('、') : ''}`,
                }).catch(() => {});
            } else {
                toast.error('保存失败');
            }
        } catch {
            toast.error('保存失败');
        } finally {
            setSaving(false);
        }
    }, [project, projectId, gfa, updateConclusion, activeMethodResults, weightSummary, validatedFinalResult, useDefaultEqualCalculation]);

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
                    <div>
                        <h1 className="text-lg font-semibold text-foreground tracking-tight">估价结论</h1>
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
                                                            onChange={e => {
                                                                setWeightsTouched(true);
                                                                setWeights(prev => ({ ...prev, [result.method]: e.target.value }));
                                                            }}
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
                            <div className="order-2 p-4 rounded-lg bg-white/80 dark:bg-slate-900/50 border border-primary/10 dark:border-primary/20">
                                <p className="text-xs text-muted-foreground mb-1">估价单价</p>
                                <p className="text-2xl font-bold text-primary">
                                    {validatedFinalResult.unitPrice !== null
                                        ? `¥${formatCurrency(validatedFinalResult.unitPrice)}`
                                        : '—'}
                                </p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">元/㎡</p>
                            </div>
                            <div className="order-1 p-4 rounded-lg bg-white/80 dark:bg-slate-900/50 border border-primary/10 dark:border-primary/20">
                                <p className="text-xs text-muted-foreground mb-1">估价总价</p>
                                <p className="text-2xl font-bold text-primary">
                                    {validatedFinalResult.totalValue !== null
                                        ? `¥${fmtTotal(validatedFinalResult.totalValue)}`
                                        : '—'}
                                </p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">元</p>
                            </div>
                            <div className="order-3 p-4 rounded-lg bg-white/80 dark:bg-slate-900/50 border border-primary/10 dark:border-primary/20">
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
