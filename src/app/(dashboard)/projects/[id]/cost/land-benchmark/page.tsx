'use client';

import { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import { use } from 'react';
import { apiPost } from '@/lib/api-client';
import { useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { useSmartValStore } from '@/store';
import { ArrowLeft, Save, MapPin } from 'lucide-react';
import { AreaSelector, AddressSearch } from '@/components/map';
import 'leaflet/dist/leaflet.css';

// ═══════════════════════════════════════════════════════════════
// 地图组件 — SSR 禁用 (Leaflet 需要 window)
// ═══════════════════════════════════════════════════════════════

const LandBenchmarkMap = dynamic(
  () => import('@/components/map').then((m) => m.LandBenchmarkMap),
  {
    ssr: false,
    loading: () => (
      <div className="w-full h-full flex items-center justify-center bg-slate-100 rounded-lg border border-slate-300">
        <span className="text-sm text-slate-400">地图加载中...</span>
      </div>
    ),
  },
);

// ═══════════════════════════════════════════════════════════════
// 类型
// ═══════════════════════════════════════════════════════════════

interface BenchmarkState {
  baseLandPrice: string;
  dateAdjustment: string;
  plotRatioAdjustment: string;
  useAdjustment: string;
  floorAdjustment: string;
  orientationAdjustment: string;
  otherAdjustment: string;
  remarks: Record<string, string>;
}

function defaultBenchmarkState(): BenchmarkState {
  return {
    baseLandPrice: '0',
    dateAdjustment: '1.00',
    plotRatioAdjustment: '1.00',
    useAdjustment: '1.00',
    floorAdjustment: '1.00',
    orientationAdjustment: '1.00',
    otherAdjustment: '1.00',
    remarks: {
      baseLandPrice: '当地公布的基准地价标准',
      dateAdjustment: '根据估价期日与基准地价基准日之间的地价指数变化确定',
      plotRatioAdjustment: '根据实际容积率与基准地价标准容积率的差异确定',
      useAdjustment: '根据实际用途与基准地价设定用途的差异确定',
      floorAdjustment: '根据所在楼层与标准楼层的差异确定',
      orientationAdjustment: '根据朝向对地价的影响程度确定',
      otherAdjustment: '其他需考虑的修正因素（如临街状况、基础设施等）',
    },
  };
}

function fmt(v: number, d = 2): string { return v.toFixed(d); }
function num(s: string): number { const v = parseFloat(s); return isNaN(v) ? 0 : v; }

const storageKeyPrefix = 'smartval:cost-approach:land-benchmark:';

// ═══════════════════════════════════════════════════════════════
// 组件
// ═══════════════════════════════════════════════════════════════

export default function LandBenchmarkPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const project = useSmartValStore((s) => s.projects.find((p) => p.id === id));
  const gfa = project?.basicInfo?.certificate?.buildingArea ?? project?.gfa ?? 0;
  const storageKey = storageKeyPrefix + id;

  const [saveMsg, setSaveMsg] = useState<string | null>(null);
  const saveMsgTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const [state, setState] = useState<BenchmarkState>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(storageKey);
        if (raw) return { ...defaultBenchmarkState(), ...JSON.parse(raw) };
      } catch { /* ignore */ }
    }
    return defaultBenchmarkState();
  });

  // ═══════════════════════════════════════════════════════════════
  // 地图相关状态
  // ═══════════════════════════════════════════════════════════════

  const [showMap, setShowMap] = useState(false);
  const [mapCity] = useState('beijing');
  const [mapPosition, setMapPosition] = useState<[number, number] | null>(null);
  const [flyToPosition, setFlyToPosition] = useState<[number, number] | null>(null);

  const handleLocationSelect = useCallback((lat: number, lng: number) => {
    setMapPosition([lat, lng]);
  }, []);

  const handleAddressSelect = useCallback((lat: number, lng: number) => {
    setFlyToPosition([lat, lng]);
    setMapPosition([lat, lng]);
  }, []);

  const handleAreaPriceFill = useCallback((price: number) => {
    undoStack.current.push(JSON.parse(JSON.stringify(state)));
    if (undoStack.current.length > 50) undoStack.current.shift();
    setUndoCount(undoStack.current.length);
    setState((p) => ({ ...p, baseLandPrice: String(price) }));
  }, [state]);

  // ═══════════════════════════════════════════════════════════════
  // 撤销栈
  // ═══════════════════════════════════════════════════════════════

  const undoStack = useRef<BenchmarkState[]>([]);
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

  const up = useCallback((patch: Partial<BenchmarkState>) => {
    pushSnapshot();
    setState((p) => ({ ...p, ...patch }));
  }, [pushSnapshot]);

  const upRemark = useCallback((key: string, value: string) => {
    pushSnapshot();
    setState((p) => ({ ...p, remarks: { ...p.remarks, [key]: value } }));
  }, [pushSnapshot]);

  useEffect(() => () => clearTimeout(saveMsgTimer.current), []);

  // ═══════════════════════════════════════════════════════════════
  // 计算
  // ═══════════════════════════════════════════════════════════════

  const calcs = useMemo(() => {
    const _base = num(state.baseLandPrice);
    const _date = num(state.dateAdjustment);
    const _plot = num(state.plotRatioAdjustment);
    const _use = num(state.useAdjustment);
    const _floor = num(state.floorAdjustment);
    const _orien = num(state.orientationAdjustment);
    const _other = num(state.otherAdjustment);

    const totalAdjustment = _date * _plot * _use * _floor * _orien * _other;
    const adjustedUnitPrice = _base * totalAdjustment;
    const adjustedPrice = adjustedUnitPrice * gfa / 10000;

    return { totalAdjustment, adjustedUnitPrice, adjustedPrice };
  }, [state, gfa]);

  const { totalAdjustment, adjustedUnitPrice, adjustedPrice } = calcs;

  // ═══════════════════════════════════════════════════════════════
  // 保存 — 回写结果到 localStorage
  // ═══════════════════════════════════════════════════════════════

  const handleSave = useCallback(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(state));
      const result = {
        method: 'benchmark',
        price: adjustedPrice,
        unitPrice: adjustedUnitPrice,
        gfa,
      };
      localStorage.setItem(`smartval:cost-approach:${id}:land-result-benchmark`, JSON.stringify(result));
      undoStack.current = [];
      setUndoCount(0);
      setSaveMsg('已保存');
      apiPost(`/api/projects/${id}/audit-logs`, {
        action: 'cost.calculate',
        details: `土地基准地价 — 单价: ¥${adjustedUnitPrice.toFixed(0)}/㎡, 总价: ${adjustedPrice.toFixed(2)} 万元`,
      }).catch(() => {});
    } catch {
      setSaveMsg('保存失败');
    }
    clearTimeout(saveMsgTimer.current);
    saveMsgTimer.current = setTimeout(() => setSaveMsg(null), 2000);
  }, [storageKey, state, id, gfa, adjustedPrice, adjustedUnitPrice]);

  // ═══════════════════════════════════════════════════════════════
  // 样式
  // ═══════════════════════════════════════════════════════════════

  const td = "border border-slate-300 px-3 py-3";
  const tdR = `${td} font-mono`;
  const tdM = `${td} text-left text-xs leading-5 whitespace-normal break-words`;
  const labelCl = "border border-slate-300 bg-slate-50 px-3 py-3 font-semibold text-sm";
  const thCl = "border border-slate-300 px-3 py-3 font-semibold text-sm";

  return (
    <div className="h-full overflow-auto bg-slate-100">
      <div className="w-full px-6 py-6 space-y-5">
        {/* 面包屑 */}
        <div className="flex items-center gap-4">
          <button
            onClick={() => router.push(`/projects/${id}/cost`)}
            className="inline-flex items-center gap-1.5 text-sm text-slate-500 hover:text-slate-900 transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            返回成本法测算
          </button>
          <span className="text-slate-300">/</span>
          <span className="text-sm font-semibold text-slate-900">土地取得成本 · 基准地价法</span>
        </div>

        {/* Header */}
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">基准地价法测算</h1>
            <p className="mt-1 text-sm text-slate-500">利用城镇基准地价和基准地价修正系数表，对待估宗地进行修正，求取土地价格</p>
          </div>
          <div className="flex items-center gap-3">
            {saveMsg && <span className={`text-xs ${saveMsg === '已保存' ? 'text-emerald-600' : 'text-red-500'}`}>{saveMsg}</span>}
            {undoCount > 0 && (
              <button onClick={handleUndo} className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium text-slate-500 hover:bg-slate-200 rounded-lg transition-colors">
                <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="1 4 1 10 7 10" />
                  <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10" />
                </svg>
                撤销
              </button>
            )}
            <button
              onClick={() => setShowMap((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
                showMap
                  ? 'bg-blue-100 text-blue-700 hover:bg-blue-200'
                  : 'text-slate-500 hover:bg-slate-200'
              }`}
            >
              <MapPin className="h-4 w-4" />
              地图查询
            </button>
            <button onClick={handleSave} className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-5 py-2 text-sm font-medium text-white hover:bg-black transition-colors">
              <Save className="h-4 w-4" />保存测算
            </button>
          </div>
        </div>

        {/* 内容区 */}
        <div className={`flex gap-5 ${showMap ? '' : ''}`}>
          {/* 地图面板 */}
          {showMap && (
            <div className="w-[420px] flex-shrink-0 space-y-3">
              <AddressSearch onSelect={handleAddressSelect} />
              <div className="h-[380px]">
                <LandBenchmarkMap
                  citySlug={mapCity}
                  selectedPosition={mapPosition}
                  flyToPosition={flyToPosition}
                  onLocationSelect={handleLocationSelect}
                />
              </div>
              <p className="text-[10px] text-slate-400 text-center">
                数据来源：京政发〔2022〕12号（北京市基准地价）| 搜索地址定位 → 选用途 → 搜区片 → 填入价格
              </p>
              <AreaSelector
                citySlug={mapCity}
                onFill={handleAreaPriceFill}
              />
            </div>
          )}

          {/* 测算表 */}
          <div className={`overflow-hidden rounded-xl border border-slate-300 bg-white shadow-sm ${showMap ? 'flex-1' : 'w-full'}`}>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1100px] table-fixed border-collapse text-center text-sm">
                <colgroup>
                  <col style={{ width: 160 }} />
                  <col style={{ width: 160 }} />
                  <col style={{ width: 140 }} />
                  <col style={{ width: 140 }} />
                  <col style={{ width: 200 }} />
                </colgroup>
                <thead>
                  <tr className="bg-slate-100 text-slate-900">
                    <th className={thCl}>修正项目</th>
                    <th className={thCl}>基准地价<br />(元/㎡)</th>
                    <th className={thCl}>修正系数</th>
                    <th className={thCl}>修正后地价<br />(元/㎡)</th>
                    <th className={thCl}>备注</th>
                  </tr>
                </thead>
                <tbody>
                  {/* 基准地价 */}
                  <tr>
                    <td className={labelCl}>基准地价</td>
                    <td className={td}>
                      <input
                        value={state.baseLandPrice}
                        onChange={e => up({ baseLandPrice: e.target.value })}
                        className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                    </td>
                    <td className={td}>——</td>
                    <td className={tdR}>{fmt(num(state.baseLandPrice))}</td>
                    <td className={tdM}>
                      <textarea
                        value={state.remarks.baseLandPrice}
                        onChange={e => upRemark('baseLandPrice', e.target.value)}
                        className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                        rows={2}
                      ></textarea>
                    </td>
                  </tr>

                  {/* 期日修正 */}
                  <tr>
                    <td className={td}>期日修正</td>
                    <td className={td}>——</td>
                    <td className={td}>
                      <input
                        value={state.dateAdjustment}
                        onChange={e => up({ dateAdjustment: e.target.value })}
                        className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                    </td>
                    <td className={tdR}>{fmt(num(state.baseLandPrice) * num(state.dateAdjustment))}</td>
                    <td className={tdM}>
                      <textarea
                        value={state.remarks.dateAdjustment}
                        onChange={e => upRemark('dateAdjustment', e.target.value)}
                        className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                        rows={2}
                      ></textarea>
                    </td>
                  </tr>

                  {/* 容积率修正 */}
                  <tr>
                    <td className={td}>容积率修正</td>
                    <td className={td}>——</td>
                    <td className={td}>
                      <input
                        value={state.plotRatioAdjustment}
                        onChange={e => up({ plotRatioAdjustment: e.target.value })}
                        className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                    </td>
                    <td className={tdR}>{fmt(num(state.baseLandPrice) * num(state.dateAdjustment) * num(state.plotRatioAdjustment))}</td>
                    <td className={tdM}>
                      <textarea
                        value={state.remarks.plotRatioAdjustment}
                        onChange={e => upRemark('plotRatioAdjustment', e.target.value)}
                        className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                        rows={2}
                      ></textarea>
                    </td>
                  </tr>

                  {/* 用途修正 */}
                  <tr>
                    <td className={td}>用途修正</td>
                    <td className={td}>——</td>
                    <td className={td}>
                      <input
                        value={state.useAdjustment}
                        onChange={e => up({ useAdjustment: e.target.value })}
                        className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                    </td>
                    <td className={tdR}>{fmt(num(state.baseLandPrice) * num(state.dateAdjustment) * num(state.plotRatioAdjustment) * num(state.useAdjustment))}</td>
                    <td className={tdM}>
                      <textarea
                        value={state.remarks.useAdjustment}
                        onChange={e => upRemark('useAdjustment', e.target.value)}
                        className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                        rows={2}
                      ></textarea>
                    </td>
                  </tr>

                  {/* 楼层修正 */}
                  <tr>
                    <td className={td}>楼层修正</td>
                    <td className={td}>——</td>
                    <td className={td}>
                      <input
                        value={state.floorAdjustment}
                        onChange={e => up({ floorAdjustment: e.target.value })}
                        className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                    </td>
                    <td className={tdR}>{fmt(num(state.baseLandPrice) * num(state.dateAdjustment) * num(state.plotRatioAdjustment) * num(state.useAdjustment) * num(state.floorAdjustment))}</td>
                    <td className={tdM}>
                      <textarea
                        value={state.remarks.floorAdjustment}
                        onChange={e => upRemark('floorAdjustment', e.target.value)}
                        className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                        rows={2}
                      ></textarea>
                    </td>
                  </tr>

                  {/* 朝向修正 */}
                  <tr>
                    <td className={td}>朝向修正</td>
                    <td className={td}>——</td>
                    <td className={td}>
                      <input
                        value={state.orientationAdjustment}
                        onChange={e => up({ orientationAdjustment: e.target.value })}
                        className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                    </td>
                    <td className={tdR}>{fmt(num(state.baseLandPrice) * num(state.dateAdjustment) * num(state.plotRatioAdjustment) * num(state.useAdjustment) * num(state.floorAdjustment) * num(state.orientationAdjustment))}</td>
                    <td className={tdM}>
                      <textarea
                        value={state.remarks.orientationAdjustment}
                        onChange={e => upRemark('orientationAdjustment', e.target.value)}
                        className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                        rows={2}
                      ></textarea>
                    </td>
                  </tr>

                  {/* 其他修正 */}
                  <tr>
                    <td className={td}>其他修正</td>
                    <td className={td}>——</td>
                    <td className={td}>
                      <input
                        value={state.otherAdjustment}
                        onChange={e => up({ otherAdjustment: e.target.value })}
                        className="w-full bg-transparent text-center font-mono text-sm outline-none focus:bg-slate-50"
                      />
                    </td>
                    <td className={tdR}>{fmt(adjustedUnitPrice)}</td>
                    <td className={tdM}>
                      <textarea
                        value={state.remarks.otherAdjustment}
                        onChange={e => upRemark('otherAdjustment', e.target.value)}
                        className="w-full bg-transparent text-xs outline-none focus:bg-slate-50 resize-none"
                        rows={2}
                      ></textarea>
                    </td>
                  </tr>

                  {/* 综合修正系数 & 修正后地价 */}
                  <tr className="bg-slate-50 font-semibold">
                    <td className={td}>综合修正系数</td>
                    <td className={td}>——</td>
                    <td className={tdR}>{fmt(totalAdjustment, 4)}</td>
                    <td className={tdR}>——</td>
                    <td className={td}>各项修正系数连乘</td>
                  </tr>

                  <tr className="bg-slate-900 text-white">
                    <td className="border border-slate-700 px-3 py-4 font-semibold" colSpan={2}>
                      修正后地价
                    </td>
                    <td className="border border-slate-700 px-3 py-4 font-mono text-lg font-bold">
                      {fmt(adjustedUnitPrice)} 元/㎡
                    </td>
                    <td className="border border-slate-700 px-3 py-4 font-mono text-lg font-bold">
                      {fmt(adjustedPrice)} 万元
                    </td>
                    <td className="border border-slate-700 px-3 py-4 text-left text-xs text-slate-300">
                      总地价 = 修正后单价 × 建筑面积 / 10000
                      {gfa > 0 && <><br />建筑面积: {fmt(gfa)} ㎡</>}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
