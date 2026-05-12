/**
 * 比较法报告数据组装层
 * 从 ConsoleState 组装 Word 模板占位符数据
 */

// ═══════════════════════════════════════════════════════════════
// 类型定义（与 MarketApproachConsole 保持一致）
// ═══════════════════════════════════════════════════════════════

type FactorCategory = 'transaction' | 'market' | 'location' | 'physical' | 'rights';

interface CellValue {
    raw: string;
    value: number | null;
    error?: string;
}

interface ComparableCase {
    id: string;
    name: string;
    basePrice: number;
    transactionDate: string;
}

interface Factor {
    id: string;
    category: FactorCategory;
    name: string;
    dictionaryType: 'Default' | 'Custom';
    step: number;
    subjectRating: string;
    caseRatings: Record<string, string>;
    options?: string[];
    scores?: Record<string, number>;
    notes: Record<string, string>;
    isExpanded: boolean;
    isCustom: boolean;
    cellValues: Record<string, CellValue>;
}

type WeightMode = 'average' | 'custom';

interface ConsoleState {
    cases: ComparableCase[];
    factors: Factor[];
    weightMode: WeightMode;
    customWeights: Record<string, number>;
    weightReasons: Record<string, string>;
}

// ═══════════════════════════════════════════════════════════════
// 常量
// ═══════════════════════════════════════════════════════════════

const CATEGORY_CN: Record<FactorCategory, string> = {
    transaction: '交易情况',
    market: '市场状况',
    location: '区位状况',
    physical: '实物状况',
    rights: '权益状况',
};

const CATEGORY_ORDER: FactorCategory[] = ['transaction', 'market', 'location', 'physical', 'rights'];

const DEFAULT_LEVELS = ['优', '较好', '一般', '较差', '差'] as const;

// ═══════════════════════════════════════════════════════════════
// 计算引擎（与 MarketApproachConsole 保持一致）
// ═══════════════════════════════════════════════════════════════

function getRankScores(options: readonly string[], step: number): Record<string, number> {
    const mid = Math.floor(options.length / 2);
    const scores: Record<string, number> = {};
    for (let i = 0; i < options.length; i++) {
        scores[options[i]] = 100 + (mid - i) * step;
    }
    return scores;
}

function getFactorScore(factor: Factor, caseId: string): number {
    const cv = factor.cellValues[caseId];
    if (cv && cv.value !== null && cv.value !== undefined) return cv.value;
    const caseRating = factor.caseRatings[caseId];
    if (!caseRating) return 100;
    const scores = factor.scores ?? getRankScores(factor.options ?? [...DEFAULT_LEVELS], factor.step);
    const subjectScore = scores[factor.subjectRating] ?? 100;
    const caseScore = scores[caseRating] ?? 100;
    if (subjectScore === 0) return 100;
    return Math.round((caseScore / subjectScore) * 100);
}

function calcComprehensiveCoefficient(factors: Factor[], caseId: string): number {
    if (factors.length === 0) return 1;
    let product = 1;
    for (const f of factors) {
        const score = getFactorScore(f, caseId);
        product *= score === 0 ? 1 : 100 / score;
    }
    return product;
}

// ═══════════════════════════════════════════════════════════════
// 动态文字生成
// ═══════════════════════════════════════════════════════════════

/** 按分类分组因素 */
function groupByCategory(factors: Factor[]): Record<FactorCategory, Factor[]> {
    const groups = {} as Record<FactorCategory, Factor[]>;
    for (const cat of CATEGORY_ORDER) groups[cat] = [];
    for (const f of factors) groups[f.category].push(f);
    return groups;
}

/** 生成单个因素的修正规则描述 */
function describeFactorRule(f: Factor): string {
    if (f.options && f.options.length > 0) {
        if (f.dictionaryType === 'Custom' && f.scores) {
            const items = f.options.map(o => `${o}(${f.scores![o] ?? 100}分)`).join('、');
            return `${f.name}：按${items}进行评定，每档修正幅度为${f.step}%。`;
        }
        return `${f.name}：设${f.options.join('、')}共${f.options.length}个等级，每相差一个等级修正${f.step}%。`;
    }
    return `${f.name}：采用五级评定标准，每相差一个等级修正${f.step}%。`;
}

/** {{房地产状况修正总述}} */
function generateOverview(factors: Factor[]): string {
    const groups = groupByCategory(factors);
    const parts: string[] = [];
    // 只输出 location / physical / rights
    const cats: FactorCategory[] = ['location', 'physical', 'rights'];
    for (const cat of cats) {
        const fs = groups[cat];
        if (fs.length === 0) continue;
        const names = fs.map(f => f.name).join('、');
        parts.push(`${CATEGORY_CN[cat]}方面，本次评估考虑了${names}等${fs.length}项因素`);
    }
    if (parts.length === 0) return '本次评估未设置房地产状况修正因素。';
    return `房地产状况修正从区位状况、实物状况、权益状况三个维度对估价对象与可比实例进行比较。${parts.join('；')}。各因素均以估价对象为基准（指数100），根据可比实例与估价对象的差异程度确定修正指数，最终通过连乘计算得到综合修正系数。`;
}

/** {{区位状况修正规则}} / {{实物状况修正规则}} / {{权益状况修正规则}} */
function generateCategoryRules(factors: Factor[], category: FactorCategory): string {
    const fs = factors.filter(f => f.category === category);
    if (fs.length === 0) return `本次评估未设置${CATEGORY_CN[category]}修正因素。`;
    const rules = fs.map(f => describeFactorRule(f));
    return `${CATEGORY_CN[category]}修正包括${fs.map(f => f.name).join('、')}共${fs.length}项因素。\n${rules.join('\n')}`;
}

// ═══════════════════════════════════════════════════════════════
// 表格数据生成
// ═══════════════════════════════════════════════════════════════

export interface TableRow {
    category: string;      // 分类名（区位状况/实物状况/权益状况），同分类只第一行有值
    name: string;          // 因素名
    subject: string;       // 估价对象
    caseA: string;         // 实例A
    caseB: string;         // 实例B
    caseC: string;         // 实例C
}

/** 构建表格行（含分类前缀行），三张表共用行结构 */
function buildTableRows(
    state: ConsoleState,
    cellFn: (factor: Factor, key: 'subject' | string, caseObj?: ComparableCase) => string
): TableRow[] {
    const { cases, factors } = state;
    const groups = groupByCategory(factors);
    const rows: TableRow[] = [];

    // 头部固定行：成交价格
    rows.push({
        category: '',
        name: '成交价格（元/平方米）',
        subject: '待估',
        caseA: cases[0] ? String(cases[0].basePrice) : '',
        caseB: cases[1] ? String(cases[1].basePrice) : '',
        caseC: cases[2] ? String(cases[2].basePrice) : '',
    });

    // 市场状况、交易情况
    for (const cat of ['market', 'transaction'] as FactorCategory[]) {
        for (const f of groups[cat]) {
            rows.push({
                category: '',
                name: f.name,
                subject: cellFn(f, 'subject'),
                caseA: cases[0] ? cellFn(f, cases[0].id, cases[0]) : '',
                caseB: cases[1] ? cellFn(f, cases[1].id, cases[1]) : '',
                caseC: cases[2] ? cellFn(f, cases[2].id, cases[2]) : '',
            });
        }
    }

    // 区位、实物、权益（带分类标签）
    for (const cat of ['location', 'physical', 'rights'] as FactorCategory[]) {
        const fs = groups[cat];
        if (fs.length === 0) continue;
        for (let i = 0; i < fs.length; i++) {
            const f = fs[i];
            rows.push({
                category: i === 0 ? CATEGORY_CN[cat] : '',
                name: f.name,
                subject: cellFn(f, 'subject'),
                caseA: cases[0] ? cellFn(f, cases[0].id, cases[0]) : '',
                caseB: cases[1] ? cellFn(f, cases[1].id, cases[1]) : '',
                caseC: cases[2] ? cellFn(f, cases[2].id, cases[2]) : '',
            });
        }
    }

    return rows;
}

/** 比较因素条件说明表：文字描述 */
export function buildConditionDescTable(state: ConsoleState): TableRow[] {
    return buildTableRows(state, (factor, key) => {
        if (key === 'subject') {
            // 估价对象：优先 cellValues，否则 subjectRating
            const cv = factor.cellValues['subject'];
            return cv?.raw || factor.subjectRating;
        }
        // 案例：优先 cellValues，否则 caseRatings，否则 notes
        const cv = factor.cellValues[key];
        if (cv?.raw) return cv.raw;
        const rating = factor.caseRatings[key];
        const note = factor.notes[key];
        return note || rating || '';
    });
}

/** 比较因素条件指数表：估价对象全100，案例为打分 */
export function buildConditionIndexTable(state: ConsoleState): TableRow[] {
    return buildTableRows(state, (factor, key) => {
        if (key === 'subject') return '100';
        return String(getFactorScore(factor, key));
    });
}

/** 比较因素修正系数表：格式 100/案例打分 */
export function buildCoefficientTable(state: ConsoleState): TableRow[] {
    return buildTableRows(state, (factor, key) => {
        if (key === 'subject') return '';
        const score = getFactorScore(factor, key);
        return `100/${score}`;
    });
}

// ═══════════════════════════════════════════════════════════════
// 主入口：组装全部占位符数据
// ═══════════════════════════════════════════════════════════════

export interface MarketReportData {
    // 单值
    价值时点: string;
    可比实例A成交时间: string;
    可比实例B成交时间: string;
    可比实例C成交时间: string;
    估价对象比准价格: string;
    估价对象建筑面积: string;
    估价对象比准总价: string;
    // 动态文字
    房地产状况修正总述: string;
    区位状况修正规则: string;
    实物状况修正规则: string;
    权益状况修正规则: string;
    // 表格数据
    conditionDescTable: TableRow[];
    conditionIndexTable: TableRow[];
    coefficientTable: TableRow[];
}

export function buildMarketReportData(
    state: ConsoleState,
    extra?: { valuationDate?: string; buildingArea?: number }
): MarketReportData {
    const { cases, factors, weightMode, customWeights } = state;

    // 计算比准价格（加权）
    const weights = weightMode === 'average'
        ? { [cases[0]?.id]: 1 / 3, [cases[1]?.id]: 1 / 3, [cases[2]?.id]: 1 / 3 }
        : { [cases[0]?.id]: customWeights['A'] ?? 0.34, [cases[1]?.id]: customWeights['B'] ?? 0.33, [cases[2]?.id]: customWeights['C'] ?? 0.33 };

    let weightedPrice = 0;
    for (const c of cases) {
        const coeff = calcComprehensiveCoefficient(factors, c.id);
        const adjusted = c.basePrice * coeff;
        weightedPrice += adjusted * (weights[c.id] ?? 0);
    }
    const unitPrice = Math.round(weightedPrice);
    const area = extra?.buildingArea ?? 100;
    const totalPrice = Math.round(unitPrice * area);

    return {
        价值时点: extra?.valuationDate || new Date().toISOString().slice(0, 10),
        可比实例A成交时间: cases[0]?.transactionDate || '',
        可比实例B成交时间: cases[1]?.transactionDate || '',
        可比实例C成交时间: cases[2]?.transactionDate || '',
        估价对象比准价格: String(unitPrice),
        估价对象建筑面积: String(area),
        估价对象比准总价: String(totalPrice),
        房地产状况修正总述: generateOverview(factors),
        区位状况修正规则: generateCategoryRules(factors, 'location'),
        实物状况修正规则: generateCategoryRules(factors, 'physical'),
        权益状况修正规则: generateCategoryRules(factors, 'rights'),
        conditionDescTable: buildConditionDescTable(state),
        conditionIndexTable: buildConditionIndexTable(state),
        coefficientTable: buildCoefficientTable(state),
    };
}
