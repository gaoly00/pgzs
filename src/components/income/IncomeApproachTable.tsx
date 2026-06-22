'use client';

import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { Save, RotateCcw } from 'lucide-react';
import { useSmartValStore } from '@/store';
import { apiPost } from '@/lib/api-client';
import {
    calcAnnualPotentialRent,
    calcVacancyLoss,
    calcOtherIncome,
    calcEffectiveGrossIncome,
    calcManagementFee,
    calcPropertyManagementFee,
    calcHeatingFee,
    calcLeaseTax,
    calcOperatingExpenses,
    calcNetIncome,
    calcHoldingValue,
    calcHoldingValueFactor,
    calcFutureValue,
    calcPresentValue,
} from '@/lib/calculations';
import { parsePercent } from '@/lib/format';

// ═══════════════════════════════════════════════════════════════
// 类型
// ═══════════════════════════════════════════════════════════════

interface IncomeState {
    monthlyRent: string;
    buildingArea: string;
    buildingAreaSource: 'linked' | 'manual';
    vacancyRate: string;
    otherIncomeRate: string;
    managementFeeRate: string;
    monthlyPropertyFee: string;
    heatingFee: string;
    leaseTaxRate: string;
    incomePeriod: string;
    rentGrowthRate: string;
    holdingReturnRate: string;
    // 转售收益
    resalePriceSource: 'manual' | 'salesComp' | 'cost';
    resalePrice: string;
    priceGrowthRate: string;
    resaleCostRate: string;
    terminalReturnRate: string;
}

function defaultState(): IncomeState {
    return {
        monthlyRent: '',
        buildingArea: '',
        buildingAreaSource: 'linked',
        vacancyRate: '',
        otherIncomeRate: '',
        managementFeeRate: '',
        monthlyPropertyFee: '',
        heatingFee: '',
        leaseTaxRate: '',
        incomePeriod: '',
        rentGrowthRate: '',
        holdingReturnRate: '',
        resalePriceSource: 'manual',
        resalePrice: '',
        priceGrowthRate: '',
        resaleCostRate: '',
        terminalReturnRate: '',
    };
}

function num(s: string): number { const v = parseFloat(s); return isNaN(v) ? 0 : v; }
function fmt(v: number): string { return isFinite(v) ? v.toFixed(2) : '—'; }

/** 保留用户输入原始精度的数值展示，禁止自动取整 */
function fmtRaw(raw: string): string {
    const cleaned = raw.trim();
    if (!cleaned) return '0';
    const v = parseFloat(cleaned);
    if (isNaN(v)) return '0';
    const dotIdx = cleaned.indexOf('.');
    if (dotIdx >= 0) {
        const decimals = cleaned.length - dotIdx - 1;
        return v.toFixed(Math.min(decimals, 10));
    }
    return String(v);
}

/** 清除用户可能在费率中输入的 % 符号 */
function cleanRate(raw: string): string {
    return raw.trim().replace('%', '').trim();
}

/** 百分比值展示：保留输入精度 + % 后缀 */
function fmtRate(raw: string): string {
    const c = cleanRate(raw);
    if (!c || parseFloat(c) === 0) return '0%';
    return fmtRaw(c) + '%';
}

// ═══════════════════════════════════════════════════════════════
// 计算成果
// ═══════════════════════════════════════════════════════════════

interface IncomeCalcs {
    monthlyRent: number;
    buildingArea: number;
    vacancyRate: number;
    otherIncomeRate: number;
    managementFeeRate: number;
    monthlyPropertyFee: number;
    heatingFee: number;
    leaseTaxRate: number;
    incomePeriod: number;
    rentGrowthRate: number;
    holdingReturnRate: number;
    // 1.x
    annualPotentialRent: number;
    vacancyLoss: number;
    otherIncome: number;
    effectiveGrossIncome: number;
    // 2.x
    managementFee: number;
    propertyManagementFee: number;
    heatingFeeTotal: number;
    leaseTax: number;
    operatingExpenses: number;
    // 3
    netIncome: number;
    // 4
    holdingValueFactor: number;
    holdingValue: number;
    // 校验
    rateValid: boolean;
    // 转售收益
    resalePriceSource: 'manual' | 'salesComp' | 'cost';
    effectiveResalePrice: number;
    priceGrowthRate: number;
    resaleCostRate: number;
    terminalReturnRate: number;
    futureResalePrice: number;
    resaleCost: number;
    resaleIncome: number;
    discountedUnitPrice: number;
    resaleDiscountedValue: number;
    // 最终汇总
    totalValue: number;
    totalUnitPrice: number;
}

interface CrossMethodResults {
    salesComp?: { unitPrice: number } | null;
    cost?: { unitPrice: number; totalValue: number } | null;
}

function computeCalcs(s: IncomeState, cross: CrossMethodResults, linkedBuildingArea: number): IncomeCalcs {
    const monthlyRent = num(s.monthlyRent);
    const buildingArea = s.buildingAreaSource === 'linked' ? linkedBuildingArea : num(s.buildingArea);
    const vacancyRate = parsePercent(s.vacancyRate);
    const otherIncomeRate = parsePercent(s.otherIncomeRate);
    const managementFeeRate = parsePercent(s.managementFeeRate);
    const monthlyPropertyFee = num(s.monthlyPropertyFee);
    const heatingFee = num(s.heatingFee);
    const leaseTaxRate = parsePercent(s.leaseTaxRate);
    const incomePeriod = num(s.incomePeriod);
    const rentGrowthRate = parsePercent(s.rentGrowthRate);
    const holdingReturnRate = parsePercent(s.holdingReturnRate);

    const annualPotentialRent = calcAnnualPotentialRent(monthlyRent, buildingArea);
    const vacancyLoss = calcVacancyLoss(annualPotentialRent, vacancyRate);
    const otherIncome = calcOtherIncome(monthlyRent, buildingArea, otherIncomeRate);
    const effectiveGrossIncome = calcEffectiveGrossIncome(annualPotentialRent, vacancyLoss, otherIncome);

    const managementFee = calcManagementFee(effectiveGrossIncome, managementFeeRate);
    const propertyManagementFee = calcPropertyManagementFee(buildingArea, monthlyPropertyFee);
    const heatingFeeTotal = calcHeatingFee(buildingArea, heatingFee);
    const leaseTax = calcLeaseTax(annualPotentialRent, vacancyLoss, otherIncomeRate, leaseTaxRate);

    const operatingExpenses = calcOperatingExpenses(managementFee, propertyManagementFee, heatingFeeTotal, leaseTax);
    const netIncome = calcNetIncome(effectiveGrossIncome, operatingExpenses);

    const holdingValueFactor = calcHoldingValueFactor(holdingReturnRate, rentGrowthRate, incomePeriod);
    const holdingValue = calcHoldingValue(netIncome, holdingReturnRate, rentGrowthRate, incomePeriod);

    const rateValid = holdingReturnRate > rentGrowthRate || holdingReturnRate === 0;

    // ── 转售收益 ──
    const resalePriceSource = s.resalePriceSource;
    let effectiveResalePrice = num(s.resalePrice);
    if (resalePriceSource === 'salesComp' && cross.salesComp?.unitPrice) {
        effectiveResalePrice = cross.salesComp.unitPrice;
    } else if (resalePriceSource === 'cost' && cross.cost?.unitPrice) {
        effectiveResalePrice = cross.cost.unitPrice;
    }

    const priceGrowthRate = parsePercent(s.priceGrowthRate);
    const resaleCostRate = parsePercent(s.resaleCostRate);
    const terminalReturnRate = parsePercent(s.terminalReturnRate);

    const n = Math.round(incomePeriod);
    const futureResalePrice = calcFutureValue(effectiveResalePrice, priceGrowthRate, n);
    const resaleCost = futureResalePrice * resaleCostRate;
    const resaleIncome = futureResalePrice - resaleCost;
    const discountedUnitPrice = calcPresentValue(resaleIncome, terminalReturnRate, n);
    const resaleDiscountedValue = discountedUnitPrice * buildingArea;

    // ── 最终汇总 ──
    const totalValue = holdingValue + resaleDiscountedValue;
    const totalUnitPrice = buildingArea > 0 ? totalValue / buildingArea : 0;

    return {
        monthlyRent, buildingArea, vacancyRate, otherIncomeRate, managementFeeRate,
        monthlyPropertyFee, heatingFee, leaseTaxRate, incomePeriod, rentGrowthRate, holdingReturnRate,
        annualPotentialRent, vacancyLoss, otherIncome, effectiveGrossIncome,
        managementFee, propertyManagementFee, heatingFeeTotal, leaseTax, operatingExpenses,
        netIncome, holdingValueFactor, holdingValue, rateValid,
        resalePriceSource, effectiveResalePrice, priceGrowthRate, resaleCostRate, terminalReturnRate,
        futureResalePrice, resaleCost, resaleIncome, discountedUnitPrice, resaleDiscountedValue,
        totalValue, totalUnitPrice,
    };
}

// ═══════════════════════════════════════════════════════════════
// 行定义
// ═══════════════════════════════════════════════════════════════

interface IncomeRow {
    seq: string;
    name: string;
    value: number;
    unit: string;
    description: string;
    paramKey?: keyof IncomeState;
    paramUnit?: string;
    isTotal?: boolean;
    isParam?: boolean;
    isBuildingArea?: boolean;
}

function buildRows(s: IncomeState, c: IncomeCalcs): IncomeRow[] {
    const n = Math.round(c.incomePeriod);
    const sourceLabel = c.resalePriceSource === 'salesComp' ? '比较法计算得出' : c.resalePriceSource === 'cost' ? '成本法计算得出' : '手动录入价格';
    return [
        // ── 1 年有效毛收入 ──
        { seq: '1', name: '年有效毛收入', value: c.effectiveGrossIncome, unit: '元/年',
            description: `= 年潜在毛租金收入 - 空置和收租损失 + 其他收入 = ${fmt(c.annualPotentialRent)} - ${fmt(c.vacancyLoss)} + ${fmt(c.otherIncome)} = ${fmt(c.effectiveGrossIncome)} 元/年`,
            isTotal: true },
        { seq: '1.1', name: '年潜在毛租金收入', value: c.annualPotentialRent, unit: '元/年',
            description: `= 月租金 × 12 × 建筑面积 = ${fmtRaw(s.monthlyRent)} × 12 × ${fmt(c.buildingArea)} = ${fmt(c.annualPotentialRent)} 元/年` },
        // 1.1 子项：月租金、建筑面积（无序号，内联编辑）
        { seq: '', name: '月租金', value: c.monthlyRent, unit: '元/㎡·月',
            description: '', isParam: true, paramKey: 'monthlyRent' },
        { seq: '', name: '建筑面积', value: c.buildingArea, unit: '㎡',
            description: '默认读取项目基础信息中的建筑面积，可解锁手动修改', isParam: true, isBuildingArea: true },
        { seq: '1.2', name: '空置和收租损失', value: c.vacancyLoss, unit: '元/年',
            description: `= 年潜在毛租金收入 × 空置率 = ${fmt(c.annualPotentialRent)} × ${fmtRate(s.vacancyRate)} = ${fmt(c.vacancyLoss)} 元/年`,
            paramKey: 'vacancyRate', paramUnit: '%' },
        { seq: '1.3', name: '其他收入', value: c.otherIncome, unit: '元/年',
            description: `= 月租金 × 建筑面积 × 其他收入比例 = ${fmtRaw(s.monthlyRent)} × ${fmt(c.buildingArea)} × ${fmtRate(s.otherIncomeRate)} = ${fmt(c.otherIncome)} 元/年`,
            paramKey: 'otherIncomeRate', paramUnit: '%' },
        // ── 2 年运营费用 ──
        { seq: '2', name: '年运营费用', value: c.operatingExpenses, unit: '元/年',
            description: `= 管理维修费 + 物业管理费 + 供暖费 + 租赁税费 = ${fmt(c.managementFee)} + ${fmt(c.propertyManagementFee)} + ${fmt(c.heatingFeeTotal)} + ${fmt(c.leaseTax)} = ${fmt(c.operatingExpenses)} 元/年`,
            isTotal: true },
        { seq: '2.1', name: '管理维修费', value: c.managementFee, unit: '元/年',
            description: `= 年有效毛收入 × 管理维修费率 = ${fmt(c.effectiveGrossIncome)} × ${fmtRate(s.managementFeeRate)} = ${fmt(c.managementFee)} 元/年`,
            paramKey: 'managementFeeRate', paramUnit: '%' },
        { seq: '2.2', name: '物业管理费', value: c.propertyManagementFee, unit: '元/年',
            description: `= 建筑面积 × 月物业费标准 × 12 = ${fmt(c.buildingArea)} × ${fmtRaw(s.monthlyPropertyFee)} × 12 = ${fmt(c.propertyManagementFee)} 元/年`,
            paramKey: 'monthlyPropertyFee', paramUnit: '元/月/㎡' },
        { seq: '2.3', name: '供暖费', value: c.heatingFeeTotal, unit: '元/年',
            description: c.heatingFee > 0
                ? `= 建筑面积 × 供暖费标准 = ${fmt(c.buildingArea)} × ${fmtRaw(s.heatingFee)} = ${fmt(c.heatingFeeTotal)} 元/年`
                : `= 建筑面积 × 供暖费标准 = ${fmt(c.buildingArea)} × 0 = 0.00 元/年`,
            paramKey: 'heatingFee', paramUnit: '元/㎡·供暖季' },
        { seq: '2.4', name: '租赁税费', value: c.leaseTax, unit: '元/年',
            description: `= (年潜在毛租金收入 - 空置和收租损失) ÷ (1 + 其他收入比例) × 租赁税费率 = (${fmt(c.annualPotentialRent)} - ${fmt(c.vacancyLoss)}) ÷ (1 + ${fmtRate(s.otherIncomeRate)}) × ${fmtRate(s.leaseTaxRate)} = ${fmt(c.leaseTax)} 元/年`,
            paramKey: 'leaseTaxRate', paramUnit: '%' },
        // ── 3 年净收益 ──
        { seq: '3', name: '年净收益', value: c.netIncome, unit: '元/年',
            description: `= 年有效毛收入 - 年运营费用 = ${fmt(c.effectiveGrossIncome)} - ${fmt(c.operatingExpenses)} = ${fmt(c.netIncome)} 元/年`,
            isTotal: true },
        // ── 4 持有期价值 ──
        { seq: '4', name: '估价对象持有期价值', value: c.holdingValue, unit: '元',
            description: c.holdingReturnRate > 0 && c.rateValid
                ? `= 年净收益 ÷ (持有期报酬率 - 净租金增长率) × [1 - ((1 + 净租金增长率) ÷ (1 + 持有期报酬率))^收益期限] = ${fmt(c.netIncome)} ÷ (${fmtRate(s.holdingReturnRate)} - ${fmtRate(s.rentGrowthRate)}) × [1 - ((1 + ${fmtRate(s.rentGrowthRate)}) ÷ (1 + ${fmtRate(s.holdingReturnRate)}))^${n}] = ${fmt(c.holdingValue)} 元；采用安全利率加风险调整值法确定报酬率`
                : c.holdingReturnRate > 0 && !c.rateValid
                    ? '持有期报酬率必须大于净租金增长率，请调整参数'
                    : '请设置持有期报酬率与净租金增长率',
            isTotal: true },
        // 4 子项：收益期限、净租金增长率、持有期报酬率（无序号，内联编辑）
        { seq: '', name: '收益期限', value: c.incomePeriod, unit: '年',
            description: '收益期限（年），用于计算持有期价值与转售折现', isParam: true, paramKey: 'incomePeriod' },
        { seq: '', name: '净租金增长率', value: 0, unit: '%',
            description: '净租金年增长率，用于持有期价值年金计算', isParam: true, paramKey: 'rentGrowthRate' },
        { seq: '', name: '持有期报酬率', value: 0, unit: '%',
            description: !c.rateValid && c.holdingReturnRate > 0 ? '报酬率必须大于租金增长率，否则持有期无意义' : '采用安全利率加风险调整值法确定报酬率',
            isParam: true, paramKey: 'holdingReturnRate' },
        // ═══ 转售收益折现价值测算表 ═══
        { seq: '5', name: '房地产价格', value: c.effectiveResalePrice, unit: '元/㎡',
            description: sourceLabel },
        { seq: '6', name: '价格增长率', value: 0, unit: '%',
            description: `根据数据分析及估价对象所处区位和实际状况，确定价格增长率为 ${fmtRate(s.priceGrowthRate)}`,
            isParam: true, paramKey: 'priceGrowthRate', paramUnit: '%' },
        { seq: '7', name: `${n}年后转售价格`, value: c.futureResalePrice, unit: '元/㎡',
            description: c.effectiveResalePrice > 0
                ? `= 房地产价格 × (1 + 价格增长率)^收益期限 = ${fmtRaw(s.resalePriceSource === 'manual' ? s.resalePrice : String(c.effectiveResalePrice))} × (1 + ${fmtRate(s.priceGrowthRate)})^${n} = ${fmt(c.futureResalePrice)} 元/㎡`
                : '请先设置房地产价格与价格增长率' },
        { seq: '8', name: `${n}年后转售成本`, value: c.resaleCost, unit: '%',
            description: c.futureResalePrice > 0
                ? `= ${n}年后转售价格 × 转售成本费率 = ${fmt(c.futureResalePrice)} × ${fmtRate(s.resaleCostRate)} = ${fmt(c.resaleCost)} 元/㎡`
                : `请先设置${n}年后转售价格与转售成本费率`,
            isParam: true, paramKey: 'resaleCostRate', paramUnit: '%' },
        { seq: '9', name: `${n}年后转售收益`, value: c.resaleIncome, unit: '元/㎡',
            description: c.futureResalePrice > 0
                ? `= ${n}年后转售价格 - ${n}年后转售成本 = ${fmt(c.futureResalePrice)} - ${fmt(c.resaleCost)} = ${fmt(c.resaleIncome)} 元/㎡`
                : `= ${n}年后转售价格 - ${n}年后转售成本` },
        { seq: '10', name: '期末报酬率', value: 0, unit: '%',
            description: `采用安全利率加风险调整值法，确定报酬率为 ${fmtRate(s.terminalReturnRate)}`,
            isParam: true, paramKey: 'terminalReturnRate', paramUnit: '%' },
        { seq: '11', name: '折现到价值时点单价', value: c.discountedUnitPrice, unit: '元/㎡',
            description: c.resaleIncome > 0
                ? `= ${n}年后转售收益 ÷ (1 + 期末报酬率)^收益期限 = ${fmt(c.resaleIncome)} ÷ (1 + ${fmtRate(s.terminalReturnRate)})^${n} = ${fmt(c.discountedUnitPrice)} 元/㎡`
                : `请先设置${n}年后转售收益与期末报酬率` },
        { seq: '12', name: '转售收益折现价值', value: c.resaleDiscountedValue, unit: '元',
            description: c.discountedUnitPrice > 0
                ? `= 折现到价值时点单价 × 建筑面积 = ${fmt(c.discountedUnitPrice)} × ${fmt(c.buildingArea)} = ${fmt(c.resaleDiscountedValue)} 元`
                : '请先设置折现到价值时点单价与建筑面积' },
        // ═══ 最终价值汇总表 ═══
        { seq: '13', name: '估价对象总价值', value: c.totalValue, unit: '元',
            description: `= 估价对象持有期价值 + 转售收益折现价值 = ${fmt(c.holdingValue)} + ${fmt(c.resaleDiscountedValue)} = ${fmt(c.totalValue)} 元`,
            isTotal: true },
        { seq: '14', name: '估价对象单价', value: c.totalUnitPrice, unit: '元/㎡',
            description: c.buildingArea > 0
                ? `= 估价对象总价值 ÷ 建筑面积 = ${fmt(c.totalValue)} ÷ ${fmt(c.buildingArea)} = ${fmt(c.totalUnitPrice)} 元/㎡`
                : '请先设置建筑面积',
            isTotal: true },
    ];
}

// ═══════════════════════════════════════════════════════════════
// 主组件
// ═══════════════════════════════════════════════════════════════

interface Props { projectId: string; }

export default function IncomeApproachTable({ projectId }: Props) {
    const storageKey = `smartval:income-approach:${projectId}`;
    const project = useSmartValStore((s) => s.projects.find((p) => p.id === projectId));
    const enabledMethods = project?.valuationMethods ?? [];

    const [state, setState] = useState<IncomeState>(() => {
        if (typeof window !== 'undefined') {
            try {
                const raw = localStorage.getItem(storageKey);
                if (raw) return { ...defaultState(), ...JSON.parse(raw) };
            } catch { /* ignore */ }
        }
        return defaultState();
    });

    const [saveMsg, setSaveMsg] = useState<string | null>(null);
    const saveMsgTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

    // 撤销栈
    const undoStack = useRef<IncomeState[]>([]);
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

    const updateField = useCallback((key: keyof IncomeState, value: string) => {
        pushSnapshot();
        setState(p => ({ ...p, [key]: value }));
    }, [pushSnapshot]);

    const linkedBldArea = project?.basicInfo?.certificate?.buildingArea ?? project?.gfa ?? 0;

    const handleBldAreaToggle = useCallback(() => {
        pushSnapshot();
        setState(p => {
            if (p.buildingAreaSource === 'linked') {
                return { ...p, buildingAreaSource: 'manual', buildingArea: String(linkedBldArea) };
            }
            return { ...p, buildingAreaSource: 'linked', buildingArea: '' };
        });
    }, [pushSnapshot, linkedBldArea]);

    // 读取跨方法结果
    const crossMethodResults = useMemo((): CrossMethodResults => {
        if (typeof window === 'undefined') return {};
        const results: CrossMethodResults = {};
        try {
            const raw = localStorage.getItem(`smartval:market-approach:${projectId}:result`);
            if (raw) results.salesComp = JSON.parse(raw);
        } catch { /* ignore */ }
        try {
            const raw = localStorage.getItem(`smartval:cost-approach:${projectId}:result`);
            if (raw) results.cost = JSON.parse(raw);
        } catch { /* ignore */ }
        return results;
    }, [projectId]);

    const calcs = useMemo(() => computeCalcs(state, crossMethodResults, linkedBldArea), [state, crossMethodResults, linkedBldArea]);
    const rows = useMemo(() => buildRows(state, calcs), [state, calcs]);

    const handleSave = useCallback(() => {
        try {
            localStorage.setItem(storageKey, JSON.stringify(state));
            const c = calcs;
            const fmtW = (v: number) => parseFloat(v.toFixed(2));
            const fmtR = (v: number) => parseFloat(v.toFixed(4));

            localStorage.setItem(`smartval:income-approach:${projectId}:result`, JSON.stringify({
                // 基础
                收益法_建筑面积: c.buildingArea,
                收益法_月租金: fmtW(c.monthlyRent),

                // 年有效毛收入
                收益法_年潜在毛租金收入: fmtW(c.annualPotentialRent),
                收益法_空置率: fmtR(c.vacancyRate * 100),
                收益法_空置和收租损失: fmtW(c.vacancyLoss),
                收益法_其他收入比例: fmtR(c.otherIncomeRate * 100),
                收益法_其他收入: fmtW(c.otherIncome),
                收益法_年有效毛收入: fmtW(c.effectiveGrossIncome),

                // 年运营费用
                收益法_管理维修费率: fmtR(c.managementFeeRate * 100),
                收益法_管理维修费: fmtW(c.managementFee),
                收益法_月物业费标准: fmtW(c.monthlyPropertyFee),
                收益法_物业管理费: fmtW(c.propertyManagementFee),
                收益法_供暖费标准: fmtW(c.heatingFee),
                收益法_供暖费: fmtW(c.heatingFeeTotal),
                收益法_租赁税费率: fmtR(c.leaseTaxRate * 100),
                收益法_租赁税费: fmtW(c.leaseTax),
                收益法_年运营费用: fmtW(c.operatingExpenses),

                // 年净收益
                收益法_年净收益: fmtW(c.netIncome),

                // 持有期
                收益法_收益期限: c.incomePeriod,
                收益法_净租金增长率: fmtR(c.rentGrowthRate * 100),
                收益法_持有期报酬率: fmtR(c.holdingReturnRate * 100),
                收益法_持有期价值: fmtW(c.holdingValue),

                // 转售
                收益法_房地产价格: fmtW(c.effectiveResalePrice),
                收益法_价格增长率: fmtR(c.priceGrowthRate * 100),
                收益法_转售价格: fmtW(c.futureResalePrice),
                收益法_转售成本费率: fmtR(c.resaleCostRate * 100),
                收益法_转售成本: fmtW(c.resaleCost),
                收益法_转售收益: fmtW(c.resaleIncome),
                收益法_期末报酬率: fmtR(c.terminalReturnRate * 100),
                收益法_折现单价: fmtW(c.discountedUnitPrice),
                收益法_转售收益折现价值: fmtW(c.resaleDiscountedValue),

                // 最终
                收益法_估价对象总价: fmtW(c.totalValue),
                收益法_估价对象单价: fmtW(c.totalUnitPrice),
            }));
            undoStack.current = [];
            setUndoCount(0);
            setSaveMsg('已保存');
            // 审计日志
            apiPost(`/api/projects/${projectId}/audit-logs`, {
                action: 'income.calculate',
                details: `收益法 — 估价对象单价: ¥${calcs.totalUnitPrice.toFixed(0)}/㎡, 总价: ${(calcs.totalValue / 10000).toFixed(2)} 万元`,
            }).catch(() => {});
        } catch {
            setSaveMsg('保存失败');
        }
        clearTimeout(saveMsgTimer.current);
        saveMsgTimer.current = setTimeout(() => setSaveMsg(null), 2000);
    }, [storageKey, state, calcs, projectId]);

    useEffect(() => () => clearTimeout(saveMsgTimer.current), []);

    const tdVal = "font-mono text-sm font-semibold text-slate-800 text-right px-3 py-2.5";
    const tdTotal = "font-mono text-sm font-bold text-blue-700 text-right px-3 py-2.5 bg-blue-50/50";
    const tdName = "text-sm font-medium text-slate-700 px-3 py-2.5";
    const tdTotalName = "text-sm font-bold text-slate-900 px-3 py-2.5 bg-blue-50/50";
    const tdDesc = "text-xs text-slate-400 px-3 py-2.5 leading-relaxed";
    const tdParam = "px-3 py-2.5";

    return (
        <div className="h-full overflow-auto bg-background">
            <div className="px-8 py-5 space-y-4">
                <div className="flex items-center justify-between gap-4">
                    <div>
                        <h1 className="text-lg font-semibold text-foreground tracking-tight">收益法测算</h1>
                    </div>
                    <div className="flex items-center gap-2">
                        {saveMsg && <span className={`text-xs font-medium ${saveMsg === '已保存' ? 'text-success' : 'text-destructive'}`}>{saveMsg}</span>}
                        {undoCount > 0 && (
                            <button onClick={handleUndo} className="inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground active:scale-[0.98] transition-all">
                                <RotateCcw className="w-3.5 h-3.5" />撤销
                            </button>
                        )}
                        <button onClick={handleSave} className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-[13px] font-medium text-primary-foreground shadow-sm hover:opacity-90 active:scale-[0.98] transition-all">
                            <Save className="h-4 w-4" />保存测算
                        </button>
                    </div>
                </div>
                <div className="bg-card rounded-xl border border-border/60 overflow-hidden">
                    {/* 表头 */}
                    <div className="grid bg-slate-50 border-b border-slate-200"
                        style={{ gridTemplateColumns: '60px 1.8fr 160px 100px 2.8fr 285px' }}>
                        <div className="text-xs font-semibold text-slate-500 px-3 py-2.5 text-center">序号</div>
                        <div className="text-xs font-semibold text-slate-500 px-3 py-2.5">项目</div>
                        <div className="text-xs font-semibold text-slate-500 px-3 py-2.5 text-right">数值</div>
                        <div className="text-xs font-semibold text-slate-500 px-3 py-2.5 text-center">单位</div>
                        <div className="text-xs font-semibold text-slate-500 px-3 py-2.5">说明</div>
                        <div className="text-xs font-semibold text-slate-500 px-3 py-2.5">后台费率/参数</div>
                    </div>

                    {/* 数据行 */}
                    {rows.map((row, i) => {
                        const isTotal = !!row.isTotal;
                        const isParamRow = !!row.isParam;
                        const prevIsTotal = i > 0 && !!rows[i - 1].isTotal;
                        const nextIsSub = i < rows.length - 1 && rows[i + 1].seq.includes('.');
                        const borderB = (isTotal && !nextIsSub) || row.seq === '3' || row.seq === '4' || row.seq === '12' ? 'border-b-2 border-slate-300' : 'border-b border-slate-100';
                        const mt = (isTotal && !prevIsTotal && i > 0) ? 'border-t-2 border-slate-300' : '';
                        const isLinked = row.seq === '5' && state.resalePriceSource !== 'manual';
                        const linkLabel = state.resalePriceSource === 'salesComp' ? '比较法' : state.resalePriceSource === 'cost' ? '成本法' : '';
                        const isBldLinked = row.isBuildingArea && state.buildingAreaSource === 'linked';

                        return (
                            <div key={row.seq || `param-${i}`}
                                className={`grid items-center ${isTotal ? 'bg-blue-50/20' : isParamRow ? 'bg-amber-50/30' : 'bg-white hover:bg-slate-50/50'} ${borderB} ${mt}`}
                                style={{ gridTemplateColumns: '60px 1.8fr 160px 100px 2.8fr 285px' }}>
                                {/* 序号 */}
                                <div className={`text-xs font-mono px-3 py-2.5 text-center ${isTotal ? 'text-blue-700 font-bold' : isParamRow ? 'text-slate-300' : 'text-slate-400'}`}>
                                    {row.seq}
                                </div>
                                {/* 项目 */}
                                <div className={isTotal ? tdTotalName : isParamRow ? `${tdName} pl-6 text-slate-500` : tdName}>
                                    {row.name}
                                    {isLinked && (
                                        <span className="ml-1.5 text-[10px] text-blue-500 bg-blue-50 px-1.5 py-0.5 rounded" title={`已关联${linkLabel}结果`}>
                                            🔗 {linkLabel}
                                        </span>
                                    )}
                                </div>
                                {/* 数值 */}
                                <div className={isTotal ? tdTotal : tdVal}>
                                    {isParamRow ? (
                                        row.isBuildingArea ? (
                                            isBldLinked ? (
                                                <span className="font-mono text-sm">{fmt(row.value)}</span>
                                            ) : (
                                                <input
                                                    value={state.buildingArea}
                                                    onChange={e => updateField('buildingArea', e.target.value)}
                                                    className="w-full text-right font-mono text-sm font-semibold text-slate-800 bg-white border border-slate-300 rounded px-2 py-1 outline-none focus:border-blue-400"
                                                />
                                            )
                                        ) : (
                                            <input
                                                value={row.paramKey ? state[row.paramKey] : ''}
                                                onChange={e => row.paramKey && updateField(row.paramKey, e.target.value)}
                                                className={`w-full text-right font-mono text-sm font-semibold text-slate-800 bg-transparent outline-none border-b border-dashed px-1 focus:border-blue-400 ${row.paramKey === 'holdingReturnRate' && !calcs.rateValid && calcs.holdingReturnRate > 0 ? 'border-red-400 bg-red-50/50' : 'border-slate-300'}`}
                                            />
                                        )
                                    ) : row.seq === '5' ? (
                                        isLinked ? (
                                            <span className="font-mono text-sm">{fmt(calcs.effectiveResalePrice)}</span>
                                        ) : (
                                            <input
                                                value={state.resalePrice}
                                                onChange={e => updateField('resalePrice', e.target.value)}
                                                placeholder="输入价格"
                                                className="w-full text-right font-mono text-sm font-semibold text-slate-800 bg-transparent outline-none border-b border-dashed border-slate-300 focus:border-blue-400 px-1"
                                            />
                                        )
                                    ) : fmt(row.value)}
                                </div>
                                {/* 单位 */}
                                <div className={`text-xs text-slate-400 px-3 py-2.5 text-center ${isTotal ? 'bg-blue-50/50' : ''}`}>
                                    {row.unit}
                                </div>
                                {/* 说明 */}
                                <div className={tdDesc}>
                                    {row.description}
                                </div>
                                {/* 后台费率/参数 */}
                                <div className={tdParam}>
                                    {row.isBuildingArea ? (
                                        <button
                                            onClick={handleBldAreaToggle}
                                            className={`text-[10px] px-2 py-0.5 rounded border transition-colors ${isBldLinked ? 'text-amber-600 border-amber-300 bg-amber-50 hover:bg-amber-100' : 'text-blue-600 border-blue-300 bg-blue-50 hover:bg-blue-100'}`}
                                            title={isBldLinked ? '点击解锁，手动修改建筑面积' : '点击恢复为基础信息中的建筑面积'}
                                        >
                                            {isBldLinked ? '✎ 修改' : '↺ 恢复默认'}
                                        </button>
                                    ) : isParamRow ? (
                                        <span className="text-xs text-slate-300">—</span>
                                    ) : row.seq === '5' ? (
                                        <select
                                            value={state.resalePriceSource}
                                            onChange={e => updateField('resalePriceSource', e.target.value)}
                                            className="w-[7.5rem] h-7 text-[11px] border border-slate-200 rounded px-1.5 outline-none focus:border-slate-400 bg-white text-slate-600 appearance-none cursor-pointer"
                                            style={{ backgroundImage: 'url("data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%278%27 height=%275%27%3E%3Cpath d=%27M0 0l4 5 4-5z%27 fill=%27%2394a3b8%27/%3E%3C/svg%3E")', backgroundRepeat: 'no-repeat', backgroundPosition: 'right 4px center', paddingRight: '18px' }}
                                        >
                                            <option value="manual">手动输入</option>
                                            {enabledMethods.includes('sales-comp') && (
                                                <option value="salesComp">引用比较法</option>
                                            )}
                                            {enabledMethods.includes('cost-approach') && (
                                                <option value="cost">引用成本法</option>
                                            )}
                                        </select>
                                    ) : row.paramKey ? (
                                        <div className="flex items-center gap-1.5">
                                            <input
                                                value={state[row.paramKey]}
                                                onChange={e => updateField(row.paramKey!, e.target.value)}
                                                className="w-20 text-xs font-mono text-right border border-slate-200 rounded px-2 py-1 outline-none focus:border-slate-400 bg-white"
                                            />
                                            {row.paramUnit && (
                                                <span className="text-xs text-slate-400 shrink-0">{row.paramUnit}</span>
                                            )}
                                        </div>
                                    ) : (
                                        <span className="text-xs text-slate-300">—</span>
                                    )}
                                </div>
                            </div>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
