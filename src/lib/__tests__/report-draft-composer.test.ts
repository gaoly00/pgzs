import { Document, Packer, Paragraph } from 'docx';
import PizZip from 'pizzip';
import { describe, expect, it } from 'vitest';

import {
  composeEditableReport,
  hasManagedReportRegions,
  refreshManagedReport,
} from '@/lib/report-draft-composer';
import { compileDocxMethodProfile } from '@/lib/docx-method-profile';

async function template(): Promise<Buffer> {
  const document = new Document({
    sections: [{
      children: [
        new Paragraph('评估单价：{{SV_RESULT_PRICE}}'),
        new Paragraph('{{SV_BLOCK_SALES}}'),
        new Paragraph('市场分析：{{CONTENT_MARKET}}'),
      ],
    }],
  });
  return Packer.toBuffer(document);
}

async function methodTemplate(): Promise<Buffer> {
  return Packer.toBuffer(new Document({
    sections: [{
      children: [
        new Paragraph('Common introduction {{SV_RESULT_PRICE}}'),
        new Paragraph('[[#SV_METHOD_COST_APPROACH]]'),
        new Paragraph('Cost section'),
        new Paragraph('[[/SV_METHOD_COST_APPROACH]]'),
        new Paragraph('[[#SV_METHOD_INCOME_APPROACH]]'),
        new Paragraph('Income section'),
        new Paragraph('[[/SV_METHOD_INCOME_APPROACH]]'),
        new Paragraph('[[#SV_PROFILE_INCOME_APPROACH]]'),
        new Paragraph('Income-only conclusion'),
        new Paragraph('[[/SV_PROFILE_INCOME_APPROACH]]'),
        new Paragraph('[[#SV_PROFILE_COST_APPROACH__INCOME_APPROACH]]'),
        new Paragraph('Cost and income conclusion'),
        new Paragraph('[[/SV_PROFILE_COST_APPROACH__INCOME_APPROACH]]'),
        new Paragraph('Common ending'),
      ],
    }],
  }));
}

describe('editable report composition', () => {
  it('renders scalar/content values and inserts a native editable Word table', async () => {
    const output = composeEditableReport({
      templateBytes: await template(),
      extraction: {
        scalars: { SV_RESULT_PRICE: 110 },
        blocks: {
          SV_BLOCK_SALES: {
            key: 'SV_BLOCK_SALES',
            label: '比较法表格',
            source: "'比较法'!A1:B2",
            rows: [['案例', '价格'], ['A', 100]],
          },
        },
        issues: [],
      },
      content: { CONTENT_MARKET: '2026 年第三季度市场分析' },
    });

    const xml = new PizZip(output).file('word/document.xml')?.asText() ?? '';
    expect(xml).toContain('<w:tbl>');
    expect(xml).toContain('案例');
    expect(xml).toContain('110');
    expect(xml).toContain('2026 年第三季度市场分析');
    expect(xml).not.toContain('{{SV_BLOCK_SALES}}');
    expect(xml).toContain('w:val="smartval:SV_RESULT_PRICE"');
    expect(xml).toContain('w:val="smartval:CONTENT_MARKET"');
    expect(xml).toContain('w:val="smartval:SV_BLOCK_SALES"');
    expect(hasManagedReportRegions(output)).toBe(true);
  });

  it('refreshes only managed regions and preserves manual edits elsewhere', async () => {
    const initial = composeEditableReport({
      templateBytes: await template(),
      extraction: {
        scalars: { SV_RESULT_PRICE: 110 },
        blocks: {
          SV_BLOCK_SALES: {
            key: 'SV_BLOCK_SALES', label: '比较法表格', source: "'比较法'!A1:B2",
            rows: [['案例', '价格'], ['A', 100]],
          },
        },
        issues: [],
      },
      content: { CONTENT_MARKET: '旧市场分析' },
    });
    const currentZip = new PizZip(initial);
    const currentXml = currentZip.file('word/document.xml')!.asText();
    currentZip.file(
      'word/document.xml',
      currentXml.replace('<w:sectPr', '<w:p><w:r><w:t>用户手工修改保留</w:t></w:r></w:p><w:sectPr'),
    );
    const current = currentZip.generate({ type: 'nodebuffer' });
    const fresh = composeEditableReport({
      templateBytes: await template(),
      extraction: {
        scalars: { SV_RESULT_PRICE: 125 },
        blocks: {
          SV_BLOCK_SALES: {
            key: 'SV_BLOCK_SALES', label: '比较法表格', source: "'比较法'!A1:B2",
            rows: [['案例', '价格'], ['B', 130]],
          },
        },
        issues: [],
      },
      content: { CONTENT_MARKET: '新市场分析' },
    });

    const refreshed = refreshManagedReport({ currentReportBytes: current, renderedReportBytes: fresh });
    const xml = new PizZip(refreshed).file('word/document.xml')!.asText();
    expect(xml).toContain('用户手工修改保留');
    expect(xml).toContain('125');
    expect(xml).toContain('新市场分析');
    expect(xml).toContain('130');
    expect(xml).not.toContain('旧市场分析');
  });

  it('adds newly selected method sections without overwriting manual report edits', async () => {
    const master = await methodTemplate();
    const incomeTemplate = compileDocxMethodProfile({
      templateBytes: master,
      selectedMethods: ['income-approach'],
    }).bytes;
    const combinedTemplate = compileDocxMethodProfile({
      templateBytes: master,
      selectedMethods: ['cost-approach', 'income-approach'],
    }).bytes;
    const initial = composeEditableReport({
      templateBytes: incomeTemplate,
      extraction: { scalars: { SV_RESULT_PRICE: 110 }, blocks: {}, issues: [] },
    });
    const currentZip = new PizZip(initial);
    const currentXml = currentZip.file('word/document.xml')!.asText()
      .replace('<w:body>', '<w:body><w:p><w:r><w:t>收益法（用户手工填写）</w:t></w:r></w:p>')
      .replace('Income section', 'Income section manually edited');
    currentZip.file('word/document.xml', currentXml);
    const current = currentZip.generate({ type: 'nodebuffer' });
    const fresh = composeEditableReport({
      templateBytes: combinedTemplate,
      extraction: { scalars: { SV_RESULT_PRICE: 125 }, blocks: {}, issues: [] },
    });
    const methodRegionKeys = (bytes: Buffer) => [
      ...(new PizZip(bytes).file('word/document.xml')?.asText() ?? '')
        .matchAll(/w:val="(smartval-method:[^"]+):[01]"/g),
    ].map((match) => match[1]);
    expect(methodRegionKeys(current)).toEqual(methodRegionKeys(fresh));

    const refreshed = refreshManagedReport({
      currentReportBytes: current,
      renderedReportBytes: fresh,
    });
    const xml = new PizZip(refreshed).file('word/document.xml')!.asText();

    expect(xml).toContain('收益法（用户手工填写）');
    expect(xml).toContain('Income section manually edited');
    expect(xml).toContain('Cost section');
    expect(xml).toContain('Cost and income conclusion');
    expect(xml).not.toContain('Income-only conclusion');
    expect(xml).toContain('125');
    expect(xml).not.toContain('110');

    const incomeAgain = composeEditableReport({
      templateBytes: incomeTemplate,
      extraction: { scalars: { SV_RESULT_PRICE: 130 }, blocks: {}, issues: [] },
    });
    const reduced = refreshManagedReport({
      currentReportBytes: refreshed,
      renderedReportBytes: incomeAgain,
    });
    const reducedXml = new PizZip(reduced).file('word/document.xml')!.asText();
    expect(reducedXml).toContain('收益法（用户手工填写）');
    expect(reducedXml).toContain('Income section manually edited');
    expect(reducedXml).not.toContain('Cost section');
    expect(reducedXml).toContain('Income-only conclusion');

    const restored = refreshManagedReport({
      currentReportBytes: reduced,
      renderedReportBytes: fresh,
    });
    const restoredXml = new PizZip(restored).file('word/document.xml')!.asText();
    expect(restoredXml).toContain('收益法（用户手工填写）');
    expect(restoredXml).toContain('Income section manually edited');
    expect(restoredXml).toContain('Cost section');
    expect(restoredXml).toContain('Cost and income conclusion');
  });

  it('fails clearly when a required block placeholder is absent from the Word template', async () => {
    const bytes = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('无表格占位符')] }] }));
    expect(() => composeEditableReport({
      templateBytes: bytes,
      extraction: {
        scalars: {},
        blocks: { BLOCK: { key: 'BLOCK', label: '表格', source: 'Sheet1!A1', rows: [[1]] } },
        issues: [],
      },
    })).toThrow('Word 模板缺少表格占位符');
  });
  it('fails clearly when a scalar or content placeholder has no value', async () => {
    const bytes = await Packer.toBuffer(new Document({ sections: [{ children: [new Paragraph('{{CONTENT_MARKET}}')] }] }));
    expect(() => composeEditableReport({
      templateBytes: bytes,
      extraction: { scalars: {}, blocks: {}, issues: [] },
    })).toThrow('Word 模板存在未提供数据的占位符：{{CONTENT_MARKET}}');
  });
});
