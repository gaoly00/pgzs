import { describe, expect, it } from 'vitest';
import { generateAllComparisonTables } from '../report-table-generator';

interface ComparisonCase {
  id: string;
  name: string;
  basePrice: number;
  transactionDate: string;
}

interface ComparisonFactor {
  id: string;
  category: string;
  name: string;
  step: number;
  subjectRating: string;
  caseRatings: Record<string, string>;
  notes: Record<string, string>;
  cellValues: Record<string, { raw: string; value: number | null }>;
}

function getFactorScore(factor: ComparisonFactor, caseId: string): number {
  const cellValue = factor.cellValues[caseId];
  if (cellValue?.value != null) return cellValue.value;

  const rating = factor.caseRatings[caseId];
  if (!rating) return 100;

  const numericRating = Number.parseFloat(rating);
  if (!Number.isFinite(numericRating) || numericRating === 0) return 100;

  return Math.round((100 / numericRating) * 10000) / 100;
}

function calcComprehensiveCoefficient(factors: ComparisonFactor[], caseId: string): number {
  const product = factors.reduce((current, factor) => {
    const score = getFactorScore(factor, caseId);
    return current * (score === 0 ? 1 : score / 100);
  }, 1);

  return Math.round(product * 10000) / 10000;
}

const cases: ComparisonCase[] = [
  { id: 'A', name: '案例A', basePrice: 15000, transactionDate: '2026-01-01' },
  { id: 'B', name: '案例B', basePrice: 14500, transactionDate: '2026-01-01' },
  { id: 'C', name: '案例C', basePrice: 15200, transactionDate: '2026-01-01' },
];

const factors: ComparisonFactor[] = [
  {
    id: 'transaction',
    category: 'condition',
    name: '交易情况',
    step: 2,
    subjectRating: '100',
    caseRatings: { A: '100', B: '100', C: '100' },
    notes: { A: '正常', B: '正常', C: '正常' },
    cellValues: {},
  },
  {
    id: 'market',
    category: 'condition',
    name: '市场状况',
    step: 2,
    subjectRating: '一般',
    caseRatings: { A: '100', B: '98', C: '102' },
    notes: { A: '平稳', B: '略降', C: '略涨' },
    cellValues: {},
  },
  {
    id: 'location',
    category: 'condition',
    name: '位置',
    step: 2,
    subjectRating: '一般',
    caseRatings: { A: '100', B: '100', C: '100' },
    notes: { A: '同区', B: '同区', C: '同区' },
    cellValues: {},
  },
];

const tableData = {
  cases,
  factors,
  getFactorScore,
  calcComprehensiveCoefficient,
};

describe('report table generator', () => {
  it('generates all three comparison tables', () => {
    const tables = generateAllComparisonTables(tableData);

    expect(tables.table1).toContain('<table class="report-table">');
    expect(tables.table2).toContain('<table class="report-table">');
    expect(tables.table3).toContain('<table class="report-table">');
    expect(tables.table1).toContain('交易情况');
    expect(tables.table2).toContain('市场状况');
    expect(tables.table3).toContain('修正系数');
  });

  it('calculates comprehensive coefficients used by the summary table', () => {
    expect(calcComprehensiveCoefficient(factors, 'A')).toBe(1);
    expect(calcComprehensiveCoefficient(factors, 'B')).toBe(1.0204);
    expect(calcComprehensiveCoefficient(factors, 'C')).toBe(0.9804);
  });

  it('includes rounded adjusted unit prices in the coefficient table', () => {
    const { table3 } = generateAllComparisonTables(tableData);

    expect(table3).toContain('15,000');
    expect(table3).toContain('14,796');
    expect(table3).toContain('14,902');
  });
});
