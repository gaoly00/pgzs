import { describe, it, expect } from 'vitest';
import { parseNumberInput, formatNumberForInput, formatCurrency } from '../format';

describe('format 工具函数', () => {
  describe('parseNumberInput', () => {
    it('空字符串返回 null', () => {
      expect(parseNumberInput('')).toBeNull();
    });

    it('仅负号返回 null', () => {
      expect(parseNumberInput('-')).toBeNull();
    });

    it('有效整数字符串返回 number', () => {
      expect(parseNumberInput('123')).toBe(123);
      expect(parseNumberInput('0')).toBe(0);
      expect(parseNumberInput('-5')).toBe(-5);
    });

    it('有效小数字符串返回 number', () => {
      expect(parseNumberInput('3.14')).toBe(3.14);
      expect(parseNumberInput('0.5')).toBe(0.5);
      expect(parseNumberInput('-2.718')).toBe(-2.718);
    });

    it('无法解析的字符串返回 null', () => {
      expect(parseNumberInput('abc')).toBeNull();
      expect(parseNumberInput('12abc')).toBeNull();
    });

    it('科学计数法正确解析', () => {
      expect(parseNumberInput('1e3')).toBe(1000);
      expect(parseNumberInput('2.5e2')).toBe(250);
    });
  });

  describe('formatNumberForInput', () => {
    it('null 返回空字符串', () => {
      expect(formatNumberForInput(null)).toBe('');
    });

    it('数字返回字符串表示', () => {
      expect(formatNumberForInput(123)).toBe('123');
      expect(formatNumberForInput(0)).toBe('0');
      expect(formatNumberForInput(3.14)).toBe('3.14');
      expect(formatNumberForInput(-5)).toBe('-5');
    });
  });

  describe('formatCurrency', () => {
    it('格式化为两位小数', () => {
      const result = formatCurrency(1234.5);
      // 中文 locale 千分位可能使用 , 分隔
      expect(result).toContain('1,234.50');
    });

    it('整数也显示两位小数', () => {
      const result = formatCurrency(1000);
      expect(result).toContain('1,000.00');
    });

    it('零值', () => {
      expect(formatCurrency(0)).toBe('0.00');
    });

    it('大数值正确格式化', () => {
      const result = formatCurrency(1234567.89);
      expect(result).toContain('1,234,567.89');
    });
  });
});
