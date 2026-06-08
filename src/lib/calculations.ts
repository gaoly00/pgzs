import type { Project, SalesCompCase } from '@/types';

/** null → 0 for calculations */
function n(v: number | null | undefined): number {
    return v ?? 0;
}

// ============================================================
// Sales Comparison Calculations
// ============================================================

/** Recalculate adjustedPrice & weight for all cases */
export function recalcSalesCompCases(cases: SalesCompCase[]): SalesCompCase[] {
    const count = cases.length;
    return cases.map((c) => ({
        ...c,
        adjustedPrice: c.unitPrice !== null ? c.unitPrice * 1.0 : null,
        weight: count > 0 ? 1 / count : null,
    }));
}

/** Indicated Unit Price = Σ(adjustedPrice × weight) */
export function calcSalesCompUnitPrice(cases: SalesCompCase[]): number {
    const recalced = recalcSalesCompCases(cases);
    return recalced.reduce((sum, c) => sum + n(c.adjustedPrice) * n(c.weight), 0);
}

/** Indicated Total Value = unitPrice × GFA */
export function calcSalesCompTotalValue(cases: SalesCompCase[], gfa: number | null): number {
    return calcSalesCompUnitPrice(cases) * n(gfa);
}

// ============================================================
// Cost Approach Calculations
// ============================================================

/** Total Cost = Σ(amounts) */
export function calcCostTotal(project: Project): number {
    return (project.costItems ?? []).reduce((sum, item) => sum + n(item.amount), 0);
}

/** Cost Unit Price = Total Cost / GFA */
export function calcCostUnitPrice(project: Project): number {
    const gfa = n(project.gfa);
    if (gfa === 0) return 0;
    return calcCostTotal(project) / gfa;
}

/** Cost Indicated Total Value = Total Cost */
export function calcCostTotalValue(project: Project): number {
    return calcCostTotal(project);
}

// ============================================================
// Conclusion Calculations
// ============================================================

export function calcFinalUnitPrice(project: Project): number {
    const conclusion = project.conclusion ?? { selectedMethod: 'salesComp' as const, manualUnitPrice: null, manualReason: '' };
    switch (conclusion.selectedMethod) {
        case 'salesComp': {
            const sr = (project as any).salesResult;
            if (sr && sr.unitPrice !== null && sr.unitPrice !== undefined) {
                return sr.unitPrice;
            }
            return calcSalesCompUnitPrice(project.salesCompCases ?? []);
        }
        case 'cost':
            return calcCostUnitPrice(project);
        case 'manual':
            return n(conclusion.manualUnitPrice);
        default:
            return 0;
    }
}

export function calcFinalTotalValue(project: Project): number {
    const conclusion = project.conclusion ?? { selectedMethod: 'salesComp' as const, manualUnitPrice: null, manualReason: '' };
    switch (conclusion.selectedMethod) {
        case 'salesComp': {
            const sr = (project as any).salesResult;
            if (sr && sr.totalValue !== null && sr.totalValue !== undefined) {
                return sr.totalValue;
            }
            return calcSalesCompTotalValue(project.salesCompCases ?? [], project.gfa);
        }
        case 'cost':
            return calcCostTotalValue(project);
        case 'manual':
            return n(conclusion.manualUnitPrice) * n(project.gfa);
        default:
            return 0;
    }
}

// ============================================================
// Income Approach Calculations (收益法)
// ============================================================

/** 1.1 年潜在毛租金收入 = 月租金 × 12 × 建筑面积 */
export function calcAnnualPotentialRent(monthlyRent: number, buildingArea: number): number {
    return monthlyRent * 12 * buildingArea;
}

/** 1.2 空置和收租损失 = 年潜在毛租金收入 × 空置率 */
export function calcVacancyLoss(potentialRent: number, vacancyRate: number): number {
    return potentialRent * vacancyRate;
}

/** 1.3 其他收入 = 月租金 × 建筑面积 × 其他收入比例 */
export function calcOtherIncome(monthlyRent: number, buildingArea: number, otherIncomeRate: number): number {
    return monthlyRent * buildingArea * otherIncomeRate;
}

/** 1 年有效毛收入 = 1.1 - 1.2 + 1.3 */
export function calcEffectiveGrossIncome(potentialRent: number, vacancyLoss: number, otherIncome: number): number {
    return potentialRent - vacancyLoss + otherIncome;
}

/** 2.1 管理维修费 = 年有效毛收入 × 管理维修费率 */
export function calcManagementFee(effectiveIncome: number, rate: number): number {
    return effectiveIncome * rate;
}

/** 2.2 物业管理费 = 建筑面积 × 月物业费标准 × 12 */
export function calcPropertyManagementFee(buildingArea: number, monthlyFee: number): number {
    return buildingArea * monthlyFee * 12;
}

/** 2.3 供暖费 = 建筑面积 × 供暖费标准 */
export function calcHeatingFee(buildingArea: number, heatingFee: number): number {
    return buildingArea * heatingFee;
}

/** 2.4 租赁税费 = (年潜在毛租金收入 - 空置损失) ÷ (1 + 其他收入比例) × 租赁税费率 */
export function calcLeaseTax(potentialRent: number, vacancyLoss: number, otherIncomeRate: number, taxRate: number): number {
    const effectiveRate = 1 + otherIncomeRate;
    if (effectiveRate === 0) return 0;
    return (potentialRent - vacancyLoss) / effectiveRate * taxRate;
}

/** 2 年运营费用 = 2.1 + 2.2 + 2.3 + 2.4 */
export function calcOperatingExpenses(managementFee: number, propertyFee: number, heatingFee: number, leaseTax: number): number {
    return managementFee + propertyFee + heatingFee + leaseTax;
}

/** 3 年净收益 = 年有效毛收入 - 年运营费用 */
export function calcNetIncome(effectiveIncome: number, operatingExpenses: number): number {
    return effectiveIncome - operatingExpenses;
}

/** 年金因子 = [1 - ((1 + g) / (1 + r))^n] / (r - g) */
export function calcHoldingValueFactor(returnRate: number, growthRate: number, period: number): number {
    if (returnRate <= growthRate) return 0;  // 无效输入
    const base = (1 + growthRate) / (1 + returnRate);
    const n = Math.max(0, Math.round(period));
    if (n === 0) return 0;
    return (1 - Math.pow(base, n)) / (returnRate - growthRate);
}

/** 4 持有期价值 = 年净收益 × 年金因子 */
export function calcHoldingValue(netIncome: number, returnRate: number, growthRate: number, period: number): number {
    const factor = calcHoldingValueFactor(returnRate, growthRate, period);
    return netIncome * factor;
}

// ============================================================
// 转售收益计算 (Resale Income Calculations)
// ============================================================

/** 复利终值 = PV × (1 + rate)^n */
export function calcFutureValue(presentValue: number, rate: number, period: number): number {
    const n = Math.max(0, Math.round(period));
    if (n === 0) return presentValue;
    return presentValue * Math.pow(1 + rate, n);
}

/** 折现现值 = FV ÷ (1 + rate)^n */
export function calcPresentValue(futureValue: number, rate: number, period: number): number {
    const n = Math.max(0, Math.round(period));
    if (n === 0) return futureValue;
    return futureValue / Math.pow(1 + rate, n);
}
