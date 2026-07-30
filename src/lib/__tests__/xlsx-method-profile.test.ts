import PizZip from 'pizzip';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';

import type { MethodKey } from '@/lib/solution-contract';
import {
  compileXlsxMethodProfile,
  parseXlsxMethodContract,
} from '@/lib/xlsx-method-profile';
import { preflightWorkbook } from '@/lib/xlsx-output-contract';

const ALL_METHODS: MethodKey[] = ['sales-comp', 'cost-approach', 'income-approach'];

function createMethodWorkbook(methods: MethodKey[] = ALL_METHODS): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['公共输入', '值'],
    ['项目名称', '极简功能测试'],
  ]), '公共数据');

  const sheetNames: Record<MethodKey, string> = {
    'sales-comp': '比较法测试',
    'cost-approach': '成本法测试',
    'income-approach': '收益法测试',
  };
  for (const method of methods) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['方法', '结果'],
      [method, method === 'sales-comp' ? 100 : method === 'cost-approach' ? 200 : 300],
    ]), sheetNames[method]);
    if (method === 'cost-approach') {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['基准地价参数', 1]]), '基准地价法');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['建安费参数', 1]]), '建安费确定');
    }
    if (method === 'income-approach') {
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['办公租金案例', 1]]), '办公比较法租金');
    }
  }
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['辅助', 1]]), '共享辅助');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['key', 'type', 'value', 'range', 'required', 'label', '所属方法'],
    ['SV_PROJECT_NAME', 'scalar', '极简功能测试', '', true, '项目名称', 'common'],
    ...methods.map((method, index) => [
      `SV_RESULT_${index + 1}`,
      'scalar',
      (index + 1) * 100,
      '',
      true,
      `${method}结果`,
      method,
    ]),
  ]), '_SmartVal');

  const configRows: unknown[][] = [[
    'method_key',
    'enable_name',
    'order_name',
    'sheet_name',
    'selected_state',
    'unselected_state',
    '',
    'enable_value',
    'order_value',
  ]];
  methods.forEach((method) => {
    const suffix = method.replace(/-/g, '_').toUpperCase();
    configRows.push([
      method,
      `SV_ENABLE_${suffix}`,
      `SV_ORDER_${suffix}`,
      sheetNames[method],
      'visible',
      'veryHidden',
      '',
      0,
      0,
    ]);
    if (method === 'sales-comp' || method === 'income-approach') {
      configRows.push([
        method,
        '',
        '',
        '共享辅助',
        'hidden',
        'veryHidden',
      ]);
    }
    if (method === 'cost-approach') {
      configRows.push(
        [method, '', '', '基准地价法', 'visible', 'veryHidden'],
        [method, '', '', '建安费确定', 'visible', 'veryHidden'],
      );
    }
    if (method === 'income-approach') {
      configRows.push([method, '', '', '办公比较法租金', 'visible', 'veryHidden']);
    }
  });
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(configRows), '_SmartValMethods');

  const names: NonNullable<XLSX.WorkBook['Workbook']>['Names'] = [];
  let configRow = 2;
  for (const method of methods) {
    const suffix = method.replace(/-/g, '_').toUpperCase();
    names.push({ Name: `SV_ENABLE_${suffix}`, Ref: `'${'_SmartValMethods'}'!$H$${configRow}` });
    names.push({ Name: `SV_ORDER_${suffix}`, Ref: `'${'_SmartValMethods'}'!$I$${configRow}` });
    configRow += 1;
    if (method === 'sales-comp' || method === 'income-approach') configRow += 1;
    if (method === 'cost-approach') configRow += 2;
    if (method === 'income-approach') configRow += 1;
  }
  workbook.Workbook = { Names: names };
  return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
}

function controlValue(bytes: Buffer, method: MethodKey, kind: 'ENABLE' | 'ORDER'): number {
  const suffix = method.replace(/-/g, '_').toUpperCase();
  const workbook = XLSX.read(bytes, { type: 'buffer' });
  const name = workbook.Workbook?.Names?.find((entry) => entry.Name === `SV_${kind}_${suffix}`);
  expect(name?.Ref).toBeTruthy();
  const match = /^'?([^']+)'?!\$?([A-Z]+)\$?([0-9]+)$/.exec(name!.Ref!);
  expect(match).toBeTruthy();
  return Number(workbook.Sheets[match![1]][`${match![2]}${match![3]}`]?.v);
}

describe('Excel method profile compiler', () => {
  it.each([
    { selectedMethods: ['sales-comp'] as MethodKey[] },
    { selectedMethods: ['cost-approach'] as MethodKey[] },
    { selectedMethods: ['income-approach'] as MethodKey[] },
    { selectedMethods: ['sales-comp', 'cost-approach'] as MethodKey[] },
    { selectedMethods: ['sales-comp', 'income-approach'] as MethodKey[] },
    { selectedMethods: ['cost-approach', 'income-approach'] as MethodKey[] },
  ])('compiles the supported one- and two-method profile $selectedMethods', ({ selectedMethods }) => {
    const result = compileXlsxMethodProfile({
      templateBytes: createMethodWorkbook(),
      selectedMethods,
    });

    expect(result.selectedMethods).toEqual(selectedMethods);
    ALL_METHODS.forEach((method) => {
      expect(controlValue(result.bytes, method, 'ENABLE')).toBe(selectedMethods.includes(method) ? 1 : 0);
      expect(controlValue(result.bytes, method, 'ORDER')).toBe(
        selectedMethods.includes(method) ? selectedMethods.indexOf(method) + 1 : 0,
      );
    });
    expect(result.sheetStates['公共数据']).toBe('visible');
    expect(result.sheetStates['_SmartValMethods']).toBe('veryHidden');
    expect(result.sheetStates['比较法测试']).toBe(selectedMethods.includes('sales-comp') ? 'visible' : 'veryHidden');
    expect(result.sheetStates['成本法测试']).toBe(selectedMethods.includes('cost-approach') ? 'visible' : 'veryHidden');
    expect(result.sheetStates['基准地价法']).toBe(selectedMethods.includes('cost-approach') ? 'visible' : 'veryHidden');
    expect(result.sheetStates['建安费确定']).toBe(selectedMethods.includes('cost-approach') ? 'visible' : 'veryHidden');
    expect(result.sheetStates['收益法测试']).toBe(selectedMethods.includes('income-approach') ? 'visible' : 'veryHidden');
    expect(result.sheetStates['办公比较法租金']).toBe(selectedMethods.includes('income-approach') ? 'visible' : 'veryHidden');
    expect(result.sheetStates['共享辅助']).toBe(
      selectedMethods.some((method) => method === 'sales-comp' || method === 'income-approach') ? 'hidden' : 'veryHidden',
    );
    expect(preflightWorkbook(result.bytes, { selectedMethods }).preflight.ok).toBe(true);
    expect(() => XLSX.read(result.bytes, { type: 'buffer' })).not.toThrow();
  });

  it('allows a template to declare only the methods it actually contains', () => {
    const bytes = createMethodWorkbook(['cost-approach', 'income-approach']);
    expect(parseXlsxMethodContract(bytes).supportedMethods).toEqual(['cost-approach', 'income-approach']);
    expect(() => compileXlsxMethodProfile({ templateBytes: bytes, selectedMethods: ['sales-comp'] }))
      .toThrowError(expect.objectContaining({ code: 'method_selection_unsupported' }));
  });

  it('preserves unknown media and drawing package entries byte-for-byte', () => {
    const zip = new PizZip(createMethodWorkbook());
    const media = Uint8Array.from([0, 1, 2, 127, 128, 254, 255]);
    const drawing = '<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"><xdr:twoCellAnchor/></xdr:wsDr>';
    zip.file('xl/media/image-test.bin', media);
    zip.file('xl/drawings/drawing-test.xml', drawing);
    const templateBytes = zip.generate({ type: 'nodebuffer', compression: 'DEFLATE' });

    const result = compileXlsxMethodProfile({ templateBytes, selectedMethods: ['sales-comp', 'income-approach'] });
    const compiled = new PizZip(result.bytes);
    expect(Array.from(compiled.file('xl/media/image-test.bin')!.asUint8Array())).toEqual(Array.from(media));
    expect(compiled.file('xl/drawings/drawing-test.xml')!.asText()).toBe(drawing);
  });

  it('rejects three methods even when the template contains all three', () => {
    expect(() => compileXlsxMethodProfile({
      templateBytes: createMethodWorkbook(),
      selectedMethods: ALL_METHODS,
    })).toThrowError(expect.objectContaining({ code: 'method_selection_too_many' }));
  });

  it('rejects enable and order controls that reuse one named cell', () => {
    const workbook = XLSX.read(createMethodWorkbook(), { type: 'buffer' });
    workbook.Sheets._SmartValMethods.C2 = { t: 's', v: 'SV_ENABLE_SALES_COMP' };
    const bytes = Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
    expect(() => parseXlsxMethodContract(bytes)).toThrowError(
      expect.objectContaining({ code: 'method_contract_control_conflict' }),
    );
  });
});
