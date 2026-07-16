'use client';

import { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { useSmartValStore } from '@/store';
import { apiPatch, apiPost } from '@/lib/api-client';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    Plus,
    ShieldCheck,
    ShieldAlert,
    Save,
    Pencil,
    X,
    Check,
    Trash2,
} from 'lucide-react';
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTrigger,
    SelectValue,
} from '@/components/ui/select';
import { toast } from 'sonner';
import { VALUATION_TEMPLATES, type FactorTemplateItem } from '@/constants/valuation-templates';
import type { Project, SalesResult } from '@/types';

// ═══════════════════════════════════════════════════════════════
// 〇、安全公式解析器
// ═══════════════════════════════════════════════════════════════

/** CellValue: 同时保留原始输入和计算结果 */
interface CellValue {
    raw: string;       // 用户原始输入，如 "=100/5" 或 "一般"
    value: number | null; // 公式计算结果；纯文本时为 null
    error?: string;    // 公式错误信息
}

/**
 * 安全公式解析：支持 + - * / ( )，不用 eval
 * 以 "=" 开头视为公式，否则视为纯文本
 */
function parseCellInput(raw: string): CellValue {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('=')) {
        return { raw: trimmed, value: null };
    }
    const expr = trimmed.slice(1).trim();
    if (!expr) return { raw: trimmed, value: null, error: '公式为空' };
    // 只允许数字、空格、+-*/().
    if (/[^0-9+\-*/().\s]/.test(expr)) {
        return { raw: trimmed, value: null, error: '公式含非法字符' };
    }
    try {
        const result = evalSafeExpr(expr);
        if (!isFinite(result)) return { raw: trimmed, value: null, error: '计算结果无效（除数为0？）' };
        return { raw: trimmed, value: Math.round(result * 10000) / 10000 };
    } catch {
        return { raw: trimmed, value: null, error: '公式格式错误' };
    }
}

/** 递归下降解析器：expr = term ((+|-) term)* */
function evalSafeExpr(expr: string): number {
    let pos = 0;
    const ch = () => expr[pos] ?? '';
    const skip = () => { while (ch() === ' ') pos++; };

    function parseExpr(): number {
        let left = parseTerm();
        skip();
        while (ch() === '+' || ch() === '-') {
            const op = ch(); pos++;
            const right = parseTerm();
            left = op === '+' ? left + right : left - right;
            skip();
        }
        return left;
    }
    function parseTerm(): number {
        let left = parseFactor();
        skip();
        while (ch() === '*' || ch() === '/') {
            const op = ch(); pos++;
            const right = parseFactor();
            left = op === '*' ? left * right : left / right;
            skip();
        }
        return left;
    }
    function parseFactor(): number {
        skip();
        if (ch() === '(') {
            pos++;
            const val = parseExpr();
            skip();
            if (ch() === ')') pos++;
            return val;
        }
        // 支持负号
        let neg = false;
        if (ch() === '-') { neg = true; pos++; skip(); }
        const start = pos;
        while (/[0-9.]/.test(ch())) pos++;
        const num = parseFloat(expr.slice(start, pos));
        if (isNaN(num)) throw new Error('无效数字');
        return neg ? -num : num;
    }
    const result = parseExpr();
    skip();
    if (pos < expr.length) throw new Error('多余字符');
    return result;
}

// ═══════════════════════════════════════════════════════════════
// 一、类型定义
// ═══════════════════════════════════════════════════════════════

export type FactorCategory = 'transaction' | 'market' | 'location' | 'physical' | 'rights';

const CATEGORY_LABELS: Record<FactorCategory, string> = {
    transaction: '一、交易情况修正',
    market: '二、市场状况修正',
    location: '三、区位状况修正',
    physical: '四、实物状况修正',
    rights: '五、权益状况修正',
};

const CATEGORY_ORDER: FactorCategory[] = ['transaction', 'market', 'location', 'physical', 'rights'];

const DEFAULT_LEVELS = ['优', '较好', '一般', '较差', '差'] as const;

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
    cellValues: Record<string, CellValue>; // key = 'subject' | caseId，公式/文本覆盖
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
// 二、因素字典
// ═══════════════════════════════════════════════════════════════

let _factorId = 0;
const fid = () => `f_${++_factorId}`;

// --- 朝向：严格8级，等级差×修正幅度 ---
const ORIENTATION_OPTIONS = [
    '南北朝向',
    '南、南东、南西朝向',
    '东南朝向',
    '东、西南朝向',
    '东西、西东朝向',
    '西、东北、北南朝向',
    '西北、北东朝向',
    '北、北西朝向',
];

// --- 楼层字典 ---
const FLOOR_OPTIONS = ['中间楼层', '中高楼层', '低楼层', '顶楼', '底楼'];
// --- 建筑结构字典 ---
const STRUCTURE_OPTIONS = ['钢混', '砖混', '砖木', '其他'];
// --- 交易情况字典 ---
const TRANSACTION_OPTIONS = ['正常', '非正常'];
const TRANSACTION_SCORES: Record<string, number> = { '正常': 100, '非正常': 95 };
// --- 所处楼幢字典 ---
const BUILDING_POS_OPTIONS = ['位置优', '位置较优', '位置一般', '位置较差', '位置差'];
// --- 装修状况字典 ---
const DECORATION_OPTIONS = ['精装修', '简单装修', '毛坯'];
// --- 权益字典 ---
const MORTGAGE_OPTIONS = ['无抵押权', '有抵押权'];
const MORTGAGE_SCORES: Record<string, number> = { '无抵押权': 100, '有抵押权': 97 };
const PLANNING_OPTIONS = ['无特殊规划限制', '有特殊规划限制'];
const PLANNING_SCORES: Record<string, number> = { '无特殊规划限制': 100, '有特殊规划限制': 97 };
const LEASE_OPTIONS = ['无租约限制', '有租约限制'];
const LEASE_SCORES: Record<string, number> = { '无租约限制': 100, '有租约限制': 97 };

/** 等级差因素：score = 100 + (subjectIdx - caseIdx) * step */
function createRankFactor(cat: FactorCategory, name: string, options: string[], def: string, step: number, ov?: Partial<Factor>): Factor {
    return { id: fid(), category: cat, name, dictionaryType: 'Default', step, subjectRating: def, caseRatings: {}, options, notes: {}, isExpanded: false, isCustom: false, cellValues: {}, ...ov };
}
/** 固定分值因素：score = scores[subject] / scores[case] * 100 */
function createFixedFactor(cat: FactorCategory, name: string, options: string[], scores: Record<string, number>, def: string, step: number): Factor {
    return { id: fid(), category: cat, name, dictionaryType: 'Custom', step, subjectRating: def, caseRatings: {}, options, scores, notes: {}, isExpanded: false, isCustom: false, cellValues: {} };
}
/** 默认五级因素 */
function createDefaultFactor(cat: FactorCategory, name: string, step: number, ov?: Partial<Factor>): Factor {
    return { id: fid(), category: cat, name, dictionaryType: 'Default', step, subjectRating: '一般', caseRatings: {}, notes: {}, isExpanded: false, isCustom: false, cellValues: {}, ...ov };
}

function buildDefaultFactors(): Factor[] {
    _factorId = 0;
    return [
        createFixedFactor('transaction', '交易情况', TRANSACTION_OPTIONS, TRANSACTION_SCORES, '100', 5),
        createDefaultFactor('market', '市场状况', 2),
        createDefaultFactor('location', '社区成熟度', 2),
        createDefaultFactor('location', '交通便捷度', 2),
        createDefaultFactor('location', '基础设施', 2),
        createDefaultFactor('location', '公共服务设施', 2),
        createDefaultFactor('location', '自然环境', 2),
        createDefaultFactor('location', '人文环境', 2),
        createRankFactor('location', '所处楼幢', BUILDING_POS_OPTIONS, '位置一般', 2),
        createRankFactor('location', '楼层', FLOOR_OPTIONS, '中间楼层', 2),
        createRankFactor('location', '朝向', ORIENTATION_OPTIONS, '南北朝向', 2),
        createRankFactor('physical', '建筑结构', STRUCTURE_OPTIONS, '砖混', 2),
        createDefaultFactor('physical', '建筑规模', 1),
        createDefaultFactor('physical', '设施设备', 2),
        createDefaultFactor('physical', '空间布局', 2),
        createRankFactor('physical', '装修状况', DECORATION_OPTIONS, '简单装修', 3),
        createDefaultFactor('physical', '建筑功能', 2),
        createDefaultFactor('physical', '外观', 2),
        createDefaultFactor('physical', '新旧程度', 3),
        createFixedFactor('rights', '担保物权设定情况', MORTGAGE_OPTIONS, MORTGAGE_SCORES, '无抵押权', 3),
        createFixedFactor('rights', '规划限制条件', PLANNING_OPTIONS, PLANNING_SCORES, '无特殊规划限制', 3),
        createFixedFactor('rights', '租赁情况', LEASE_OPTIONS, LEASE_SCORES, '无租约限制', 3),
    ];
}

const DEFAULT_CASES: ComparableCase[] = [
    { id: 'A', name: '实例A', basePrice: 15000, basePriceRaw: '15000', transactionDate: '' },
    { id: 'B', name: '实例B', basePrice: 14500, basePriceRaw: '14500', transactionDate: '' },
    { id: 'C', name: '实例C', basePrice: 15200, basePriceRaw: '15200', transactionDate: '' },
];

// ═══════════════════════════════════════════════════════════════
// 三、计算引擎 — 统一分值映射算法
// ═══════════════════════════════════════════════════════════════

/** 根据选项列表和修正幅度，生成每个等级的原始分值 */
function getRankScores(options: readonly string[], step: number): Record<string, number> {
    const mid = Math.floor(options.length / 2);
    const scores: Record<string, number> = {};
    for (let i = 0; i < options.length; i++) {
        scores[options[i]] = 100 + (mid - i) * step;
    }
    return scores;
}

/**
 * 返回单项修正系数（估价对象 / 实例 × 100）
 * 实例差于估价对象 → 系数 > 100（需上调）
 * 实例好于估价对象 → 系数 < 100（需下调）
 */
function getFactorScore(factor: Factor, caseId: string): number {
    const cv = factor.cellValues[caseId];
    if (cv?.value != null) return cv.value;

    const caseRating = factor.caseRatings[caseId];
    if (!caseRating) return 100;

    const caseNum = parseFloat(caseRating);
    if (isNaN(caseNum) || caseNum === 0) return 100;

    // 百分制相对打分法：估价对象永远是基准 100 分
    const subjectScore = 100;
    return Math.round((subjectScore / caseNum) * 10000) / 100;
}

/** 综合修正系数 = 连乘 (各单项修正系数 / 100) */
function calcComprehensiveCoefficient(factors: Factor[], caseId: string): number {
    if (factors.length === 0) return 1;
    let product = 1;
    for (const f of factors) {
        const score = getFactorScore(f, caseId);
        product *= score === 0 ? 1 : score / 100;
    }
    return Math.round(product * 10000) / 10000;
}

// ═══════════════════════════════════════════════════════════════
// 四、合规校验引擎
// ═══════════════════════════════════════════════════════════════

interface ComplianceResult { passed: boolean; label: string; details: string[]; }

function checkSingleFactor(factors: Factor[], cases: ComparableCase[]): ComplianceResult {
    const details: string[] = [];
    for (const f of factors) for (const c of cases) {
        const score = getFactorScore(f, c.id);
        if (score < 80 || score > 120) details.push(`${c.name}「${f.name}」修正了 ${Math.abs(score - 100)}%，单项不能超过 20%`);
    }
    return { passed: details.length === 0, label: '单项修正幅度 ≤ 20%（含交易情况、区位、实物、权益各因素）', details };
}

function checkComprehensive(factors: Factor[], cases: ComparableCase[]): ComplianceResult {
    const details: string[] = [];
    for (const c of cases) {
        const coeff = calcComprehensiveCoefficient(factors, c.id);
        const pct = Math.abs(coeff - 1) * 100;
        if (coeff < 0.7 || coeff > 1.3) details.push(`${c.name}各项修正连乘后偏离 ${pct.toFixed(1)}%，不能超过 30%（综合系数 ${coeff.toFixed(4)}）`);
    }
    return { passed: details.length === 0, label: '单个案例各项修正连乘后 ≤ 30%', details };
}

function checkSpread(adjustedPrices: { caseId: string; caseName: string; price: number }[]): ComplianceResult {
    const details: string[] = [];
    const prices = adjustedPrices.map(p => p.price).filter(p => p > 0);
    if (prices.length >= 2) {
        const max = Math.max(...prices); const min = Math.min(...prices);
        const spread = min > 0 ? (max - min) / min : Infinity;
        if (spread > 0.2) details.push(`修正后最高价 ${max.toFixed(0)} 与最低价 ${min.toFixed(0)} 差距 ${(spread * 100).toFixed(1)}%，超过 20%，案例选取可能不当`);
    }
    return { passed: details.length === 0, label: '三个案例修正后价格（最大-最小）/最小 ≤ 20%，否则案例选取不当', details };
}

// ═══════════════════════════════════════════════════════════════
// 五、主组件
// ═══════════════════════════════════════════════════════════════

interface Props { projectId: string; }

export function MarketApproachConsole({ projectId }: Props) {
    const storageKey = `smartval:market-approach:v4:${projectId}`;
    const templateKey = `smartval:template:${projectId}`;
    const [template, setTemplate] = useState(() => {
        if (typeof window !== 'undefined') {
            return (localStorage.getItem(templateKey) as any) || 'residential';
        }
        return 'residential';
    });
    const [isSaving, setIsSaving] = useState(false);

    /** 根据模板构建 factors，生成唯一 id 并初始化 caseRatings */
    function buildFactorsFromTemplate(items: FactorTemplateItem[]): Factor[] {
        let id = 0;
        const caseIds = DEFAULT_CASES.map(c => c.id);
        return items.map(item => {
            const f: Factor = {
                id: `f_${++id}`,
                category: item.category,
                name: item.name,
                dictionaryType: item.dictionaryType,
                step: item.step,
                subjectRating: item.subjectRating,
                caseRatings: {},
                options: item.options ? [...item.options] : undefined,
                scores: item.scores ? { ...item.scores } : undefined,
                notes: {},
                isExpanded: false,
                isCustom: false,
                cellValues: {},
            };
            for (const cid of caseIds) {
                f.caseRatings[cid] = '100';
            }
            return f;
        });
    }

    /** 切换模板 */
    function handleTemplateChange(key: string) {
        setTemplate(key as any);
        localStorage.setItem(templateKey, key);
        const items = VALUATION_TEMPLATES[key as keyof typeof VALUATION_TEMPLATES].factors;
        setState(p => ({ ...p, factors: buildFactorsFromTemplate(items as FactorTemplateItem[]) }));
        toast.success(`已切换为「${VALUATION_TEMPLATES[key as keyof typeof VALUATION_TEMPLATES].label}」模板，打分已重置`);
    }
    const [state, setState] = useState<ConsoleState>(() => {
        // 优先从 localStorage 恢复
        if (typeof window !== 'undefined') {
            try {
                const raw = localStorage.getItem(storageKey);
                if (raw) return JSON.parse(raw) as ConsoleState;
            } catch { /* 解析失败则用默认值 */ }
        }
        const items = VALUATION_TEMPLATES[template as keyof typeof VALUATION_TEMPLATES].factors;
        const factors = buildFactorsFromTemplate(items as FactorTemplateItem[]);
        const caseIds = DEFAULT_CASES.map(c => c.id);
        for (const f of factors) {
            for (const cid of caseIds) {
                if (!f.caseRatings[cid]) {
                    f.caseRatings[cid] = "100";
                }
            }
        }
        return {
            cases: DEFAULT_CASES,
            factors,
            weightMode: 'average',
            customWeights: { A: 0.34, B: 0.33, C: 0.33 },
            weightReasons: { A: '', B: '', C: '' },
        };
    });

    // ── 撤销栈 ──
    const undoStack = useRef<ConsoleState[]>([]);
    const [undoCount, setUndoCount] = useState(0);

    const pushSnapshot = useCallback(() => {
        undoStack.current.push(JSON.parse(JSON.stringify(state)));
        if (undoStack.current.length > 50) undoStack.current.shift();
        setUndoCount(undoStack.current.length);
    }, [state]);

    const undo = useCallback(() => {
        const snap = undoStack.current.pop();
        if (!snap) return;
        setState(snap);
        setUndoCount(undoStack.current.length);
    }, []);

    // 保存到 localStorage
    const finalPriceRef = useRef<number>(0);

    const storeProject = useSmartValStore((s) => s.projects.find((p) => p.id === projectId));
    const gfa = storeProject?.basicInfo?.certificate?.buildingArea ?? storeProject?.gfa ?? 0;

    const handleSave = useCallback(async () => {
        if (isSaving) return;
        setIsSaving(true);
        try {
            const fp = finalPriceRef.current;
            const fmtW = (v: number) => parseFloat(v.toFixed(2));
            const buildingArea = typeof gfa === 'number' && gfa > 0 ? gfa : null;
            const adjustedPricesPayload = state.cases.map((c) => {
                const coefficient = calcComprehensiveCoefficient(state.factors, c.id);
                return {
                    caseId: c.id,
                    caseName: c.name || `实例${c.id}`,
                    coefficient,
                    price: Math.round(c.basePrice * coefficient),
                };
            });
            const weights = Object.fromEntries(
                state.cases.map((c) => [
                    c.id,
                    state.weightMode === 'average'
                        ? (state.cases.length > 0 ? 1 / state.cases.length : 0)
                        : (state.customWeights[c.id] ?? 0),
                ]),
            );
            const finalTotalPrice = buildingArea !== null ? fp * buildingArea : null;
            const salesResult: SalesResult = {
                ...(storeProject?.salesResult ?? { unitPrice: null, totalValue: null }),
                status: 'completed',
                method: 'sales-comp',
                unitPrice: fp,
                totalValue: finalTotalPrice,
                buildingArea,
                adjustedPrices: adjustedPricesPayload,
                weights,
                weightingMethod: state.weightMode,
                updatedAt: new Date().toISOString(),
            };
            const result: Record<string, unknown> = {
                比较法_最终单价: fmtW(fp),
                比较法_最终总价: finalTotalPrice !== null ? fmtW(finalTotalPrice) : null,
                比较法_案例数量: state.cases.length,
                unitPrice: fmtW(fp),
                totalValue: finalTotalPrice !== null ? fmtW(finalTotalPrice) : null,
                buildingArea,
                adjustedPrices: adjustedPricesPayload,
                weights,
                weightingMethod: state.weightMode,
            };

            // 每个案例的独立字段
            const caseIds = state.cases.map(c => c.id);
            state.cases.forEach((c, i) => {
                const n = i + 1;
                const weight = state.cases.length > 0 ? parseFloat((1 / state.cases.length).toFixed(4)) : 0;
                result[`比较法_案例${n}_名称`] = c.name || `实例${c.id}`;
                result[`比较法_案例${n}_成交单价`] = fmtW(c.basePrice);
                result[`比较法_案例${n}_成交日期`] = c.transactionDate || '';
                // 修正系数
                const coeff = calcComprehensiveCoefficient(state.factors, c.id);
                const adjustedPrice = c.basePrice * coeff;
                result[`比较法_案例${n}_修正系数`] = fmtW(coeff * 100);
                result[`比较法_案例${n}_修正后单价`] = fmtW(adjustedPrice);
                result[`比较法_案例${n}_权重`] = fmtW(weight * 100);
            });

            // ═══ 案例表 ═══
            result['比较法案例表'] = state.cases.map(c => {
                const coeff = calcComprehensiveCoefficient(state.factors, c.id);
                const weight = state.cases.length > 0 ? (1 / state.cases.length * 100).toFixed(2) + '%' : '0%';
                return {
                    案例名称: c.name || `实例${c.id}`,
                    成交日期: c.transactionDate || '',
                    成交单价: fmtW(c.basePrice),
                    修正系数: fmtW(coeff * 100),
                    修正后单价: fmtW(c.basePrice * coeff),
                    权重: weight,
                };
            });

            // ═══ 因素条件说明表 ═══
            result['比较法因素描述表'] = state.factors.map(f => {
                const row: Record<string, string> = { 因素: f.name, 估价对象: f.subjectRating };
                caseIds.forEach((cid, i) => { row[`案例${i + 1}`] = f.caseRatings[cid] || ''; });
                return row;
            });

            // ═══ 因素条件指数表 ═══
            result['比较法因素指数表'] = state.factors.map(f => {
                const row: Record<string, string | number> = { 因素: f.name, 估价对象: 100 };
                caseIds.forEach((cid, i) => { row[`案例${i + 1}`] = getFactorScore(f, cid); });
                return row;
            });

            // ═══ 因素修正系数表 ═══
            result['比较法修正系数表'] = state.factors.map(f => {
                const row: Record<string, string> = { 因素: f.name };
                caseIds.forEach((cid, i) => {
                    const score = getFactorScore(f, cid);
                    row[`案例${i + 1}`] = score > 0 ? `100/${score}` : '—';
                });
                return row;
            });

            const response = await apiPatch<{ project: Project }>(`/api/projects/${projectId}`, { salesResult });
            if (!response.ok) {
                throw new Error(response.error);
            }

            useSmartValStore.setState((current) => ({
                projects: current.projects.map((p) => (
                    p.id === projectId ? response.data.project : p
                )),
            }));

            localStorage.setItem(storageKey, JSON.stringify(state));
            localStorage.setItem(storageKey + ':result', JSON.stringify(result));
            undoStack.current = [];
            setUndoCount(0);
            toast.success('比较法测算已保存');
            apiPost(`/api/projects/${projectId}/audit-logs`, {
                action: 'sales-comp.calculate',
                details: `比较法 — 最终单价: ¥${finalPriceRef.current.toFixed(0)}/㎡, ${state.cases.length} 个案例`,
            }).catch(() => {});
        } catch {
            toast.error('比较法测算保存失败，请重试');
        } finally {
            setIsSaving(false);
        }
    }, [gfa, isSaving, projectId, storageKey, storeProject?.salesResult, state]);

    // 交易情况迁移：确保使用数值评分
    useEffect(() => {
        setState(p => {
            const tf = p.factors.find(f => f.name === '交易情况');
            if (tf && tf.subjectRating !== '100') {
                return {
                    ...p,
                    factors: p.factors.map(f => f.id === tf.id ? { ...f, subjectRating: '100' } : f),
                };
            }
            return p;
        });
    }, []);

    // 编辑态：正在编辑的因素ID + 草稿
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editDraft, setEditDraft] = useState<Factor | null>(null);

    const { cases, factors, weightMode, customWeights, weightReasons } = state;

    const updateCase = useCallback((caseId: string, patch: Partial<ComparableCase>) => {
        pushSnapshot();
        setState(p => ({ ...p, cases: p.cases.map(c => c.id === caseId ? { ...c, ...patch } : c) }));
    }, [pushSnapshot]);
    const updateFactor = useCallback((fId: string, patch: Partial<Factor>) => {
        pushSnapshot();
        setState(p => ({ ...p, factors: p.factors.map(f => f.id === fId ? { ...f, ...patch } : f) }));
    }, [pushSnapshot]);
    const updateCaseRating = useCallback((fId: string, caseId: string, rating: number) => {
        pushSnapshot();
        setState(p => ({ ...p, factors: p.factors.map(f => f.id === fId ? { ...f, caseRatings: { ...f.caseRatings, [caseId]: String(rating) } } : f) }));
    }, [pushSnapshot]);
    const addCustomFactor = useCallback((category: FactorCategory) => {
        pushSnapshot();
        setState(p => {
            const f = createDefaultFactor(category, '自定义因素', 2, { isCustom: true });
            for (const c of p.cases) f.caseRatings[c.id] = "100";
            return { ...p, factors: [...p.factors, f] };
        });
    }, [pushSnapshot]);
    const removeFactor = useCallback((fId: string) => {
        pushSnapshot();
        setState(p => ({ ...p, factors: p.factors.filter(f => f.id !== fId) }));
        if (editingId === fId) { setEditingId(null); setEditDraft(null); }
    }, [editingId, pushSnapshot]);

    // ── 案例增删 ──
    const NEXT_CASE_IDS = 'DEFGHIJKLMNOPQRSTUVWXYZ';
    const addCase = useCallback(() => {
        pushSnapshot();
        setState(p => {
            let nextId = 'D';
            for (const ch of NEXT_CASE_IDS) {
                if (!p.cases.some(c => c.id === ch)) { nextId = ch; break; }
            }
            const newExtras: Record<string, string> = {};
            for (const c of p.cases) {
                if (c.extras) for (const k of Object.keys(c.extras)) newExtras[k] = '';
            }
            const newCase: ComparableCase = {
                id: nextId, name: `实例${nextId}`, basePrice: 0, basePriceRaw: '0', transactionDate: '',
                extras: newExtras,
            };
            for (const f of p.factors) {
                f.caseRatings[nextId] = "100";
            }
            return {
                ...p,
                cases: [...p.cases, newCase],
                customWeights: { ...p.customWeights, [nextId]: 0 },
                weightReasons: { ...p.weightReasons, [nextId]: '' },
            };
        });
    }, [pushSnapshot]);

    const removeCase = useCallback((caseId: string) => {
        pushSnapshot();
        setState(p => {
            if (p.cases.length <= 1) return p;
            const { [caseId]: _w, ...restWeights } = p.customWeights;
            const { [caseId]: _r, ...restReasons } = p.weightReasons;
            void _w; void _r;
            return {
                ...p,
                cases: p.cases.filter(c => c.id !== caseId),
                customWeights: restWeights,
                weightReasons: restReasons,
                factors: p.factors.map(f => {
                    const { [caseId]: _, ...rest } = f.caseRatings;
                    void _;
                    return { ...f, caseRatings: rest };
                }),
            };
        });
    }, [pushSnapshot]);

    // ── 案例自定义字段（全局字段名，案例各自填值）──
    const sharedExtraKeys = useMemo(() => {
        const keys = new Set<string>();
        for (const c of cases) {
            if (!c.extras) continue;
            for (const k of Object.keys(c.extras)) keys.add(k);
        }
        return [...keys];
    }, [cases]);

    const addGlobalExtraField = useCallback(() => {
        pushSnapshot();
        setState(p => {
            let n = 1;
            const allKeys = new Set<string>();
            for (const c of p.cases) if (c.extras) for (const k of Object.keys(c.extras)) allKeys.add(k);
            while (allKeys.has(`新字段${n}`)) n++;
            const key = `新字段${n}`;
            return {
                ...p,
                cases: p.cases.map(c => ({ ...c, extras: { ...c.extras, [key]: c.extras?.[key] ?? '' } })),
            };
        });
    }, [pushSnapshot]);

    const updateGlobalExtraKey = useCallback((oldKey: string, newKey: string) => {
        if (oldKey === newKey) return;
        pushSnapshot();
        setState(p => ({
            ...p,
            cases: p.cases.map(c => {
                if (!c.extras || !(oldKey in c.extras)) return c;
                const extras = { ...c.extras };
                extras[newKey] = extras[oldKey] ?? '';
                delete extras[oldKey];
                return { ...c, extras };
            }),
        }));
    }, [pushSnapshot]);

    const updateCaseExtraValue = useCallback((caseId: string, key: string, value: string) => {
        pushSnapshot();
        setState(p => ({
            ...p,
            cases: p.cases.map(c => c.id === caseId ? { ...c, extras: { ...c.extras, [key]: value } } : c),
        }));
    }, [pushSnapshot]);

    const deleteGlobalExtraField = useCallback((key: string) => {
        pushSnapshot();
        setState(p => ({
            ...p,
            cases: p.cases.map(c => {
                if (!c.extras || !(key in c.extras)) return c;
                const { [key]: _, ...rest } = c.extras;
                void _;
                return { ...c, extras: rest };
            }),
        }));
    }, [pushSnapshot]);

    // ── 所有标准因素名称（供下拉选择）──
    const factorNames = useMemo(() => {
        const names = new Set<string>();
        for (const f of factors) names.add(f.name);
        return [...names];
    }, [factors]);

    // ── 自定义字段是否处于文本输入模式 ──
    const [customFieldInputMode, setCustomFieldInputMode] = useState<Record<string, boolean>>({});

    // ── 案例字段 → 因素名称匹配表 ──
    const caseFieldMap = useMemo(() => {
        const map: Record<string, Record<string, string>> = {};
        for (const c of cases) {
            if (!c.extras) continue;
            for (const [key, value] of Object.entries(c.extras)) {
                if (!value) continue;
                if (!map[key]) map[key] = {};
                map[key][c.id] = value;
            }
        }
        return map;
    }, [cases]);

    // ── 实例字段 → 因素评级 自动同步（正向）──
    useEffect(() => {
        setState(p => {
            let changed = false;
            const newFactors = p.factors.map(f => {
                const linked = caseFieldMap[f.name];
                if (!linked) return f;
                const newRatings = { ...f.caseRatings };
                for (const [caseId, value] of Object.entries(linked)) {
                    if (newRatings[caseId] !== value) {
                        newRatings[caseId] = value;
                        changed = true;
                    }
                }
                return changed ? { ...f, caseRatings: newRatings } : f;
            });
            return changed ? { ...p, factors: newFactors } : p;
        });
    }, [caseFieldMap]);

    // ── 因素评级 → 实例字段 自动同步（反向）──
    useEffect(() => {
        setState(p => {
            let changed = false;
            const newCases = p.cases.map(c => {
                if (!c.extras) return c;
                const newExtras = { ...c.extras };
                let caseChanged = false;
                for (const f of p.factors) {
                    const key = f.name;
                    if (!(key in newExtras)) continue;
                    const rating = f.caseRatings[c.id];
                    if (rating !== undefined && newExtras[key] !== rating) {
                        newExtras[key] = rating;
                        caseChanged = true;
                    }
                }
                if (caseChanged) changed = true;
                return caseChanged ? { ...c, extras: newExtras } : c;
            });
            return changed ? { ...p, cases: newCases } : p;
        });
    }, [factors]);

    // 开始编辑
    const startEdit = useCallback((f: Factor) => {
        setEditingId(f.id);
        setEditDraft(JSON.parse(JSON.stringify(f)));
    }, []);
    // 取消编辑
    const cancelEdit = useCallback(() => {
        setEditingId(null); setEditDraft(null);
    }, []);
    // 保存编辑——先清洗 caseRatings（公式求值、空值兜底、乱码过滤）
    const saveEdit = useCallback(() => {
        if (!editDraft) return;
        const cleaned = JSON.parse(JSON.stringify(editDraft)) as Factor;
        for (const cid of Object.keys(cleaned.caseRatings)) {
            const raw = cleaned.caseRatings[cid];
            if (raw === '' || raw == null) {
                cleaned.caseRatings[cid] = '100';
            } else if (typeof raw === 'string' && raw.startsWith('=')) {
                const expr = raw.slice(1).trim();
                const cv = parseCellInput('=' + expr);
                cleaned.caseRatings[cid] = cv.value != null ? String(Math.round(cv.value * 10000) / 10000) : '100';
            } else {
                const n = Number(raw);
                cleaned.caseRatings[cid] = isNaN(n) ? '100' : String(n);
            }
        }
        pushSnapshot();
        updateFactor(cleaned.id, cleaned);
        setEditingId(null); setEditDraft(null);
    }, [editDraft, updateFactor, pushSnapshot]);

    // --- Computed ---
    const gridCols = 6 + cases.length * 2;  // 固定6列 + 每实例2列
    const adjustedPrices = useMemo(() => cases.map(c => {
        const coeff = calcComprehensiveCoefficient(factors, c.id);
        return {
            caseId: c.id, caseName: c.name,
            coefficient: coeff,
            price: Math.round(c.basePrice * coeff),
        };
    }), [cases, factors]);

    const compliance = useMemo(() => {
        const c1 = checkSingleFactor(factors, cases);
        const c2 = checkComprehensive(factors, cases);
        const c3 = checkSpread(adjustedPrices);
        return { checks: [c1, c2, c3], allPassed: c1.passed && c2.passed && c3.passed };
    }, [factors, cases, adjustedPrices]);

    const finalUnitPrice = useMemo(() => {
        if (adjustedPrices.length === 0) return 0;
        if (weightMode === 'average') return adjustedPrices.reduce((a, p) => a + p.price, 0) / adjustedPrices.length;
        let t = 0;
        for (const p of adjustedPrices) t += p.price * (customWeights[p.caseId] ?? 0);
        return t;
    }, [adjustedPrices, weightMode, customWeights]);

    finalPriceRef.current = finalUnitPrice;

    const weightSum = useMemo(() => Object.values(customWeights).reduce((a, b) => a + b, 0), [customWeights]);

    const groupedFactors = useMemo(() => {
        const map = new Map<FactorCategory, Factor[]>();
        for (const cat of CATEGORY_ORDER) map.set(cat, []);
        for (const f of factors) map.get(f.category)?.push(f);
        return map;
    }, [factors]);

    const CATEGORY_COLORS: Record<FactorCategory, string> = {
        transaction: 'border-l-blue-500', market: 'border-l-amber-500',
        location: 'border-l-emerald-500', physical: 'border-l-violet-500', rights: 'border-l-rose-500',
    };

    return (
        <div className="h-full overflow-auto bg-slate-50">
            <div className="px-8 py-5 space-y-4">
                {/* ── Header ── */}
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-6">
                        <h1 className="page-heading" style={{ fontSize: 14 }}>比较法</h1>
                        <div className="flex items-center gap-2">
                            <span className="text-sm text-muted-foreground">修正因素模板</span>
                            <Select value={template} onValueChange={handleTemplateChange}>
                                <SelectTrigger className="h-8 w-[140px] text-xs">
                                    <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                    {Object.entries(VALUATION_TEMPLATES).map(([key, t]) => (
                                        <SelectItem key={key} value={key}>{t.label}</SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>
                    </div>
                    <div className="flex items-center gap-2">
                        {undoCount > 0 && (
                            <button onClick={undo} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-200 rounded-lg transition-colors">
                                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="1 4 1 10 7 10" />
                                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                                </svg>
                                撤销
                            </button>
                        )}
                        <button onClick={handleSave} disabled={isSaving} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-primary-foreground bg-primary hover:bg-primary/90 rounded-lg shadow-sm card-shadow transition-colors">
                            <Save className="h-4 w-4" />保存
                        </button>
                    </div>
                </div>
                {/* ── 实例卡片 ── */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {cases.map(c => (
                        <div key={c.id} className="bg-white rounded-lg border border-slate-200 p-4 space-y-2 relative group">
                            {cases.length > 1 && (
                                <button
                                    onClick={() => removeCase(c.id)}
                                    className="absolute top-2 right-2 w-5 h-5 flex items-center justify-center rounded text-slate-300 hover:text-red-400 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all text-xs"
                                >
                                    ×
                                </button>
                            )}
                            <Badge variant="outline" className="text-xs font-semibold">实例{c.id}</Badge>
                            <div>
                                <Label className="text-xs text-slate-500">实例名称</Label>
                                <Input value={c.name} onChange={e => updateCase(c.id, { name: e.target.value })} className="h-7 text-xs mt-0.5" />
                            </div>
                            <div>
                                <Label className="text-xs text-slate-500">成交单价 (元/㎡)</Label>
                                {(() => {
                                    const raw = c.basePriceRaw ?? String(c.basePrice || '');
                                    const parsed = raw.startsWith('=') ? parseCellInput(raw) : null;
                                    return (
                                        <div className="space-y-0.5">
                                            <input
                                                value={raw}
                                                onChange={e => {
                                                    const v = e.target.value;
                                                    if (v.startsWith('=')) {
                                                        const cv = parseCellInput(v);
                                                        updateCase(c.id, { basePrice: cv.value ?? c.basePrice, basePriceRaw: v });
                                                    } else {
                                                        const num = parseFloat(v);
                                                        updateCase(c.id, { basePrice: isNaN(num) ? 0 : num, basePriceRaw: v });
                                                    }
                                                }}
                                                placeholder="15000 或 =15000*1.05"
                                                className={`w-full h-7 text-xs mt-0.5 border rounded px-2 outline-none ${raw.startsWith('=') ? 'border-amber-400 bg-amber-50/50' : 'border-slate-200'}`}
                                            />
                                            {parsed?.error && <span className="text-[10px] text-red-500">{parsed.error}</span>}
                                            {parsed?.value !== null && parsed?.value !== undefined && (
                                                <span className="text-[10px] text-emerald-600 font-mono">= {parsed.value.toLocaleString()} 元/㎡</span>
                                            )}
                                        </div>
                                    );
                                })()}
                            </div>
                            <div>
                                <Label className="text-xs text-slate-500">成交日期</Label>
                                <Input type="date" value={c.transactionDate} onChange={e => updateCase(c.id, { transactionDate: e.target.value })} className="h-7 text-xs mt-0.5" />
                            </div>
                            {/* 自定义字段（字段名共用，值各自填） */}
                            {sharedExtraKeys.length > 0 && (
                                <div className="pt-3 mt-2 border-t border-slate-100 space-y-1.5">
                                    {sharedExtraKeys.map(key => (
                                        <div key={key} className="flex items-center gap-1.5 mt-0.5">
                                            {c === cases[0] ? (
                                                factorNames.includes(key) ? (
                                                    // 已绑定标准因素 — 锁定显示
                                                    <div className="w-2/5 h-7 flex items-center gap-1 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded px-2">
                                                        <svg className="w-3 h-3 text-slate-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                                            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                                        </svg>
                                                        <span className="truncate">{key}</span>
                                                    </div>
                                                ) : customFieldInputMode[key] ? (
                                                    // 自定义字段 — 文本输入模式
                                                    <input
                                                        value={key}
                                                        onChange={e => updateGlobalExtraKey(key, e.target.value)}
                                                        onBlur={() => setCustomFieldInputMode(p => ({ ...p, [key]: false }))}
                                                        placeholder="输入字段名"
                                                        autoFocus
                                                        onKeyDown={e => { if (e.key === 'Enter') setCustomFieldInputMode(p => ({ ...p, [key]: false })); }}
                                                        className="w-2/5 h-7 text-xs border border-blue-300 rounded px-2 outline-none focus:border-blue-400"
                                                    />
                                                ) : (
                                                    // 自定义字段 — 下拉选择模式
                                                    <select
                                                        value="__custom__"
                                                        onChange={e => {
                                                            const val = e.target.value;
                                                            if (val === '__custom__') {
                                                                setCustomFieldInputMode(p => ({ ...p, [key]: true }));
                                                            } else {
                                                                updateGlobalExtraKey(key, val);
                                                            }
                                                        }}
                                                        className="w-2/5 h-7 text-xs border border-slate-200 rounded px-2 outline-none focus:border-slate-400 bg-white text-slate-700 cursor-pointer"
                                                    >
                                                        <option value="__custom__">自定义字段</option>
                                                        {factorNames.filter(fn => fn === key || !sharedExtraKeys.includes(fn)).map(fn => (
                                                            <option key={fn} value={fn}>{fn}</option>
                                                        ))}
                                                    </select>
                                                )
                                            ) : (
                                                <span className="w-2/5 h-7 text-xs text-slate-500 truncate flex items-center">{key}</span>
                                            )}
                                            {(() => {
                                                const linkedFactor = factorNames.includes(key) ? factors.find(f => f.name === key) : undefined;
                                                const displayValue = linkedFactor ? (linkedFactor.caseRatings[c.id] || '') : (c.extras?.[key] || '');
                                                return (
                                                    <input
                                                        value={displayValue}
                                                        onChange={e => {
                                                            const val = e.target.value;
                                                            if (linkedFactor) {
                                                                pushSnapshot();
                                                                setState(p => ({
                                                                    ...p,
                                                                    cases: p.cases.map(c2 => c2.id === c.id ? { ...c2, extras: { ...c2.extras, [key]: val } } : c2),
                                                                    factors: p.factors.map(f => f.id === linkedFactor.id ? { ...f, caseRatings: { ...f.caseRatings, [c.id]: val } } : f),
                                                                }));
                                                            } else {
                                                                updateCaseExtraValue(c.id, key, val);
                                                            }
                                                        }}
                                                        placeholder="值"
                                                        className="flex-1 h-7 text-xs border border-slate-200 rounded px-2 outline-none focus:border-slate-400"
                                                    />
                                                );
                                            })()}
                                            {c === cases[0] && (
                                                <button
                                                    type="button"
                                                    onClick={() => deleteGlobalExtraField(key)}
                                                    className="shrink-0 text-slate-300 hover:text-red-400 text-xs leading-none px-0.5"
                                                >
                                                    ×
                                                </button>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
                <div className="flex items-center gap-4">
                    <button
                        onClick={addCase}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-blue-600 transition-colors"
                    >
                        <Plus className="h-3 w-3" />添加实例
                    </button>
                    <button
                        onClick={addGlobalExtraField}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-blue-600 transition-colors"
                    >
                        <Plus className="h-3 w-3" />添加字段
                    </button>
                </div>
                {/* ── 因素修正表 ── */}
                {CATEGORY_ORDER.map(cat => {
                    const catFactors = groupedFactors.get(cat) || [];
                    return (
                        <div key={cat} className={`rounded-lg overflow-x-auto border border-slate-200 bg-white shadow-sm border-l-4 ${CATEGORY_COLORS[cat]}`}>
                            <div className="grid bg-slate-50 border-b border-slate-200" style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}>
                                <div className="col-span-12 px-4 py-2.5 text-sm font-bold text-slate-800">{CATEGORY_LABELS[cat]}</div>
                            </div>
                            <div className="grid text-xs font-semibold text-slate-500 bg-slate-50/50 border-b border-slate-200" style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}>
                                <div className="col-span-2 px-3 py-2 border-r border-slate-100">修正因素</div>
                                <div className="col-span-1 px-2 py-2 border-r border-slate-100 text-center">修正幅度</div>
                                <div className="col-span-2 px-2 py-2 border-r border-slate-100 text-center">估价对象</div>
                                {cases.map(c => <div key={c.id} className="col-span-2 px-2 py-2 border-r border-slate-100 text-center">实例{c.id}</div>)}
                                <div className="col-span-1 px-2 py-2 text-center">操作</div>
                            </div>
                            {catFactors.map(factor => {
                                const isEditing = editingId === factor.id;
                                const draft = isEditing ? editDraft! : factor;
                                {/* 交易情况 — 特殊2行布局 */}
                                if (factor.name === '交易情况') {
                                    const step = factor.step;
                                    const scoreOptions = [
                                        String(100 - 2 * step),
                                        String(100 - 1 * step),
                                        String(100),
                                        String(100 + 1 * step),
                                        String(100 + 2 * step),
                                    ];
                                    return (<div key={factor.id}>
                                        <div className={`grid text-sm items-center bg-white hover:bg-slate-50/80 transition-colors border-b border-slate-200 group ${isEditing ? 'ring-2 ring-blue-300 bg-blue-50/20' : ''}`}
                                            style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`, gridTemplateRows: 'auto auto' }}>
                                            {/* 修正因素 — 跨2行垂直居中 */}
                                            <div className="col-span-2 p-3 border-r border-slate-100 font-bold text-slate-800 flex items-center" style={{ gridRow: '1 / 3' }}>
                                                {isEditing ? (
                                                    <input value={draft.name} onChange={e => setEditDraft({ ...draft, name: e.target.value })}
                                                        className="w-full text-xs font-bold bg-white outline-none border border-blue-300 rounded px-1.5 py-1" />
                                                ) : (
                                                    <span className="text-xs">交易情况</span>
                                                )}
                                            </div>
                                            {/* Row 1: 修正幅度 — 空白 */}
                                            <div className="col-span-1 p-2 border-r border-slate-100" style={{ gridRow: '1' }} />
                                            {/* Row 1: 估价对象 — 自由文本（定性描述） */}
                                            <div className="col-span-2 p-2 border-r border-slate-100 bg-blue-50/30" style={{ gridRow: '1' }}>
                                                <textarea
                                                    value={isEditing ? (draft.notes['subject'] || '') : (factor.notes['subject'] || '')}
                                                    onChange={e => {
                                                        const raw = e.target.value;
                                                        e.target.style.height = 'auto';
                                                        e.target.style.height = e.target.scrollHeight + 'px';
                                                        if (isEditing) {
                                                            setEditDraft({ ...draft, notes: { ...draft.notes, subject: raw } });
                                                        } else {
                                                            pushSnapshot();
                                                            updateFactor(factor.id, { notes: { ...factor.notes, subject: raw } });
                                                        }
                                                    }}
                                                    rows={1}
                                                    placeholder="估价对象实际情况..."
                                                    className="w-full text-xs font-medium border border-blue-300 rounded p-1.5 outline-none bg-white resize-none overflow-hidden"
                                                />
                                            </div>
                                            {/* Row 1: 各实例 — 自由文本（定性描述，存 notes） */}
                                            {cases.map(c => {
                                                const linkedValue = caseFieldMap[factor.name]?.[c.id];
                                                const isLinked = !!linkedValue;
                                                return (
                                                    <div key={c.id} className="col-span-2 p-2 border-r border-slate-100 relative" style={{ gridRow: '1' }}>
                                                        {isLinked ? (
                                                            <div className="text-center" title={`来自实例${c.id}「${factor.name}」字段，不可修改`}>
                                                                <span className="text-xs font-bold text-slate-500">{linkedValue}</span>
                                                                <svg className="inline-block w-3 h-3 ml-1 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                                                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                                                </svg>
                                                            </div>
                                                        ) : (
                                                            <textarea
                                                                value={isEditing ? (draft.notes[c.id] || '') : (factor.notes[c.id] || '')}
                                                                onChange={e => {
                                                                    const raw = e.target.value;
                                                                    e.target.style.height = 'auto';
                                                                    e.target.style.height = e.target.scrollHeight + 'px';
                                                                    if (isEditing) {
                                                                        setEditDraft({ ...draft, notes: { ...draft.notes, [c.id]: raw } });
                                                                    } else {
                                                                        pushSnapshot();
                                                                        updateFactor(factor.id, { notes: { ...factor.notes, [c.id]: raw } });
                                                                    }
                                                                }}
                                                                rows={1}
                                                                placeholder={`实例${c.id}实际情况...`}
                                                                className="w-full text-xs font-medium border border-blue-300 rounded p-1.5 outline-none bg-white resize-none overflow-hidden"
                                                            />
                                                        )}
                                                    </div>
                                                );
                                            })}
                                            {/* 操作 — 跨2行 */}
                                            <div className="col-span-1 p-1.5 flex items-center justify-center gap-0.5" style={{ gridRow: '1 / 3' }}>
                                                {isEditing ? (<>
                                                    <button onClick={saveEdit} className="text-emerald-600 hover:bg-emerald-50 p-1 rounded" title="保存"><Check className="w-4 h-4" /></button>
                                                    <button onClick={cancelEdit} className="text-slate-400 hover:bg-slate-100 p-1 rounded" title="取消"><X className="w-4 h-4" /></button>
                                                </>) : (<>
                                                    <button onClick={() => startEdit(factor)} className="text-blue-600 text-xs font-bold hover:bg-blue-50 py-1 px-1.5 rounded transition-colors flex items-center gap-0.5">
                                                        <Pencil className="w-3 h-3" />修改
                                                    </button>
                                                    <button onClick={() => removeFactor(factor.id)}
                                                        className="text-slate-400 hover:text-red-500 hover:bg-red-50 p-1 rounded transition-colors opacity-0 group-hover:opacity-100" title="删除">
                                                        <Trash2 className="w-3.5 h-3.5" />
                                                    </button>
                                                </>)}
                                            </div>
                                            {/* Row 2: 修正幅度 — 数字输入框 */}
                                            <div className="col-span-1 p-2 border-r border-slate-100 flex items-center justify-center bg-slate-50/50" style={{ gridRow: '2' }}>
                                                {isEditing ? (
                                                    <input type="number" value={draft.step} min={1} max={10}
                                                        onChange={e => setEditDraft({ ...draft, step: parseInt(e.target.value) || 1 })}
                                                        className="w-20 text-center text-xs font-bold border border-blue-300 rounded p-1.5 outline-none bg-white" />
                                                ) : (
                                                    <input type="number" value={factor.step} min={1} max={10}
                                                        onChange={e => updateFactor(factor.id, { step: parseInt(e.target.value) || 1 })}
                                                        className="w-20 text-center text-xs font-bold border border-slate-200 rounded p-1.5 outline-none bg-white text-slate-700 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                                                )}
                                            </div>
                                            {/* Row 2: 估价对象 — 固定100 */}
                                            <div className="col-span-2 p-2 border-r border-slate-100 bg-blue-50/30 flex items-center justify-center" style={{ gridRow: '2' }}>
                                                <input type="number" value={100} disabled
                                                    className="w-20 text-center text-xs font-bold border border-slate-200 rounded p-1.5 bg-slate-100 text-slate-700 outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                                            </div>
                                            {/* Row 2: 各实例 — 下拉选择框 */}
                                            {cases.map(c => {
                                                if (isEditing) {
                                                    const draftRating = draft.caseRatings?.[c.id] ?? 100;
                                                    return (
                                                        <div key={c.id} className="col-span-2 p-2 border-r border-slate-100 flex items-center justify-center" style={{ gridRow: '2' }}>
                                                            <Input type="text" value={draftRating}
                                                                onChange={e => setEditDraft({ ...draft, caseRatings: { ...draft.caseRatings, [c.id]: e.target.value } })}
                                                                className="w-20 text-center text-xs font-bold" />
                                                        </div>
                                                    );
                                                }
                                                const rating = String(factor.caseRatings?.[c.id] ?? 100);
                                                const currentVal = Number(factor.caseRatings?.[c.id] ?? 100);
                                                const displayOptions = [...new Set([...scoreOptions, ...(Number.isFinite(currentVal) ? [String(currentVal)] : [])])].sort((a, b) => Number(a) - Number(b));
                                                return (
                                                    <div key={c.id} className="col-span-2 p-2 border-r border-slate-100 flex items-center justify-center" style={{ gridRow: '2' }}>
                                                        <select value={rating}
                                                            onChange={e => { pushSnapshot(); updateCaseRating(factor.id, c.id, Number(e.target.value)); }}
                                                            className="w-20 text-center text-xs font-bold border border-slate-200 rounded p-1.5 outline-none cursor-pointer bg-white text-slate-700">
                                                            {displayOptions.map(o => <option key={o} value={o}>{o}</option>)}
                                                        </select>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>);
                                }
                                                                return (<div key={factor.id}>
                                    <div className={`grid text-sm items-center bg-white hover:bg-slate-50/80 transition-colors border-b border-slate-200 group ${isEditing ? 'ring-2 ring-blue-300 bg-blue-50/20' : ''}`}
                                        style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))`, gridTemplateRows: 'auto auto' }}>
                                        {/* 修正因素 — 跨2行垂直居中 */}
                                        <div className="col-span-2 p-3 border-r border-slate-100 font-bold text-slate-800 flex items-center" style={{ gridRow: '1 / 3' }}>
                                            {isEditing ? (
                                                <input value={draft.name} onChange={e => setEditDraft({ ...draft, name: e.target.value })}
                                                    className="w-full text-xs font-bold bg-white outline-none border border-blue-300 rounded px-1.5 py-1" />
                                            ) : (
                                                <span className="text-xs">{factor.name}</span>
                                            )}
                                        </div>
                                        {/* Row 1: 修正幅度 — 空白 */}
                                        <div className="col-span-1 p-2 border-r border-slate-100" style={{ gridRow: '1' }} />
                                        {/* Row 1: 估价对象 — 自由文本（定性描述） */}
                                        <div className="col-span-2 p-2 border-r border-slate-100 bg-blue-50/30" style={{ gridRow: '1' }}>
                                            <textarea
                                                value={isEditing ? (draft.notes['subject'] || '') : (factor.notes['subject'] || '')}
                                                onChange={e => {
                                                    const raw = e.target.value;
                                                    e.target.style.height = 'auto';
                                                    e.target.style.height = e.target.scrollHeight + 'px';
                                                    if (isEditing) {
                                                        setEditDraft({ ...draft, notes: { ...draft.notes, subject: raw } });
                                                    } else {
                                                        pushSnapshot();
                                                        updateFactor(factor.id, { notes: { ...factor.notes, subject: raw } });
                                                    }
                                                }}
                                                rows={1}
                                                placeholder="估价对象实际情况..."
                                                className="w-full text-xs font-medium border border-blue-300 rounded p-1.5 outline-none bg-white resize-none overflow-hidden"
                                            />
                                        </div>
                                        {/* Row 1: 各实例 — 自由文本（定性描述，存 notes） */}
                                        {cases.map(c => {
                                            const linkedValue = caseFieldMap[factor.name]?.[c.id];
                                            const isLinked = !!linkedValue;
                                            return (
                                                <div key={c.id} className="col-span-2 p-2 border-r border-slate-100 relative" style={{ gridRow: '1' }}>
                                                    {isLinked ? (
                                                        <div className="text-center" title={`来自实例${c.id}「${factor.name}」字段，不可修改`}>
                                                            <span className="text-xs font-bold text-slate-500">{linkedValue}</span>
                                                            <svg className="inline-block w-3 h-3 ml-1 text-slate-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                                                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                                            </svg>
                                                        </div>
                                                    ) : (
                                                        <textarea
                                                            value={isEditing ? (draft.notes[c.id] || '') : (factor.notes[c.id] || '')}
                                                            onChange={e => {
                                                                const raw = e.target.value;
                                                                e.target.style.height = 'auto';
                                                                e.target.style.height = e.target.scrollHeight + 'px';
                                                                if (isEditing) {
                                                                    setEditDraft({ ...draft, notes: { ...draft.notes, [c.id]: raw } });
                                                                } else {
                                                                    pushSnapshot();
                                                                    updateFactor(factor.id, { notes: { ...factor.notes, [c.id]: raw } });
                                                                }
                                                            }}
                                                            rows={1}
                                                            placeholder={`实例${c.id}实际情况...`}
                                                            className="w-full text-xs font-medium border border-blue-300 rounded p-1.5 outline-none bg-white resize-none overflow-hidden"
                                                        />
                                                    )}
                                                </div>
                                            );
                                        })}
                                        {/* 操作 — 跨2行 */}
                                        <div className="col-span-1 p-1.5 flex items-center justify-center gap-0.5" style={{ gridRow: '1 / 3' }}>
                                            {isEditing ? (<>
                                                <button onClick={saveEdit} className="text-emerald-600 hover:bg-emerald-50 p-1 rounded" title="保存"><Check className="w-4 h-4" /></button>
                                                <button onClick={cancelEdit} className="text-slate-400 hover:bg-slate-100 p-1 rounded" title="取消"><X className="w-4 h-4" /></button>
                                            </>) : (<>
                                                <button onClick={() => startEdit(factor)} className="text-blue-600 text-xs font-bold hover:bg-blue-50 py-1 px-1.5 rounded transition-colors flex items-center gap-0.5">
                                                    <Pencil className="w-3 h-3" />修改
                                                </button>
                                                <button onClick={() => removeFactor(factor.id)}
                                                    className="text-slate-400 hover:text-red-500 hover:bg-red-50 p-1 rounded transition-colors opacity-0 group-hover:opacity-100" title="删除">
                                                    <Trash2 className="w-3.5 h-3.5" />
                                                </button>
                                            </>)}
                                        </div>
                                        {/* Row 2: 修正幅度 — 数字输入框 */}
                                        <div className="col-span-1 p-2 border-r border-slate-100 flex items-center justify-center bg-slate-50/50" style={{ gridRow: '2' }}>
                                            {isEditing ? (
                                                <input type="number" value={draft.step} min={1} max={10}
                                                    onChange={e => setEditDraft({ ...draft, step: parseInt(e.target.value) || 1 })}
                                                    className="w-20 text-center text-xs font-bold border border-blue-300 rounded p-1.5 outline-none bg-white" />
                                            ) : (
                                                <input type="number" value={factor.step} min={1} max={10}
                                                    onChange={e => updateFactor(factor.id, { step: parseInt(e.target.value) || 1 })}
                                                    className="w-20 text-center text-xs font-bold border border-slate-200 rounded p-1.5 outline-none bg-white text-slate-700 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                                            )}
                                        </div>
                                        {/* Row 2: 估价对象 — 固定100（基准） */}
                                        <div className="col-span-2 p-2 border-r border-slate-100 bg-blue-50/30 flex items-center justify-center" style={{ gridRow: '2' }}>
                                            <input type="number" value={100} disabled
                                                className="w-20 text-center text-xs font-bold border border-slate-200 rounded p-1.5 bg-slate-100 text-slate-700 outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                                        </div>
                                        {/* Row 2: 各实例 — 5档下拉打分 */}
                                        {cases.map(c => {
                                            const step = factor.step;
                                            const scoreOptions = [
                                                String(100 - 2 * step),
                                                String(100 - 1 * step),
                                                String(100),
                                                String(100 + 1 * step),
                                                String(100 + 2 * step),
                                            ];
                                            if (isEditing) {
                                                    const draftRating = draft.caseRatings?.[c.id] ?? 100;
                                                    return (
                                                        <div key={c.id} className="col-span-2 p-2 border-r border-slate-100 flex items-center justify-center" style={{ gridRow: '2' }}>
                                                            <Input type="text" value={draftRating}
                                                                onChange={e => setEditDraft({ ...draft, caseRatings: { ...draft.caseRatings, [c.id]: e.target.value } })}
                                                                className="w-20 text-center text-xs font-bold" />
                                                        </div>
                                                    );
                                                }
                                                const rating = String(factor.caseRatings?.[c.id] ?? 100);
                                                const currentVal = Number(factor.caseRatings?.[c.id] ?? 100);
                                                const displayOptions = [...new Set([...scoreOptions, ...(Number.isFinite(currentVal) ? [String(currentVal)] : [])])].sort((a, b) => Number(a) - Number(b));
                                                return (
                                                    <div key={c.id} className="col-span-2 p-2 border-r border-slate-100 flex items-center justify-center" style={{ gridRow: '2' }}>
                                                        <select value={rating}
                                                            onChange={e => { pushSnapshot(); updateCaseRating(factor.id, c.id, Number(e.target.value)); }}
                                                            className="w-20 text-center text-xs font-bold border border-slate-200 rounded p-1.5 outline-none cursor-pointer bg-white text-slate-700">
                                                            {displayOptions.map(o => <option key={o} value={o}>{o}</option>)}
                                                        </select>
                                                    </div>
                                                );
                                        })}
                                    </div>
                                </div>);
                            })}
                            <div className="grid bg-white border-b border-slate-200 last:border-b-0" style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}>
                                <div className="col-span-12 px-3 py-2">
                                    <button onClick={() => addCustomFactor(cat)} className="text-xs text-slate-400 hover:text-blue-600 flex items-center gap-1 transition-colors">
                                        <Plus className="h-3 w-3" />添加{CATEGORY_LABELS[cat].replace(/^[一二三四五]、/, '')}因素
                                    </button>
                                </div>
                            </div>
                        </div>
                    );
                })}
                {/* ── 合规校验 ── */}
                <div className="space-y-3">
                    <h3 className="text-sm font-bold text-slate-800">合规校验</h3>
                    {compliance.allPassed ? (
                        <Alert className="border-emerald-200 bg-emerald-50">
                            <ShieldCheck className="h-4 w-4 text-emerald-600" />
                            <AlertTitle className="text-emerald-700">校验通过</AlertTitle>
                            <AlertDescription className="text-emerald-600">
                                三项校验均已通过，可进行权重分配。
                            </AlertDescription>
                        </Alert>
                    ) : (
                        compliance.checks.filter(c => !c.passed).map((chk, i) => (
                            <Alert key={i} variant="destructive" className="border-red-200 bg-red-50">
                                <ShieldAlert className="h-4 w-4" />
                                <AlertTitle>{chk.label}</AlertTitle>
                                <AlertDescription><ul className="list-disc pl-4 mt-1 space-y-0.5">{chk.details.map((d, j) => <li key={j}>{d}</li>)}</ul></AlertDescription>
                            </Alert>
                        ))
                    )}
                </div>
                {/* ── 结算区 ── */}
                <Card className="border-slate-200 shadow-sm">
                    <CardHeader className="pb-3"><CardTitle className="text-base">测算结果与权重分配</CardTitle></CardHeader>
                    <CardContent className="space-y-6">
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                            {adjustedPrices.map(ap => (
                                <div key={ap.caseId} className="border border-slate-200 rounded-lg p-4 space-y-3 bg-white">
                                    <p className="text-sm font-bold text-slate-800">{ap.caseName}</p>
                                    <div className="space-y-2 text-xs">
                                        <div className="flex justify-between"><span className="text-slate-500">① 成交基价</span><span className="font-mono font-bold">{cases.find(c => c.id === ap.caseId)?.basePrice.toLocaleString()} 元/㎡</span></div>
                                        <div className="flex justify-between"><span className="text-slate-500">② 综合修正系数</span><span className="font-mono font-bold">{ap.coefficient.toFixed(4)}</span></div>
                                        <div className="h-px bg-slate-200" />
                                        <div className="flex justify-between font-bold"><span>③ 比准单价</span><span className="font-mono text-blue-600">{ap.price.toFixed(0)} 元/㎡</span></div>
                                    </div>
                                </div>
                            ))}
                        </div>
                        <div className="space-y-3">
                            <div className="flex items-center gap-3">
                                <span className="text-sm font-bold text-slate-800">④ 权重分配方式</span>
                                <select value={weightMode} onChange={e => { pushSnapshot(); setState(p => ({ ...p, weightMode: e.target.value as WeightMode })); }}
                                    className="text-xs font-bold border border-slate-200 rounded px-2 py-1.5 outline-none bg-white text-slate-700 cursor-pointer">
                                    <option value="average">算术平均（默认）</option>
                                    <option value="custom">自定义权重</option>
                                </select>
                                {weightMode === 'average' && <span className="text-xs text-slate-400">算术平均模式下权重均等，无需撰写理由</span>}
                            </div>
                            {weightMode === 'custom' && (
                                <div className="space-y-4">
                                    <div className="grid grid-cols-3 gap-4">
                                        {cases.map(c => (
                                            <div key={c.id} className="border border-slate-200 rounded-lg p-3 bg-white space-y-2">
                                                <div className="flex items-center justify-between">
                                                    <span className="text-xs font-bold text-slate-700">{c.name}</span>
                                                    <input type="number" step="0.01" min="0" max="1" value={customWeights[c.id] ?? ''}
                                                        onChange={e => { pushSnapshot(); setState(p => ({ ...p, customWeights: { ...p.customWeights, [c.id]: parseFloat(e.target.value) || 0 } })); }}
                                                        className="h-7 w-20 text-xs text-center font-bold border border-slate-200 rounded bg-slate-50 text-slate-700 outline-none [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
                                                </div>
                                                <textarea value={weightReasons[c.id] || ''}
                                                    onChange={e => { pushSnapshot(); setState(p => ({ ...p, weightReasons: { ...p.weightReasons, [c.id]: e.target.value } })); }}
                                                    placeholder={`${c.name}权重理由...`}
                                                    className="w-full text-xs min-h-[48px] p-2 rounded border border-slate-200 bg-slate-50 outline-none resize-y text-slate-700 placeholder:text-slate-300" />
                                            </div>
                                        ))}
                                    </div>
                                    <span className={`text-xs font-bold ${Math.abs(weightSum - 1) < 0.001 ? 'text-emerald-600' : 'text-red-500'}`}>
                                        权重合计: {weightSum.toFixed(2)}{Math.abs(weightSum - 1) >= 0.001 && ' (须等于1.00)'}
                                    </span>
                                </div>
                            )}
                        </div>
                        <div className="border-t border-slate-200 pt-4">
                            <div className="flex items-center justify-between">
                                <span className="text-sm font-bold text-slate-800">⑤ 最终评估单价</span>
                                <span className="text-2xl font-bold text-emerald-600 font-mono">
                                    {finalUnitPrice.toFixed(0)}<span className="text-sm font-normal text-slate-500 ml-1">元/㎡</span>
                                </span>
                            </div>
                            {weightMode === 'custom' && Math.abs(weightSum - 1) >= 0.001 && <p className="text-xs text-red-500 mt-1">权重之和不等于 1，结果可能不准确</p>}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
