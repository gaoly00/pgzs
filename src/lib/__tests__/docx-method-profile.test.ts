import { Document, Packer, Paragraph } from 'docx';
import PizZip from 'pizzip';
import { describe, expect, it } from 'vitest';

import {
  compileDocxMethodProfile,
  inspectDocxMethodTemplate,
} from '@/lib/docx-method-profile';
import type { MethodKey } from '@/lib/solution-contract';

const DEFINITIONS: Array<{ method: MethodKey; suffix: string; label: string }> = [
  { method: 'sales-comp', suffix: 'SALES_COMP', label: 'Sales' },
  { method: 'cost-approach', suffix: 'COST_APPROACH', label: 'Cost' },
  { method: 'income-approach', suffix: 'INCOME_APPROACH', label: 'Income' },
];

function markerParagraph(text: string): Paragraph {
  return new Paragraph(text);
}

async function threeMethodTemplate(methods = DEFINITIONS): Promise<Buffer> {
  const children: Paragraph[] = [new Paragraph('Common introduction')];
  for (const definition of methods) {
    children.push(
      markerParagraph(`[[#SV_METHOD_${definition.suffix}]]`),
      new Paragraph(`[[SV_METHOD_${definition.suffix}_ORDER_CN]] - ${definition.label} main`),
      markerParagraph(`[[/SV_METHOD_${definition.suffix}]]`),
      markerParagraph(`[[#SV_NOT_METHOD_${definition.suffix}]]`),
      new Paragraph(`${definition.label} not selected`),
      markerParagraph(`[[/SV_NOT_METHOD_${definition.suffix}]]`),
    );
  }
  if (methods.some(({ method }) => method === 'sales-comp')) {
    children.push(
      markerParagraph('[[#SV_METHOD_SALES_COMP]]'),
      new Paragraph('Sales repeated analysis'),
      markerParagraph('[[/SV_METHOD_SALES_COMP]]'),
    );
  }
  for (let first = 0; first < methods.length; first += 1) {
    for (const profile of [
      [methods[first]],
      ...methods.slice(first + 1).map((method) => [methods[first], method]),
    ]) {
      const suffix = profile.map((item) => item.suffix).join('__');
      const label = profile.map((item) => item.label).join('+');
      children.push(
        markerParagraph(`[[#SV_PROFILE_${suffix}]]`),
        new Paragraph(`Profile ${label}: [[SV_SELECTED_METHOD_COUNT_CN]] methods - [[SV_SELECTED_METHODS_CN]]`),
        markerParagraph(`[[/SV_PROFILE_${suffix}]]`),
      );
    }
  }
  children.push(new Paragraph('Common conclusion'));
  const bytes = await Packer.toBuffer(new Document({ sections: [{ children }] }));
  const zip = new PizZip(bytes);
  zip.file('word/media/reference.bin', Buffer.from([0, 1, 2, 3, 254, 255]));
  return zip.generate({ type: 'nodebuffer' });
}

function visibleText(bytes: Buffer): string {
  const xml = new PizZip(bytes).file('word/document.xml')?.asText() ?? '';
  return [...xml.matchAll(/<w:p(?:\s[^>]*)?>([\s\S]*?)<\/w:p>/g)]
    .map((paragraph) => [...paragraph[1].matchAll(/<w:t(?:\s[^>]*)?>([\s\S]*?)<\/w:t>/g)]
      .map((match) => match[1])
      .join(''))
    .join('\n')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

describe('DOCX method profile compiler', () => {
  it('discovers the method subset declared by selected blocks', async () => {
    const template = await threeMethodTemplate();

    expect(inspectDocxMethodTemplate(template)).toEqual({
      supportedMethods: ['sales-comp', 'cost-approach', 'income-approach'],
      selectedBlockCount: 4,
      notSelectedBlockCount: 3,
      profileBlockCount: 6,
      methodValueTokenCount: 15,
    });
  });

  it('allows a template to declare only the methods it actually contains', async () => {
    const template = await threeMethodTemplate(DEFINITIONS.slice(1));

    expect(inspectDocxMethodTemplate(template).supportedMethods).toEqual([
      'cost-approach',
      'income-approach',
    ]);
    expect(() => compileDocxMethodProfile({
      templateBytes: template,
      selectedMethods: ['sales-comp'],
    })).toThrow(/does not support/);
  });

  it.each([
    [['sales-comp']],
    [['cost-approach']],
    [['income-approach']],
    [['sales-comp', 'cost-approach']],
    [['sales-comp', 'income-approach']],
    [['cost-approach', 'income-approach']],
  ] as Array<[MethodKey[]]>)('compiles selected and not-selected content for %j', async (selectedMethods) => {
    const template = await threeMethodTemplate();
    const result = compileDocxMethodProfile({ templateBytes: template, selectedMethods });
    const text = visibleText(result.bytes);

    expect(text).toContain('Common introduction');
    expect(text).toContain('Common conclusion');
    const selectedDefinitions = DEFINITIONS.filter(({ method }) => selectedMethods.includes(method));
    const selectedLabel = selectedDefinitions.map(({ label }) => label).join('+');
    const selectedNames = selectedDefinitions.map(({ method }) => ({
      'sales-comp': '比较法',
      'cost-approach': '成本法',
      'income-approach': '收益法',
    })[method]).join('、');
    expect(text).toContain(`Profile ${selectedLabel}: ${selectedMethods.length === 1 ? '一' : '二'} methods - ${selectedNames}`);
    expect((text.match(/Profile /g) ?? [])).toHaveLength(1);
    DEFINITIONS.forEach(({ method, label }, methodIndex) => {
      if (selectedMethods.includes(method)) {
        const order = selectedMethods.indexOf(method) === 0 ? '\u4e00' : '\u4e8c';
        expect(text).toContain(`${order} - ${label} main`);
        expect(text).not.toContain(`${label} not selected`);
        if (method === 'sales-comp') expect(text).toContain('Sales repeated analysis');
      } else {
        expect(text).not.toContain(`${label} main`);
        expect(text).toContain(`${label} not selected`);
        if (methodIndex === 0) expect(text).not.toContain('Sales repeated analysis');
      }
    });
    expect(text).not.toMatch(/\[\[(?:#|\/)?SV_/);
  });

  it('replaces an order token even when Word splits it across runs', async () => {
    const zip = new PizZip(await threeMethodTemplate());
    const file = zip.file('word/document.xml')!;
    zip.file('word/document.xml', file.asText().replace(
      '[[SV_METHOD_COST_APPROACH_ORDER_CN]]',
      '[[SV_METHOD_COST</w:t></w:r><w:r><w:t>_APPROACH_ORDER_CN]]',
    ));

    const result = compileDocxMethodProfile({
      templateBytes: zip.generate({ type: 'nodebuffer' }),
      selectedMethods: ['cost-approach'],
    });

    expect(visibleText(result.bytes)).toContain('\u4e00 - Cost main');
    expect(visibleText(result.bytes)).not.toContain('SV_METHOD');
  });

  it('preserves media bytes while compiling the document XML', async () => {
    const template = await threeMethodTemplate();
    const before = new PizZip(template).file('word/media/reference.bin')!.asNodeBuffer();
    const result = compileDocxMethodProfile({ templateBytes: template, selectedMethods: ['sales-comp'] });
    const after = new PizZip(result.bytes).file('word/media/reference.bin')!.asNodeBuffer();

    expect(after.equals(before)).toBe(true);
  });

  it('keeps stable method-region anchors across different method combinations', async () => {
    const template = await threeMethodTemplate();
    const income = compileDocxMethodProfile({
      templateBytes: template,
      selectedMethods: ['income-approach'],
    });
    const costAndIncome = compileDocxMethodProfile({
      templateBytes: template,
      selectedMethods: ['cost-approach', 'income-approach'],
    });

    const regionTags = (bytes: Buffer) => [
      ...(new PizZip(bytes).file('word/document.xml')?.asText() ?? '')
        .matchAll(/w:val="(smartval-method:[^"]+):[01]"/g),
    ].map((match) => match[1]);

    expect(regionTags(income.bytes)).toEqual(regionTags(costAndIncome.bytes));
    expect(regionTags(income.bytes)).toHaveLength(13);
  });

  it('rejects unknown, mismatched, nested, and residual method tokens', async () => {
    const template = await threeMethodTemplate();
    const cases = [
      ['[[#SV_METHOD_SALES_COMP]]', '[[#SV_METHOD_UNKNOWN]]'],
      ['[[/SV_METHOD_SALES_COMP]]', '[[/SV_METHOD_COST_APPROACH]]'],
      ['Common conclusion', '[[SV_METHOD_UNKNOWN_ORDER_CN]]'],
    ];

    for (const [from, to] of cases) {
      const zip = new PizZip(template);
      zip.file('word/document.xml', zip.file('word/document.xml')!.asText().replace(from, to));
      expect(() => compileDocxMethodProfile({
        templateBytes: zip.generate({ type: 'nodebuffer' }),
        selectedMethods: ['cost-approach'],
      })).toThrow();
    }
  });

  it('rejects unknown, reversed, and oversized exact-profile markers', async () => {
    const template = await threeMethodTemplate();
    const cases = [
      '[[#SV_PROFILE_UNKNOWN]]',
      '[[#SV_PROFILE_INCOME_APPROACH__COST_APPROACH]]',
      '[[#SV_PROFILE_SALES_COMP__COST_APPROACH__INCOME_APPROACH]]',
    ];

    for (const marker of cases) {
      const zip = new PizZip(template);
      zip.file('word/document.xml', zip.file('word/document.xml')!.asText().replace(
        '[[#SV_PROFILE_SALES_COMP]]',
        marker,
      ));
      expect(() => inspectDocxMethodTemplate(zip.generate({ type: 'nodebuffer' }))).toThrow();
    }
  });

  it('rejects a method block containing a section break', async () => {
    const zip = new PizZip(await threeMethodTemplate());
    zip.file('word/document.xml', zip.file('word/document.xml')!.asText().replace(
      '<w:t xml:space="preserve">Cost not selected</w:t>',
      '<w:pPr><w:sectPr/></w:pPr><w:t xml:space="preserve">Cost not selected</w:t>',
    ));

    expect(() => inspectDocxMethodTemplate(zip.generate({ type: 'nodebuffer' })))
      .toThrow(/section break/);
  });

  it('removes an unreferenced bookmark fragment that crosses a method boundary', async () => {
    const zip = new PizZip(await threeMethodTemplate());
    let xml = zip.file('word/document.xml')!.asText();
    xml = xml.replace(
      '<w:t xml:space="preserve">Sales repeated analysis</w:t>',
      '<w:bookmarkStart w:id="91" w:name="sales_boundary"/><w:t xml:space="preserve">Sales repeated analysis</w:t>',
    );
    xml = xml.replace(
      '<w:t xml:space="preserve">Common conclusion</w:t>',
      '<w:bookmarkEnd w:id="91"/><w:t xml:space="preserve">Common conclusion</w:t>',
    );
    zip.file('word/document.xml', xml);

    const result = compileDocxMethodProfile({
      templateBytes: zip.generate({ type: 'nodebuffer' }),
      selectedMethods: ['cost-approach'],
    });
    const compiledXml = new PizZip(result.bytes).file('word/document.xml')!.asText();
    expect(compiledXml).not.toContain('w:id="91"');
    expect(visibleText(result.bytes)).toContain('Common conclusion');
  });

  it('rejects deleting a bookmark referenced by a retained REF field', async () => {
    const zip = new PizZip(await threeMethodTemplate());
    let xml = zip.file('word/document.xml')!.asText();
    xml = xml.replace(
      '<w:t xml:space="preserve">Sales repeated analysis</w:t>',
      '<w:bookmarkStart w:id="92" w:name="sales_inside"/><w:t xml:space="preserve">Sales repeated analysis</w:t><w:bookmarkEnd w:id="92"/>',
    );
    xml = xml.replace(
      '<w:t xml:space="preserve">Common conclusion</w:t>',
      '<w:instrText xml:space="preserve"> REF sales_inside \\h </w:instrText><w:t xml:space="preserve">Common conclusion</w:t>',
    );
    zip.file('word/document.xml', xml);

    expect(() => compileDocxMethodProfile({
      templateBytes: zip.generate({ type: 'nodebuffer' }),
      selectedMethods: ['cost-approach'],
    })).toThrow(/REF\/PAGEREF/);
  });

  it('requests Word field refresh without claiming to calculate page numbers itself', async () => {
    const result = compileDocxMethodProfile({
      templateBytes: await threeMethodTemplate(),
      selectedMethods: ['sales-comp', 'income-approach'],
    });
    const settings = new PizZip(result.bytes).file('word/settings.xml')?.asText() ?? '';

    expect(result.updateFieldsOnOpen).toBe(true);
    expect(settings).toContain('<w:updateFields w:val="true"/>');
  });
});
