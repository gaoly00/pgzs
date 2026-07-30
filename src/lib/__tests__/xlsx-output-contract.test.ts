import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';

import { preflightWorkbook } from '@/lib/xlsx-output-contract';

function workbookBytes(options?: {
  namedRange?: boolean;
  explicitRange?: string;
  duplicate?: boolean;
  methodAware?: boolean;
}): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['案例', '价格'],
    ['A', 100],
    ['B', 120],
  ]), '比较法');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['key', 'type', 'value', 'range', 'required', 'label', '所属方法'],
    ['SV_RESULT_PRICE', 'scalar', 110, '', true, '比准价格', options?.methodAware ? 'sales-comp' : ''],
    ['SV_BLOCK_SALES', 'block', '', options?.explicitRange ?? '', true, '比较法表格', options?.methodAware ? 'sales-comp' : ''],
    ...(options?.methodAware ? [['SV_COST_RESULT', 'scalar', '', '', true, '成本法结果', 'cost-approach']] : []),
    ...(options?.duplicate ? [['SV_RESULT_PRICE', 'scalar', 120]] : []),
  ]), '_SmartVal');
  if (options?.namedRange) {
    workbook.Workbook = { Names: [{ Name: 'SV_BLOCK_SALES', Ref: "'比较法'!$A$1:$B$3" }] };
  }
  return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
}

describe('_SmartVal output contract', () => {
  it('reads scalars by contract key and blocks from a workbook named range', () => {
    const result = preflightWorkbook(workbookBytes({ namedRange: true }));
    expect(result.preflight.ok).toBe(true);
    expect(result.extraction.scalars.SV_RESULT_PRICE).toBe(110);
    expect(result.extraction.blocks.SV_BLOCK_SALES.rows).toEqual([
      ['案例', '价格'],
      ['A', 100],
      ['B', 120],
    ]);
  });

  it('accepts an explicit sheet range when no named range exists', () => {
    const result = preflightWorkbook(workbookBytes({ explicitRange: "'比较法'!A1:B2" }));
    expect(result.preflight.ok).toBe(true);
    expect(result.extraction.blocks.SV_BLOCK_SALES.source).toBe("'比较法'!A1:B2");
  });

  it('does not fall back to legacy sheets when the contract range is absent', () => {
    const result = preflightWorkbook(workbookBytes());
    expect(result.preflight.ok).toBe(false);
    expect(result.extraction.blocks).toEqual({});
    expect(result.preflight.issues).toContainEqual(expect.objectContaining({ code: 'block_range_missing' }));
  });

  it('rejects duplicate semantic keys', () => {
    const result = preflightWorkbook(workbookBytes({ namedRange: true, duplicate: true }));
    expect(result.preflight.ok).toBe(false);
    expect(result.preflight.issues).toContainEqual(expect.objectContaining({ code: 'duplicate_key', key: 'SV_RESULT_PRICE' }));
  });

  it('only requires common and selected-method outputs when a method selection is provided', () => {
    const bytes = workbookBytes({ namedRange: true, methodAware: true });
    expect(preflightWorkbook(bytes).preflight.issues).toContainEqual(
      expect.objectContaining({ code: 'required_scalar_empty', key: 'SV_COST_RESULT' }),
    );

    const salesOnly = preflightWorkbook(bytes, { selectedMethods: ['sales-comp'] });
    expect(salesOnly.preflight.ok).toBe(true);
    expect(salesOnly.extraction.scalars).not.toHaveProperty('SV_COST_RESULT');

    const costOnly = preflightWorkbook(bytes, { selectedMethods: ['cost-approach'] });
    expect(costOnly.preflight.ok).toBe(false);
    expect(costOnly.preflight.issues).toContainEqual(
      expect.objectContaining({ code: 'required_scalar_empty', key: 'SV_COST_RESULT' }),
    );
  });

  it('rejects unknown values in the method ownership column', () => {
    const workbook = XLSX.read(workbookBytes({ namedRange: true }), { type: 'buffer' });
    workbook.Sheets._SmartVal.G2 = { t: 's', v: 'unknown-method' };
    const bytes = Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
    expect(preflightWorkbook(bytes, { selectedMethods: ['sales-comp'] }).preflight.issues).toContainEqual(
      expect.objectContaining({ code: 'contract_method_invalid', key: 'SV_RESULT_PRICE' }),
    );
  });
});
