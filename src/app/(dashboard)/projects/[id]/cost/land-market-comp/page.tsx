'use client';

import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { use } from 'react';
import { useRouter } from 'next/navigation';
import { apiPost } from '@/lib/api-client';
import { useSmartValStore } from '@/store';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertTitle, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
    ArrowLeft, Plus, ShieldCheck, ShieldAlert, Save, Pencil, X, Check, Trash2,
} from 'lucide-react';

// ═══════════════════════════════════════════════════════════════
// 〇、安全公式解析器
// ═══════════════════════════════════════════════════════════════

interface CellValue {
    raw: string;
    value: number | null;
    error?: string;
}

function parseCellInput(raw: string): CellValue {
    const trimmed = raw.trim();
    if (!trimmed.startsWith('=')) return { raw: trimmed, value: null };
    const expr = trimmed.slice(1).trim();
    if (!expr) return { raw: trimmed, value: null, error: '公式为空' };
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

type FactorCategory = 'transaction' | 'market' | 'location' | 'physical' | 'rights';

const CAT_LABELS: Record<FactorCategory, string> = {
    transaction: '一、交易情况修正',
    market: '二、市场状况修正',
    location: '三、区位状况修正',
    physical: '四、实物状况修正',
    rights: '五、权益状况修正',
};

const CAT_ORDER: FactorCategory[] = ['transaction', 'market', 'location', 'physical', 'rights'];

const DEFAULT_LEVELS = ['优', '较好', '一般', '较差', '差'] as const;

interface LandCase {
    id: string;
    name: string;
    transactionPrice: string;       // 成交总价 (万元) — 原始输入（支持公式）
    landArea: string;               // 土地面积 (㎡)
    transactionDate: string;        // 成交日期
    extras?: Record<string, string>;
}

interface LandFactor {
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

interface LandMarketState {
    cases: LandCase[];
    factors: LandFactor[];
    weightMode: WeightMode;
    customWeights: Record<string, number>;
    weightReasons: Record<string, string>;
}

// ═══════════════════════════════════════════════════════════════
// 二、因素工厂
// ═══════════════════════════════════════════════════════════════

let _fid = 0;
const fid = () => `lf_${++_fid}`;

function createRankFactor(cat: FactorCategory, name: string, options: string[], def: string, step: number, ov?: Partial<LandFactor>): LandFactor {
    return { id: fid(), category: cat, name, dictionaryType: 'Default', step, subjectRating: def, caseRatings: {}, options, notes: {}, isExpanded: false, isCustom: false, cellValues: {}, ...ov };
}
function createFixedFactor(cat: FactorCategory, name: string, options: string[], scores: Record<string, number>, def: string, step: number): LandFactor {
    return { id: fid(), category: cat, name, dictionaryType: 'Custom', step, subjectRating: def, caseRatings: {}, options, scores, notes: {}, isExpanded: false, isCustom: false, cellValues: {} };
}
function createDefaultFactor(cat: FactorCategory, name: string, step: number, ov?: Partial<LandFactor>): LandFactor {
    return { id: fid(), category: cat, name, dictionaryType: 'Default', step, subjectRating: '一般', caseRatings: {}, notes: {}, isExpanded: false, isCustom: false, cellValues: {}, ...ov };
}

function buildDefaultFactors(): LandFactor[] {
    _fid = 0;
    return [
        createFixedFactor('transaction', '交易情况', ['正常', '非正常'], { '正常': 100, '非正常': 95 }, '100', 5),
        createDefaultFactor('market', '交易日期修正', 2),
        createDefaultFactor('market', '市场走势', 2),
        createDefaultFactor('location', '交通便捷度', 2),
        createDefaultFactor('location', '商业繁华度', 2),
        createDefaultFactor('location', '基础设施', 2),
        createDefaultFactor('location', '公共服务设施', 2),
        createDefaultFactor('location', '自然环境', 2),
        createDefaultFactor('physical', '容积率', 2),
        createDefaultFactor('physical', '土地面积', 2),
        createDefaultFactor('physical', '土地形状', 2),
        createDefaultFactor('physical', '地质条件', 2),
        createDefaultFactor('physical', '开发程度', 2),
        createFixedFactor('rights', '土地使用权类型', ['出让', '划拨'], { '出让': 100, '划拨': 97 }, '出让', 3),
        createFixedFactor('rights', '规划限制条件', ['无特殊限制', '有特殊限制'], { '无特殊限制': 100, '有特殊限制': 96 }, '无特殊限制', 3),
        createFixedFactor('rights', '担保抵押情况', ['无抵押', '有抵押'], { '无抵押': 100, '有抵押': 97 }, '无抵押', 3),
    ];
}

function defaultCase(id: string): LandCase {
    return { id, name: `实例${id}`, transactionPrice: '0', landArea: '0', transactionDate: '' };
}

function defaultState(): LandMarketState {
    const factors = buildDefaultFactors();
    const caseIds = ['A', 'B', 'C'];
    for (const f of factors) {
        for (const cid of caseIds) {
            f.caseRatings[cid] = f.subjectRating;
        }
    }
    return {
        cases: [defaultCase('A'), defaultCase('B'), defaultCase('C')],
        factors,
        weightMode: 'average',
        customWeights: { A: 0.34, B: 0.33, C: 0.33 },
        weightReasons: { A: '', B: '', C: '' },
    };
}

function fmt(v: number, d = 2): string { return isFinite(v) ? v.toFixed(d) : '—'; }
function num(s: string): number { const v = parseFloat(s); return isNaN(v) ? 0 : v; }

const STORAGE_KEY_PREFIX = 'smartval:cost-approach:land-market-comp:';
const NEXT_CASE_IDS = 'DEFGHIJKLMNOPQRSTUVWXYZ';

// ═══════════════════════════════════════════════════════════════
// 三、计算引擎
// ═══════════════════════════════════════════════════════════════

function getRankScores(options: readonly string[], step: number): Record<string, number> {
    const mid = Math.floor(options.length / 2);
    const scores: Record<string, number> = {};
    for (let i = 0; i < options.length; i++) scores[options[i]] = 100 + (mid - i) * step;
    return scores;
}

function getFactorScore(factor: LandFactor, caseId: string): number {
    const cv = factor.cellValues[caseId];
    if (cv && cv.value !== null && cv.value !== undefined) return cv.value;

    const caseRating = factor.caseRatings[caseId];
    if (!caseRating) return 100;

    const caseNum = parseFloat(caseRating);
    const subjNum = parseFloat(factor.subjectRating);
    if (!isNaN(caseNum) && !isNaN(subjNum) && caseNum !== 0) {
        return Math.round((subjNum / caseNum) * 10000) / 100;
    }

    const scores = factor.scores ?? getRankScores(factor.options ?? [...DEFAULT_LEVELS], factor.step);
    const subjectScore = scores[factor.subjectRating] ?? 100;
    const caseScore = scores[caseRating] ?? 100;
    if (caseScore === 0) return 100;
    return Math.round((subjectScore / caseScore) * 100);
}

function calcComprehensiveCoefficient(factors: LandFactor[], caseId: string): number {
    if (factors.length === 0) return 1;
    let product = 1;
    for (const f of factors) {
        const score = getFactorScore(f, caseId);
        product *= score === 0 ? 1 : score / 100;
    }
    return product;
}

// ═══════════════════════════════════════════════════════════════
// 四、合规校验
// ═══════════════════════════════════════════════════════════════

interface ComplianceResult { passed: boolean; label: string; details: string[]; }

function checkSingleFactor(factors: LandFactor[], cases: LandCase[]): ComplianceResult {
    const details: string[] = [];
    for (const f of factors) for (const c of cases) {
        const score = getFactorScore(f, c.id);
        if (score < 80 || score > 120) details.push(`${c.name}「${f.name}」修正了 ${Math.abs(score - 100)}%，单项不能超过 20%`);
    }
    return { passed: details.length === 0, label: '单项修正幅度 ≤ 20%（含交易情况、区位、实物、权益各因素）', details };
}

function checkComprehensive(factors: LandFactor[], cases: LandCase[]): ComplianceResult {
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

export default function LandMarketCompPage({ params }: { params: Promise<{ id: string }> }) {
    const { id } = use(params);
    const router = useRouter();
    const project = useSmartValStore((s) => s.projects.find((p) => p.id === id));
    const gfa = project?.basicInfo?.certificate?.buildingArea ?? project?.gfa ?? 0;
    const storageKey = STORAGE_KEY_PREFIX + id;

    const [saveMsg, setSaveMsg] = useState<string | null>(null);
    const saveMsgTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

    const [state, setState] = useState<LandMarketState>(() => {
        if (typeof window !== 'undefined') {
            try {
                const raw = localStorage.getItem(storageKey);
                if (raw) {
                    const saved = JSON.parse(raw);
                    if (!saved.factors) return { ...defaultState(), ...saved, factors: buildDefaultFactors() };
                    return { ...defaultState(), ...saved };
                }
            } catch { /* ignore */ }
        }
        return defaultState();
    });

    // ── 撤销栈 ──
    const undoStack = useRef<LandMarketState[]>([]);
    const [undoCount, setUndoCount] = useState(0);

    const pushSnapshot = useCallback(() => {
        undoStack.current.push(JSON.parse(JSON.stringify(state)));
        if (undoStack.current.length > 50) undoStack.current.shift();
        setUndoCount(undoStack.current.length);
    }, [state]);

    const handleUndo = useCallback(() => {
        const snap = undoStack.current.pop();
        if (!snap) return;
        setState(snap);
        setUndoCount(undoStack.current.length);
    }, []);

    // 保存
    const handleSave = useCallback(() => {
        try {
            localStorage.setItem(storageKey, JSON.stringify(state));
            // 从 state 实时计算比准结果
            const adjPrices = state.cases.map(c => {
                const unitPrice = num(c.transactionPrice);  // 成交单价（元/㎡）
                const coeff = calcComprehensiveCoefficient(state.factors, c.id);
                return { price: unitPrice * coeff, weight: state.customWeights[c.id] ?? 0 };
            });
            let avgPrice = 0;
            if (adjPrices.length > 0) {
                if (state.weightMode === 'average') {
                    avgPrice = adjPrices.reduce((a, p) => a + p.price, 0) / adjPrices.length;
                } else {
                    let t = 0;
                    for (const p of adjPrices) t += p.price * p.weight;
                    avgPrice = t;
                }
            }
            const result = {
                method: 'market-comp',
                price: avgPrice * gfa / 10000,
                unitPrice: avgPrice,
                gfa,
                caseCount: state.cases.length,
            };
            localStorage.setItem(`smartval:cost-approach:${id}:land-result-market-comp`, JSON.stringify(result));
            undoStack.current = [];
            setUndoCount(0);
            setSaveMsg('已保存');
            apiPost(`/api/projects/${id}/audit-logs`, {
                action: 'cost.calculate',
                details: `土地市场比较 — 单价: ¥${avgPrice.toFixed(0)}/㎡, ${state.cases.length} 个案例`,
            }).catch(() => {});
        } catch {
            setSaveMsg('保存失败');
        }
        clearTimeout(saveMsgTimer.current);
        saveMsgTimer.current = setTimeout(() => setSaveMsg(null), 2000);
    }, [storageKey, state, id, gfa]);

    useEffect(() => () => clearTimeout(saveMsgTimer.current), []);

    // 交易情况迁移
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

    // ── 编辑态 ──
    const [editingId, setEditingId] = useState<string | null>(null);
    const [editDraft, setEditDraft] = useState<LandFactor | null>(null);

    const { cases, factors, weightMode, customWeights, weightReasons } = state;

    const updateCase = useCallback((caseId: string, patch: Partial<LandCase>) => {
        pushSnapshot();
        setState(p => ({ ...p, cases: p.cases.map(c => c.id === caseId ? { ...c, ...patch } : c) }));
    }, [pushSnapshot]);
    const updateFactor = useCallback((fId: string, patch: Partial<LandFactor>) => {
        pushSnapshot();
        setState(p => ({ ...p, factors: p.factors.map(f => f.id === fId ? { ...f, ...patch } : f) }));
    }, [pushSnapshot]);
    const updateCaseRating = useCallback((fId: string, caseId: string, rating: string) => {
        pushSnapshot();
        setState(p => ({ ...p, factors: p.factors.map(f => f.id === fId ? { ...f, caseRatings: { ...f.caseRatings, [caseId]: rating } } : f) }));
    }, [pushSnapshot]);
    const addCustomFactor = useCallback((category: FactorCategory) => {
        pushSnapshot();
        setState(p => {
            const f = createDefaultFactor(category, '自定义因素', 2, { isCustom: true });
            for (const c of p.cases) f.caseRatings[c.id] = f.subjectRating;
            return { ...p, factors: [...p.factors, f] };
        });
    }, [pushSnapshot]);
    const removeFactor = useCallback((fId: string) => {
        pushSnapshot();
        setState(p => ({ ...p, factors: p.factors.filter(f => f.id !== fId) }));
        if (editingId === fId) { setEditingId(null); setEditDraft(null); }
    }, [editingId, pushSnapshot]);

    // ── 案例增删 ──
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
            const newCase: LandCase = {
                id: nextId, name: `实例${nextId}`, transactionPrice: '0', landArea: '0',
                transactionDate: '', extras: newExtras,
            };
            for (const f of p.factors) f.caseRatings[nextId] = f.subjectRating;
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

    // ── 案例自定义字段 ──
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

    // ── 标准因素名称 ──
    const factorNames = useMemo(() => {
        const names = new Set<string>();
        for (const f of factors) names.add(f.name);
        return [...names];
    }, [factors]);

    // ── 自定义字段文本输入模式 ──
    const [customFieldInputMode, setCustomFieldInputMode] = useState<Record<string, boolean>>({});

    // ── 案例字段→因素名称匹配 ──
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

    // ── 正向同步：实例字段 → 因素评级 ──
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

    // ── 反向同步：因素评级 → 实例字段 ──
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

    // ── 编辑 ──
    const startEdit = useCallback((f: LandFactor) => {
        setEditingId(f.id);
        setEditDraft(JSON.parse(JSON.stringify(f)));
    }, []);
    const cancelEdit = useCallback(() => {
        setEditingId(null); setEditDraft(null);
    }, []);
    const saveEdit = useCallback(() => {
        if (!editDraft) return;
        pushSnapshot();
        updateFactor(editDraft.id, editDraft);
        setEditingId(null); setEditDraft(null);
    }, [editDraft, updateFactor, pushSnapshot]);

    // ═══ 计算 ═══
    const caseCalcs = useMemo(() => {
        return cases.map(c => {
            const unitPrice = num(c.transactionPrice);  // 成交单价（元/㎡）
            const coefficient = calcComprehensiveCoefficient(factors, c.id);
            const adjustedUnitPrice = unitPrice * coefficient;
            const adjustedTotalPrice = adjustedUnitPrice * gfa / 10000;
            return { unitPrice, coefficient, adjustedUnitPrice, adjustedTotalPrice };
        });
    }, [cases, factors, gfa]);

    const gridCols = 6 + cases.length * 2;

    const adjustedPrices = useMemo(() => cases.map((c, i) => ({
        caseId: c.id, caseName: c.name,
        coefficient: caseCalcs[i]?.coefficient ?? 1,
        price: caseCalcs[i]?.adjustedUnitPrice ?? 0,
    })), [cases, caseCalcs]);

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

    const weightSum = useMemo(() => Object.values(customWeights).reduce((a, b) => a + b, 0), [customWeights]);

    const finalTotalPrice = useMemo(() => finalUnitPrice * gfa / 10000, [finalUnitPrice, gfa]);

    const groupedFactors = useMemo(() => {
        const map = new Map<FactorCategory, LandFactor[]>();
        for (const cat of CAT_ORDER) map.set(cat, []);
        for (const f of factors) map.get(f.category)?.push(f);
        return map;
    }, [factors]);

    const CAT_BORDERS: Record<FactorCategory, string> = {
        transaction: 'border-l-blue-500', market: 'border-l-amber-500',
        location: 'border-l-emerald-500', physical: 'border-l-violet-500', rights: 'border-l-rose-500',
    };

    // ═══ 渲染 ═══
    return (
        <div className="h-full overflow-auto bg-slate-50">
            <div className="w-full px-6 py-6 space-y-5">
                {/* ── 面包屑 ── */}
                <div className="flex items-center gap-4">
                    <button onClick={() => router.push(`/projects/${id}/cost`)}
                        className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 transition-colors">
                        <ArrowLeft className="h-4 w-4" />
                        返回成本法测算
                    </button>
                    <span className="text-slate-300">/</span>
                    <span className="text-sm font-semibold text-slate-900">土地取得成本 · 市场比较法</span>
                </div>

                {/* ── Header ── */}
                <div className="flex items-center justify-between">
                    <div>
                        <h1 className="text-2xl font-bold text-slate-900">市场比较法测算</h1>
                        <p className="mt-1 text-sm text-slate-500">选取可比土地交易实例，经因素修正后求取比准地价</p>
                    </div>
                    <div className="flex items-center gap-2">
                        {saveMsg && <span className={`text-xs font-medium ${saveMsg === '已保存' ? 'text-emerald-600' : 'text-red-500'}`}>{saveMsg}</span>}
                        {undoCount > 0 && (
                            <button onClick={handleUndo} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-200 rounded-lg transition-colors">
                                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                    <polyline points="1 4 1 10 7 10" />
                                    <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                                </svg>
                                撤销
                            </button>
                        )}
                        <button onClick={handleSave} className="inline-flex items-center gap-1.5 rounded-lg bg-blue-600 px-5 py-2 text-sm font-medium text-white hover:bg-blue-700 shadow-sm transition-colors">
                            <Save className="h-4 w-4" />保存测算
                        </button>
                    </div>
                </div>

                {/* ── 案例卡片 ── */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {cases.map(c => {
                        const ci = cases.indexOf(c);
                        const calc = caseCalcs[ci];
                        const priceInputRaw = c.transactionPrice;
                        const priceParsed = priceInputRaw.startsWith('=') ? parseCellInput(priceInputRaw) : null;
                        return (
                            <div key={c.id} className="bg-white rounded-lg border border-slate-200 p-4 space-y-3 relative group shadow-sm">
                                {cases.length > 1 && (
                                    <button onClick={() => removeCase(c.id)}
                                        className="absolute top-2 right-2 w-5 h-5 flex items-center justify-center rounded text-slate-300 hover:text-red-400 hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-all text-xs">
                                        ×
                                    </button>
                                )}
                                <div className="flex items-center gap-2">
                                    <Badge variant="outline" className="text-xs font-semibold">实例{c.id}</Badge>
                                    <Input value={c.name} onChange={e => updateCase(c.id, { name: e.target.value })}
                                        className="h-7 text-xs font-semibold" />
                                </div>
                                <div>
                                    <Label className="text-xs text-slate-500">成交单价（元/㎡）</Label>
                                    <div className="space-y-0.5">
                                        <input
                                            value={priceInputRaw}
                                            onChange={e => updateCase(c.id, { transactionPrice: e.target.value })}
                                            placeholder="0 或 =15000*1.05"
                                            className={`w-full h-7 text-xs font-mono mt-0.5 border rounded px-2 outline-none ${priceInputRaw.startsWith('=') ? 'border-amber-400 bg-amber-50/50' : 'border-slate-200'}`}
                                        />
                                        {priceParsed?.error && <span className="text-[10px] text-red-500">{priceParsed.error}</span>}
                                        {priceParsed?.value !== null && priceParsed?.value !== undefined && (
                                            <span className="text-[10px] text-emerald-600 font-mono">= {priceParsed.value.toLocaleString()} 元/㎡</span>
                                        )}
                                    </div>
                                </div>
                                <div>
                                    <Label className="text-xs text-slate-500">土地面积（㎡）</Label>
                                    <Input value={c.landArea} onChange={e => updateCase(c.id, { landArea: e.target.value })}
                                        className="h-7 text-xs font-mono mt-0.5" />
                                </div>
                                <div>
                                    <Label className="text-xs text-slate-500">成交日期</Label>
                                    <Input type="date" value={c.transactionDate} onChange={e => updateCase(c.id, { transactionDate: e.target.value })}
                                        className="h-7 text-xs mt-0.5" />
                                </div>
                                {/* 自定义字段 */}
                                {sharedExtraKeys.length > 0 && (
                                    <div className="border-t border-slate-100 pt-3 space-y-1.5">
                                        {sharedExtraKeys.map(key => (
                                            <div key={key} className="flex items-center gap-1.5">
                                                {c === cases[0] ? (
                                                    factorNames.includes(key) ? (
                                                        <div className="w-2/5 h-7 flex items-center gap-1 text-xs font-medium text-slate-600 bg-slate-50 border border-slate-200 rounded px-2">
                                                            <svg className="w-3 h-3 text-slate-400 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                                                <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                                                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                                            </svg>
                                                            <span className="truncate">{key}</span>
                                                        </div>
                                                    ) : customFieldInputMode[key] ? (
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
                                                    <button type="button" onClick={() => deleteGlobalExtraField(key)}
                                                        className="shrink-0 text-slate-300 hover:text-red-400 text-xs leading-none px-0.5">×</button>
                                                )}
                                            </div>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
                <div className="flex items-center gap-4">
                    <button onClick={addCase}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-blue-600 transition-colors">
                        <Plus className="h-3 w-3" />添加可比实例
                    </button>
                    <button onClick={addGlobalExtraField}
                        className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-blue-600 transition-colors">
                        <Plus className="h-3 w-3" />添加字段
                    </button>
                </div>

                {/* ── 因素修正表 ── */}
                {CAT_ORDER.map(cat => {
                    const catFactors = groupedFactors.get(cat) || [];
                    if (catFactors.length === 0) return null;
                    return (
                        <div key={cat} className={`rounded-lg overflow-hidden border border-slate-200 bg-white shadow-sm border-l-4 ${CAT_BORDERS[cat]}`}>
                            <div className="grid bg-slate-50 border-b border-slate-200" style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}>
                                <div className="px-4 py-2.5 text-sm font-bold text-slate-800" style={{ gridColumn: `1 / ${gridCols + 1}` }}>
                                    {CAT_LABELS[cat]}
                                </div>
                            </div>
                            <div className="grid text-xs font-semibold text-slate-500 bg-slate-50/50 border-b border-slate-200"
                                style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}>
                                <div className="col-span-2 px-3 py-2 border-r border-slate-100 text-center">修正因素</div>
                                <div className="col-span-1 px-2 py-2 border-r border-slate-100 text-center">修正幅度</div>
                                <div className="col-span-2 px-2 py-2 border-r border-slate-100 text-center">估价对象</div>
                                {cases.map(c => <div key={c.id} className="col-span-2 px-2 py-2 border-r border-slate-100 text-center">{c.name}</div>)}
                                <div className="col-span-1 px-2 py-2 text-center">操作</div>
                            </div>
                            {catFactors.map(factor => {
                                const isEditing = editingId === factor.id;
                                const draft = isEditing ? editDraft! : factor;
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
                                        {/* 修正因素 — 跨2行 */}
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
                                        {/* Row 1: 估价对象 — 定性描述 */}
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
                                        {/* Row 1: 各实例 — 定性描述 */}
                                        {cases.map(c => {
                                            const linkedValue = caseFieldMap[factor.name]?.[c.id];
                                            const isLinked = !!linkedValue;
                                            return (
                                                <div key={c.id} className="col-span-2 p-2 border-r border-slate-100 relative" style={{ gridRow: '1' }}>
                                                    {isLinked ? (
                                                        <div className="text-center" title={`来自${c.name}「${factor.name}」字段`}>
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
                                                            placeholder={`${c.name}实际情况...`}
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
                                        {/* Row 2: 修正幅度 — 数字输入 */}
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
                                        {/* Row 2: 各实例 — 5档下拉打分 */}
                                        {cases.map(c => {
                                            const rating = factor.caseRatings[c.id] || '100';
                                            return (
                                                <div key={c.id} className="col-span-2 p-2 border-r border-slate-100 flex items-center justify-center" style={{ gridRow: '2' }}>
                                                    <select value={rating}
                                                        onChange={e => { pushSnapshot(); updateCaseRating(factor.id, c.id, e.target.value); }}
                                                        className="w-20 text-center text-xs font-bold border border-slate-200 rounded p-1.5 outline-none cursor-pointer bg-white text-slate-700">
                                                        {scoreOptions.map(o => <option key={o} value={o}>{o}</option>)}
                                                    </select>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>);
                            })}
                            <div className="grid bg-white border-b border-slate-200 last:border-b-0" style={{ gridTemplateColumns: `repeat(${gridCols}, minmax(0, 1fr))` }}>
                                <div className="px-3 py-2" style={{ gridColumn: `1 / ${gridCols + 1}` }}>
                                    <button onClick={() => addCustomFactor(cat)} className="text-xs text-slate-400 hover:text-blue-600 flex items-center gap-1 transition-colors">
                                        <Plus className="h-3 w-3" />添加{CAT_LABELS[cat].replace(/^[一二三四五]、/, '')}因素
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
                            {adjustedPrices.map(ap => {
                                const c = cases.find(c2 => c2.id === ap.caseId);
                                const calc = caseCalcs[cases.indexOf(c!)];
                                return (
                                    <div key={ap.caseId} className="border border-slate-200 rounded-lg p-4 space-y-3 bg-white">
                                        <p className="text-sm font-bold text-slate-800">{ap.caseName}</p>
                                        <div className="space-y-2 text-xs">
                                            <div className="flex justify-between"><span className="text-slate-500">成交单价</span><span className="font-mono font-bold">{fmt(calc?.unitPrice ?? 0, 0)} 元/㎡</span></div>
                                            <div className="flex justify-between"><span className="text-slate-500">综合修正系数</span><span className="font-mono font-bold">{ap.coefficient.toFixed(4)}</span></div>
                                            <div className="h-px bg-slate-200" />
                                            <div className="flex justify-between font-bold"><span>比准单价</span><span className="font-mono text-blue-600">{ap.price.toFixed(0)} 元/㎡</span></div>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                        <div className="space-y-3">
                            <div className="flex items-center gap-3">
                                <span className="text-sm font-bold text-slate-800">权重分配方式</span>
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
                        {/* ── 最终结果（深色面板）── */}
                        <div className="border-t border-slate-200 pt-5">
                            <div className="bg-slate-900 rounded-xl p-6 text-white">
                                <div className="flex items-baseline justify-between">
                                    <div>
                                        <p className="text-xs font-medium text-slate-400 uppercase tracking-wide mb-1">比准地价</p>
                                        <div className="flex items-baseline gap-2">
                                            <span className="text-3xl font-bold font-mono tracking-tight">{fmt(finalTotalPrice, 2)}</span>
                                            <span className="text-sm text-slate-300">万元</span>
                                        </div>
                                        <p className="text-xs text-slate-400 mt-1">
                                            折算单价 {fmt(finalUnitPrice, 0)} 元/㎡ × {fmt(gfa, 0)} ㎡
                                        </p>
                                    </div>
                                    <button onClick={handleSave} className="px-5 py-2.5 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-medium text-white border border-white/20 transition-colors">
                                        填入成本法
                                    </button>
                                </div>
                            </div>
                            {weightMode === 'custom' && Math.abs(weightSum - 1) >= 0.001 && (
                                <p className="text-xs text-red-500 mt-2">权重之和不等于 1，结果可能不准确</p>
                            )}
                        </div>
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}
