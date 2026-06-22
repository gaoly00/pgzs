/**
 * 房地产估价比较法——三大业态修正因素模板
 *
 * 每个因素导出静态配置（category / name / step / subjectRating / options / scores）。
 * 运行时字段（id / caseRatings / cellValues / notes / isExpanded / isCustom）由组件动态生成。
 */

import type { FactorCategory } from '@/components/sales-comp/MarketApproachConsole';

// ── 复用的选项字典 ──
export const ORIENTATION_OPTIONS = [
    '南北朝向', '南、南东、南西朝向', '东南朝向', '东、西南朝向',
    '东西、西东朝向', '西、东北、北南朝向', '西北、北东朝向', '北、北西朝向',
] as const;

export const FLOOR_OPTIONS = ['中间楼层', '中高楼层', '低楼层', '顶楼', '底楼'] as const;
export const STRUCTURE_OPTIONS = ['钢混', '砖混', '砖木', '其他'] as const;
export const DECORATION_OPTIONS = ['精装修', '简单装修', '毛坯'] as const;

const TRANSACTION_OPTIONS = ['正常', '非正常'];
const TRANSACTION_SCORES = { '正常': 100, '非正常': 95 };

const MORTGAGE_OPTIONS = ['无抵押权', '有抵押权'];
const MORTGAGE_SCORES = { '无抵押权': 100, '有抵押权': 97 };

const PLANNING_OPTIONS = ['无特殊规划限制', '有特殊规划限制'];
const PLANNING_SCORES = { '无特殊规划限制': 100, '有特殊规划限制': 97 };

const LEASE_OPTIONS = ['无租约限制', '有租约限制'];
const LEASE_SCORES = { '无租约限制': 100, '有租约限制': 97 };

// ── 模板因素类型 ──
export interface FactorTemplateItem {
    category: FactorCategory;
    name: string;
    dictionaryType: 'Default' | 'Custom';
    step: number;
    subjectRating: string;
    options?: readonly string[];
    scores?: Record<string, number>;
}

// ── 快捷构造器 ──
function d(cat: FactorCategory, name: string, step = 2): FactorTemplateItem {
    return { category: cat, name, dictionaryType: 'Default', step, subjectRating: '一般' };
}
function r(cat: FactorCategory, name: string, options: readonly string[], def: string, step = 2): FactorTemplateItem {
    return { category: cat, name, dictionaryType: 'Default', step, subjectRating: def, options };
}
function f(cat: FactorCategory, name: string, options: readonly string[], scores: Record<string, number>, def: string, step = 3): FactorTemplateItem {
    return { category: cat, name, dictionaryType: 'Custom', step, subjectRating: def, options, scores };
}

// ── 三套模板 ──

export const RESIDENTIAL_TEMPLATE: FactorTemplateItem[] = [
    f('transaction', '交易情况', TRANSACTION_OPTIONS, TRANSACTION_SCORES, '100', 5),
    d('market', '市场状况'),
    d('location', '位置'),
    d('location', '居住社区成熟度'),
    d('location', '交通条件'),
    d('location', '公共服务配套设施'),
    d('location', '环境条件'),
    d('location', '基础设施条件'),
    r('location', '楼层', FLOOR_OPTIONS, '中间楼层'),
    r('location', '朝向', ORIENTATION_OPTIONS, '南北朝向'),
    r('physical', '建筑结构', STRUCTURE_OPTIONS, '砖混'),
    d('physical', '建筑规模', 1),
    d('physical', '设施设备'),
    d('physical', '空间布局'),
    r('physical', '装修状况', DECORATION_OPTIONS, '简单装修', 3),
    d('physical', '外观'),
    d('physical', '新旧程度', 3),
    f('rights', '担保物权设定情况', MORTGAGE_OPTIONS, MORTGAGE_SCORES, '无抵押权'),
    f('rights', '规划限制条件', PLANNING_OPTIONS, PLANNING_SCORES, '无特殊规划限制'),
    f('rights', '租赁情况', LEASE_OPTIONS, LEASE_SCORES, '无租约限制'),
];

export const COMMERCIAL_TEMPLATE: FactorTemplateItem[] = [
    f('transaction', '交易情况', TRANSACTION_OPTIONS, TRANSACTION_SCORES, '100', 5),
    d('market', '市场状况'),
    d('location', '位置'),
    d('location', '商服繁华程度'),
    d('location', '交通条件'),
    d('location', '公共服务配套设施'),
    d('location', '环境条件'),
    d('location', '基础设施条件'),
    r('physical', '建筑结构', STRUCTURE_OPTIONS, '砖混'),
    d('physical', '建筑规模', 1),
    d('physical', '临街宽度和深度'),
    d('physical', '建筑功能'),
    d('physical', '空间布局设计'),
    d('physical', '新旧程度', 3),
    r('physical', '装修状况', DECORATION_OPTIONS, '简单装修', 3),
    f('rights', '担保物权设定情况', MORTGAGE_OPTIONS, MORTGAGE_SCORES, '无抵押权'),
    f('rights', '规划限制条件', PLANNING_OPTIONS, PLANNING_SCORES, '无特殊规划限制'),
    f('rights', '租赁情况', LEASE_OPTIONS, LEASE_SCORES, '无租约限制'),
];

export const OFFICE_TEMPLATE: FactorTemplateItem[] = [
    f('transaction', '交易情况', TRANSACTION_OPTIONS, TRANSACTION_SCORES, '100', 5),
    d('market', '市场状况'),
    d('location', '位置'),
    d('location', '办公集聚程度'),
    d('location', '交通条件'),
    d('location', '公共服务配套设施'),
    d('location', '环境条件'),
    r('physical', '建筑结构', STRUCTURE_OPTIONS, '砖混'),
    d('physical', '建筑规模', 1),
    d('physical', '空间布局设计'),
    d('physical', '新旧程度', 3),
    r('physical', '装修状况', DECORATION_OPTIONS, '简单装修', 3),
    f('rights', '担保物权设定情况', MORTGAGE_OPTIONS, MORTGAGE_SCORES, '无抵押权'),
    f('rights', '规划限制条件', PLANNING_OPTIONS, PLANNING_SCORES, '无特殊规划限制'),
    f('rights', '租赁情况', LEASE_OPTIONS, LEASE_SCORES, '无租约限制'),
];

export const VALUATION_TEMPLATES = {
    residential: { label: '居住用途', factors: RESIDENTIAL_TEMPLATE },
    commercial: { label: '商业用途', factors: COMMERCIAL_TEMPLATE },
    office: { label: '办公用途', factors: OFFICE_TEMPLATE },
} as const;

export type TemplateKey = keyof typeof VALUATION_TEMPLATES;
