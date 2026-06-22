import { NextRequest, NextResponse } from 'next/server';
import { verifySession } from '@/lib/auth/session';
import fs from 'fs';
import path from 'path';
import PizZipImport from 'pizzip';
import DocxtemplaterImport from 'docxtemplater';
import { buildMarketReportData } from '@/lib/market-approach-report';
import type { TableRow } from '@/lib/market-approach-report';
import { getProject } from '@/lib/repositories/project-repo';
import { getDb } from '@/lib/db/index';

// ESM/CJS 兼容
const PizZip = (PizZipImport as any).default || PizZipImport;
const Docxtemplater = (DocxtemplaterImport as any).default || DocxtemplaterImport;

// ═══════════════════════════════════════════════════════════════
// Word 表格 XML 生成
// ═══════════════════════════════════════════════════════════════

const FONT = '宋体';
const FONT_SIZE = 21; // 10.5pt = 21 half-points

function xmlCell(text: string, width?: number, vMerge?: 'restart' | 'continue'): string {
    const wPr = width ? `<w:tcW w:w="${width}" w:type="dxa"/>` : '';
    const vm = vMerge === 'restart' ? '<w:vMerge w:val="restart"/>'
        : vMerge === 'continue' ? '<w:vMerge/>' : '';
    const escaped = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    // 支持换行：按 \n 拆分为多个 <w:r>
    const runs = escaped.split('\n').map((line, i) => {
        const br = i > 0 ? '<w:r><w:br/></w:r>' : '';
        return `${br}<w:r><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}"/><w:sz w:val="${FONT_SIZE}"/><w:szCs w:val="${FONT_SIZE}"/></w:rPr><w:t xml:space="preserve">${line}</w:t></w:r>`;
    }).join('');
    return `<w:tc><w:tcPr>${wPr}${vm}<w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${runs}</w:p></w:tc>`;
}

function buildWordTable(
    rows: TableRow[],
    headers: string[],
    showSubject: boolean
): string {
    // 列宽分配（总宽约 9000 dxa ≈ A4 可用宽度）
    const colWidths = showSubject
        ? [900, 1200, 1700, 1700, 1700, 1700] // 分类 | 名称 | 估价对象 | A | B | C
        : [900, 1200, 2300, 2300, 2300];       // 分类 | 名称 | A | B | C

    // 表头行
    const headerCells = headers.map((h, i) => xmlCell(h, colWidths[i]));
    const headerRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headerCells.join('')}</w:tr>`;

    // 数据行（处理分类合并单元格）
    const dataRows: string[] = [];
    // 预计算每个分类的行数
    const catSpans: Record<number, number> = {};
    for (let i = 0; i < rows.length; i++) {
        if (rows[i].category) {
            let span = 1;
            for (let j = i + 1; j < rows.length; j++) {
                if (rows[j].category === '') span++; else break;
            }
            catSpans[i] = span;
        }
    }

    for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        let catCell: string;
        if (r.category) {
            catCell = xmlCell(r.category, colWidths[0], 'restart');
        } else if (i > 0 && !r.category && Object.values(catSpans).some((_, idx) => {
            const startIdx = Object.keys(catSpans).map(Number)[idx];
            return i > startIdx && i < startIdx + Object.values(catSpans)[idx];
        })) {
            catCell = xmlCell('', colWidths[0], 'continue');
        } else {
            catCell = xmlCell('', colWidths[0]);
        }

        const cells = [catCell, xmlCell(r.name, colWidths[1])];
        if (showSubject) {
            cells.push(xmlCell(r.subject, colWidths[2]));
            cells.push(xmlCell(r.caseA, colWidths[3]));
            cells.push(xmlCell(r.caseB, colWidths[4]));
            cells.push(xmlCell(r.caseC, colWidths[5]));
        } else {
            cells.push(xmlCell(r.caseA, colWidths[2]));
            cells.push(xmlCell(r.caseB, colWidths[3]));
            cells.push(xmlCell(r.caseC, colWidths[4]));
        }
        dataRows.push(`<w:tr>${cells.join('')}</w:tr>`);
    }

    // 表格边框
    const borders = ['top', 'bottom', 'left', 'right', 'insideH', 'insideV']
        .map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`)
        .join('');

    return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${borders}</w:tblBorders></w:tblPr>${headerRow}${dataRows.join('')}</w:tbl>`;
}

// ═══════════════════════════════════════════════════════════════
// POST 处理：接收比较法数据，生成 Word 报告
// ═══════════════════════════════════════════════════════════════

export async function POST(
    request: NextRequest,
    { params }: { params: Promise<{ id: string }> }
) {
    const session = await verifySession();
    if (!session) {
        return NextResponse.json({ error: '未登录' }, { status: 401 });
    }

    const { id: projectId } = await params;
    const project = getProject(session.tenantId, projectId, session.userId);
    if (!project) {
        return NextResponse.json({ error: 'Project not found' }, { status: 404 });
    }

    const body = await request.json();
    const { consoleState, templateId, valuationDate, buildingArea } = body;

    if (!consoleState || !templateId) {
        return NextResponse.json({ error: '缺少 consoleState 或 templateId' }, { status: 400 });
    }

    // 1. 读取 Word 模板
    const template = getDb().prepare(
        `SELECT id FROM word_templates
         WHERE id = ? AND (tenant_id = ? OR tenant_id IS NULL)`,
    ).get(templateId, session.tenantId);
    if (!template) {
        return NextResponse.json({ error: 'Template not found' }, { status: 404 });
    }

    const templatePath = path.join(process.cwd(), 'data', 'templates', 'word', `${templateId}.docx`);
    if (!fs.existsSync(templatePath)) {
        return NextResponse.json({ error: '模板文件不存在' }, { status: 404 });
    }
    const templateContent = fs.readFileSync(templatePath);

    // 2. 组装报告数据
    const reportData = buildMarketReportData(consoleState, {
        valuationDate,
        buildingArea: buildingArea ?? 100,
    });

    // 3. 生成三张表的纯文本（用于 docxtemplater 无法插入 XML 表格时的回退）
    const cases = consoleState.cases || [];

    // 表格占位符使用唯一标记，render 后在 XML 层精确替换
    const TABLE_MARKER_1 = '___TABLE_DESC_MARKER___';
    const TABLE_MARKER_2 = '___TABLE_INDEX_MARKER___';
    const TABLE_MARKER_3 = '___TABLE_COEFF_MARKER___';

    // 4. docxtemplater 替换
    try {
        const zip = new PizZip(templateContent);
        const doc = new Docxtemplater(zip, {
            paragraphLoop: true,
            linebreaks: true,
            delimiters: { start: '{{', end: '}}' },
        });

        doc.render({
            价值时点: reportData.价值时点,
            可比实例A成交时间: reportData.可比实例A成交时间,
            可比实例B成交时间: reportData.可比实例B成交时间,
            可比实例C成交时间: reportData.可比实例C成交时间,
            估价对象比准价格: reportData.估价对象比准价格,
            估价对象建筑面积: reportData.估价对象建筑面积,
            估价对象比准总价: reportData.估价对象比准总价,
            房地产状况修正总述: reportData.房地产状况修正总述,
            区位状况修正规则: reportData.区位状况修正规则,
            实物状况修正规则: reportData.实物状况修正规则,
            权益状况修正规则: reportData.权益状况修正规则,
            比较因素条件说明表: TABLE_MARKER_1,
            比较因素条件指数表: TABLE_MARKER_2,
            比较因素修正系数表: TABLE_MARKER_3,
        });

        // 5. 在 XML 层面把标记段落替换为 Word 表格
        let docXml = zip.file('word/document.xml')!.asText();

        const descTableXml = buildWordTable(
            reportData.conditionDescTable,
            ['', '名称', '估价对象', cases[0]?.name || '实例A', cases[1]?.name || '实例B', cases[2]?.name || '实例C'],
            true
        );
        const indexTableXml = buildWordTable(
            reportData.conditionIndexTable,
            ['', '名称', '估价对象', cases[0]?.name || '实例A', cases[1]?.name || '实例B', cases[2]?.name || '实例C'],
            true
        );
        const coeffTableXml = buildWordTable(
            reportData.coefficientTable,
            ['', '名称', `估价对象/${cases[0]?.name || '实例A'}`, `估价对象/${cases[1]?.name || '实例B'}`, `估价对象/${cases[2]?.name || '实例C'}`],
            false
        );

        const replacements: [string, string][] = [
            [TABLE_MARKER_1, descTableXml],
            [TABLE_MARKER_2, indexTableXml],
            [TABLE_MARKER_3, coeffTableXml],
        ];

        for (const [marker, tableXml] of replacements) {
            // 精确定位：找到 marker 位置，向前找最近的 <w:p，向后找最近的 </w:p>
            const markerIdx = docXml.indexOf(marker);
            if (markerIdx === -1) continue;
            // 向前找最近的 <w:p 开始标签
            const before = docXml.lastIndexOf('<w:p', markerIdx);
            if (before === -1) continue;
            // 向后找最近的 </w:p> 结束标签
            const afterMarker = docXml.indexOf('</w:p>', markerIdx);
            if (afterMarker === -1) continue;
            const end = afterMarker + '</w:p>'.length;
            docXml = docXml.slice(0, before) + tableXml + docXml.slice(end);
        }

        zip.file('word/document.xml', docXml);

        // 6. 生成最终 docx
        const output = zip.generate({ type: 'nodebuffer' });

        return new NextResponse(new Uint8Array(output), {
            headers: {
                'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('比较法报告.docx')}`,
            },
        });
    } catch (err) {
        console.error('[market-report] 生成失败:', err);
        return NextResponse.json(
            { error: '报告生成失败', detail: String(err) },
            { status: 500 }
        );
    }
}
