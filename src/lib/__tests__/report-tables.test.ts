/**
 * 报告表格生成器 — 快速冒烟测试
 * 运行: npx tsx src/lib/__tests__/report-tables.test.ts
 */

import { generateAllComparisonTables } from '../report-table-generator';

// 复用 MarketApproachConsole 的计分逻辑
function getFactorScore(factor: any, caseId: string): number {
    const cv = factor.cellValues[caseId];
    if (cv && cv.value != null) return cv.value;
    const cr = factor.caseRatings[caseId];
    if (!cr) return 100;
    const n = parseFloat(cr);
    if (isNaN(n) || n === 0) return 100;
    return Math.round((100 / n) * 10000) / 100;
}

function calcComprehensiveCoefficient(factors: any[], caseId: string): number {
    let p = 1;
    for (const f of factors) {
        const s = getFactorScore(f, caseId);
        p *= s === 0 ? 1 : s / 100;
    }
    return Math.round(p * 10000) / 10000;
}

const data: any = {
    cases: [
        { id: 'A', name: '实例A', basePrice: 15000 },
        { id: 'B', name: '实例B', basePrice: 14500 },
        { id: 'C', name: '实例C', basePrice: 15200 },
    ],
    factors: [
        {
            name: '交易情况', subjectRating: '100',
            caseRatings: { A: '100', B: '100', C: '100' },
            notes: { A: '正常', B: '正常', C: '正常' }, cellValues: {},
        },
        {
            name: '市场状况', subjectRating: '一般',
            caseRatings: { A: '100', B: '98', C: '102' },
            notes: { A: '平稳', B: '略降', C: '略涨' }, cellValues: {},
        },
        {
            name: '位置', subjectRating: '一般',
            caseRatings: { A: '100', B: '100', C: '100' },
            notes: { A: '同区', B: '同区', C: '同区' }, cellValues: {},
        },
    ],
    getFactorScore,
    calcComprehensiveCoefficient,
};

const { table1, table2, table3 } = generateAllComparisonTables(data);

console.log('=== 表一：条件说明表 ===');
console.log(table1);
console.log('');
console.log('=== 表二：条件指数表 ===');
console.log(table2);
console.log('');
console.log('=== 表三：修正系数表 ===');
console.log(table3);
console.log('');
console.log('综合修正系数 A:', calcComprehensiveCoefficient(data.factors, 'A'));
console.log('综合修正系数 B:', calcComprehensiveCoefficient(data.factors, 'B'));
console.log('综合修正系数 C:', calcComprehensiveCoefficient(data.factors, 'C'));
console.log('比准单价 A:', Math.round(15000 * calcComprehensiveCoefficient(data.factors, 'A')));
console.log('比准单价 B:', Math.round(14500 * calcComprehensiveCoefficient(data.factors, 'B')));
console.log('比准单价 C:', Math.round(15200 * calcComprehensiveCoefficient(data.factors, 'C')));
