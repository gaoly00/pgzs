import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const SOURCE_URL = 'https://www.cirea.org.cn/content/8470';
const OUTPUT_PATH = path.join(process.cwd(), 'src', 'data', 'cirea-institutions-2025.json');

function decodeHtml(value) {
  return value
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCodePoint(Number.parseInt(code, 16)))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'");
}

function textContent(html) {
  return decodeHtml(html.replace(/<[^>]+>/g, '')).trim();
}

const response = await fetch(SOURCE_URL);
if (!response.ok) throw new Error(`CIREA request failed: ${response.status}`);

const html = await response.text();
const names = [];
for (const row of html.matchAll(/<tr\b[^>]*>(.*?)<\/tr>/gis)) {
  const cells = [...row[1].matchAll(/<td\b[^>]*>(.*?)<\/td>/gis)];
  if (cells.length < 2) continue;
  const sequence = textContent(cells[0][1]);
  const name = textContent(cells[1][1]);
  if (/^\d+$/.test(sequence) && name) names.push(name);
}

const institutions = [...new Set(names)];
if (institutions.length < 1000 || !institutions.includes('北京京城捷信房地产评估有限公司')) {
  throw new Error(`Unexpected CIREA directory result: ${institutions.length} institutions`);
}

await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
await writeFile(OUTPUT_PATH, `${JSON.stringify(institutions, null, 2)}\n`, 'utf8');
console.log(`Saved ${institutions.length} institutions to ${OUTPUT_PATH}`);
