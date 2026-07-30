import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { Document, Packer, Paragraph } from 'docx';

import {
  compileMethodPreview,
  inspectMethodTemplates,
} from '@/lib/solution-method-preview';

function xlsxTemplate(): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['key', 'type', 'value', 'range', 'required', 'label'],
    ['SV_RESULT', 'scalar', 100, '', true, '结果'],
  ]), '_SmartVal');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['method_key', 'enable_name', 'order_name', 'sheet_name', 'selected_state', 'unselected_state', '', 'enable', 'order'],
    ['cost-approach', 'SV_ENABLE_COST', 'SV_ORDER_COST', '成本法', 'visible', 'veryHidden', '', 0, 0],
    ['income-approach', 'SV_ENABLE_INCOME', 'SV_ORDER_INCOME', '收益法', 'visible', 'veryHidden', '', 0, 0],
  ]), '_SmartValMethods');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['cost']]), '成本法');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['income']]), '收益法');
  workbook.Workbook = {
    Names: [
      { Name: 'SV_ENABLE_COST', Ref: "'_SmartValMethods'!$H$2" },
      { Name: 'SV_ORDER_COST', Ref: "'_SmartValMethods'!$I$2" },
      { Name: 'SV_ENABLE_INCOME', Ref: "'_SmartValMethods'!$H$3" },
      { Name: 'SV_ORDER_INCOME', Ref: "'_SmartValMethods'!$I$3" },
    ],
  };
  return XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

async function wordTemplate(): Promise<Buffer> {
  return Packer.toBuffer(new Document({
    sections: [{
      children: [
        new Paragraph('common'),
        new Paragraph('[[#SV_METHOD_COST_APPROACH]]'),
        new Paragraph('cost'),
        new Paragraph('[[/SV_METHOD_COST_APPROACH]]'),
        new Paragraph('[[#SV_METHOD_INCOME_APPROACH]]'),
        new Paragraph('income'),
        new Paragraph('[[/SV_METHOD_INCOME_APPROACH]]'),
      ],
    }],
  }));
}

async function wordTemplateWithGuidanceBlocks(): Promise<Buffer> {
  return Packer.toBuffer(new Document({
    sections: [{
      children: [
        new Paragraph('common'),
        new Paragraph('[[#SV_METHOD_COST_APPROACH]]'),
        new Paragraph('[[SV_METHOD_COST_APPROACH_ORDER_CN]] cost'),
        new Paragraph('[[/SV_METHOD_COST_APPROACH]]'),
        new Paragraph('[[#SV_METHOD_INCOME_APPROACH]]'),
        new Paragraph('[[SV_METHOD_INCOME_APPROACH_ORDER_CN]] income'),
        new Paragraph('[[/SV_METHOD_INCOME_APPROACH]]'),
        new Paragraph('[[#SV_PROFILE_COST_APPROACH__INCOME_APPROACH]]'),
        new Paragraph('selected [[SV_SELECTED_METHODS_CN]] count [[SV_SELECTED_METHOD_COUNT_CN]]'),
        new Paragraph('[[/SV_PROFILE_COST_APPROACH__INCOME_APPROACH]]'),
      ],
    }],
  }));
}

describe('solution method preview', () => {
  it('inspects matched Excel and Word method declarations', async () => {
    const result = inspectMethodTemplates({
      excelBytes: xlsxTemplate(),
      wordBytes: await wordTemplate(),
    });

    expect(result.ok).toBe(true);
    expect(result.excelMethods).toEqual(['cost-approach', 'income-approach']);
    expect(result.wordMethods).toEqual(['cost-approach', 'income-approach']);
    expect(result.wordProfileBlockCount).toBe(0);
    expect(result.wordMethodValueTokenCount).toBe(0);
    expect(result.warnings).toHaveLength(2);
    expect(result.profiles.map((profile) => profile.id)).toEqual([
      'cost-approach',
      'income-approach',
      'cost-approach+income-approach',
    ]);
  });

  it('reports Word profile blocks and method conclusion tokens', async () => {
    const result = inspectMethodTemplates({
      excelBytes: xlsxTemplate(),
      wordBytes: await wordTemplateWithGuidanceBlocks(),
    });

    expect(result.ok).toBe(true);
    expect(result.wordProfileBlockCount).toBe(1);
    expect(result.wordMethodValueTokenCount).toBe(4);
    expect(result.warnings).toEqual([]);
  });

  it('downloads compiled Excel and Word previews for a selected profile', async () => {
    const excelBytes = xlsxTemplate();
    const wordBytes = await wordTemplate();

    const excel = compileMethodPreview({
      kind: 'excel',
      selectedMethods: ['cost-approach'],
      excelBytes,
      wordBytes,
      excelFile: {
        fileName: '机构测试测算母版.xlsx',
        storagePath: 'solution/excel.xlsx',
        sha256: 'excel-sha',
        size: 10,
      },
    });
    const word = compileMethodPreview({
      kind: 'word',
      selectedMethods: ['cost-approach'],
      excelBytes,
      wordBytes,
      wordFile: {
        fileName: '机构测试报告模板.docx',
        storagePath: 'solution/word.docx',
        sha256: 'word-sha',
        size: 10,
      },
    });

    expect(excel.fileName).toBe('成本法-测算表预览-机构测试测算母版.xlsx');
    expect(word.fileName).toBe('成本法-报告预览-机构测试报告模板.docx');
    expect(excel.bytes.length).toBeGreaterThan(0);
    expect(word.bytes.length).toBeGreaterThan(0);
  });
});
