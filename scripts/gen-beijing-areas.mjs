// 解析"北京市区片基准地价表"Excel → TypeScript 数据文件

import XLSX from 'xlsx';
import fs from 'fs';

const wb = XLSX.readFile('C:/Users/dell/Downloads/2022基准地价级别表、区片价表.xlsx');
const ws = wb.Sheets['北京市区片基准地价表'];
const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

function levelNum(label) {
  const map = { '一':1,'二':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9,'十':10,'十一':11,'十二':12 };
  return map[label.replace('级','').trim()] ?? null;
}

// 按级别分组的区片映射: level → { code → { commercial, office, residential, industrial, 'public-service' } }
const levelAreas = {};

let currentLevel = null;
const useTypes = ['commercial', 'office', 'residential', 'industrial', 'public-service'];

// 跳过表头（前3行）
for (let i = 3; i < rows.length; i++) {
  const row = rows[i];
  if (!row.length) continue;

  const first = String(row[0] || '').trim();

  // 检测级别行（级别行也有区片数据，不能直接 continue）
  const lv = levelNum(first);
  if (lv !== null && lv >= 1 && lv <= 12) {
    currentLevel = lv;
    if (!levelAreas[currentLevel]) levelAreas[currentLevel] = {};
  }

  if (currentLevel === null) continue;

  // 各用途列的区片编号和价格（从 row[1] 开始，每2列一组: [编号, 价格]）
  for (let u = 0; u < useTypes.length; u++) {
    const codeIdx = 1 + u * 2;
    const priceIdx = 2 + u * 2;
    const code = String(row[codeIdx] || '').trim();
    const priceRaw = row[priceIdx];
    const price = typeof priceRaw === 'number' ? priceRaw : parseFloat(priceRaw);

    if (!code || isNaN(price)) continue;

    if (!levelAreas[currentLevel][code]) {
      levelAreas[currentLevel][code] = {};
    }
    levelAreas[currentLevel][code][useTypes[u]] = price;
  }
}

// 生成 TypeScript
const levelNames = [null,'一级','二级','三级','四级','五级','六级','七级','八级','九级','十级','十一级','十二级'];

const levelPricesFromSheet = (() => {
  // 从 Sheet 1 读取级别价
  const ws1 = wb.Sheets['北京市级别基准地价表'];
  const rows1 = XLSX.utils.sheet_to_json(ws1, { header: 1, defval: '' });
  const prices = {};
  for (let i = 3; i < rows1.length; i++) {
    const r = rows1[i];
    const lv = levelNum(String(r[0] || '').trim());
    if (lv === null) continue;
    prices[lv] = {
      commercial: r[1] || 0,
      office: r[2] || 0,
      residential: r[3] || 0,
      industrial: r[4] || 0,
      'public-service': r[5] || 0,
    };
  }
  return prices;
})();

let out = `import type { CityBenchmarkData } from './types';\n\n`;
out += `// ═══════════════════════════════════════════════════════════════\n`;
out += `// 北京市基准地价（京政发〔2022〕12号）\n`;
out += `// 基准期日: 2021年1月1日 | 楼面地价 单位: 元/㎡\n`;
out += `// 由 scripts/gen-beijing-areas.mjs 自动生成\n`;
out += `// ═══════════════════════════════════════════════════════════════\n\n`;
out += `export const beijing2022: CityBenchmarkData = {\n`;
out += `  city: 'beijing',\n`;
out += `  cityLabel: '北京市',\n`;
out += `  documentRef: '京政发〔2022〕12号',\n`;
out += `  effectiveDate: '2022-01-01',\n`;
out += `  defaultCenter: [39.9042, 116.4074],\n`;
out += `  defaultZoom: 10,\n`;
out += `  levels: [\n`;

for (let lv = 1; lv <= 12; lv++) {
  const areas = levelAreas[lv] || {};
  const lp = levelPricesFromSheet[lv] || {};
  const areaEntries = Object.entries(areas);

  out += `    {\n`;
  out += `      level: ${lv},\n`;
  out += `      label: '${levelNames[lv]}',\n`;
  out += `      prices: { commercial: ${lp.commercial || 0}, office: ${lp.office || 0}, residential: ${lp.residential || 0}, industrial: ${lp.industrial || 0}, 'public-service': ${lp['public-service'] || 0} },\n`;
  out += `      areas: [\n`;

  for (const [code, prices] of areaEntries) {
    const c = prices.commercial || 0;
    const o = prices.office || 0;
    const r = prices.residential || 0;
    const i = prices.industrial || 0;
    const p = prices['public-service'] || 0;
    out += `        { code: '${code}', prices: { commercial: ${c}, office: ${o}, residential: ${r}, industrial: ${i}, 'public-service': ${p} } },\n`;
  }

  out += `      ],\n`;
  out += `    },\n`;
}

out += `  ],\n`;
out += `  zoneImage: {\n`;
out += `    imagePath: '/maps/beijing-zones.png',\n`;
out += `    bounds: { southWest: [39.4, 115.4], northEast: [41.1, 117.5] },\n`;
out += `  },\n`;
out += `};\n`;

fs.writeFileSync('src/lib/benchmark-land/beijing-2022.ts', out, 'utf-8');
console.log('Generated beijing-2022.ts with', Object.values(levelAreas).reduce((s, a) => s + Object.keys(a).length, 0), 'areas across 12 levels');
