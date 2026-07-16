import { describe, expect, it } from 'vitest';
import {
    REPORT_FIELDS_KEY,
    REPORT_TABLES_KEY,
    STRUCTURED_REPORT_DATA_KEY,
    buildReportData,
    buildSnapshotMetrics,
    formatToChineseDate,
} from '@/lib/report-data';
import type { SharedProject } from '@/types/shared';

function makeProject(overrides: Partial<SharedProject> = {}): SharedProject {
    return {
        id: 'project-report-001',
        tenantId: 'tenant-001',
        userId: 'user-001',
        name: 'Report Data Project',
        projectNumber: 'SV-2026-001',
        projectType: 'real-estate',
        valuationDate: '2026-06-23',
        propertyType: '住宅',
        gfa: 120,
        address: 'Sample Road 1',
        valuationMethods: ['sales-comp'],
        salesAnchors: {},
        salesResult: {
            status: 'completed',
            method: 'sales-comp',
            unitPrice: 15612,
            totalValue: 1873440,
            buildingArea: 120,
            weightingMethod: 'custom',
            updatedAt: '2026-06-23T10:00:00.000Z',
            adjustedPrices: [
                {
                    caseId: 'case-a',
                    caseName: 'Comparable A',
                    transactionDate: '2026/6/1',
                    coefficient: 1.02,
                    price: 15400,
                },
            ] as unknown as SharedProject['salesResult']['adjustedPrices'],
            weights: {
                'case-a': 1,
            },
        },
        valuationConclusion: {
            methodWeights: { 'sales-comp': 100 },
            finalUnitPrice: 15612,
            finalTotalPrice: 1873440,
            finalTotalPriceWan: 187.344,
            buildingArea: 120,
            activeMethods: ['sales-comp'],
            weightMode: 'manual',
            updatedAt: '2026-06-23T10:30:00.000Z',
        },
        extractedMetrics: {
            existing_metric: 'kept',
        },
        customFields: [],
        status: { isDirty: false, reportGeneratedAt: null },
        basicInfo: {
            certificate: {
                buildingArea: 120,
            },
        },
        createdBy: 'tester',
        createdAt: '2026-06-23T09:00:00.000Z',
        updatedAt: '2026-06-23T10:00:00.000Z',
        ...overrides,
    };
}

describe('buildReportData', () => {
    it('builds flat and structured report data from persisted sales comparison results', () => {
        const reportData = buildReportData(makeProject(), {
            比较法_最终单价: 1,
        });

        expect(reportData.flat['项目名称']).toBe('Report Data Project');
        expect(reportData.flat['建筑面积']).toBe(120);
        expect(reportData.flat.valuation_date).toBe('2026年06月23日');
        expect(reportData.flat['价值时点']).toBe('2026年06月23日');
        expect(reportData.flat.report_date).toMatch(/^\d{4}年\d{2}月\d{2}日$/);
        expect(reportData.flat['报告日期']).toMatch(/^\d{4}年\d{2}月\d{2}日$/);
        expect(reportData.flat.existing_metric).toBe('kept');
        expect(reportData.flat['比较法_最终单价']).toBe(15612);
        expect(reportData.flat['比较法_最终总价']).toBe(1873440);
        expect(reportData.flat.salesComparison_finalUnitPrice).toBe(15612);
        expect(reportData.flat.finalConclusion_unitPrice).toBe(15612);
        expect(reportData.flat.finalConclusion_totalPrice).toBe(1873440);
        expect(reportData.flat.finalConclusion_totalPriceWan).toBe(187.344);
        expect(reportData.flat.finalConclusion_buildingArea).toBe(120);
        expect(reportData.flat['最终评估单价']).toBe(15612);
        expect(reportData.flat['最终评估总价']).toBe(1873440);
        expect(reportData.flat['最终评估总价_万元']).toBe(187.344);
        expect(reportData.flat['最终评估总价_大写']).toBe('人民币壹佰捌拾柒万叁仟肆佰肆拾元整');
        expect(reportData.flat['最终建筑面积']).toBe(120);
        expect(reportData.flat['最终估价方法权重说明']).toBe('比较法 100%');
        expect(reportData.flat['比较法_权重说明']).toBe('Comparable A权重100%。');
        expect(reportData.flat['比较法_案例1_名称']).toBe('Comparable A');
        expect(reportData.flat['比较法_案例1_成交日期']).toBe('2026年06月01日');
        expect(reportData.flat['比较法_案例1_权重']).toBe(1);

        expect(reportData.structured.project.valuationDate).toBe('2026年06月23日');
        expect(reportData.structured.valuationConclusion.finalUnitPrice).toBe(15612);
        expect(reportData.structured.salesComparison.updatedAt).toBe('2026年06月23日');
        expect(reportData.structured.salesComparison.finalUnitPrice).toBe(15612);
        expect(reportData.structured.salesComparison.finalTotalPrice).toBe(1873440);
        expect(reportData.structured.salesComparison.cases).toEqual([
            {
                id: 'case-a',
                name: 'Comparable A',
                transactionDate: '2026年06月01日',
                coefficient: 1.02,
                adjustedUnitPrice: 15400,
                weight: 1,
            },
        ]);
    });

    it('returns self-describing field metadata for basic info and sales comparison', () => {
        const reportData = buildReportData(makeProject());

        expect(reportData.fields).toEqual(expect.arrayContaining([
            expect.objectContaining({
                key: '项目名称',
                label: '项目名称',
                group: '基础信息',
                level: 'core',
                kind: 'value',
            }),
            expect.objectContaining({
                key: '比较法_最终单价',
                label: '比较法最终单价 (元/㎡)',
                group: '比较法核心',
                level: 'core',
                kind: 'value',
                displayType: 'number',
            }),
            expect.objectContaining({
                key: '比较法_最终总价',
                label: '比较法最终总价 (元)',
                group: '比较法核心',
                level: 'core',
                kind: 'value',
                displayType: 'amount',
            }),
            expect.objectContaining({
                key: '比较法_权重说明',
                label: '比较法权重说明',
                group: '比较法核心',
                level: 'core',
                kind: 'value',
                displayType: 'text',
            }),

        ]));
        expect(reportData.fields).not.toEqual(expect.arrayContaining([
            expect.objectContaining({ key: '比较法_权重方式' }),
        ]));
    });

    it('formats average sales comparison weight mode as report language', () => {
        const base = makeProject();
        const reportData = buildReportData(makeProject({
            salesResult: {
                ...base.salesResult,
                weightingMethod: 'average',
            },
        }));

        expect(reportData.flat['比较法_权重说明']).toBe('各可比实例权重相同，采用平均权重。');
    });

    it('adapts standard and custom basic info fields into report fields', () => {
        const reportData = buildReportData(makeProject({
            basicInfo: {
                valuationPurpose: '抵押贷款',
                clientInfo: {
                    clientName: '测试委托方',
                    clientContact: '张三',
                    clientPhone: '13800138000',
                },
                certificate: {
                    buildingArea: 120,
                    certNo: '11221',
                    owner: '李四',
                    landCertNo: '10086',
                    landParcelNo: '55667',
                    mapSheetNo: '9988',
                    landArea: 88.5,
                    registrationDate: '2026-06-01',
                },
                sectionExtras: {
                    subject: {
                        是否临街: '是',
                        自填编号: '998877',
                        空字段: '',
                    },
                    certificate: {
                        特殊说明: '附记内容',
                    },
                },
            },
        }));

        expect(reportData.flat['委托方名称']).toBe('测试委托方');
        expect(reportData.flat['委托方联系电话']).toBe('13800138000');
        expect(reportData.flat['不动产权证号']).toBe('11221');
        expect(reportData.flat['土地证编号']).toBe('10086');
        expect(reportData.flat['地号']).toBe('55667');
        expect(reportData.flat['图号']).toBe('9988');
        expect(reportData.flat['权利人']).toBe('李四');
        expect(reportData.flat['土地面积']).toBe(88.5);
        expect(reportData.flat['权证登记日期']).toBe('2026年06月01日');
        expect(reportData.flat['基础信息_自定义_subject_是否临街']).toBe('是');
        expect(reportData.flat['基础信息_自定义_subject_自填编号']).toBe('998877');
        expect(reportData.flat['基础信息_自定义_certificate_特殊说明']).toBe('附记内容');
        expect(reportData.flat['基础信息_自定义_subject_空字段']).toBeUndefined();

        expect(reportData.fields).toEqual(expect.arrayContaining([
            expect.objectContaining({
                key: '建筑面积',
                label: '建筑面积 (㎡)',
                group: '基础信息',
                level: 'core',
                kind: 'value',
                displayType: 'area',
            }),
            expect.objectContaining({
                key: '委托方名称',
                label: '委托方名称',
                group: '基础信息',
                level: 'core',
                kind: 'value',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '委托方联系电话',
                label: '委托方联系电话',
                group: '基础信息',
                level: 'detail',
                kind: 'value',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '不动产权证号',
                label: '不动产权证号',
                group: '基础信息',
                level: 'core',
                kind: 'value',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '土地证编号',
                label: '土地证编号',
                group: '基础信息',
                level: 'core',
                kind: 'value',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '地号',
                label: '地号',
                group: '基础信息',
                level: 'detail',
                kind: 'value',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '图号',
                label: '图号',
                group: '基础信息',
                level: 'detail',
                kind: 'value',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '权利人',
                label: '权利人',
                group: '基础信息',
                level: 'core',
                kind: 'value',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '土地面积',
                label: '土地面积 (㎡)',
                group: '基础信息',
                level: 'detail',
                kind: 'value',
                displayType: 'area',
            }),
            expect.objectContaining({
                key: '权证登记日期',
                label: '权证登记日期',
                group: '基础信息',
                level: 'detail',
                kind: 'value',
                displayType: 'date',
            }),
            expect.objectContaining({
                key: '基础信息_自定义_subject_是否临街',
                label: '估价对象自定义项：是否临街',
                group: '基础信息',
                level: 'detail',
                kind: 'value',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '基础信息_自定义_subject_自填编号',
                label: '估价对象自定义项：自填编号',
                group: '基础信息',
                level: 'detail',
                kind: 'value',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '基础信息_自定义_certificate_特殊说明',
                label: '权证信息自定义项：特殊说明',
                group: '基础信息',
                level: 'detail',
                kind: 'value',
                displayType: 'text',
            }),
        ]));
        expect(reportData.fields).not.toEqual(expect.arrayContaining([
            expect.objectContaining({ key: '基础信息_自定义_subject_空字段' }),
        ]));
    });

    it('returns formal sales comparison factor tables without HTML strings', () => {
        const reportData = buildReportData(makeProject(), {
            flat: {},
            tables: {
                比较法因素描述表: {
                    headers: ['因素', '估价对象', '案例1'],
                    rows: [['交易情况', '正常', '正常']],
                },
                比较法因素指数表: {
                    headers: ['因素', '估价对象', '案例1'],
                    rows: [['交易情况', 100, 98]],
                },
                比较法修正系数表: {
                    headers: ['因素', '案例1'],
                    rows: [['交易情况', '100/98']],
                },
            },
        });

        expect(reportData.flat['比较因素条件说明表']).toBe('📊 表格');
        expect(reportData.fields).toEqual(expect.arrayContaining([
            expect.objectContaining({
                key: '比较因素条件说明表',
                label: '比较因素条件说明表',
                group: '比较法核心',
                level: 'core',
                kind: 'table',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '比较因素条件指数表',
                label: '比较因素条件指数表',
                kind: 'table',
                displayType: 'text',
            }),
            expect.objectContaining({
                key: '比较因素修正系数表',
                label: '比较因素修正系数表',
                kind: 'table',
                displayType: 'text',
            }),
        ]));
        expect(reportData.fields).not.toEqual(expect.arrayContaining([
            expect.objectContaining({ key: '比较法_案例表' }),
            expect.objectContaining({ key: '比较法_修正后价格表' }),
            expect.objectContaining({ key: '比较法_因素修正表' }),
            expect.objectContaining({ key: '比较法_状态' }),
            expect.objectContaining({ key: '比较法_案例1_名称' }),
            expect.objectContaining({ key: '比较法_案例1_成交日期' }),
            expect.objectContaining({ key: '比较法_案例1_修正后单价' }),
            expect.objectContaining({ key: '比较法_案例1_权重' }),
            expect.objectContaining({ key: '比较法_案例1_综合修正系数' }),
        ]));
        expect(reportData.tables['比较因素条件说明表']).toEqual({
            headers: ['因素', '估价对象', '案例1'],
            rows: [['交易情况', '正常', '正常']],
        });
        expect(reportData.tables['比较因素条件指数表']).toEqual({
            headers: ['因素', '估价对象', '案例1'],
            rows: [['交易情况', 100, 98]],
        });
        expect(reportData.tables['比较因素修正系数表']).toEqual({
            headers: ['因素', '案例1'],
            rows: [['交易情况', '100/98']],
        });
    });

    it('derives missing total value from unit price and building area', () => {
        const reportData = buildReportData(makeProject({
            salesResult: {
                unitPrice: 20000,
                totalValue: null,
                buildingArea: 80,
            },
        }));

        expect(reportData.flat['比较法_最终单价']).toBe(20000);
        expect(reportData.flat['比较法_最终总价']).toBe(1600000);
    });

    it('keeps fields and tables JSON-serializable when calculations contain invalid numbers', () => {
        const reportData = buildReportData(makeProject({
            salesResult: {
                unitPrice: Number.NaN,
                totalValue: Number.POSITIVE_INFINITY,
                buildingArea: 120,
                adjustedPrices: [
                    {
                        caseId: 'case-invalid',
                        caseName: 'Invalid Comparable',
                        coefficient: Number.NaN,
                        price: Number.POSITIVE_INFINITY,
                    },
                ],
            },
        }), {
            flat: {},
            tables: {
                比较法修正系数表: {
                    headers: ['因素', '案例1'],
                    rows: [['交易情况', Number.NaN]],
                },
            },
        });

        expect(JSON.stringify(reportData.fields)).not.toContain('NaN');
        expect(JSON.stringify(reportData.fields)).not.toContain('Infinity');
        expect(JSON.stringify(reportData.tables)).not.toContain('NaN');
        expect(JSON.stringify(reportData.tables)).not.toContain('Infinity');
        expect(reportData.structured.salesComparison.finalUnitPrice).toBeNull();
        expect(reportData.structured.salesComparison.finalTotalPrice).toBeNull();
        expect(reportData.tables['比较因素修正系数表'].rows[0][1]).toBeNull();
    });
});

describe('buildSnapshotMetrics', () => {
    it('stores flat report data and internal structured metadata payloads', () => {
        const reportData = buildReportData(makeProject());
        const snapshotMetrics = buildSnapshotMetrics(reportData);

        expect(snapshotMetrics['比较法_最终单价']).toBe(15612);
        expect(snapshotMetrics[STRUCTURED_REPORT_DATA_KEY]).toEqual(reportData.structured);
        expect(snapshotMetrics[REPORT_FIELDS_KEY]).toEqual(reportData.fields);
        expect(snapshotMetrics[REPORT_TABLES_KEY]).toEqual(reportData.tables);
    });
});

describe('formatToChineseDate', () => {
    it('formats report-facing dates without timezone shifting', () => {
        expect(formatToChineseDate('2026-06-20')).toBe('2026年06月20日');
        expect(formatToChineseDate('2026/6/20')).toBe('2026年06月20日');
        expect(formatToChineseDate('2026-06-20T00:00:00.000Z')).toBe('2026年06月20日');
        expect(formatToChineseDate(null)).toBe('[未填写]');
    });
});
