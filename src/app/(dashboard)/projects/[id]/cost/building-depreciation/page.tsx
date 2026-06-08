'use client';

import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { use } from 'react';
import { useRouter } from 'next/navigation';
import { apiPost } from '@/lib/api-client';
import { ArrowLeft, Save } from 'lucide-react';

// ═══════════════════════════════════════════════════════════════
// 类型
// ═══════════════════════════════════════════════════════════════

interface ComponentScore {
  name: string;
  score: string;
  weight: string;
}

interface DepreciationState {
  structureType: string;
  buildingPurpose: string;
  salvageRate: string;
  usedYears: string;
  economicLife: string;
  weightStraightLine: string;
  weightObserved: string;
  components: ComponentScore[];
}

// 结构类型 → { 残值率, 经济耐用年限(按用途) }
interface StructureConfig {
  salvageRate: string;
  economicLife: Record<string, string>;
}

const STRUCTURE_DEFAULTS: Record<string, StructureConfig> = {
  'steel-concrete': {
    salvageRate: '0',
    economicLife: { 'no-corrosion': '50', 'corrosion': '35', 'non-production': '60' },
  },
  'brick-concrete': {
    salvageRate: '2',
    economicLife: { 'no-corrosion': '40', 'corrosion': '30', 'non-production': '50' },
  },
  'brick-wood': {
    salvageRate: '4',
    economicLife: { 'no-corrosion': '30', 'corrosion': '20', 'non-production': '40' },
  },
  simple: {
    salvageRate: '0',
    economicLife: { 'no-corrosion': '10', 'corrosion': '10', 'non-production': '10' },
  },
};

const STRUCTURE_LABELS: Record<string, string> = {
  'steel-concrete': '钢、钢混结构',
  'brick-concrete': '混合、砖混结构',
  'brick-wood': '砖木等结构',
  simple: '简易结构',
};

const PURPOSE_LABELS: Record<string, string> = {
  'non-production': '非生产用房',
  'no-corrosion': '生产用房（不受腐蚀）',
  'corrosion': '生产用房（受腐蚀）',
};

// 不同结构类型的部件权重参考值（%）
const DEFAULT_COMPONENTS: Record<string, ComponentScore[]> = {
  'steel-concrete': [
    { name: '基础工程', score: '90', weight: '20' },
    { name: '结构工程', score: '70', weight: '50' },
    { name: '设备安装及装饰工程', score: '60', weight: '30' },
  ],
  'brick-concrete': [
    { name: '基础工程', score: '90', weight: '20' },
    { name: '结构工程', score: '70', weight: '45' },
    { name: '设备安装及装饰工程', score: '60', weight: '35' },
  ],
  'brick-wood': [
    { name: '基础工程', score: '90', weight: '20' },
    { name: '结构工程', score: '70', weight: '55' },
    { name: '设备安装及装饰工程', score: '60', weight: '25' },
  ],
  simple: [
    { name: '基础工程', score: '90', weight: '20' },
    { name: '结构工程', score: '70', weight: '55' },
    { name: '设备安装及装饰工程', score: '60', weight: '25' },
  ],
};

function defaultState(): DepreciationState {
  return {
    structureType: 'steel-concrete',
    buildingPurpose: 'non-production',
    salvageRate: '0',
    usedYears: '11',
    economicLife: '60',
    weightStraightLine: '50',
    weightObserved: '50',
    components: [
      { name: '基础工程', score: '90', weight: '25' },
      { name: '结构工程', score: '70', weight: '55' },
      { name: '设备安装及装饰工程', score: '60', weight: '20' },
    ],
  };
}

// ═══════════════════════════════════════════════════════════════
// 工具
// ═══════════════════════════════════════════════════════════════

function fmt(v: number, d = 2): string {
  return v.toFixed(d);
}

function num(s: string): number {
  const v = parseFloat(s);
  return isNaN(v) ? 0 : v;
}

// ═══════════════════════════════════════════════════════════════
// 页面
// ═══════════════════════════════════════════════════════════════

export default function BuildingDepreciationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const storageKey = `smartval:cost-approach:building-depreciation:${id}`;
  const resultKey = `smartval:cost-approach:${id}:depreciation-result`;

  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const saveMsgTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const [state, setState] = useState<DepreciationState>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) return { ...defaultState(), ...JSON.parse(raw) };
      } catch { /* ignore */ }
    }
    return defaultState();
  });

  // ── 撤销栈 ──
  const undoStack = useRef<DepreciationState[]>([]);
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

  const up = useCallback((patch: Partial<DepreciationState>) => {
    pushSnapshot();
    setState((p) => ({ ...p, ...patch }));
  }, [pushSnapshot]);

  const upComponent = useCallback((idx: number, patch: Partial<ComponentScore>) => {
    pushSnapshot();
    setState((p) => ({
      ...p,
      components: p.components.map((c, i) => i === idx ? { ...c, ...patch } : c),
    }));
  }, [pushSnapshot]);

  // ── 结构/用途切换 → 自动更新残值率和经济耐用年限 ──
  const handleStructureChange = useCallback((type: string) => {
    const cfg = STRUCTURE_DEFAULTS[type];
    const comps = DEFAULT_COMPONENTS[type] ?? DEFAULT_COMPONENTS['steel-concrete'];
    pushSnapshot();
    setState((p) => ({
      ...p,
      structureType: type,
      salvageRate: cfg.salvageRate,
      economicLife: cfg.economicLife[p.buildingPurpose] ?? '50',
      components: comps,
    }));
  }, [pushSnapshot]);

  const handlePurposeChange = useCallback((purpose: string) => {
    const cfg = STRUCTURE_DEFAULTS[state.structureType];
    pushSnapshot();
    setState((p) => ({
      ...p,
      buildingPurpose: purpose,
      economicLife: cfg.economicLife[purpose] ?? '50',
    }));
  }, [pushSnapshot, state.structureType]);

  // ── 计算 ──
  const calcs = useMemo(() => {
    const salv = num(state.salvageRate) / 100;
    const years = num(state.usedYears);
    const life = num(state.economicLife);
    const straightLineRate = life > 0
      ? Math.max(0, (1 - (1 - salv) * years / life) * 100)
      : 0;

    const totalWeight = state.components.reduce((s, c) => s + num(c.weight), 0);
    const observedRate = totalWeight > 0
      ? state.components.reduce((s, c) => s + num(c.score) * num(c.weight), 0) / totalWeight
      : 0;

    const ws = num(state.weightStraightLine);
    const wo = num(state.weightObserved);
    const wSum = ws + wo;
    const combinedRate = wSum > 0
      ? (straightLineRate * ws + observedRate * wo) / wSum
      : straightLineRate;

    return {
      straightLineRate,
      observedRate,
      combinedRate,
      totalWeight,
    };
  }, [state]);

  // ── 保存 ──
  const handleSave = useCallback(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      localStorage.setItem(resultKey, JSON.stringify({
        rate: calcs.combinedRate,
      }));
      undoStack.current = [];
      setUndoCount(0);
      setSaveMsg('已保存并填入成本法');
      apiPost(`/api/projects/${id}/audit-logs`, {
        action: 'cost.calculate',
        details: `建筑折旧 — 综合成新度: ${calcs.combinedRate.toFixed(1)}%`,
      }).catch(() => {});
    } catch {
      setSaveMsg('保存失败');
    }
    clearTimeout(saveMsgTimer.current);
    saveMsgTimer.current = setTimeout(() => setSaveMsg(null), 2000);
  }, [storageKey, resultKey, state, calcs]);

  useEffect(() => () => clearTimeout(saveMsgTimer.current), []);

  // ── 渲染 ──
  const td = 'border border-slate-300 px-3 py-3';
  const tdR = `${td} font-mono text-center`;
  const labelCl = 'border border-slate-300 bg-slate-50 px-3 py-3 font-semibold text-center';

  return (
    <div className="h-full overflow-auto bg-slate-100">
      <div className="w-full max-w-4xl mx-auto px-6 py-6 space-y-5">

        {/* ── Header ── */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.push(`/projects/${id}/cost`)}
              className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900 transition-colors"
            >
              <ArrowLeft className="h-4 w-4" />
              返回成本法
            </button>
            <span className="text-slate-300">|</span>
            <h1 className="text-2xl font-bold text-slate-900">建筑物折旧测算</h1>
          </div>
          <div className="flex items-center gap-3">
            {saveMsg && <span className={`text-xs ${saveMsg.includes('失败') ? 'text-red-500' : 'text-emerald-600'}`}>{saveMsg}</span>}
            {undoCount > 0 && (
              <button onClick={handleUndo} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-200 rounded-lg transition-colors">
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="1 4 1 10 7 10" />
                  <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                </svg>
                撤销
              </button>
            )}
            <button onClick={handleSave} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-black transition-colors">
              <Save className="h-4 w-4" />保存并填入成本法
            </button>
          </div>
        </div>

        {/* ═══════════ 直线法成新度 ═══════════ */}
        <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
          <div className="bg-slate-50 border-b border-slate-200 px-5 py-3">
            <h2 className="text-base font-semibold text-slate-900">直线法成新度</h2>
            <p className="text-xs text-slate-500 mt-0.5">成新度 = 1 - (1 - 残值率) × 已使用年限 / 经济耐用年限</p>
          </div>
          <div className="px-5 py-4">
            <table className="w-full border-collapse text-center text-sm">
              <colgroup>
                <col style={{ width: '22%' }} />
                <col style={{ width: '22%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '18%' }} />
                <col style={{ width: '20%' }} />
              </colgroup>
              <thead>
                <tr className="bg-slate-50 text-slate-700">
                  <th className={td}>建筑结构</th>
                  <th className={td}>房屋用途</th>
                  <th className={td}>残值率</th>
                  <th className={td}>已使用年限</th>
                  <th className={td}>经济耐用年限</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={td}>
                    <select
                      value={state.structureType}
                      onChange={e => handleStructureChange(e.target.value)}
                      className="w-full bg-transparent text-center text-sm outline-none focus:bg-slate-50"
                    >
                      {Object.entries(STRUCTURE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </td>
                  <td className={td}>
                    <select
                      value={state.buildingPurpose}
                      onChange={e => handlePurposeChange(e.target.value)}
                      className="w-full bg-transparent text-center text-sm outline-none focus:bg-slate-50"
                    >
                      {Object.entries(PURPOSE_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v}</option>
                      ))}
                    </select>
                  </td>
                  <td className={td}>
                    <div className="flex items-center justify-center gap-0.5">
                      <input
                        value={state.salvageRate}
                        onChange={e => up({ salvageRate: e.target.value })}
                        className="w-16 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                      <span>%</span>
                    </div>
                  </td>
                  <td className={td}>
                    <div className="flex items-center justify-center gap-0.5">
                      <input
                        value={state.usedYears}
                        onChange={e => up({ usedYears: e.target.value })}
                        className="w-16 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                      <span>年</span>
                    </div>
                  </td>
                  <td className={td}>
                    <div className="flex items-center justify-center gap-0.5">
                      <input
                        value={state.economicLife}
                        onChange={e => up({ economicLife: e.target.value })}
                        className="w-16 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                      <span>年</span>
                    </div>
                  </td>
                </tr>
                <tr className="bg-slate-900 text-white font-bold">
                  <td className="border border-slate-700 px-3 py-3 text-right" colSpan={4}>
                    直线法成新度
                  </td>
                  <td className="border border-slate-700 px-3 py-3 font-mono text-lg">
                    {fmt(calcs.straightLineRate, 1)}%
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* ═══════════ 观察法成新度 ═══════════ */}
        <div className="overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm">
          <div className="bg-slate-50 border-b border-slate-200 px-5 py-3">
            <h2 className="text-base font-semibold text-slate-900">观察法成新度</h2>
            <p className="text-xs text-slate-500 mt-0.5">加权总分 = Σ(各部件得分 × 权重) / 100</p>
          </div>
          <div className="px-5 py-4">
            <table className="w-full border-collapse text-center text-sm">
              <colgroup>
                <col style={{ width: '40%' }} />
                <col style={{ width: '30%' }} />
                <col style={{ width: '30%' }} />
              </colgroup>
              <thead>
                <tr className="bg-slate-50 text-slate-700">
                  <th className={td}>部件名称</th>
                  <th className={td}>得分 (0-100)</th>
                  <th className={td}>权重 (%)</th>
                </tr>
              </thead>
              <tbody>
                {state.components.map((comp, idx) => (
                  <tr key={idx}>
                    <td className={td}>
                      <input
                        value={comp.name}
                        onChange={e => upComponent(idx, { name: e.target.value })}
                        className="w-full bg-transparent text-center text-sm outline-none focus:bg-slate-50"
                      />
                    </td>
                    <td className={td}>
                      <input
                        value={comp.score}
                        onChange={e => upComponent(idx, { score: e.target.value })}
                        className="w-20 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                    </td>
                    <td className={td}>
                      <div className="flex items-center justify-center gap-0.5">
                        <input
                          value={comp.weight}
                          onChange={e => upComponent(idx, { weight: e.target.value })}
                          className="w-16 bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                        />
                        <span>%</span>
                      </div>
                    </td>
                  </tr>
                ))}
                <tr className="bg-slate-50 text-slate-500">
                  <td className={td}>权重合计</td>
                  <td className={td}>——</td>
                  <td className={`${tdR} font-mono`}>
                    {fmt(calcs.totalWeight, 0)}%
                  </td>
                </tr>
                <tr className="bg-slate-900 text-white font-bold">
                  <td className="border border-slate-700 px-3 py-3 text-right">
                    观察法成新度
                  </td>
                  <td className="border border-slate-700 px-3 py-3">——</td>
                  <td className="border border-slate-700 px-3 py-3 font-mono text-lg">
                    {fmt(calcs.observedRate, 1)}%
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        {/* ═══════════ 综合成新度 ═══════════ */}
        <div className="overflow-hidden rounded-xl border-2 border-slate-900 bg-white shadow-sm">
          <div className="px-6 py-5 space-y-4">
            {/* 两种方法结果 */}
            <div className="flex items-center gap-8 text-sm">
              <div className="flex items-center gap-2">
                <span className="text-slate-500">直线法成新度：</span>
                <span className="font-mono font-bold text-slate-900">{fmt(calcs.straightLineRate, 1)}%</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-slate-500">观察法成新度：</span>
                <span className="font-mono font-bold text-slate-900">{fmt(calcs.observedRate, 1)}%</span>
              </div>
            </div>
            {/* 权重配置 */}
            <div className="flex items-center gap-3 text-sm">
              <span className="text-slate-600 font-medium">综合权重：</span>
              <span className="text-slate-500">直线法</span>
              <input
                value={state.weightStraightLine}
                onChange={e => {
                  const v = e.target.value.replace('%', '');
                  up({ weightStraightLine: v, weightObserved: String(100 - num(v)) });
                }}
                className="w-12 bg-slate-50 border border-slate-200 rounded text-center font-mono text-sm outline-none focus:bg-white"
              />
              <span className="text-slate-500">%</span>
              <span className="text-slate-300">|</span>
              <span className="text-slate-500">观察法</span>
              <input
                value={state.weightObserved}
                onChange={e => {
                  const v = e.target.value.replace('%', '');
                  up({ weightObserved: v, weightStraightLine: String(100 - num(v)) });
                }}
                className="w-12 bg-slate-50 border border-slate-200 rounded text-center font-mono text-sm outline-none focus:bg-white"
              />
              <span className="text-slate-500">%</span>
            </div>
            {/* 最终结果 */}
            <div className="border-t border-slate-200 pt-4">
              <p className="text-sm text-slate-500">综合成新度</p>
              <p className="text-3xl font-bold text-slate-900 mt-1">{fmt(calcs.combinedRate, 1)}%</p>
            </div>
          </div>
        </div>

      </div>
    </div>
  );
}
