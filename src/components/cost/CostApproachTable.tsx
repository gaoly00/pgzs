'use client';

import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useSmartValStore } from '@/store';
import { Save } from 'lucide-react';
import { apiPost } from '@/lib/api-client';

// ═══════════════════════════════════════════════════════════════
// 类型 — 所有可编辑字段存字符串，计算时解析为数字
// ═══════════════════════════════════════════════════════════════

interface CostState {
    landCost: string;
    landMode: 'manual' | 'benchmark' | 'market-comp' | 'both';
    weightBenchmark: string;
    weightMarketComp: string;
    landTaxRate: string;
    preliminaryFeeRate: string;
    constUnitPrice: string;
    infrastructureRate: string;
    publicFacilitiesRate: string;
    otherEngineeringRate: string;
    devTaxRate: string;
    managementFeeRate: string;
    salesExpenseRate: string;
    devPeriod: string;
    interestRate: string;
    salesTaxOutputRate: string;
    salesTaxInputRate: string;
    profitRate: string;
    depreciationRate: string;
    remarks: Record<string, string>;
}

function defaultCostState(): CostState {
    return {
        landCost: '568.64',
        landMode: 'manual',
        weightBenchmark: '50',
        weightMarketComp: '50',
        landTaxRate: '3.05',
        preliminaryFeeRate: '6.24',
        constUnitPrice: '1400',
        infrastructureRate: '5',
        publicFacilitiesRate: '3.13',
        otherEngineeringRate: '3',
        devTaxRate: '2',
        managementFeeRate: '2',
        salesExpenseRate: '2',
        devPeriod: '1',
        interestRate: '3',
        salesTaxOutputRate: '9',
        salesTaxInputRate: '6',
        profitRate: '10',
        depreciationRate: '73',
        remarks: {
            landAcquisition: '地上楼面熟地价单价 × 地上建筑面积 + 地下楼面熟地价单价 × 地下建筑面积',
            landTax: '契税 3%，印花税 0.05%',
            landSubtotal: '土地取得费 + 税费',
            preliminaryFee: '建筑安装工程费 × (5% - 10%)',
            construction: '建安工程费单价 × 总建筑面积',
            infrastructure: '建筑安装工程费 × (5% - 15%)',
            publicFacilities: '按当地公共配套设施建设费标准或项目实际情况确定',
            otherEngineering: '',
            devTax: '建筑安装工程费 × (2% - 5%)',
            totalDevCost: '土地取得成本 + 开发成本',
            managementFee: '总开发成本 × (2% - 5%)',
            salesExpense: '按开发完成后房地产价值的一定比例计算，一般为 2% - 5%',
            investmentInterest: '土地取得成本 × ((1+年利率)^开发周期 - 1) + 开发成本、管理费、销售费用等按投入期计算利息',
            salesTax: '销项税额 = 房地产重置成本 / (1+9%) × 9%\n进项税额 = 土地成本/(1+9%）×9%+（建筑安装工程费+基础设施建设费及公共配套设施建设费）/（1+9%）×9%+（勘察设计和前期工程费+销售费用）/（1+6%）×6%',
            devProfit: '(土地取得成本 + 开发成本 + 管理费 + 销售费用) × (10% - 35%)',
            replacementPrice: '',
            depreciation: '',
            netPrice: '',
            unitPrice: '单位：元/㎡',
        },
    };
}

// ═══════════════════════════════════════════════════════════════
// 工具
// ═══════════════════════════════════════════════════════════════

function fmt(v: number, d = 2): string {
    return v.toFixed(d);
}

function num(s: string): number {
    const v = parseFloat(s);
    return isNaN(v) ? 0 : v;
}

// ═══════════════════════════════════════════════════════════════
// 组件
// ═══════════════════════════════════════════════════════════════

interface Props { projectId: string; }

export function CostApproachTable({ projectId }: Props) {
    const project = useSmartValStore((s) => s.projects.find((p) => p.id === projectId));
    const storageKey = `smartval:cost-approach:${projectId}`;

    const [saveMsg, setSaveMsg] = useState<string | null>(null);
    const saveMsgTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

    const [state, setState] = useState<CostState>(() => {
        if (typeof window !== 'undefined') {
            try {
                const raw = localStorage.getItem(storageKey);
                if (raw) return { ...defaultCostState(), ...JSON.parse(raw) };
            } catch { /* ignore */ }
        }
        return defaultCostState();
    });

    // ── 撤销栈 ──
    const undoStack = useRef<CostState[]>([]);
    const [undoCount, setUndoCount] = useState(0);

    const pushSnapshot = useCallback(() => {
        undoStack.current.push(JSON.parse(JSON.stringify(state)));
        if (undoStack.current.length > 50) undoStack.current.shift();
        setUndoCount(undoStack.current.length);
    }, [state]);

    const handleUndo = useCallback(() => {
        const snap = undoStack.current.pop();
        if (!snap) return;
        setState(snap);
        setUndoCount(undoStack.current.length);
    }, []);

    // 更新 state
    const up = useCallback((patch: Partial<CostState>) => {
        pushSnapshot();
        setState((p) => ({ ...p, ...patch }));
    }, [pushSnapshot]);

    const upRemark = useCallback((key: string, value: string) => {
        pushSnapshot();
        setState((p) => ({ ...p, remarks: { ...p.remarks, [key]: value } }));
    }, [pushSnapshot]);

    // 保存（用 ref 避免 TDZ：calcs 和 effectiveDepreciationRate 在 handleSave 之后定义）
    const calcsRef = useRef<typeof calcs>(null as any);
    const deprRef = useRef<number>(0);

    const handleSave = useCallback(() => {
        try {
            localStorage.setItem(storageKey, JSON.stringify(state));
            const c = calcsRef.current;
            if (c) {
                const _gfa = project?.basicInfo?.certificate?.buildingArea ?? project?.gfa ?? 0;
                const unitPrice = _gfa > 0 ? (c.netRealEst * 10000) / _gfa : 0;
                const totalValue = c.netRealEst * 10000;
                const fmtW = (v: number) => parseFloat(v.toFixed(2));
                const fmtR = (v: number) => parseFloat(v.toFixed(4));
                const _depr = deprRef.current;

                const resultData: Record<string, number> = {
                    // 基础
                    建筑面积: _gfa,
                    估价对象单价: fmtW(unitPrice),
                    估价对象总价: fmtW(totalValue),

                    // 土地取得成本
                    成本法_土地取得费: fmtW(parseFloat(state.landCost)),
                    成本法_契税税率: fmtR(parseFloat(state.landTaxRate)),
                    成本法_契税: fmtW(c.landTax),
                    成本法_土地小计: fmtW(c.landSubtotal),

                    // 开发成本
                    成本法_建安单价: fmtW(parseFloat(state.constUnitPrice)),
                    成本法_建安总价: fmtW(c.constTotal),
                    成本法_前期费用: fmtW(c.preliminaryFee),
                    成本法_基础设施建设费: fmtW(c.infrastructureFee),
                    成本法_公共配套设施费: fmtW(c.publicFacilitiesFee),
                    成本法_其他工程费: fmtW(c.otherEngineeringFee),
                    成本法_开发期间税费: fmtW(c.devTaxFee),
                    成本法_开发成本小计: fmtW(c.devCostSubtotal),

                    // 参数
                    成本法_前期费率: fmtR(parseFloat(state.preliminaryFeeRate)),
                    成本法_基础设施费率: fmtR(parseFloat(state.infrastructureRate)),
                    成本法_公共配套费率: fmtR(parseFloat(state.publicFacilitiesRate)),
                    成本法_其他工程费率: fmtR(parseFloat(state.otherEngineeringRate)),
                    成本法_开发税费率: fmtR(parseFloat(state.devTaxRate)),

                    // 总开发成本
                    成本法_总开发成本: fmtW(c.totalDevRealEst),

                    // 管理费
                    成本法_管理费率: fmtR(parseFloat(state.managementFeeRate)),
                    成本法_管理费: fmtW(c.mgmtRealEst),

                    // 销售费用
                    成本法_销售费率: fmtR(parseFloat(state.salesExpenseRate)),
                    成本法_销售费用: fmtW(c.salesFeeRealEst),

                    // 投资利息
                    成本法_开发周期: parseFloat(state.devPeriod),
                    成本法_利率: fmtR(parseFloat(state.interestRate)),
                    成本法_投资利息_已知部分: fmtW(c.interestKnownRealEst),
                    成本法_投资利息: fmtW(c.interestKnownRealEst + c.interestVPartRealEst),

                    // 销售税费
                    成本法_销项税率: fmtR(parseFloat(state.salesTaxOutputRate)),
                    成本法_进项税率: fmtR(parseFloat(state.salesTaxInputRate)),
                    成本法_销售税费_已知部分: fmtW(-c.inputTaxKnownRealEst),
                    成本法_销售税费: fmtW(c.salesTaxVPartRealEst - c.inputTaxKnownRealEst),

                    // 开发利润
                    成本法_利润率: fmtR(parseFloat(state.profitRate)),
                    成本法_开发利润_已知部分: fmtW(c.profitKnownRealEst),
                    成本法_开发利润: fmtW(c.profitKnownRealEst + c.profitVPartRealEst),

                    // 重置成本
                    成本法_重置成本: fmtW(c.replacementRealEst),

                    // 折旧
                    成本法_成新度: fmtR(_depr),
                    成本法_折旧额: fmtW(c.depreciationAmount),

                    // 最终
                    成本法_重置成新总价: fmtW(c.netRealEst),
                    成本法_重置成新单价: fmtW(unitPrice),
                };

                // 子方法结果
                try {
                    const rawB = localStorage.getItem(`smartval:cost-approach:${projectId}:land-result-benchmark`);
                    if (rawB) { const b = JSON.parse(rawB); resultData['成本法_土地基准地价单价'] = fmtW(b.unitPrice ?? b.price / (_gfa || 1) * 10000); resultData['成本法_土地基准地价总价'] = fmtW(b.price ?? 0); }
                } catch {}
                try {
                    const rawM = localStorage.getItem(`smartval:cost-approach:${projectId}:land-result-market-comp`);
                    if (rawM) { const m = JSON.parse(rawM); resultData['成本法_土地市场比较单价'] = fmtW(m.unitPrice ?? 0); resultData['成本法_土地市场比较总价'] = fmtW(m.price ?? 0); }
                } catch {}
                try {
                    const rawD = localStorage.getItem(`smartval:cost-approach:${projectId}:depreciation-result`);
                    if (rawD) { const d = JSON.parse(rawD); resultData['成本法_建筑综合成新度'] = fmtR(d.rate ?? 0); }
                } catch {}

                localStorage.setItem(storageKey + ':result', JSON.stringify(resultData));
            }
            undoStack.current = [];
            setUndoCount(0);
            setSaveMsg('已保存');
            apiPost(`/api/projects/${projectId}/audit-logs`, {
                action: 'cost.calculate',
                details: `成本法 — 重置成新单价 ¥${((c?.netRealEst ?? 0) * 10000 / (project?.basicInfo?.certificate?.buildingArea ?? project?.gfa ?? 1)).toFixed(0)}/㎡, 重置成新总价 ${(c?.netRealEst ?? 0).toFixed(2)} 万元`,
            }).catch(() => {});
        } catch {
            setSaveMsg('保存失败');
        }
        clearTimeout(saveMsgTimer.current);
        saveMsgTimer.current = setTimeout(() => setSaveMsg(null), 2000);
    }, [storageKey, state, project]);

    useEffect(() => () => clearTimeout(saveMsgTimer.current), []);

    // ── 从项目读取建筑面积（优先 basicInfo，回退 gfa 列）──
    const gfa = project?.basicInfo?.certificate?.buildingArea ?? project?.gfa ?? 0;

    // ── 读取子测算方法结果 ──
    const landMethodResults = useMemo(() => {
        const results: { benchmark?: number; marketComp?: number } = {};
        if (typeof window !== 'undefined') {
            try {
                const rawB = localStorage.getItem(`smartval:cost-approach:${projectId}:land-result-benchmark`);
                if (rawB) results.benchmark = JSON.parse(rawB).price;
            } catch { /* ignore */ }
            try {
                const rawM = localStorage.getItem(`smartval:cost-approach:${projectId}:land-result-market-comp`);
                if (rawM) results.marketComp = JSON.parse(rawM).price;
            } catch { /* ignore */ }
        }
        return results;
    }, [projectId]);

    // ── 读取建筑折旧测算结果 ──
    const depreciationResult = useMemo(() => {
        if (typeof window !== 'undefined') {
            try {
                const raw = localStorage.getItem(`smartval:cost-approach:${projectId}:depreciation-result`);
                if (raw) return JSON.parse(raw) as { rate: number };
            } catch { /* ignore */ }
        }
        return null;
    }, [projectId]);

    // 有效折旧率 — 优先读取子测算页结果，否则用手动输入值
    const effectiveDepreciationRate = useMemo(() => {
        return depreciationResult?.rate ?? num(state.depreciationRate);
    }, [state.depreciationRate, depreciationResult]);
    deprRef.current = effectiveDepreciationRate;

    // 根据模式计算有效土地取得成本
    const effectiveLandCost = useMemo(() => {
        switch (state.landMode) {
            case 'benchmark':
                return landMethodResults.benchmark ?? num(state.landCost);
            case 'market-comp':
                return landMethodResults.marketComp ?? num(state.landCost);
            case 'both': {
                const b = landMethodResults.benchmark ?? 0;
                const m = landMethodResults.marketComp ?? 0;
                const wb = num(state.weightBenchmark);
                const wm = num(state.weightMarketComp);
                const sum = wb + wm;
                return sum > 0 ? (b * wb + m * wm) / sum : 0;
            }
            default:
                return num(state.landCost);
        }
    }, [state.landMode, state.landCost, state.weightBenchmark, state.weightMarketComp, landMethodResults]);

    // ── 计算 ──
    const calcs = useMemo(() => {
        const s = state;
        const _landCost = effectiveLandCost;
        const _landTaxRate = num(s.landTaxRate);
        const _preliminaryFeeRate = num(s.preliminaryFeeRate);
        const _constUnitPrice = num(s.constUnitPrice);
        const _infrastructureRate = num(s.infrastructureRate);
        const _publicFacilitiesRate = num(s.publicFacilitiesRate);
        const _otherEngineeringRate = num(s.otherEngineeringRate);
        const _devTaxRate = num(s.devTaxRate);
        const _managementFeeRate = num(s.managementFeeRate);
        const _salesExpenseRate = num(s.salesExpenseRate);
        const _devPeriod = num(s.devPeriod);
        const _interestRate = num(s.interestRate);
        const _salesTaxOutputRate = num(s.salesTaxOutputRate);
        const _salesTaxInputRate = num(s.salesTaxInputRate);
        const _profitRate = num(s.profitRate);

        // 建安费总额 (万元)
        const constTotal = _constUnitPrice * gfa / 10000;
        // 开发成本各项
        const preliminaryFee = constTotal * _preliminaryFeeRate / 100;
        const infrastructureFee = constTotal * _infrastructureRate / 100;
        const publicFacilitiesFee = constTotal * _publicFacilitiesRate / 100;
        const otherEngineeringFee = constTotal * _otherEngineeringRate / 100;
        const devTaxFee = constTotal * _devTaxRate / 100;
        const devCostSubtotal = constTotal + preliminaryFee + infrastructureFee + publicFacilitiesFee + otherEngineeringFee + devTaxFee;
        // 土地
        const landTax = _landCost * _landTaxRate / 100;
        const landSubtotal = _landCost + landTax;
        // 总开发成本
        const totalDevBuilding = devCostSubtotal;
        const totalDevRealEst = landSubtotal + devCostSubtotal;
        // 管理费
        const mgmtBuilding = totalDevBuilding * _managementFeeRate / 100;
        const mgmtRealEst = totalDevRealEst * _managementFeeRate / 100;
        // 投资利息（不含V部分）
        const interestKnownRealEst = landSubtotal * (Math.pow(1 + _interestRate / 100, _devPeriod) - 1)
            + (devCostSubtotal + mgmtRealEst) * (Math.pow(1 + _interestRate / 100, _devPeriod / 2) - 1);
        const interestKnownBuilding = devCostSubtotal * (Math.pow(1 + _interestRate / 100, _devPeriod / 2) - 1)
            + mgmtBuilding * (Math.pow(1 + _interestRate / 100, _devPeriod / 2) - 1);
        const salesFeeVCoef = _salesExpenseRate / 100;

        // 销售税费
        // 销项税额 = V/(1+outRate)×outRate (全部V相关)
        // 进项税额 = 土地成本/(1+9%)×9% + (建安+基础设施+公共配套)/(1+9%)×9% + (前期费+销售费)/(1+6%)×6%
        const outRate = _salesTaxOutputRate / 100;
        const inRate6 = _salesTaxInputRate / 100;
        const outputTaxVCoef = outRate / (1 + outRate);
        const inputTaxVCoef = salesFeeVCoef * inRate6 / (1 + inRate6);
        // 进项税额（已知固定部分）
        // 9%: 土地取得成本(裸价,不含契税) + 建安 + 基础设施 + 公共配套
        // 6%: 前期费 + 其他工程费
        const inputTaxKnownRealEst = _landCost / (1 + outRate) * outRate
            + (constTotal + infrastructureFee + publicFacilitiesFee) / (1 + outRate) * outRate
            + (preliminaryFee + otherEngineeringFee) / (1 + inRate6) * inRate6;
        const inputTaxKnownBuilding = (constTotal + infrastructureFee + publicFacilitiesFee) / (1 + outRate) * outRate
            + (preliminaryFee + otherEngineeringFee) / (1 + inRate6) * inRate6;
        // 销售税费 V 系数 = 销项税额系数 - 进项税额V部分系数
        const salesTaxVCoef = outputTaxVCoef - inputTaxVCoef;
        // 开发利润（不含V部分）
        const profitKnownRealEst = (landSubtotal + devCostSubtotal + mgmtRealEst) * _profitRate / 100;
        const profitKnownBuilding = (devCostSubtotal + mgmtBuilding) * _profitRate / 100;
        // V 系数部分（利息、利润）
        const interestVCoef = _salesExpenseRate / 100 * (Math.pow(1 + _interestRate / 100, _devPeriod / 2) - 1);
        const profitVCoef = _salesExpenseRate / 100 * _profitRate / 100;
        // 已知成本合计（进项税额从总成本中扣除）
        const knownTotalRealEst = totalDevRealEst + mgmtRealEst + interestKnownRealEst + profitKnownRealEst - inputTaxKnownRealEst;
        const knownTotalBuilding = totalDevBuilding + mgmtBuilding + interestKnownBuilding + profitKnownBuilding - inputTaxKnownBuilding;
        // 求解 V: V = knownTotal + V * (salesFeeVCoef + interestVCoef + salesTaxVCoef + profitVCoef)
        const vCoef = salesFeeVCoef + interestVCoef + salesTaxVCoef + profitVCoef;
        // V = knownTotal / (1 - vCoef)，房地产与建筑共用同一个 vCoef
        const replacementRealEst = vCoef < 1 ? knownTotalRealEst / (1 - vCoef) : knownTotalRealEst;
        const replacementBuilding = vCoef < 1 ? knownTotalBuilding / (1 - vCoef) : knownTotalBuilding;
        // 根据 V 反算各 V-dependent 部分（用于行内展示）
        const salesFeeRealEst = replacementRealEst * salesFeeVCoef;
        const salesFeeBuilding = replacementBuilding * salesFeeVCoef;
        const interestVPartRealEst = replacementRealEst * interestVCoef;
        const interestVPartBuilding = replacementBuilding * interestVCoef;
        const salesTaxVPartRealEst = replacementRealEst * salesTaxVCoef;
        const salesTaxVPartBuilding = replacementBuilding * salesTaxVCoef;
        const profitVPartRealEst = replacementRealEst * profitVCoef;
        const profitVPartBuilding = replacementBuilding * profitVCoef;
        // 折旧 — effectiveDepreciationRate 是成新度（保留率），折旧额 = 重置价 × (1 - 成新度)
        const depreciationAmount = replacementBuilding * (1 - effectiveDepreciationRate / 100);
        const netRealEst = replacementRealEst - depreciationAmount;
        const netBuilding = replacementBuilding - depreciationAmount;

        return {
            constTotal,
            preliminaryFee, infrastructureFee, publicFacilitiesFee, otherEngineeringFee, devTaxFee,
            devCostSubtotal,
            landTax, landSubtotal,
            totalDevRealEst, totalDevBuilding,
            mgmtRealEst, mgmtBuilding,
            interestKnownRealEst, interestKnownBuilding,
            inputTaxKnownRealEst, inputTaxKnownBuilding,
            profitKnownRealEst, profitKnownBuilding,
            salesFeeVCoef, interestVCoef, salesTaxVCoef, profitVCoef,
            salesFeeRealEst, salesFeeBuilding,
            interestVPartRealEst, interestVPartBuilding,
            profitVPartRealEst, profitVPartBuilding,
            salesTaxVPartRealEst, salesTaxVPartBuilding,
            replacementRealEst, replacementBuilding,
            depreciationAmount,
            netRealEst, netBuilding,
            gfa,
        };
    }, [state, gfa, effectiveLandCost, effectiveDepreciationRate]);

    calcsRef.current = calcs;

    // ═══════════════════════════════════════
    // 渲染辅助
    // ═══════════════════════════════════════

    function MoneyCell({ value, dim }: { value: number; dim?: boolean }) {
        return (
            <span className={`font-mono ${dim ? 'text-slate-400' : ''}`}>
                {value > 0 ? fmt(value) : dim ? '-' : '—'}
            </span>
        );
    }

    const td = "border border-slate-300 px-3 py-3";
    const tdR = `${td} font-mono`;
    const tdM = `${td} text-left text-xs leading-5 whitespace-normal break-words`;
    const labelCl = "border border-slate-300 bg-slate-50 px-3 py-3 font-semibold";
    const subCl = "bg-slate-50 font-semibold";
    const thCl = "border border-slate-300 px-3 py-3 font-semibold";

    return (
        <div className="h-full overflow-auto bg-background">
            <div className="px-8 py-5 space-y-4">
                <div className="flex items-center justify-between gap-4">
                    <div>
                        <h1 className="text-lg font-semibold text-foreground tracking-tight">成本法测算</h1>
                    </div>
                    <div className="flex items-center gap-3">
                        {saveMsg && <span className={`text-xs font-medium ${saveMsg === '已保存' ? 'text-success' : 'text-destructive'}`}>{saveMsg}</span>}
                        {undoCount > 0 && (
                            <button onClick={handleUndo} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground active:scale-[0.98] transition-all">
                                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="1 4 1 10 7 10" />
                                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                                </svg>
                                撤销
                            </button>
                        )}
                        <button onClick={handleSave} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground shadow-sm hover:opacity-90 active:scale-[0.98] transition-all">
                            <Save className="h-4 w-4" />保存测算
                        </button>
                    </div>
                </div>
                <div className="bg-card rounded-xl border border-border/60 overflow-hidden">
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[1320px] table-fixed border-collapse text-center text-sm">
                            <colgroup>
                                <col style={{ width: 120 }} />
                                <col style={{ width: 200 }} />
                                <col style={{ width: 180 }} />
                                <col style={{ width: 130 }} />
                                <col style={{ width: 130 }} />
                                <col style={{ width: 200 }} />
                            </colgroup>
                            <thead>
                                <tr className="bg-slate-100 text-slate-900">
                                    <th className={thCl} colSpan={2}>指标名称</th>
                                    <th className={thCl}>费率</th>
                                    <th className={thCl}>房地总价<br />(万元)</th>
                                    <th className={thCl}>建筑物总价<br />(万元)</th>
                                    <th className={thCl}>备注</th>
                                </tr>
                            </thead>

                            <tbody>
                                {/* ===== 1. 土地取得成本 ===== */}
                                <tr>
                                    <td className={labelCl} rowSpan={state.landMode === 'both' ? 4 : 3}>1. 土地<br />取得成本</td>
                                    <td className={td}>市场购置土地取得</td>
                                    <td className={td}>——</td>
                                    <td className={tdR}>
                                        <div className="flex items-center gap-1">
                                            {state.landMode === 'manual' ? (
                                                <input
                                                    value={state.landCost}
                                                    onChange={e => up({ landCost: e.target.value })}
                                                    className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                                />
                                            ) : (
                                                <span className={`font-mono text-sm ${effectiveLandCost > 0 ? 'font-bold' : 'text-slate-400'}`}>
                                                    {effectiveLandCost > 0 ? fmt(effectiveLandCost) : '—'}
                                                </span>
                                            )}
                                        </div>
                                    </td>
                                    <td className={`${tdR} text-slate-400`}>-</td>
                                    <td className={tdM}>
                                        <div className="flex flex-col gap-1.5">
                                            <div className="flex items-center gap-1 flex-wrap">
                                                <span className="text-xs text-slate-500">来源:</span>
                                                <select
                                                    value={state.landMode}
                                                    onChange={e => up({ landMode: e.target.value as CostState['landMode'] })}
                                                    className="text-xs bg-slate-50 border border-slate-200 rounded px-1.5 py-0.5 outline-none"
                                                >
                                                    <option value="manual">手动输入</option>
                                                    <option value="benchmark">基准地价法</option>
                                                    <option value="market-comp">市场比较法</option>
                                                    <option value="both">两种方法综合</option>
                                                </select>
                                            </div>
                                            {state.landMode !== 'manual' && (
                                                <div className="flex items-center gap-1 flex-wrap">
                                                    {state.landMode === 'benchmark' || state.landMode === 'both' ? (
                                                        <a href={`/projects/${projectId}/cost/land-benchmark`} className="text-xs text-blue-600 hover:text-blue-800 underline">
                                                            基准地价法测算页
                                                        </a>
                                                    ) : null}
                                                    {(state.landMode === 'both') ? (
                                                        <span className="text-xs text-slate-300">|</span>
                                                    ) : null}
                                                    {state.landMode === 'market-comp' || state.landMode === 'both' ? (
                                                        <a href={`/projects/${projectId}/cost/land-market-comp`} className="text-xs text-blue-600 hover:text-blue-800 underline">
                                                            市场比较法测算页
                                                        </a>
                                                    ) : null}
                                                </div>
                                            )}
                                            <textarea
                                                value={state.remarks.landAcquisition}
                                                onChange={e => upRemark('landAcquisition', e.target.value)}
                                                className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                                rows={4}
                                            ></textarea>
                                        </div>
                                    </td>
                                </tr>

                                {/* 两种方法综合时显示权重行 */}
                                {state.landMode === 'both' && (
                                    <tr>
                                        <td className={td}>加权权重配置</td>
                                        <td className={td}>——</td>
                                        <td className={tdR} colSpan={2}>
                                            <div className="flex items-center justify-center gap-2 text-xs">
                                                <span className="text-slate-500">基准地价:</span>
                                                <input
                                                    value={state.weightBenchmark}
                                                    onChange={e => {
                                                        const v = e.target.value.replace('%', '');
                                                        up({ weightBenchmark: v, weightMarketComp: String(100 - num(v)) });
                                                    }}
                                                    className="w-10 bg-transparent text-center font-mono text-xs outline-none focus:bg-slate-50"
                                                />
                                                <span className="text-slate-500">%</span>
                                                <span className="text-slate-300 mx-1">|</span>
                                                <span className="text-slate-500">市场比较:</span>
                                                <input
                                                    value={state.weightMarketComp}
                                                    onChange={e => {
                                                        const v = e.target.value.replace('%', '');
                                                        up({ weightMarketComp: v, weightBenchmark: String(100 - num(v)) });
                                                    }}
                                                    className="w-10 bg-transparent text-center font-mono text-xs outline-none focus:bg-slate-50"
                                                />
                                                <span className="text-slate-500">%</span>
                                            </div>
                                        </td>
                                        <td className={tdM}>
                                            <div className="text-xs text-slate-500">
                                                基准: {landMethodResults.benchmark ? fmt(landMethodResults.benchmark) + '万元' : '—'} × {state.weightBenchmark}% + 市场: {landMethodResults.marketComp ? fmt(landMethodResults.marketComp) + '万元' : '—'} × {state.weightMarketComp}% = {fmt(effectiveLandCost)}万元
                                            </div>
                                        </td>
                                    </tr>
                                )}

                                <tr>
                                    <td className={td}>税费</td>
                                    <td className={td}>
                                        <input
                                            value={`${state.landTaxRate}%`}
                                            onChange={e => up({ landTaxRate: e.target.value.replace('%', '') })}
                                            className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                        />
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.landTax} /></td>
                                    <td className={`${tdR} text-slate-400`}>-</td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.landTax}
                                            onChange={e => upRemark('landTax', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                <tr className={subCl}>
                                    <td className={td}>合计</td>
                                    <td className={td}>——</td>
                                    <td className={tdR}><MoneyCell value={calcs.landSubtotal} /></td>
                                    <td className={`${tdR} text-slate-400`}>-</td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.landSubtotal}
                                            onChange={e => upRemark('landSubtotal', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                {/* ===== 2. 开发成本 ===== */}
                                <tr>
                                    <td className={labelCl} rowSpan={6}>2. 开发<br />成本</td>
                                    <td className={td}>前期费用</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            <input
                                                value={state.preliminaryFeeRate}
                                                onChange={e => up({ preliminaryFeeRate: e.target.value })}
                                                className="w-12 bg-transparent text-center font-mono text-sm font-bold outline-none focus:bg-slate-50"
                                            />
                                            <span>%</span>
                                        </div>
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.preliminaryFee} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.preliminaryFee} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.preliminaryFee}
                                            onChange={e => upRemark('preliminaryFee', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                <tr>
                                    <td className={td}>建筑安装工程费</td>
                                    <td className={td}>
                                        <input
                                            value={state.constUnitPrice}
                                            onChange={e => up({ constUnitPrice: e.target.value })}
                                            className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                        />
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.constTotal} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.constTotal} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.construction}
                                            onChange={e => upRemark('construction', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                <tr>
                                    <td className={td}>基础设施建设费</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            <input
                                                value={state.infrastructureRate}
                                                onChange={e => up({ infrastructureRate: e.target.value })}
                                                className="w-12 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                            />
                                            <span>%</span>
                                        </div>
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.infrastructureFee} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.infrastructureFee} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.infrastructure}
                                            onChange={e => upRemark('infrastructure', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                <tr>
                                    <td className={td}>公共配套设施建设费</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            <input
                                                value={state.publicFacilitiesRate}
                                                onChange={e => up({ publicFacilitiesRate: e.target.value })}
                                                className="w-12 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                            />
                                            <span>%</span>
                                        </div>
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.publicFacilitiesFee} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.publicFacilitiesFee} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.publicFacilities}
                                            onChange={e => upRemark('publicFacilities', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                <tr>
                                    <td className={td}>其他工程费</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            <input
                                                value={state.otherEngineeringRate}
                                                onChange={e => up({ otherEngineeringRate: e.target.value })}
                                                className="w-12 bg-transparent text-center font-mono text-sm font-bold outline-none focus:bg-slate-50"
                                            />
                                            <span>%</span>
                                        </div>
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.otherEngineeringFee} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.otherEngineeringFee} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.otherEngineering}
                                            onChange={e => upRemark('otherEngineering', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                <tr>
                                    <td className={td}>开发期间税费</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            <input
                                                value={state.devTaxRate}
                                                onChange={e => up({ devTaxRate: e.target.value })}
                                                className="w-12 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                            />
                                            <span>%</span>
                                        </div>
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.devTaxFee} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.devTaxFee} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.devTax}
                                            onChange={e => upRemark('devTax', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                {/* ===== 3. 总开发成本 ===== */}
                                <tr className={subCl}>
                                    <td className={td} colSpan={2}>3. 总开发成本合计</td>
                                    <td className={td}>——</td>
                                    <td className={tdR}><MoneyCell value={calcs.totalDevRealEst} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.totalDevBuilding} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.totalDevCost}
                                            onChange={e => upRemark('totalDevCost', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                {/* ===== 4. 管理费用 ===== */}
                                <tr>
                                    <td className={td} colSpan={2}>4. 管理费用</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            <input
                                                value={state.managementFeeRate}
                                                onChange={e => up({ managementFeeRate: e.target.value })}
                                                className="w-12 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                            />
                                            <span>%</span>
                                        </div>
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.mgmtRealEst} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.mgmtBuilding} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.managementFee}
                                            onChange={e => upRemark('managementFee', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                {/* ===== 5. 销售费用 ===== */}
                                <tr>
                                    <td className={td} colSpan={2}>5. 销售费用</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            <input
                                                value={state.salesExpenseRate}
                                                onChange={e => up({ salesExpenseRate: e.target.value })}
                                                className="w-12 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                            />
                                            <span>%</span>
                                        </div>
                                    </td>
                                    <td className={`${tdR} text-xs`}>{fmt(num(state.salesExpenseRate) / 100, 2)}V</td>
                                    <td className={`${tdR} text-xs`}>{fmt(num(state.salesExpenseRate) / 100, 2)}V</td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.salesExpense}
                                            onChange={e => upRemark('salesExpense', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                {/* ===== 6. 投资利息 ===== */}
                                <tr>
                                    <td className={td} colSpan={2} rowSpan={2}>6. 投资利息</td>
                                    <td className={td}>
                                        <div className="flex flex-col gap-1 py-0.5">
                                            <div className="flex items-center gap-1">
                                                <span className="text-xs text-slate-500 w-14 shrink-0">开发周期</span>
                                                <input
                                                    value={state.devPeriod}
                                                    onChange={e => up({ devPeriod: e.target.value })}
                                                    className="flex-1 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                                />
                                                <span className="text-xs text-slate-500">年</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <span className="text-xs text-slate-500 w-14 shrink-0">年利率</span>
                                                <input
                                                    value={state.interestRate}
                                                    onChange={e => up({ interestRate: e.target.value.replace('%', '') })}
                                                    className="flex-1 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                                />
                                                <span className="text-xs text-slate-500">%</span>
                                            </div>
                                        </div>
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.interestKnownRealEst} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.interestKnownBuilding} /></td>
                                    <td className={tdM} rowSpan={2}>
                                        <textarea
                                            value={state.remarks.investmentInterest}
                                            onChange={e => upRemark('investmentInterest', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>
                                <tr>
                                    <td className={td}></td>
                                    <td className={tdR}><span className="font-mono text-xs text-slate-500">{fmt(calcs.interestVCoef, 4)}V</span></td>
                                    <td className={tdR}><span className="font-mono text-xs text-slate-500">{fmt(calcs.interestVCoef, 4)}V</span></td>
                                </tr>

                                {/* ===== 7. 销售税费 ===== */}
                                <tr>
                                    <td className={td} colSpan={2} rowSpan={2}>7. 销售税费</td>
                                    <td className={td}>
                                        <div className="flex flex-col gap-1 py-0.5">
                                            <div className="flex items-center gap-1">
                                                <input
                                                    value={`${state.salesTaxOutputRate}%`}
                                                    onChange={e => up({ salesTaxOutputRate: e.target.value.replace('%', '') })}
                                                    className="flex-1 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                                    placeholder="销项"
                                                />
                                                <span className="text-xs text-slate-400 shrink-0">销项</span>
                                            </div>
                                            <div className="flex items-center gap-1">
                                                <input
                                                    value={`${state.salesTaxInputRate}%`}
                                                    onChange={e => up({ salesTaxInputRate: e.target.value.replace('%', '') })}
                                                    className="flex-1 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                                    placeholder="进项"
                                                />
                                                <span className="text-xs text-slate-400 shrink-0">进项</span>
                                            </div>
                                        </div>
                                    </td>
                                    <td className={`${tdR} text-xs`}>{fmt(calcs.salesTaxVCoef, 8)}V</td>
                                    <td className={`${tdR} text-xs`}>{fmt(calcs.salesTaxVCoef, 8)}V</td>
                                    <td className={tdM} rowSpan={2}>
                                        <textarea
                                            value={state.remarks.salesTax}
                                            onChange={e => upRemark('salesTax', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>
                                <tr>
                                    <td className={td}></td>
                                    <td className={tdR}><MoneyCell value={calcs.inputTaxKnownRealEst} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.inputTaxKnownBuilding} /></td>
                                </tr>

                                {/* ===== 8. 开发利润 ===== */}
                                <tr>
                                    <td className={td} colSpan={2} rowSpan={2}>8. 开发利润</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            <input
                                                value={state.profitRate}
                                                onChange={e => up({ profitRate: e.target.value })}
                                                className="w-12 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                            />
                                            <span>%</span>
                                        </div>
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.profitKnownRealEst} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.profitKnownBuilding} /></td>
                                    <td className={tdM} rowSpan={2}>
                                        <textarea
                                            value={state.remarks.devProfit}
                                            onChange={e => upRemark('devProfit', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>
                                <tr>
                                    <td className={td}></td>
                                    <td className={tdR}><span className="font-mono text-xs text-slate-500">{fmt(calcs.profitVCoef, 3)}V</span></td>
                                    <td className={tdR}><span className="font-mono text-xs text-slate-500">{fmt(calcs.profitVCoef, 3)}V</span></td>
                                </tr>

                                {/* ===== 9. 重新购建价格 ===== */}
                                <tr className={subCl}>
                                    <td className={td} colSpan={2}>9. 重新购建价格</td>
                                    <td className={td}>——</td>
                                    <td className={tdR}><MoneyCell value={calcs.replacementRealEst} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.replacementBuilding} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.replacementPrice}
                                            onChange={e => upRemark('replacementPrice', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                {/* ===== 10. 建筑物折旧 ===== */}
                                <tr>
                                    <td className={td} colSpan={2}>10. 建筑物折旧</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            {depreciationResult ? (
                                                <span className="font-mono text-sm font-bold">
                                                    {fmt(effectiveDepreciationRate, 1)}%
                                                </span>
                                            ) : (
                                                <>
                                                    <input
                                                        value={state.depreciationRate}
                                                        onChange={e => up({ depreciationRate: e.target.value })}
                                                        className="w-12 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                                    />
                                                    <span>%</span>
                                                </>
                                            )}
                                        </div>
                                    </td>
                                    <td className={td}>——</td>
                                    <td className={tdR}><MoneyCell value={calcs.depreciationAmount} /></td>
                                    <td className={tdM}>
                                        <div className="flex items-center gap-2">
                                            <a href={`/projects/${projectId}/cost/building-depreciation`} className="text-xs text-blue-600 hover:text-blue-800 underline shrink-0">
                                                建筑折旧测算页 →
                                            </a>
                                            <textarea
                                                value={state.remarks.depreciation}
                                                onChange={e => upRemark('depreciation', e.target.value)}
                                                className="flex-1 bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                            rows={3}></textarea>
                                        </div>
                                    </td>
                                </tr>

                                {/* ===== 11. 重置成新总价 ===== */}
                                <tr className={subCl}>
                                    <td className={td} colSpan={2}>11. 重置成新总价</td>
                                    <td className={td}>——</td>
                                    <td className={tdR}><MoneyCell value={calcs.netRealEst} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.netBuilding} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.netPrice}
                                            onChange={e => upRemark('netPrice', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={4}></textarea>
                                    </td>
                                </tr>

                                {/* 建筑面积 */}
                                <tr>
                                    <td className={td}></td>
                                    <td className={td}>建筑面积</td>
                                    <td className={td}></td>
                                    <td className={tdR}><span className="font-mono">{fmt(gfa, 2)}</span></td>
                                    <td className={td}></td>
                                    <td className={td}></td>
                                </tr>

                                {/* ===== 12. 重置成新单价 ===== */}
                                <tr className="bg-slate-900 text-white">
                                    <td className="border border-slate-700 px-3 py-4 font-semibold" colSpan={2}>
                                        12. 重置成新单价
                                    </td>
                                    <td className="border border-slate-700 px-2 py-4">——</td>
                                    <td className="border border-slate-700 px-3 py-4 font-mono text-xl font-bold">
                                        {gfa > 0 ? fmt(calcs.netRealEst * 10000 / gfa, 0) : '—'}
                                    </td>
                                    <td className="border border-slate-700 px-3 py-4 font-mono text-xl font-bold">
                                        {gfa > 0 ? fmt(calcs.netBuilding * 10000 / gfa, 0) : '—'}
                                    </td>
                                    <td className="border border-slate-700 px-3 py-4 text-left text-xs text-slate-300">
                                        单位：元/㎡
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </div>
    );
}
