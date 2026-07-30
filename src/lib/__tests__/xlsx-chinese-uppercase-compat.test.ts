import PizZip from 'pizzip';
import { describe, expect, it } from 'vitest';

import {
  applyChineseUppercaseCompatibility,
  repairSmartValCompatibilityArtifacts,
  toChineseUppercaseRmb,
} from '@/lib/xlsx-chinese-uppercase-compat';

function addWorkbookMap(zip: PizZip): void {
  zip.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="估价结果" sheetId="1" r:id="rId1"/><sheet name="_SmartVal" sheetId="2" r:id="rId2"/></sheets>
</workbook>`);
  zip.file('xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Target="worksheets/sheet1.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/>
  <Relationship Id="rId2" Target="worksheets/sheet2.xml" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet"/>
</Relationships>`);
}

function workbookBytes(): Buffer {
  const zip = new PizZip();
  zip.file('xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="196" formatCode="[DBNum2][$-804]General"/></numFmts>
  <cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="196" applyNumberFormat="1"/></cellXfs>
</styleSheet>`);
  zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <dimension ref="A1:O4"/>
  <sheetData>
    <row r="4"><c r="K4"><v>12651.63</v></c><c r="O4" s="1"><f>K4*10000</f><v>126516300</v></c></row>
  </sheetData>
</worksheet>`);
  return zip.generate({ type: 'nodebuffer' });
}

function workbookWithSmartValArtifact(): Buffer {
  const zip = new PizZip();
  addWorkbookMap(zip);
  zip.file('xl/styles.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1"><numFmt numFmtId="196" formatCode="[DBNum2][$-804]General"/></numFmts>
  <cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="196" applyNumberFormat="1"/></cellXfs>
</styleSheet>`);
  zip.file('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
  <row r="4"><c r="O4" s="1" t="str"><f>IF(TRUE,$AI$4,"__SMARTVAL_RMB__")</f><v>柒仟零肆拾陆万肆仟元整</v></c></row>
</sheetData></worksheet>`);
  zip.file('xl/worksheets/sheet2.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
  <row r="8">
    <c r="D8" s="1" t="str"><f>IF(TRUE,$BY$8,"__SMARTVAL_RMB__")</f><v>零元整</v></c>
    <c r="BH8"><f>'估价结果'!O4</f><v>0</v></c>
    <c r="BY8" t="str"><f>CONCATENATE("零元整")</f><v>零元整</v></c>
  </row>
</sheetData></worksheet>`);
  return zip.generate({ type: 'nodebuffer' });
}

describe('Chinese uppercase amount compatibility', () => {
  it('formats common RMB values correctly', () => {
    expect(toChineseUppercaseRmb(126516300)).toBe('壹亿贰仟陆佰伍拾壹万陆仟叁佰元整');
    expect(toChineseUppercaseRmb(100000001)).toBe('壹亿零壹元整');
    expect(toChineseUppercaseRmb(1001.05)).toBe('壹仟零壹元零伍分');
    expect(toChineseUppercaseRmb(0)).toBe('零元整');
  });

  it('converts DBNum2 formula cells once and preserves a cached Chinese result', () => {
    const first = applyChineseUppercaseCompatibility(workbookBytes());
    expect(first.convertedCells).toBe(1);
    const zip = new PizZip(first.bytes);
    const xml = zip.file('xl/worksheets/sheet1.xml')!.asText();
    expect(xml).toContain('__SMARTVAL_RMB__');
    expect(xml).toContain('壹亿贰仟陆佰伍拾壹万陆仟叁佰元整');
    expect(xml).toContain('hidden="1"');

    const second = applyChineseUppercaseCompatibility(first.bytes);
    expect(second.convertedCells).toBe(0);
    expect(second.bytes.equals(first.bytes)).toBe(true);
  });

  it('never rewrites formulas on the _SmartVal contract sheet', () => {
    const bytes = workbookWithSmartValArtifact();
    const result = applyChineseUppercaseCompatibility(bytes);
    expect(result.convertedCells).toBe(0);
    expect(result.bytes.equals(bytes)).toBe(true);
  });

  it('restores previously rewritten _SmartVal formulas from the preserved source helper', () => {
    const result = repairSmartValCompatibilityArtifacts(workbookWithSmartValArtifact());
    expect(result.restoredCells).toBe(1);
    const xml = new PizZip(result.bytes).file('xl/worksheets/sheet2.xml')!.asText();
    expect(xml).toContain("<f>'估价结果'!O4</f>");
    expect(xml).toContain('<v>柒仟零肆拾陆万肆仟元整</v>');
    expect(xml).not.toContain('IF(TRUE,$BY$8');

    const second = repairSmartValCompatibilityArtifacts(result.bytes);
    expect(second.restoredCells).toBe(0);
  });
});
