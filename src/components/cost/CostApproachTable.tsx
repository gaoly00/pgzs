'use client';

import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { useSmartValStore } from '@/store';
import { Save } from 'lucide-react';

// ═══════════════════════════════════════════════════════════════
// 类型 — 所有可编辑字段存字符串，计算时解析为数字
// ═══════════════════════════════════════════════════════════════

interface CostState {
    landCost: string;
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
        landTaxRate: '3.05',
        preliminaryFeeRate: '6.2',
        constUnitPrice: '1400',
        infrastructureRate: '5',
        publicFacilitiesRate: '0',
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
            salesTax: '销项税额 = 房地产重置成本 / (1+9%) × 9%\n进项税额 = 土地成本 / (1+9%) × 9% + 建安及配套税额',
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

    // 保存
    const handleSave = useCallback(() => {
        try {
            localStorage.setItem(storageKey, JSON.stringify(state));
            undoStack.current = [];
            setUndoCount(0);
            setSaveMsg('已保存');
        } catch {
            setSaveMsg('保存失败');
        }
        clearTimeout(saveMsgTimer.current);
        saveMsgTimer.current = setTimeout(() => setSaveMsg(null), 2000);
    }, [storageKey, state]);

    useEffect(() => () => clearTimeout(saveMsgTimer.current), []);

    // ── 从项目读取建筑面积（优先 basicInfo，回退 gfa 列）──
    const gfa = project?.basicInfo?.certificate?.buildingArea ?? project?.gfa ?? 0;

    // ── 计算 ──
    const calcs = useMemo(() => {
        const s = state;
        const _landCost = num(s.landCost);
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
        const _profitRate = num(s.profitRate);
        const _depreciationRate = num(s.depreciationRate);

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
        // 销售税费（不含V部分）
        const salesTaxKnownRealEst = landSubtotal / (1 + 0.09) * 0.09 + constTotal * 0.06;
        const salesTaxKnownBuilding = constTotal * 0.06;
        // 开发利润（不含V部分）
        const profitKnownRealEst = (landSubtotal + devCostSubtotal + mgmtRealEst) * _profitRate / 100;
        const profitKnownBuilding = (devCostSubtotal + mgmtBuilding) * _profitRate / 100;
        // V 系数部分（简化：销售费 + 利息V部分 + 税费V部分 + 利润V部分）
        const salesFeeVCoef = _salesExpenseRate / 100;
        const interestVCoef = _salesExpenseRate / 100 * (Math.pow(1 + _interestRate / 100, _devPeriod / 2) - 1);
        const salesTaxVCoef = (1 / (1 + _salesTaxOutputRate / 100) * _salesTaxOutputRate / 100);
        const profitVCoef = _salesExpenseRate / 100 * _profitRate / 100;
        // 已知成本合计
        const knownTotalRealEst = totalDevRealEst + mgmtRealEst + interestKnownRealEst + salesTaxKnownRealEst + profitKnownRealEst;
        const knownTotalBuilding = totalDevBuilding + mgmtBuilding + interestKnownBuilding + salesTaxKnownBuilding + profitKnownBuilding;
        // 求解 V: V = knownTotal + V * (salesFeeVCoef + interestVCoef + salesTaxVCoef + profitVCoef)
        const vCoef = salesFeeVCoef + interestVCoef + salesTaxVCoef + profitVCoef;
        const V = vCoef < 1 ? knownTotalRealEst / (1 - vCoef) : knownTotalRealEst;
        // 根据 V 反算
        const salesFeeRealEst = V * salesFeeVCoef;
        const salesFeeBuilding = knownTotalBuilding > 0 ? salesFeeRealEst * (knownTotalBuilding / knownTotalRealEst) : 0;
        const interestVPart = V * interestVCoef;
        const salesTaxVPart = V * salesTaxVCoef;
        const profitVPart = V * profitVCoef;
        // 折旧
        const replacementRealEst = V;
        const replacementBuilding = knownTotalBuilding + salesFeeBuilding + interestVPart + salesTaxVPart + profitVPart;
        const depreciationAmount = replacementBuilding * _depreciationRate / 100;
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
            salesTaxKnownRealEst, salesTaxKnownBuilding,
            profitKnownRealEst, profitKnownBuilding,
            salesFeeVCoef, interestVCoef, salesTaxVCoef, profitVCoef,
            V, salesFeeRealEst, salesFeeBuilding,
            replacementRealEst, replacementBuilding,
            depreciationAmount,
            netRealEst, netBuilding,
            gfa,
        };
    }, [state, gfa]);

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
        <div className="h-full overflow-auto bg-slate-100">
            <div className="w-full px-6 py-6 space-y-5">
                {/* ── Header ── */}
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-bold text-slate-900">成本法测算</h1>
                        <p className="mt-1 text-sm text-slate-500">按成本法底稿格式进行费用、利润、折旧及重置成新价测算</p>
                    </div>
                    <div className="flex items-center gap-3">
                        {saveMsg && <span className={`text-xs ${saveMsg === '已保存' ? 'text-emerald-600' : 'text-red-500'}`}>{saveMsg}</span>}
                        {undoCount > 0 && (
                            <button onClick={handleUndo} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-200 rounded-lg transition-colors">
                                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="1 4 1 10 7 10" />
                                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                                </svg>
                                撤销
                            </button>
                        )}
                        <button onClick={handleSave} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-black transition-colors">
                            <Save className="h-4 w-4" />保存测算
                        </button>
                    </div>
                </div>

                {/* ── 表格 ── */}
                <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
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
                                    <td className={labelCl} rowSpan={3}>1. 土地<br />取得成本</td>
                                    <td className={td}>市场购置土地取得</td>
                                    <td className={td}>——</td>
                                    <td className={tdR}>
                                        <input
                                            value={state.landCost}
                                            onChange={e => up({ landCost: e.target.value })}
                                            className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                        />
                                    </td>
                                    <td className={`${tdR} text-slate-400`}>-</td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.landAcquisition}
                                            onChange={e => upRemark('landAcquisition', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={2}></textarea>
                                    </td>
                                </tr>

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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
                                    </td>
                                </tr>

                                {/* ===== 6. 投资利息 ===== */}
                                <tr>
                                    <td className={td} colSpan={2} rowSpan={2}>6. 投资利息</td>
                                    <td className={td}>
                                        <div className="flex items-center justify-center gap-2 text-xs">
                                            <span className="text-slate-500">开发周期</span>
                                            <input
                                                value={state.devPeriod}
                                                onChange={e => up({ devPeriod: e.target.value })}
                                                className="w-10 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                            />
                                            <span className="text-slate-500">年</span>
                                        </div>
                                    </td>
                                    <td className={tdR}><MoneyCell value={calcs.interestKnownRealEst} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.interestKnownBuilding} /></td>
                                    <td className={tdM} rowSpan={2}>
                                        <textarea
                                            value={state.remarks.investmentInterest}
                                            onChange={e => upRemark('investmentInterest', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={2}></textarea>
                                    </td>
                                </tr>
                                <tr>
                                    <td className={td}>
                                        <div className="flex items-center justify-center gap-2 text-xs">
                                            <span className="text-slate-500">年利率</span>
                                            <input
                                                value={state.interestRate}
                                                onChange={e => up({ interestRate: e.target.value.replace('%', '') })}
                                                className="w-10 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                            />
                                            <span className="text-slate-500">%</span>
                                        </div>
                                    </td>
                                    <td className={tdR}></td>
                                    <td className={tdR}></td>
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
                                        rows={2}></textarea>
                                    </td>
                                </tr>
                                <tr>
                                    <td className={td}></td>
                                    <td className={tdR}><MoneyCell value={calcs.salesTaxKnownRealEst} /></td>
                                    <td className={tdR}><MoneyCell value={calcs.salesTaxKnownBuilding} /></td>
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
                                        rows={2}></textarea>
                                    </td>
                                </tr>
                                <tr>
                                    <td className={`${td} text-xs font-mono text-slate-500`}>
                                        {fmt(calcs.profitVCoef, 3)}V
                                    </td>
                                    <td className={tdR}></td>
                                    <td className={tdR}></td>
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
                                        rows={2}></textarea>
                                    </td>
                                </tr>

                                {/* ===== 10. 建筑物折旧 ===== */}
                                <tr>
                                    <td className={td} colSpan={2}>10. 建筑物折旧</td>
                                    <td className={td}>
                                        <div className="flex items-center gap-0.5 justify-center">
                                            <input
                                                value={state.depreciationRate}
                                                onChange={e => up({ depreciationRate: e.target.value })}
                                                className="w-12 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                                            />
                                            <span>%</span>
                                        </div>
                                    </td>
                                    <td className={td}>——</td>
                                    <td className={tdR}><MoneyCell value={calcs.depreciationAmount} /></td>
                                    <td className={tdM}>
                                        <textarea
                                            value={state.remarks.depreciation}
                                            onChange={e => upRemark('depreciation', e.target.value)}
                                            className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                                        rows={2}></textarea>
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
                                        rows={2}></textarea>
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
