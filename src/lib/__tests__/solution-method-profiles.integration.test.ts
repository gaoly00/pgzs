import { randomUUID } from 'crypto';
import { existsSync, rmSync } from 'fs';
import path from 'path';
import { Document, Packer, Paragraph } from 'docx';
import { afterEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';

import { parseSolutionContract } from '@/lib/solution-contract';
import {
  publishSolutionFiles,
  readStoredAsset,
  resolveStoragePath,
  saveDraftSolutionAsset,
} from '@/lib/solution-file-store';

const tenantIds: string[] = [];

function createExcelTemplate(methodAware: boolean): Buffer {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['公共数据', 1]]), '公共数据');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['成本法结果', 200]]), '成本法');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['收益法结果', 300]]), '收益法');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['key', 'type', 'value', 'range', 'required', 'label', '所属方法'],
    ['SV_PROJECT_NAME', 'scalar', '组合发布测试', '', true, '项目名称', 'common'],
    ['SV_COST_RESULT', 'scalar', 200, '', true, '成本法结果', 'cost-approach'],
    ['SV_INCOME_RESULT', 'scalar', 300, '', true, '收益法结果', 'income-approach'],
  ]), '_SmartVal');

  if (methodAware) {
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
      ['method_key', 'enable_name', 'order_name', 'sheet_name', 'selected_state', 'unselected_state', '', 'enable', 'order'],
      ['cost-approach', 'SV_ENABLE_COST', 'SV_ORDER_COST', '成本法', 'visible', 'veryHidden', '', 0, 0],
      ['income-approach', 'SV_ENABLE_INCOME', 'SV_ORDER_INCOME', '收益法', 'visible', 'veryHidden', '', 0, 0],
    ]), '_SmartValMethods');
    workbook.Workbook = {
      Names: [
        { Name: 'SV_ENABLE_COST', Ref: "'_SmartValMethods'!$H$2" },
        { Name: 'SV_ORDER_COST', Ref: "'_SmartValMethods'!$I$2" },
        { Name: 'SV_ENABLE_INCOME', Ref: "'_SmartValMethods'!$H$3" },
        { Name: 'SV_ORDER_INCOME', Ref: "'_SmartValMethods'!$I$3" },
      ],
    };
  }
  return Buffer.from(XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }));
}

async function createWordTemplate(methodAware: boolean): Promise<Buffer> {
  const children = [new Paragraph('公共报告内容')];
  if (methodAware) {
    children.push(
      new Paragraph('[[#SV_METHOD_COST_APPROACH]]'),
      new Paragraph('[[SV_METHOD_COST_APPROACH_ORDER_CN]] 成本法内容'),
      new Paragraph('[[/SV_METHOD_COST_APPROACH]]'),
      new Paragraph('[[#SV_METHOD_INCOME_APPROACH]]'),
      new Paragraph('[[SV_METHOD_INCOME_APPROACH_ORDER_CN]] 收益法内容'),
      new Paragraph('[[/SV_METHOD_INCOME_APPROACH]]'),
    );
  }
  return Packer.toBuffer(new Document({ sections: [{ children }] }));
}

function saveDraftPair(tenantId: string, solutionVersionId: string, excelBytes: Buffer, wordBytes: Buffer) {
  return {
    excel: saveDraftSolutionAsset(tenantId, solutionVersionId, 'excel', 'calculation.xlsx', excelBytes),
    word: saveDraftSolutionAsset(tenantId, solutionVersionId, 'word', 'report-template.docx', wordBytes),
  };
}

afterEach(() => {
  tenantIds.splice(0).forEach((tenantId) => {
    rmSync(path.join(process.cwd(), 'data', 'solutions', tenantId), { recursive: true, force: true });
  });
});

describe('solution method profile publishing', () => {
  it('publishes every one- and two-method profile for the subset declared by both templates', async () => {
    const tenantId = `method-publish-${randomUUID()}`;
    const solutionVersionId = randomUUID();
    tenantIds.push(tenantId);
    const drafts = saveDraftPair(
      tenantId,
      solutionVersionId,
      createExcelTemplate(true),
      await createWordTemplate(true),
    );

    const published = publishSolutionFiles(tenantId, solutionVersionId, drafts.excel, drafts.word);
    const contract = parseSolutionContract(published.contract);

    expect(contract.schemaVersion).toBe(2);
    if (contract.schemaVersion !== 2) throw new Error('expected V2 contract');
    expect(contract.supportedMethods).toEqual(['cost-approach', 'income-approach']);
    expect(contract.profiles.map((profile) => profile.id)).toEqual([
      'cost-approach',
      'income-approach',
      'cost-approach+income-approach',
    ]);
    contract.profiles.forEach((profile) => {
      expect(profile.compiled).toBeDefined();
      expect(existsSync(resolveStoragePath(profile.compiled!.excel.storagePath))).toBe(true);
      expect(existsSync(resolveStoragePath(profile.compiled!.word.storagePath))).toBe(true);
      expect(readStoredAsset(profile.compiled!.excel).length).toBeGreaterThan(0);
      expect(readStoredAsset(profile.compiled!.word).length).toBeGreaterThan(0);
    });
  });

  it('keeps a workbook without the method configuration sheet on the V1 publish path', async () => {
    const tenantId = `legacy-publish-${randomUUID()}`;
    const solutionVersionId = randomUUID();
    tenantIds.push(tenantId);
    const drafts = saveDraftPair(
      tenantId,
      solutionVersionId,
      createExcelTemplate(false),
      await createWordTemplate(false),
    );

    const published = publishSolutionFiles(tenantId, solutionVersionId, drafts.excel, drafts.word);

    expect(parseSolutionContract(published.contract).schemaVersion).toBe(1);
    expect(existsSync(resolveStoragePath(published.excel.storagePath))).toBe(true);
    expect(existsSync(resolveStoragePath(published.word.storagePath))).toBe(true);
  });
});
