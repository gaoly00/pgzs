import type { SharedProject, SharedSalesResult, SharedValuationConclusion } from '@/types/shared';

export type ReportFlatValue = string | number | null;
export type ReportFlatData = Record<string, ReportFlatValue>;

export type ReportFieldGroup = '常用字段' | '基础信息' | '比较法核心' | '比较法详细' | '估价结论' | '其他字段';
export type ReportFieldLevel = 'core' | 'detail' | 'system';
export type ReportFieldKind = 'value' | 'table';
export type ReportFieldDisplayType = 'text' | 'amount' | 'area' | 'date' | 'number' | 'percent';

export interface ReportFieldSourceMeta {
    page: string;
    module: string;
    storage?: string;
    sourceKey?: string;
    sourcePath?: string;
    transform?: string;
}

export interface ReportFieldMeta {
    key: string;
    label: string;
    group: ReportFieldGroup;
    level: ReportFieldLevel;
    kind: ReportFieldKind;
    displayType: ReportFieldDisplayType;
    source?: ReportFieldSourceMeta;
}

export type ReportTableCell = string | number | boolean | null;

export interface ReportTableData {
    headers: string[];
    rows: ReportTableCell[][];
}

export type ReportDataTableMap = Record<string, ReportTableData>;

export interface StructuredSalesComparisonCase {
    id: string;
    name: string;
    transactionDate: string | null;
    coefficient: number | null;
    adjustedUnitPrice: number | null;
    weight: number | null;
}

export interface ReportStructuredData {
    project: {
        id: string;
        name: string | null;
        projectNumber: string | null;
        address: string | null;
        valuationDate: string | null;
        propertyType: string | null;
        buildingArea: number | null;
    };
    salesComparison: {
        status: NonNullable<SharedSalesResult['status']> | null;
        finalUnitPrice: number | null;
        finalTotalPrice: number | null;
        buildingArea: number | null;
        weightingMethod: string | null;
        updatedAt: string | null;
        cases: StructuredSalesComparisonCase[];
    };
    valuationConclusion: SharedValuationConclusion;
}

export interface ReportData {
    flat: ReportFlatData;
    structured: ReportStructuredData;
    fields: ReportFieldMeta[];
    tables: ReportDataTableMap;
}

export const STRUCTURED_REPORT_DATA_KEY = '__structuredReportData';
export const REPORT_FIELDS_KEY = '__reportFields';
export const REPORT_TABLES_KEY = '__reportTables';

export type SnapshotMetrics = Record<
    string,
    ReportFlatValue | ReportStructuredData | ReportFieldMeta[] | ReportDataTableMap
>;

export interface ReportLegacyExtraData {
    flat: ReportFlatData;
    tables: ReportDataTableMap;
}

type ReportProject = Pick<
    SharedProject,
    | 'id'
    | 'name'
    | 'projectNumber'
    | 'address'
    | 'valuationDate'
    | 'propertyType'
    | 'gfa'
    | 'basicInfo'
    | 'extractedMetrics'
    | 'salesResult'
    | 'valuationConclusion'
>;

interface ReportBuildContext {
    flat: ReportFlatData;
    fields: ReportFieldMeta[];
    tables: ReportDataTableMap;
}

interface AddFieldInput {
    key: string;
    value: unknown;
    label: string;
    group: ReportFieldGroup;
    level: ReportFieldLevel;
    kind?: 'value';
    displayType: ReportFieldDisplayType;
    source?: ReportFieldSourceMeta;
}

interface AddTableInput {
    key: string;
    label: string;
    group: ReportFieldGroup;
    level: ReportFieldLevel;
    table: ReportTableData;
    source?: ReportFieldSourceMeta;
}

interface BasicInfoSchemaField {
    path: string;
    key: string;
    label: string;
    level: ReportFieldLevel;
    displayType: ReportFieldDisplayType;
}

const BASIC_INFO_SCHEMA_MAP: BasicInfoSchemaField[] = [
    { path: 'clientInfo.clientName', key: '委托方名称', label: '委托方名称', level: 'core', displayType: 'text' },
    { path: 'clientInfo.clientContact', key: '委托方联系人', label: '委托方联系人', level: 'detail', displayType: 'text' },
    { path: 'clientInfo.clientPhone', key: '委托方联系电话', label: '委托方联系电话', level: 'detail', displayType: 'text' },
    { path: 'clientInfo.clientAddress', key: '委托方通讯地址', label: '委托方通讯地址', level: 'detail', displayType: 'text' },

    { path: 'certificate.certNo', key: '不动产权证号', label: '不动产权证号', level: 'core', displayType: 'text' },
    { path: 'certificate.owner', key: '权利人', label: '权利人', level: 'core', displayType: 'text' },
    { path: 'certificate.coOwnership', key: '共有情况', label: '共有情况', level: 'detail', displayType: 'text' },
    { path: 'certificate.rightType', key: '权利类型', label: '权利类型', level: 'detail', displayType: 'text' },
    { path: 'certificate.rightNature', key: '权利性质', label: '权利性质', level: 'detail', displayType: 'text' },
    { path: 'certificate.usage', key: '证载用途', label: '证载用途', level: 'core', displayType: 'text' },
    { path: 'certificate.location', key: '不动产坐落', label: '不动产坐落', level: 'core', displayType: 'text' },
    { path: 'certificate.landArea', key: '土地面积', label: '土地面积 (㎡)', level: 'detail', displayType: 'area' },
    { path: 'certificate.usageStartDate', key: '土地使用权起始日期', label: '土地使用权起始日期', level: 'detail', displayType: 'date' },
    { path: 'certificate.usageEndDate', key: '土地使用权终止日期', label: '土地使用权终止日期', level: 'detail', displayType: 'date' },
    { path: 'certificate.registrationDate', key: '权证登记日期', label: '权证登记日期', level: 'detail', displayType: 'date' },

    { path: 'certificate.houseCertNo', key: '房产证编号', label: '房产证编号', level: 'core', displayType: 'text' },
    { path: 'certificate.houseOwner', key: '房屋所有权人', label: '房屋所有权人', level: 'core', displayType: 'text' },
    { path: 'certificate.houseCoOwnership', key: '房屋共有情况', label: '房屋共有情况', level: 'detail', displayType: 'text' },
    { path: 'certificate.plannedUse', key: '房屋规划用途', label: '房屋规划用途', level: 'detail', displayType: 'text' },
    { path: 'certificate.houseLocation', key: '房屋坐落', label: '房屋坐落', level: 'core', displayType: 'text' },
    { path: 'certificate.interiorArea', key: '套内建筑面积', label: '套内建筑面积 (㎡)', level: 'detail', displayType: 'area' },
    { path: 'certificate.houseRegDate', key: '房屋登记日期', label: '房屋登记日期', level: 'detail', displayType: 'date' },

    { path: 'certificate.landCertNo', key: '土地证编号', label: '土地证编号', level: 'core', displayType: 'text' },
    { path: 'certificate.landOwner', key: '土地使用权人', label: '土地使用权人', level: 'core', displayType: 'text' },
    { path: 'certificate.landLocation', key: '土地坐落', label: '土地坐落', level: 'core', displayType: 'text' },
    { path: 'certificate.landParcelNo', key: '地号', label: '地号', level: 'detail', displayType: 'text' },
    { path: 'certificate.mapSheetNo', key: '图号', label: '图号', level: 'detail', displayType: 'text' },
    { path: 'certificate.landUseType', key: '地类用途', label: '地类/用途', level: 'detail', displayType: 'text' },
    { path: 'certificate.landUseRightType', key: '土地权利类型', label: '土地权利类型', level: 'detail', displayType: 'text' },
    { path: 'certificate.landUseArea', key: '土地使用权面积', label: '土地使用权面积 (㎡)', level: 'detail', displayType: 'area' },
    { path: 'certificate.landEndDate', key: '土地终止日期', label: '土地终止日期', level: 'detail', displayType: 'date' },
    { path: 'certificate.landRegDate', key: '土地登记日期', label: '土地登记日期', level: 'detail', displayType: 'date' },

    { path: 'certificate.encumbranceNote', key: '他项权利', label: '他项权利', level: 'detail', displayType: 'text' },

    { path: 'subjectExt.landArea', key: '估价对象土地面积', label: '估价对象土地面积 (㎡)', level: 'detail', displayType: 'area' },
    { path: 'subjectExt.plannedUse', key: '估价对象规划用途', label: '估价对象规划用途', level: 'detail', displayType: 'text' },
    { path: 'subjectExt.certifiedUse', key: '估价对象证载用途', label: '估价对象证载用途', level: 'detail', displayType: 'text' },
    { path: 'subjectExt.actualUse', key: '估价对象实际用途', label: '估价对象实际用途', level: 'detail', displayType: 'text' },
    { path: 'subjectExt.buildingStructure', key: '建筑结构', label: '建筑结构', level: 'detail', displayType: 'text' },
    { path: 'subjectExt.totalFloors', key: '总层数', label: '总层数', level: 'detail', displayType: 'number' },
    { path: 'subjectExt.floorLevel', key: '所在层数', label: '所在层数', level: 'detail', displayType: 'text' },
    { path: 'subjectExt.yearBuilt', key: '建成年月', label: '建成年月', level: 'detail', displayType: 'text' },
    { path: 'subjectExt.orientation', key: '朝向', label: '朝向', level: 'detail', displayType: 'text' },
    { path: 'subjectExt.streetFrontage', key: '临街状况', label: '临街状况', level: 'detail', displayType: 'text' },
    { path: 'valuationPurpose', key: '估价目的', label: '估价目的', level: 'core', displayType: 'text' },
    { path: 'notes', key: '基础信息备注', label: '基础信息备注', level: 'detail', displayType: 'text' },
];

const SECTION_TRANSLATION: Record<string, string> = {
    project: '项目信息',
    subject: '估价对象',
    subjectExt: '估价对象',
    certificate: '权证信息',
    client: '委托方',
    clientInfo: '委托方',
    basic: '基础信息',
    notes: '备注事项',
};

export function formatToChineseDate(dateString?: string | null): string {
    if (!dateString) return '[未填写]';

    const text = String(dateString).trim();
    if (!text) return '[未填写]';

    const matched = text.match(/^(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})/);
    if (!matched) return text;

    const [, year, month, day] = matched;
    return `${year}年${month.padStart(2, '0')}月${day.padStart(2, '0')}日`;
}

function formatMethodWeightDescription(methodWeights: Record<string, number>): string | null {
    const names: Record<string, string> = {
        'sales-comp': '比较法',
        'cost-approach': '成本法',
        'income-approach': '收益法',
        'hypothetical-dev': '假设开发法',
    };
    const parts = Object.entries(methodWeights)
        .filter(([, weight]) => Number.isFinite(weight) && weight > 0)
        .map(([method, weight]) => `${names[method] || method} ${weight}%`);
    return parts.length > 0 ? parts.join('、') : null;
}

function numberToChineseCurrency(value: number | null | undefined): string | null {
    if (value === null || value === undefined || !Number.isFinite(value)) return null;

    const digits = ['零', '壹', '贰', '叁', '肆', '伍', '陆', '柒', '捌', '玖'];
    const units = ['', '拾', '佰', '仟'];
    const sections = ['', '万', '亿', '兆'];
    const amount = Math.round(Math.abs(value));

    if (amount === 0) return '人民币零元整';

    const sectionToChinese = (section: number) => {
        let result = '';
        let zero = false;
        for (let i = 0; i < 4; i += 1) {
            const digit = section % 10;
            if (digit === 0) {
                zero = result.length > 0;
            } else {
                result = digits[digit] + units[i] + (zero ? '零' : '') + result;
                zero = false;
            }
            section = Math.floor(section / 10);
        }
        return result.replace(/零+$/g, '');
    };

    let remaining = amount;
    let sectionIndex = 0;
    let result = '';
    let needZero = false;

    while (remaining > 0) {
        const section = remaining % 10000;
        if (section === 0) {
            needZero = result.length > 0;
        } else {
            const sectionText = sectionToChinese(section) + sections[sectionIndex];
            result = sectionText + (needZero ? '零' : '') + result;
            needZero = section < 1000;
        }
        remaining = Math.floor(remaining / 10000);
        sectionIndex += 1;
    }

    return `人民币${result.replace(/零+/g, '零').replace(/零$/g, '')}元整`;
}

function toSerializableReportValue(value: unknown): ReportFlatValue {
    if (value === undefined || value === null) return null;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string') return value;
    if (typeof value === 'boolean') return value ? 'true' : 'false';
    return null;
}

function toSerializableTableCell(value: unknown): ReportTableCell {
    if (value === undefined || value === null) return null;
    if (value instanceof Date) return value.toISOString();
    if (typeof value === 'number') return Number.isFinite(value) ? value : null;
    if (typeof value === 'string' || typeof value === 'boolean') return value;
    return null;
}

function isPresent(value: unknown): value is string | number {
    return value !== null && value !== undefined && value !== '';
}

function put(flat: ReportFlatData, key: string, value: unknown): void {
    const safeValue = toSerializableReportValue(value);
    if (isPresent(safeValue)) {
        flat[key] = safeValue;
    }
}

function getNestedValue(obj: unknown, path: string): unknown {
    return path.split('.').reduce<unknown>((acc, part) => {
        if (acc === null || acc === undefined || typeof acc !== 'object') return undefined;
        return (acc as Record<string, unknown>)[part];
    }, obj);
}

function normalizeSchemaValue(value: unknown, displayType: ReportFieldDisplayType): unknown {
    if (displayType === 'date' && value) return formatToChineseDate(String(value));
    return value;
}

function addField(ctx: ReportBuildContext, input: AddFieldInput): void {
    const safeValue = toSerializableReportValue(input.value);
    if (!isPresent(safeValue)) return;

    ctx.flat[input.key] = safeValue;
    ctx.fields.push({
        key: input.key,
        label: input.label,
        group: input.group,
        level: input.level,
        kind: input.kind ?? 'value',
        displayType: input.displayType,
        source: input.source,
    });
}

function sanitizeTable(table: ReportTableData): ReportTableData {
    return {
        headers: table.headers.map((header) => String(header)),
        rows: table.rows.map((row) => row.map(toSerializableTableCell)),
    };
}

function addTable(ctx: ReportBuildContext, input: AddTableInput): void {
    const table = sanitizeTable(input.table);
    if (table.headers.length === 0 || table.rows.length === 0) return;

    ctx.flat[input.key] = '📊 表格';
    ctx.fields.push({
        key: input.key,
        label: input.label,
        group: input.group,
        level: input.level,
        kind: 'table',
        displayType: 'text',
        source: input.source,
    });
    ctx.tables[input.key] = table;
}

function getLegacyFlatData(legacyExtra?: ReportFlatData | ReportLegacyExtraData): ReportFlatData {
    if (!legacyExtra) return {};
    const maybeLegacy = legacyExtra as Partial<ReportLegacyExtraData>;
    if (maybeLegacy.flat && maybeLegacy.tables) return maybeLegacy.flat;
    return legacyExtra as ReportFlatData;
}

function getLegacyTableData(legacyExtra?: ReportFlatData | ReportLegacyExtraData): ReportDataTableMap {
    if (!legacyExtra) return {};
    const maybeLegacy = legacyExtra as Partial<ReportLegacyExtraData>;
    if (maybeLegacy.flat && maybeLegacy.tables) return maybeLegacy.tables;
    return {};
}

function tableFromObjectRows(rows: unknown): ReportTableData | null {
    if (!Array.isArray(rows) || rows.length === 0) return null;
    const objectRows = rows.filter((row): row is Record<string, unknown> => (
        row !== null && typeof row === 'object' && !Array.isArray(row)
    ));
    if (objectRows.length === 0) return null;

    const headers = Array.from(new Set(objectRows.flatMap((row) => Object.keys(row))));
    if (headers.length === 0) return null;

    return {
        headers,
        rows: objectRows.map((row) => headers.map((header) => toSerializableTableCell(row[header]))),
    };
}

function getBuildingArea(project: ReportProject): number | null {
    return toFiniteNumber(project.basicInfo?.certificate?.buildingArea) ?? toFiniteNumber(project.gfa);
}

function getWeightForCase(
    salesResult: SharedSalesResult,
    caseId: string,
    fallbackCount: number,
): number | null {
    const explicit = salesResult.weights?.[caseId];
    if (typeof explicit === 'number') return explicit;
    if (fallbackCount > 0) return 1 / fallbackCount;
    return null;
}

function toFiniteNumber(value: unknown): number | null {
    return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function buildSalesComparisonStructured(project: ReportProject): ReportStructuredData['salesComparison'] {
    const salesResult = project.salesResult ?? { unitPrice: null, totalValue: null };
    const cases = salesResult.adjustedPrices ?? [];
    const buildingArea = toFiniteNumber(salesResult.buildingArea) ?? getBuildingArea(project);
    const savedUnitPrice = toFiniteNumber(salesResult.unitPrice);
    const savedTotalValue = toFiniteNumber(salesResult.totalValue);
    const finalUnitPrice = savedUnitPrice
        ?? (savedTotalValue !== null && buildingArea
            ? savedTotalValue / buildingArea
            : null);
    const finalTotalPrice = savedTotalValue
        ?? (savedUnitPrice !== null && buildingArea
            ? savedUnitPrice * buildingArea
            : null);

    return {
        status: salesResult.status ?? null,
        finalUnitPrice,
        finalTotalPrice,
        buildingArea,
        weightingMethod: salesResult.weightingMethod ?? null,
        updatedAt: formatToChineseDate(salesResult.updatedAt),
        cases: cases.map((item) => ({
            id: item.caseId,
            name: item.caseName,
            transactionDate: formatToChineseDate((item as { transactionDate?: string | null }).transactionDate),
            coefficient: toFiniteNumber(item.coefficient),
            adjustedUnitPrice: toFiniteNumber(item.price),
            weight: getWeightForCase(salesResult, item.caseId, cases.length),
        })),
    };
}

function formatSectionName(sectionKey: string): string {
    return SECTION_TRANSLATION[sectionKey] ?? sectionKey;
}

function basicInfoSource(module: string, sourcePath: string, transform = '保存基础信息后进入报告数据源'): ReportFieldSourceMeta {
    return {
        page: '基础信息',
        module,
        sourcePath,
        transform,
    };
}

function addSectionExtraFields(ctx: ReportBuildContext, project: ReportProject): void {
    const extras = project.basicInfo?.sectionExtras ?? {};

    Object.entries(extras).forEach(([sectionKey, sectionFields]) => {
        if (!sectionFields || typeof sectionFields !== 'object') return;

        Object.entries(sectionFields).forEach(([fieldName, value]) => {
            const safeValue = toSerializableReportValue(value);
            if (!isPresent(safeValue)) return;

            const translatedSection = formatSectionName(sectionKey);
            addField(ctx, {
                key: `基础信息_自定义_${sectionKey}_${fieldName}`,
                value: safeValue,
                label: `${translatedSection}自定义项：${fieldName}`,
                group: '基础信息',
                level: 'detail',
                displayType: 'text',
                source: basicInfoSource(`${translatedSection}自定义字段`, `${fieldName}输入框`),
            });
        });
    });
}

function basicInfoReportAdapter(ctx: ReportBuildContext, project: ReportProject, valuationDate: string, reportDate: string, buildingArea: number | null): void {
    addField(ctx, { key: '项目名称', value: project.name || null, label: '项目名称', group: '基础信息', level: 'core', displayType: 'text', source: basicInfoSource('项目基本信息', '项目名称输入框') });
    addField(ctx, { key: '项目编号', value: project.projectNumber || null, label: '项目编号', group: '基础信息', level: 'core', displayType: 'text', source: basicInfoSource('项目基本信息', '项目编号输入框') });
    addField(ctx, { key: '估价对象坐落', value: project.address || null, label: '估价对象坐落', group: '基础信息', level: 'core', displayType: 'text', source: basicInfoSource('项目基本信息', '估价对象坐落输入框') });
    addField(ctx, { key: '价值时点', value: valuationDate, label: '价值时点', group: '基础信息', level: 'core', displayType: 'date', source: basicInfoSource('项目基本信息', '价值时点输入框') });
    addField(ctx, { key: '物业类型', value: project.propertyType || null, label: '物业类型', group: '基础信息', level: 'core', displayType: 'text', source: basicInfoSource('项目基本信息', '物业类型输入框') });
    addField(ctx, { key: '建筑面积', value: buildingArea, label: '建筑面积 (㎡)', group: '基础信息', level: 'core', displayType: 'area', source: basicInfoSource('项目基本信息', '建筑面积输入框') });
    addField(ctx, { key: '报告日期', value: reportDate, label: '报告日期', group: '基础信息', level: 'core', displayType: 'date', source: basicInfoSource('报告生成信息', '系统当前日期', '生成报告数据时自动生成') });

    const basicInfo = project.basicInfo ?? {};
    BASIC_INFO_SCHEMA_MAP.forEach((meta) => {
        const value = normalizeSchemaValue(getNestedValue(basicInfo, meta.path), meta.displayType);
        addField(ctx, {
            key: meta.key,
            value,
            label: meta.label,
            group: '基础信息',
            level: meta.level,
            displayType: meta.displayType,
            source: basicInfoSource('基础信息表单', `${meta.label}输入框`),
        });
    });

    addSectionExtraFields(ctx, project);
}

function formatPercent(value: number | null): string | null {
    if (value === null || !Number.isFinite(value)) return null;
    const percent = Math.abs(value) <= 1 ? value * 100 : value;
    return `${percent.toFixed(2).replace(/\.?0+$/, '')}%`;
}

function formatSalesComparisonWeightDescription(salesComparison: ReportStructuredData['salesComparison']): string | null {
    if (salesComparison.cases.length === 0) return null;
    if (salesComparison.weightingMethod === 'average') {
        return '各可比实例权重相同，采用平均权重。';
    }

    const parts = salesComparison.cases
        .map((item) => {
            const weight = formatPercent(item.weight);
            if (!weight) return null;
            return `${item.name}权重${weight}`;
        })
        .filter((item): item is string => Boolean(item));

    if (parts.length === 0) return null;
    return `${parts.join('，')}。`;
}

function addSalesComparisonTables(ctx: ReportBuildContext, legacyTables: ReportDataTableMap): void {
    const tableConfigs: Array<{ sourceKey: string; key: string; label: string; sourcePath: string; transform: string }> = [
        {
            sourceKey: '比较法因素描述表',
            key: '比较因素条件说明表',
            label: '比较因素条件说明表',
            sourcePath: '修正因素表第一行的文字描述输入框',
            transform: '把每个因素的文字说明汇总成“比较因素条件说明表”',
        },
        {
            sourceKey: '比较法因素指数表',
            key: '比较因素条件指数表',
            label: '比较因素条件指数表',
            sourcePath: '修正因素表第二行的打分输入框',
            transform: '把估价对象100分、案例A/B/C分值汇总成“比较因素条件指数表”',
        },
        {
            sourceKey: '比较法修正系数表',
            key: '比较因素修正系数表',
            label: '比较因素修正系数表',
            sourcePath: '修正因素表第二行的打分输入框',
            transform: '用“100/案例分值”生成“比较因素修正系数表”',
        },
    ];

    tableConfigs.forEach(({ sourceKey, key, label, sourcePath, transform }) => {
        const table = legacyTables[sourceKey] ?? legacyTables[key];
        if (!table) return;
        addTable(ctx, {
            key,
            label,
            group: '比较法核心',
            level: 'core',
            table,
            source: {
                page: '比较法',
                module: '修正因素表',
                storage: 'smartval:market-approach:v4:{projectId}:result',
                sourceKey,
                sourcePath,
                transform,
            },
        });
    });
}

function addSalesComparisonFields(ctx: ReportBuildContext, salesComparison: ReportStructuredData['salesComparison'], legacyTables: ReportDataTableMap): void {
    addField(ctx, {
        key: '比较法_最终单价',
        value: salesComparison.finalUnitPrice,
        label: '比较法最终单价 (元/㎡)',
        group: '比较法核心',
        level: 'core',
        displayType: 'number',
        source: {
            page: '比较法',
            module: '测算结果',
            sourcePath: '测算结果区的最终单价',
            transform: '点击比较法保存后进入报告数据源',
        },
    });
    addField(ctx, {
        key: '比较法_最终总价',
        value: salesComparison.finalTotalPrice,
        label: '比较法最终总价 (元)',
        group: '比较法核心',
        level: 'core',
        displayType: 'amount',
        source: {
            page: '比较法',
            module: '测算结果',
            sourcePath: '测算结果区的最终总价',
            transform: '点击比较法保存后进入报告数据源',
        },
    });
    addField(ctx, {
        key: '比较法_权重说明',
        value: formatSalesComparisonWeightDescription(salesComparison),
        label: '比较法权重说明',
        group: '比较法核心',
        level: 'core',
        displayType: 'text',
        source: {
            page: '比较法',
            module: '权重分配',
            sourcePath: '权重分配区的案例权重',
            transform: '把案例权重整理成报告可直接使用的一句话',
        },
    });
    addSalesComparisonTables(ctx, legacyTables);
}

function valuationConclusionSource(sourcePath: string, transform = '保存估价结论后进入报告数据源'): ReportFieldSourceMeta {
    return {
        page: '估价结论',
        module: '最终结论',
        sourcePath,
        transform,
    };
}

function addValuationConclusionFields(ctx: ReportBuildContext, valuationConclusion: SharedValuationConclusion): void {
    addField(ctx, { key: '最终评估单价', value: valuationConclusion.finalUnitPrice, label: '最终评估单价 (元/㎡)', group: '估价结论', level: 'core', displayType: 'number', source: valuationConclusionSource('最终评估单价') });
    addField(ctx, { key: '最终评估总价', value: valuationConclusion.finalTotalPrice, label: '最终评估总价 (元)', group: '估价结论', level: 'core', displayType: 'amount', source: valuationConclusionSource('最终评估总价') });
    addField(ctx, { key: '最终评估总价_万元', value: valuationConclusion.finalTotalPriceWan, label: '最终评估总价 (万元)', group: '估价结论', level: 'core', displayType: 'amount', source: valuationConclusionSource('最终评估总价', '把最终评估总价换算成万元') });
    addField(ctx, { key: '最终评估总价_大写', value: numberToChineseCurrency(valuationConclusion.finalTotalPrice), label: '最终评估总价大写', group: '估价结论', level: 'core', displayType: 'text', source: valuationConclusionSource('最终评估总价', '把最终评估总价转换成人民币大写') });
    addField(ctx, { key: '最终建筑面积', value: valuationConclusion.buildingArea, label: '最终建筑面积 (㎡)', group: '估价结论', level: 'core', displayType: 'area', source: valuationConclusionSource('最终建筑面积') });
    addField(ctx, { key: '最终估价方法权重说明', value: formatMethodWeightDescription(valuationConclusion.methodWeights), label: '最终估价方法权重说明', group: '估价结论', level: 'core', displayType: 'text', source: valuationConclusionSource('估价方法权重设置', '把各估价方法权重整理成一句报告说明') });
}

export function buildReportData(
    project: ReportProject,
    legacyExtra?: ReportFlatData | ReportLegacyExtraData,
): ReportData {
    const legacyFlat = getLegacyFlatData(legacyExtra);
    const legacyTables = getLegacyTableData(legacyExtra);
    const buildingArea = getBuildingArea(project);
    const salesComparison = buildSalesComparisonStructured(project);
    const valuationDate = formatToChineseDate(project.valuationDate);
    const reportDate = formatToChineseDate(new Date().toISOString());
    const savedValuationConclusion: Partial<SharedValuationConclusion> = project.valuationConclusion ?? {};
    const valuationConclusion: SharedValuationConclusion = {
        methodWeights: {},
        finalUnitPrice: null,
        finalTotalPrice: null,
        finalTotalPriceWan: null,
        buildingArea: null,
        activeMethods: [],
        ...savedValuationConclusion,
    };

    const ctx: ReportBuildContext = {
        flat: {},
        fields: [],
        tables: {},
    };

    put(ctx.flat, 'project_name', project.name || null);
    put(ctx.flat, 'project_number', project.projectNumber || null);
    put(ctx.flat, 'property_address', project.address || null);
    put(ctx.flat, 'valuation_date', valuationDate);
    put(ctx.flat, 'property_type', project.propertyType || null);
    put(ctx.flat, 'gfa', project.gfa ?? null);
    put(ctx.flat, 'building_area', buildingArea);
    put(ctx.flat, 'report_date', reportDate);

    basicInfoReportAdapter(ctx, project, valuationDate, reportDate, buildingArea);

    for (const [key, value] of Object.entries(project.extractedMetrics ?? {})) {
        put(ctx.flat, key, value);
    }
    for (const [key, value] of Object.entries(legacyFlat)) {
        put(ctx.flat, key, value);
    }

    put(ctx.flat, 'salesComparison_finalUnitPrice', salesComparison.finalUnitPrice);
    put(ctx.flat, 'salesComparison_finalTotalPrice', salesComparison.finalTotalPrice);
    put(ctx.flat, 'salesComparison_buildingArea', salesComparison.buildingArea);
    put(ctx.flat, 'salesComparison_weightingMethod', salesComparison.weightingMethod);
    put(ctx.flat, 'salesComparison_status', salesComparison.status);
    put(ctx.flat, 'salesComparison_updatedAt', salesComparison.updatedAt);
    put(ctx.flat, 'salesComparison_caseCount', salesComparison.cases.length);

    addSalesComparisonFields(ctx, salesComparison, legacyTables);

    salesComparison.cases.forEach((item, index) => {
        // TODO: 未来升级为稳定案例锚点，避免删除/重排案例后占位符索引错位。
        const displayIndex = index + 1;
        put(ctx.flat, `salesComparison_case${displayIndex}_name`, item.name);
        put(ctx.flat, `salesComparison_case${displayIndex}_transactionDate`, item.transactionDate);
        put(ctx.flat, `salesComparison_case${displayIndex}_adjustedUnitPrice`, item.adjustedUnitPrice);
        put(ctx.flat, `salesComparison_case${displayIndex}_weight`, item.weight);
        put(ctx.flat, `salesComparison_case${displayIndex}_coefficient`, item.coefficient);
        put(ctx.flat, `比较法_案例${displayIndex}_名称`, item.name);
        put(ctx.flat, `比较法_案例${displayIndex}_成交日期`, item.transactionDate);
        put(ctx.flat, `比较法_案例${displayIndex}_修正后单价`, item.adjustedUnitPrice);
        put(ctx.flat, `比较法_案例${displayIndex}_权重`, item.weight);
        put(ctx.flat, `比较法_案例${displayIndex}_综合修正系数`, item.coefficient);
    });

    addValuationConclusionFields(ctx, valuationConclusion);

    put(ctx.flat, 'finalConclusion_unitPrice', valuationConclusion.finalUnitPrice);
    put(ctx.flat, 'finalConclusion_totalPrice', valuationConclusion.finalTotalPrice);
    put(ctx.flat, 'finalConclusion_totalPriceWan', valuationConclusion.finalTotalPriceWan);
    put(ctx.flat, 'finalConclusion_buildingArea', valuationConclusion.buildingArea);

    if (isPresent(valuationConclusion.finalUnitPrice)) {
        ctx.flat.subject_value_unit = valuationConclusion.finalUnitPrice;
    }
    if (isPresent(valuationConclusion.finalTotalPrice)) {
        ctx.flat.subject_value_total = valuationConclusion.finalTotalPrice;
    }
    if (!isPresent(ctx.flat.subject_value_unit)) {
        put(ctx.flat, 'subject_value_unit', valuationConclusion.finalUnitPrice ?? salesComparison.finalUnitPrice);
    }
    if (!isPresent(ctx.flat.subject_value_total)) {
        put(ctx.flat, 'subject_value_total', valuationConclusion.finalTotalPrice ?? salesComparison.finalTotalPrice);
    }

    return {
        flat: ctx.flat,
        structured: {
            project: {
                id: project.id,
                name: project.name || null,
                projectNumber: project.projectNumber || null,
                address: project.address || null,
                valuationDate,
                propertyType: project.propertyType || null,
                buildingArea,
            },
            salesComparison,
            valuationConclusion,
        },
        fields: ctx.fields,
        tables: ctx.tables,
    };
}

export function buildSnapshotMetrics(reportData: ReportData): SnapshotMetrics {
    return {
        ...reportData.flat,
        [STRUCTURED_REPORT_DATA_KEY]: reportData.structured,
        [REPORT_FIELDS_KEY]: reportData.fields,
        [REPORT_TABLES_KEY]: reportData.tables,
    };
}

export function readLegacyReportExtraData(projectId: string): ReportLegacyExtraData {
    const data: ReportFlatData = {};
    const tables: ReportDataTableMap = {};
    if (typeof window === 'undefined') return { flat: data, tables };

    const keys = [
        `smartval:market-approach:${projectId}:result`,
        `smartval:market-approach:v4:${projectId}:result`,
        `smartval:cost-approach:${projectId}:result`,
        `smartval:income-approach:${projectId}:result`,
    ];

    const tableKeyMap: Record<string, string> = {
        比较法因素描述表: '比较法因素描述表',
        比较法因素指数表: '比较法因素指数表',
        比较法修正系数表: '比较法修正系数表',
    };

    for (const key of keys) {
        try {
            const raw = window.localStorage.getItem(key);
            if (!raw) continue;
            const parsed = JSON.parse(raw) as Record<string, unknown>;
            for (const [fieldKey, value] of Object.entries(parsed)) {
                const tableKey = tableKeyMap[fieldKey];
                if (tableKey) {
                    const table = tableFromObjectRows(value);
                    if (table) tables[tableKey] = table;
                    continue;
                }

                if (value !== null && value !== undefined && typeof value !== 'object') {
                    put(data, fieldKey, value);
                }
            }
        } catch {
            // Ignore legacy malformed localStorage entries.
        }
    }

    return { flat: data, tables };
}
