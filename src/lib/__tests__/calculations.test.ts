import { describe, it, expect } from 'vitest';
import type { SalesCompCase, Project } from '@/types';
import {
  recalcSalesCompCases,
  calcSalesCompUnitPrice,
  calcSalesCompTotalValue,
  calcCostTotal,
  calcCostUnitPrice,
  calcCostTotalValue,
  calcFinalUnitPrice,
  calcFinalTotalValue,
} from '../calculations';

// 用于测试的辅助工厂函数
function makeCases(prices: (number | null)[]): SalesCompCase[] {
  return prices.map((p, i) => ({
    id: `case-${i}`,
    caseName: `案例${i + 1}`,
    transactionDate: '2026-01-01',
    unitPrice: p,
    area: 100,
    adjustedPrice: null,
    weight: null,
  }));
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'test-001',
    tenantId: 'tenant-1',
    name: '测试项目',
    projectType: 'real-estate',
    valuationDate: '2026-01-01',
    propertyType: '住宅',
    gfa: 100,
    address: '测试地址',
    valuationMethods: ['sales-comp'],
    salesAnchors: {},
    salesResult: { unitPrice: null, totalValue: null },
    valuationConclusion: {
      methodWeights: {},
      finalUnitPrice: null,
      finalTotalPrice: null,
      finalTotalPriceWan: null,
      buildingArea: null,
      activeMethods: [],
    },
    extractedMetrics: {},
    customFields: [],
    status: { isDirty: false, reportGeneratedAt: null },
    basicInfo: {},
    createdBy: 'user-1',
    createdAt: '2026-01-01',
    updatedAt: '2026-01-01',
    ...overrides,
  };
}

describe('比较法计算', () => {
  describe('recalcSalesCompCases', () => {
    it('为每个案例计算 adjustedPrice 和 weight', () => {
      const cases = makeCases([1000, 2000, 3000]);
      const result = recalcSalesCompCases(cases);

      expect(result).toHaveLength(3);
      // adjustedPrice = unitPrice * 1.0
      expect(result[0].adjustedPrice).toBe(1000);
      expect(result[1].adjustedPrice).toBe(2000);
      expect(result[2].adjustedPrice).toBe(3000);
      // weight = 1 / N
      expect(result[0].weight).toBeCloseTo(1 / 3);
      expect(result[1].weight).toBeCloseTo(1 / 3);
    });

    it('unitPrice 为 null 时 adjustedPrice 也为 null', () => {
      const cases = makeCases([1000, null]);
      const result = recalcSalesCompCases(cases);

      expect(result[0].adjustedPrice).toBe(1000);
      expect(result[1].adjustedPrice).toBeNull();
      // weight 仍然按总数计算
      expect(result[0].weight).toBeCloseTo(0.5);
    });

    it('空数组返回空数组', () => {
      expect(recalcSalesCompCases([])).toEqual([]);
    });
  });

  describe('calcSalesCompUnitPrice', () => {
    it('计算加权平均单价', () => {
      const cases = makeCases([1000, 2000, 3000]);
      const price = calcSalesCompUnitPrice(cases);
      // (1000 * 1/3) + (2000 * 1/3) + (3000 * 1/3) = 2000
      expect(price).toBeCloseTo(2000);
    });

    it('单个案例返回其单价', () => {
      const cases = makeCases([5000]);
      expect(calcSalesCompUnitPrice(cases)).toBeCloseTo(5000);
    });

    it('空数组返回 0', () => {
      expect(calcSalesCompUnitPrice([])).toBe(0);
    });
  });

  describe('calcSalesCompTotalValue', () => {
    it('总价 = 单价 × GFA', () => {
      const cases = makeCases([1000, 2000, 3000]);
      const total = calcSalesCompTotalValue(cases, 200);
      // 单价 2000 * 面积 200 = 400000
      expect(total).toBeCloseTo(400000);
    });

    it('GFA 为 null 时总价为 0', () => {
      const cases = makeCases([1000]);
      expect(calcSalesCompTotalValue(cases, null)).toBe(0);
    });
  });
});

describe('成本法计算', () => {
  describe('calcCostTotal', () => {
    it('汇总所有成本项金额', () => {
      const project = makeProject({
        costItems: [
          { id: '1', name: '土地成本', amount: 100000 },
          { id: '2', name: '建安工程费', amount: 200000 },
          { id: '3', name: '其他费用', amount: 50000 },
        ],
      });
      expect(calcCostTotal(project)).toBe(350000);
    });

    it('无成本项返回 0', () => {
      const project = makeProject({ costItems: [] });
      expect(calcCostTotal(project)).toBe(0);
    });

    it('成本项 amount 为 null 视为 0', () => {
      const project = makeProject({
        costItems: [
          { id: '1', name: '土地成本', amount: 100000 },
          { id: '2', name: '待填写', amount: null },
        ],
      });
      expect(calcCostTotal(project)).toBe(100000);
    });
  });

  describe('calcCostUnitPrice', () => {
    it('单价 = 总成本 / GFA', () => {
      const project = makeProject({
        gfa: 200,
        costItems: [{ id: '1', name: '总计', amount: 400000 }],
      });
      expect(calcCostUnitPrice(project)).toBe(2000);
    });

    it('GFA 为 0 时返回 0（避免除零）', () => {
      const project = makeProject({
        gfa: 0,
        costItems: [{ id: '1', name: '总计', amount: 400000 }],
      });
      expect(calcCostUnitPrice(project)).toBe(0);
    });

    it('GFA 为 null 时返回 0', () => {
      const project = makeProject({
        gfa: null,
        costItems: [{ id: '1', name: '总计', amount: 400000 }],
      });
      expect(calcCostUnitPrice(project)).toBe(0);
    });
  });
});

describe('结论计算', () => {
  describe('calcFinalUnitPrice', () => {
    it('手动模式返回 manualUnitPrice', () => {
      const project = makeProject({
        conclusion: {
          selectedMethod: 'manual',
          manualUnitPrice: 8888,
          manualReason: '市场调研',
        },
      });
      expect(calcFinalUnitPrice(project)).toBe(8888);
    });

    it('手动模式 price 为 null 返回 0', () => {
      const project = makeProject({
        conclusion: {
          selectedMethod: 'manual',
          manualUnitPrice: null,
          manualReason: '',
        },
      });
      expect(calcFinalUnitPrice(project)).toBe(0);
    });

    it('成本法模式使用 calcCostUnitPrice', () => {
      const project = makeProject({
        gfa: 100,
        conclusion: {
          selectedMethod: 'cost',
          manualUnitPrice: null,
          manualReason: '',
        },
        costItems: [{ id: '1', name: '总计', amount: 500000 }],
      });
      // 500000 / 100 = 5000
      expect(calcFinalUnitPrice(project)).toBe(5000);
    });

    it('比较法模式优先使用 salesResult', () => {
      const project = makeProject({
        conclusion: {
          selectedMethod: 'salesComp',
          manualUnitPrice: null,
          manualReason: '',
        },
        salesResult: { unitPrice: 7777, totalValue: 777700 },
      });
      expect(calcFinalUnitPrice(project)).toBe(7777);
    });

    it('无结论时默认使用比较法', () => {
      const project = makeProject({
        salesResult: { unitPrice: 3000, totalValue: 300000 },
      });
      expect(calcFinalUnitPrice(project)).toBe(3000);
    });
  });

  describe('calcFinalTotalValue', () => {
    it('手动模式总价 = 单价 × GFA', () => {
      const project = makeProject({
        gfa: 150,
        conclusion: {
          selectedMethod: 'manual',
          manualUnitPrice: 2000,
          manualReason: '',
        },
      });
      expect(calcFinalTotalValue(project)).toBe(300000);
    });

    it('比较法模式优先使用 salesResult.totalValue', () => {
      const project = makeProject({
        conclusion: {
          selectedMethod: 'salesComp',
          manualUnitPrice: null,
          manualReason: '',
        },
        salesResult: { unitPrice: 5000, totalValue: 500000 },
      });
      expect(calcFinalTotalValue(project)).toBe(500000);
    });
  });
});
