/**
 * report-table-generator.ts
 * 比较法三张标准报告表格生成器。
 *
 * 纯函数——仅读取数据，绝不修改任何状态。
 */

/* ── 类型定义（与 MarketApproachConsole 保持一致，但不依赖其模块）── */

interface ComparableCase {
    id: string;
    name: string;
    basePrice: number;
    basePriceRaw?: string;
    transactionDate: string;
    extras?: Record<string, string>;
}

interface Factor {
    id: string;
    category: string;
    name: string;
    step: number;
    subjectRating: string;
    caseRatings: Record<string, string>;
    options?: string[];
    scores?: Record<string, number>;
    notes: Record<string, string>;
    cellValues: Record<string, { raw: string; value: number | null }>;
}

interface TableData {
    cases: ComparableCase[];
    factors: Factor[];
    /** getFactorScore 等价函数：传入 factor 和 caseId，返回单项修正系数 */
    getFactorScore: (factor: Factor, caseId: string) => number;
    /** calcComprehensiveCoefficient 等价函数：传入 factors 和 caseId，返回综合修正系数 */
    calcComprehensiveCoefficient: (factors: Factor[], caseId: string) => number;
    /** 估价对象的面积（用于总价计算，可选） */
    gfa?: number | null;
}

/* ── HTML 工具 ── */

function esc(text: unknown): string {
    const s = String(text ?? '—');
    return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function cell(content: string, className = ''): string {
    const cls = className ? ` class="${className}"` : '';
    return `<td${cls}>${content}</td>`;
}

function row(cells: string[], isHeader = false): string {
    const tag = isHeader ? 'th' : 'td';
    const inner = cells.map(c => `<${tag}>${c}</${tag}>`).join('');
    return `<tr>${inner}</tr>`;
}

/* ── 表格生成 ── */

/** 表一：比较因素条件说明表 */
export function generateConditionTable({ cases, factors }: TableData): string {
    const caseNames = cases.map(c => `可比实例${c.id}`);
    const header = row(['名称', '估价对象', ...caseNames], true);
    const body = factors.map(f =>
        row([
            esc(f.name),
            esc(f.subjectRating),
            ...cases.map(c => esc(f.notes[c.id] || f.caseRatings[c.id] || '—')),
        ])
    ).join('\n');

    return `<table class="report-table"><thead>${header}</thead><tbody>${body}</tbody></table>`;
}

/** 表二：比较因素条件指数表 */
export function generateIndexTable({ cases, factors }: TableData): string {
    const caseNames = cases.map(c => `可比实例${c.id}`);
    const header = row(['名称', '估价对象', ...caseNames], true);
    const body = factors.map(f =>
        row([
            esc(f.name),
            '100',
            ...cases.map(c => esc(f.caseRatings[c.id] || '100')),
        ])
    ).join('\n');

    return `<table class="report-table"><thead>${header}</thead><tbody>${body}</tbody></table>`;
}

/** 表三：比较因素修正系数表（含底部汇总行） */
export function generateCoefficientTable(data: TableData): string {
    const { cases, factors, getFactorScore, calcComprehensiveCoefficient } = data;
    const caseIds = cases.map(c => c.id);
    const colHeaders = caseIds.map(id => `估价对象/可比实例${id}`);
    const header = row(['名称', ...colHeaders], true);

    // 因素行
    const body = factors.map(f =>
        row([
            esc(f.name),
            ...caseIds.map(cid => {
                const val = f.caseRatings[cid] || '100';
                return esc(`100/${val}`);
            }),
        ])
    ).join('\n');

    // 汇总行 1：修正系数
    const coeffRow = row(
        ['修正系数', ...caseIds.map(cid => calcComprehensiveCoefficient(factors, cid).toFixed(4))],
        false,
    );

    // 汇总行 2：比准单价
    const priceRow = row(
        ['比准单价（元/㎡）', ...cases.map(c => {
            const coeff = calcComprehensiveCoefficient(factors, c.id);
            return esc(Math.round(c.basePrice * coeff).toLocaleString());
        })],
        false,
    );

    return `<table class="report-table">
<thead>${header}</thead>
<tbody>${body}
<tr class="summary-row">${coeffRow}</tr>
<tr class="summary-row">${priceRow}</tr>
</tbody></table>`;
}

/** 一键生成三张表的全部 HTML */
export function generateAllComparisonTables(data: TableData): {
    table1: string;
    table2: string;
    table3: string;
} {
    return {
        table1: generateConditionTable(data),
        table2: generateIndexTable(data),
        table3: generateCoefficientTable(data),
    };
}
