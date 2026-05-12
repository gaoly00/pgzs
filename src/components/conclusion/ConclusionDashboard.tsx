'use client';

import { useState, useMemo, useCallback } from 'react';
import { useSmartValStore } from '@/store';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import {
    CheckCircle2,
    TrendingUp,
    Calculator,
    BarChart3,
    Save,
    FileText,
    Loader2,
    Landmark,
    MapPin,
} from 'lucide-react';
import { formatCurrency } from '@/lib/format';
import { VALUATION_METHODS, type ValuationMethodKey } from '@/types';
import { apiPatch } from '@/lib/api-client';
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
    const [manualUnitPrice, setManualUnitPrice] = useState('');
    const [manualReason, setManualReason] = useState('');

    // 从各方法的 sheetData 提取结果
    const methodResults = useMemo((): MethodResult[] => {
        if (!project) return [];

        const methods = project.valuationMethods || [];
        const results: MethodResult[] = [];

        for (const method of methods) {
            // 跳过非估价方法
            if (method === 'basic-info' || method === 'conclusion') continue;

            const label = VALUATION_METHODS[method] || method;
            const sheetData = project.sheetData?.[method];
            const hasData = !!(sheetData && Array.isArray(sheetData) && sheetData.length > 0 &&
                sheetData.some((s: any) => s.celldata?.length > 0));

            // 尝试从 extractedMetrics 获取（如果这个方法的数据被绑定过）
            // extractedMetrics 是跨方法共享的，由最后一次保存的方法填充
            const metrics = project.extractedMetrics || {};
            const unitPrice = typeof metrics['subject_value_unit'] === 'number' ? metrics['subject_value_unit'] : null;
            const totalValue = typeof metrics['subject_value_total'] === 'number' ? metrics['subject_value_total'] : null;

            results.push({
                method,
                label,
                unitPrice: hasData ? unitPrice : null,
                totalValue: hasData ? totalValue : null,
                hasData,
            });
        }

        return results;
    }, [project]);

    // 当前选中的结论方法
    const conclusion = project?.conclusion ?? { selectedMethod: 'salesComp' as const, manualUnitPrice: null, manualReason: '' };

    // 计算最终估价结果
    const finalResult = useMemo(() => {
        if (!project) return { unitPrice: null as number | null, totalValue: null as number | null };

        if (conclusion.selectedMethod === 'manual') {
            const up = conclusion.manualUnitPrice;
            const gfa = project.gfa ?? 0;
            return {
                unitPrice: up,
                totalValue: up !== null ? up * gfa : null,
            };
        }

        // 从 extractedMetrics 获取
        const metrics = project.extractedMetrics || {};
        return {
            unitPrice: typeof metrics['subject_value_unit'] === 'number' ? metrics['subject_value_unit'] : null,
            totalValue: typeof metrics['subject_value_total'] === 'number' ? metrics['subject_value_total'] : null,
        };
    }, [project, conclusion]);

    // 保存结论
    const handleSave = useCallback(async () => {
        if (!project) return;
        setSaving(true);

        try {
            // 更新本地 Store
            if (conclusion.selectedMethod === 'manual') {
                const price = manualUnitPrice ? parseFloat(manualUnitPrice) : null;
                updateConclusion(projectId, {
                    manualUnitPrice: price,
                    manualReason: manualReason,
                });
            }

            // 同步到服务器
            const result = await apiPatch(`/api/projects/${projectId}`, {
                conclusion: {
                    ...conclusion,
                    ...(conclusion.selectedMethod === 'manual' ? {
                        manualUnitPrice: manualUnitPrice ? parseFloat(manualUnitPrice) : null,
                        manualReason: manualReason,
                    } : {}),
                },
            });

            if (result.ok) {
                toast.success('估价结论已保存');
            } else {
                toast.error('保存失败');
            }
        } catch {
            toast.error('保存失败');
        } finally {
            setSaving(false);
        }
    }, [project, projectId, conclusion, manualUnitPrice, manualReason, updateConclusion]);

    if (!project) {
        return (
            <div className="flex items-center justify-center h-full">
                <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
            </div>
        );
    }

    const methodsWithData = methodResults.filter(r => r.hasData);

    return (
        <div className="h-full overflow-auto">
            <div className="w-full px-6 py-6 space-y-6">
                {/* 页面标题 */}
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-purple-500 text-white shadow-lg shadow-violet-500/20">
                            <CheckCircle2 className="h-5 w-5" />
                        </div>
                        <div>
                            <h2 className="text-xl font-bold tracking-tight">估价结论</h2>
                            <p className="text-sm text-muted-foreground">综合各方法结果，确定最终估价</p>
                        </div>
                    </div>
                    <Button
                        onClick={handleSave}
                        disabled={saving}
                        className="bg-gradient-to-r from-violet-600 to-purple-600 hover:from-violet-700 hover:to-purple-700 text-white shadow-lg shadow-violet-600/25"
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
                                            className={`flex items-center justify-between p-3 rounded-lg border transition-colors ${
                                                result.hasData
                                                    ? 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900'
                                                    : 'border-dashed border-slate-200 dark:border-slate-700 bg-slate-50/50 dark:bg-slate-900/30'
                                            }`}
                                        >
                                            <div className="flex items-center gap-3">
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
                                            <div className="text-right">
                                                {result.unitPrice !== null ? (
                                                    <>
                                                        <p className="text-sm font-semibold">
                                                            ¥{formatCurrency(result.unitPrice)} /㎡
                                                        </p>
                                                        {result.totalValue !== null && (
                                                            <p className="text-xs text-muted-foreground">
                                                                总价 ¥{result.totalValue >= 10000
                                                                    ? `${(result.totalValue / 10000).toFixed(2)}万`
                                                                    : formatCurrency(result.totalValue)}
                                                            </p>
                                                        )}
                                                    </>
                                                ) : (
                                                    <p className="text-sm text-muted-foreground">—</p>
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </CardContent>
                </Card>

                {/* 结论选择 */}
                <Card>
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2">
                            <FileText className="h-4 w-4 text-purple-600" />
                            选择最终采纳方案
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="space-y-4">
                        <RadioGroup
                            value={conclusion.selectedMethod}
                            onValueChange={(v) => updateConclusion(projectId, { selectedMethod: v as any })}
                            className="space-y-3"
                        >
                            {/* 比较法 */}
                            <label className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                conclusion.selectedMethod === 'salesComp'
                                    ? 'border-blue-300 bg-blue-50/50 dark:bg-blue-900/20 ring-1 ring-blue-200'
                                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}>
                                <RadioGroupItem value="salesComp" />
                                <div className="flex-1">
                                    <p className="text-sm font-medium">采纳比较法/主方法结果</p>
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                        使用工作簿中绑定的 extractedMetrics 作为最终估价
                                    </p>
                                </div>
                                {finalResult.unitPrice !== null && conclusion.selectedMethod !== 'manual' && (
                                    <span className="text-sm font-semibold text-blue-600">
                                        ¥{formatCurrency(finalResult.unitPrice)}/㎡
                                    </span>
                                )}
                            </label>

                            {/* 成本法 */}
                            <label className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                conclusion.selectedMethod === 'cost'
                                    ? 'border-emerald-300 bg-emerald-50/50 dark:bg-emerald-900/20 ring-1 ring-emerald-200'
                                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}>
                                <RadioGroupItem value="cost" />
                                <div className="flex-1">
                                    <p className="text-sm font-medium">采纳成本法结果</p>
                                    <p className="text-xs text-muted-foreground mt-0.5">
                                        使用成本法计算的重置成本作为最终估价
                                    </p>
                                </div>
                            </label>

                            {/* 手动输入 */}
                            <label className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-all ${
                                conclusion.selectedMethod === 'manual'
                                    ? 'border-purple-300 bg-purple-50/50 dark:bg-purple-900/20 ring-1 ring-purple-200'
                                    : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                            }`}>
                                <RadioGroupItem value="manual" className="mt-0.5" />
                                <div className="flex-1 space-y-3">
                                    <div>
                                        <p className="text-sm font-medium">手动输入估价结果</p>
                                        <p className="text-xs text-muted-foreground mt-0.5">
                                            由估价师直接确定最终单价
                                        </p>
                                    </div>
                                    {conclusion.selectedMethod === 'manual' && (
                                        <div className="space-y-3">
                                            <div>
                                                <Label className="text-xs">单价（元/㎡）</Label>
                                                <Input
                                                    type="number"
                                                    placeholder="请输入单价"
                                                    value={manualUnitPrice || (conclusion.manualUnitPrice?.toString() ?? '')}
                                                    onChange={(e) => setManualUnitPrice(e.target.value)}
                                                    className="mt-1 h-9"
                                                />
                                            </div>
                                            <div>
                                                <Label className="text-xs">取值理由</Label>
                                                <Textarea
                                                    placeholder="请说明手动取值的理由..."
                                                    value={manualReason || conclusion.manualReason}
                                                    onChange={(e) => setManualReason(e.target.value)}
                                                    className="mt-1 min-h-[80px] text-sm"
                                                />
                                            </div>
                                        </div>
                                    )}
                                </div>
                            </label>
                        </RadioGroup>
                    </CardContent>
                </Card>

                {/* 最终估价结果 */}
                <Card className="border-2 border-violet-200 dark:border-violet-800 bg-gradient-to-br from-violet-50/50 to-purple-50/50 dark:from-violet-950/20 dark:to-purple-950/20">
                    <CardHeader className="pb-3">
                        <CardTitle className="text-base flex items-center gap-2 text-violet-700 dark:text-violet-400">
                            <CheckCircle2 className="h-4 w-4" />
                            最终估价结果
                        </CardTitle>
                    </CardHeader>
                    <CardContent>
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                            <div className="p-4 rounded-lg bg-white/80 dark:bg-slate-900/50 border border-violet-100 dark:border-violet-800">
                                <p className="text-xs text-muted-foreground mb-1">估价单价</p>
                                <p className="text-2xl font-bold text-violet-700 dark:text-violet-400">
                                    {finalResult.unitPrice !== null
                                        ? `¥${formatCurrency(finalResult.unitPrice)}`
                                        : '—'}
                                </p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">元/㎡</p>
                            </div>
                            <div className="p-4 rounded-lg bg-white/80 dark:bg-slate-900/50 border border-violet-100 dark:border-violet-800">
                                <p className="text-xs text-muted-foreground mb-1">估价总价</p>
                                <p className="text-2xl font-bold text-violet-700 dark:text-violet-400">
                                    {finalResult.totalValue !== null
                                        ? finalResult.totalValue >= 10000
                                            ? `¥${(finalResult.totalValue / 10000).toFixed(2)}万`
                                            : `¥${formatCurrency(finalResult.totalValue)}`
                                        : '—'}
                                </p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">元</p>
                            </div>
                            <div className="p-4 rounded-lg bg-white/80 dark:bg-slate-900/50 border border-violet-100 dark:border-violet-800">
                                <p className="text-xs text-muted-foreground mb-1">建筑面积</p>
                                <p className="text-2xl font-bold">
                                    {project.gfa !== null
                                        ? project.gfa.toLocaleString('zh-CN')
                                        : '—'}
                                </p>
                                <p className="text-[10px] text-muted-foreground mt-0.5">㎡</p>
                            </div>
                        </div>

                        {/* 采纳方法说明 */}
                        <div className="mt-4 p-3 rounded-lg bg-white/60 dark:bg-slate-900/30 border border-violet-100 dark:border-violet-800">
                            <p className="text-xs text-muted-foreground">
                                采纳方案：
                                <span className="font-semibold text-foreground ml-1">
                                    {conclusion.selectedMethod === 'salesComp' && '比较法/主方法结果'}
                                    {conclusion.selectedMethod === 'cost' && '成本法结果'}
                                    {conclusion.selectedMethod === 'manual' && '手动输入'}
                                </span>
                            </p>
                            {conclusion.selectedMethod === 'manual' && (manualReason || conclusion.manualReason) && (
                                <p className="text-xs text-muted-foreground mt-1.5">
                                    理由：{manualReason || conclusion.manualReason}
                                </p>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
