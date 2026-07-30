/**
 * 比较法报告生成 - 独立测试脚本
 * 用法: node scripts/test-market-report.js
 * 输出: 项目根目录下 测试报告.docx
 */
const fs = require('fs');
const path = require('path');
const PizZip = require('pizzip');
const Docxtemplater = require('docxtemplater');

// ═══════════════════════════════════════════════════════════════
// 1. 样例数据（模拟 SaaS 中的比较法状态）
// ═══════════════════════════════════════════════════════════════
const SAMPLE_FACTORS = [
    { cat: '', name: '成交价格（元/平方米）', sub: '待估', A: '27580', B: '24721', C: '24574', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '市场状况', sub: '100', A: '109.47', B: '104.95', C: '104.00', sScore: 100, aScore: 109.47, bScore: 104.95, cScore: 104.00 },
    { cat: '', name: '交易情况', sub: '正常', A: '正常', B: '正常', C: '正常', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    // 区位状况
    { cat: '区位状况', name: '社区成熟度', sub: '居住社区成熟度较高', A: '居住社区成熟度较高', B: '居住社区成熟度较高', C: '居住社区成熟度较高', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '交通便捷度', sub: '区域路网较完善，交通便捷度一般', A: '区域路网较完善，交通便捷度一般', B: '区域路网较完善，交通便捷度一般', C: '区域路网较完善，交通便捷度一般', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '基础设施', sub: '区域基础设施达到七通', A: '区域基础设施达到七通', B: '区域基础设施达到七通', C: '区域基础设施达到七通', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '公共服务设施', sub: '区域基础设施达到七通', A: '区域基础设施达到七通', B: '区域基础设施达到七通', C: '区域基础设施达到七通', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '自然环境', sub: '自然环境一般', A: '自然环境一般', B: '自然环境一般', C: '自然环境一般', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '人文环境', sub: '人文环境一般', A: '人文环境一般', B: '人文环境一般', C: '人文环境一般', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '所处楼幢', sub: '位置一般', A: '位置一般', B: '位置一般', C: '位置一般', sScore: 100, aScore: 103, bScore: 103, cScore: 103 },
    { cat: '', name: '楼层', sub: '1层/6层', A: '1层/6层', B: '1层/6层', C: '1层/6层', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '朝向', sub: '南北', A: '南北', B: '南北', C: '南北', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    // 实物状况
    { cat: '实物状况', name: '建筑结构', sub: '钢混', A: '钢混', B: '钢混', C: '钢混', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '建筑规模（M²）', sub: '85.57', A: '85.57', B: '90.61', C: '71.62', sScore: 100, aScore: 100, bScore: 100, cScore: 102 },
    { cat: '', name: '设施设备', sub: '无电梯', A: '无电梯', B: '无电梯', C: '无电梯', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '空间布局', sub: '二室二厅一厨一卫', A: '二室二厅一厨一卫', B: '二室一厅一厨一卫', C: '二室一厅一厨一卫', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '装修状况', sub: '精装修', A: '精装修', B: '精装修', C: '精装修', sScore: 100, aScore: 104, bScore: 100, cScore: 104 },
    { cat: '', name: '建筑功能', sub: '一般', A: '一般', B: '一般', C: '一般', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    { cat: '', name: '外观', sub: '一般', A: '一般', B: '一般', C: '一般', sScore: 100, aScore: 100, bScore: 100, cScore: 100 },
    // 权益状况（如果有的话可以加）
];

// ═══════════════════════════════════════════════════════════════
// 2. Word 表格 XML 生成器
// ═══════════════════════════════════════════════════════════════

const FONT = '宋体';
const SZ = '21'; // 10.5pt

function esc(t) { return String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;'); }

function cell(text, opts = {}) {
    const { width, vMerge } = opts;
    const wPr = width ? `<w:tcW w:w="${width}" w:type="dxa"/>` : `<w:tcW w:w="0" w:type="auto"/>`;
    const vm = vMerge === 'restart' ? '<w:vMerge w:val="restart"/>'
             : vMerge === 'continue' ? '<w:vMerge/>' : '';
    const lines = esc(text).split('\n');
    const runs = lines.map((line, i) => {
        const br = i > 0 ? '<w:r><w:br/></w:r>' : '';
        return `${br}<w:r><w:rPr><w:rFonts w:ascii="${FONT}" w:hAnsi="${FONT}" w:eastAsia="${FONT}" w:cs="${FONT}"/><w:sz w:val="${SZ}"/><w:szCs w:val="${SZ}"/></w:rPr><w:t xml:space="preserve">${line}</w:t></w:r>`;
    }).join('');
    return `<w:tc><w:tcPr>${wPr}${vm}<w:noWrap/><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr><w:jc w:val="center"/></w:pPr>${runs}</w:p></w:tc>`;
}

function makeTable(rows, headers) {
    const colCount = headers.length;
    // 列宽：总宽 9000 dxa 均分
    const colW = Math.floor(9000 / colCount);

    const borders = ['top','bottom','left','right','insideH','insideV']
        .map(b => `<w:${b} w:val="single" w:sz="4" w:space="0" w:color="000000"/>`).join('');

    // tblGrid 是 Word 必须的列定义
    const gridCols = headers.map(() => `<w:gridCol w:w="${colW}"/>`).join('');

    // 表头
    const hdrCells = headers.map(h => cell(h, { width: colW }));
    const hdrRow = `<w:tr><w:trPr><w:tblHeader/></w:trPr>${hdrCells.join('')}</w:tr>`;

    // 数据行
    let inMerge = false;
    const dataRows = rows.map((r, i) => {
        let catCell;
        if (r.cat) {
            inMerge = true;
            catCell = cell(r.cat, { width: colW, vMerge: 'restart' });
        } else if (inMerge) {
            const nextHasCat = (i + 1 < rows.length) && rows[i + 1].cat;
            catCell = cell('', { width: colW, vMerge: 'continue' });
            if (nextHasCat || i === rows.length - 1) inMerge = false;
        } else {
            catCell = cell('');
        }
        return `<w:tr>${catCell}${r.cells.map(c => cell(c, { width: colW })).join('')}</w:tr>`;
    });

    return `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblLayout w:type="fixed"/><w:tblBorders>${borders}</w:tblBorders><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${gridCols}</w:tblGrid>${hdrRow}${dataRows.join('')}</w:tbl>`;
}

// ═══════════════════════════════════════════════════════════════
// 3. 从样例数据构建三张表
// ═══════════════════════════════════════════════════════════════

// 条件说明表
const descRows = SAMPLE_FACTORS.map(f => ({
    cat: f.cat,
    cells: [f.name, f.sub, f.A, f.B, f.C],
}));
const descTable = makeTable(descRows, ['', '名称', '估价对象', '实例A', '实例B', '实例C']);

// 条件指数表
const indexRows = SAMPLE_FACTORS.map(f => ({
    cat: f.cat,
    cells: [f.name, String(f.sScore), String(f.aScore), String(f.bScore), String(f.cScore)],
}));
const indexTable = makeTable(indexRows, ['', '名称', '估价对象', '实例A', '实例B', '实例C']);

// 修正系数表
const coeffRows = SAMPLE_FACTORS.map(f => ({
    cat: f.cat,
    cells: [f.name, `100/${f.aScore}`, `100/${f.bScore}`, `100/${f.cScore}`],
}));
const coeffTable = makeTable(coeffRows, ['', '名称', '估价对象/实例A', '估价对象/实例B', '估价对象/实例C']);

// ═══════════════════════════════════════════════════════════════
// 4. 读取模板 → 替换 → 输出
// ═══════════════════════════════════════════════════════════════

const TEMPLATE_PATH = path.join(__dirname, '..', 'data', 'templates', 'word', 'e82a1145-9159-41dd-bde7-6a08ca08cc70.docx');
const OUTPUT_PATH = path.join(__dirname, '..', '测试报告.docx');

const templateBuf = fs.readFileSync(TEMPLATE_PATH);
const zip = new PizZip(templateBuf);

// 表格用唯一标记
const M1 = '___TBL_DESC___';
const M2 = '___TBL_INDEX___';
const M3 = '___TBL_COEFF___';

// 第一步：docxtemplater 替换文本
const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    delimiters: { start: '{{', end: '}}' },
});

doc.render({
    '价值时点': '2026年2月18日',
    '可比实例A成交时间': '2026.2',
    '可比实例B成交时间': '2025.8',
    '可比实例C成交时间': '2025.9',
    '估价对象比准价格': '25000',
    '估价对象建筑面积': '85.57',
    '估价对象比准总价': '213.93',
    '房地产状况修正总述': '房地产状况修正从区位状况、实物状况、权益状况三个维度对估价对象与可比实例进行比较。区位状况方面，本次评估考虑了社区成熟度、交通便捷度、基础设施、公共服务设施、自然环境、人文环境、所处楼幢、楼层、朝向等9项因素；实物状况方面，考虑了建筑结构、建筑规模、设施设备、空间布局、装修状况、建筑功能、外观等7项因素。各因素均以估价对象为基准（指数100），根据可比实例与估价对象的差异程度确定修正指数，最终通过连乘计算得到综合修正系数。',
    '区位状况修正规则': '区位状况修正包括社区成熟度、交通便捷度、基础设施、公共服务设施、自然环境、人文环境、所处楼幢、楼层、朝向共9项因素。\n社区成熟度：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。\n交通便捷度：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。\n基础设施：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。\n公共服务设施：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。\n自然环境：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。\n人文环境：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。\n所处楼幢：设位置优、位置较优、位置一般、位置较差、位置差共5个等级，每相差一个等级修正2%。\n楼层：设中间楼层、中高楼层、低楼层、顶楼、底楼共5个等级，每相差一个等级修正2%。\n朝向：设南北朝向、南/南东/南西朝向等8个等级，每相差一个等级修正2%。',
    '实物状况修正规则': '实物状况修正包括建筑结构、建筑规模、设施设备、空间布局、装修状况、建筑功能、外观共7项因素。\n建筑结构：按钢混(100分)、砖混(97分)、砖木(94分)、其他(91分)进行评定，每档修正幅度为3%。\n建筑规模：填写案例的建筑面积数据。\n设施设备：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。\n空间布局：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。\n装修状况：按精装修(104分)、简单装修(100分)、毛坯(96分)进行评定。\n建筑功能：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。\n外观：设优、较好、一般、较差、差共5个等级，每相差一个等级修正2%。',
    '权益状况修正规则': '本次评估未设置权益状况修正因素。',
    '比较因素条件说明表': M1,
    '比较因素条件指数表': M2,
    '比较因素修正系数表': M3,
});

// 第二步：在 XML 中精确替换标记为表格
let xml = zip.file('word/document.xml').asText();

const tableMap = { [M1]: descTable, [M2]: indexTable, [M3]: coeffTable };

for (const [marker, tblXml] of Object.entries(tableMap)) {
    const idx = xml.indexOf(marker);
    if (idx === -1) {
        console.log('[WARN]', marker, '未找到');
        continue;
    }
    // 向前找最近的 <w:p 开头
    const pStart = xml.lastIndexOf('<w:p', idx);
    // 向后找最近的 </w:p> 结尾
    const pEndTag = xml.indexOf('</w:p>', idx);
    if (pStart === -1 || pEndTag === -1) {
        console.log('[WARN]', marker, '段落边界未找到');
        continue;
    }
    const pEnd = pEndTag + '</w:p>'.length;
    console.log(`[OK] ${marker} -> 替换段落 [${pStart}..${pEnd}] (${pEnd - pStart} chars)`);
    xml = xml.slice(0, pStart) + tblXml + xml.slice(pEnd);
}

zip.file('word/document.xml', xml);
const output = zip.generate({ type: 'nodebuffer' });
fs.writeFileSync(OUTPUT_PATH, output);

// 验证
const origParas = (new PizZip(templateBuf).file('word/document.xml').asText().match(/<w:p[ >]/g) || []).length;
const outParas = (xml.match(/<w:p[ >]/g) || []).length;
const outTables = (xml.match(/<w:tbl[ >]/g) || []).length;
console.log(`\n原始段落: ${origParas}, 输出段落: ${outParas}, 输出表格: ${outTables}`);
console.log(`文件已生成: ${OUTPUT_PATH} (${(output.length / 1024).toFixed(0)} KB)`);
console.log('请用 Word 打开检查！');
