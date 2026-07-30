'use client';

import { useState, useMemo } from 'react';
import { searchAreas } from '@/lib/benchmark-land';
import { LAND_USE_TYPE_LABELS, type LandUseType, type AreaResult } from '@/lib/benchmark-land';

// ═══════════════════════════════════════════════════════════════
// 区片选择器 — 用途优先工作流
// 1. 选用途 → 2. 搜区片 → 3. 填入价格
// ═══════════════════════════════════════════════════════════════

interface Props {
  citySlug: string;
  onFill: (price: number) => void;
}

const USE_TYPES: LandUseType[] = ['commercial', 'office', 'residential', 'industrial', 'public-service'];

export default function AreaSelector({ citySlug, onFill }: Props) {
  const [selectedUseType, setSelectedUseType] = useState<LandUseType>('residential');
  const [query, setQuery] = useState('');
  const [selectedArea, setSelectedArea] = useState<AreaResult | null>(null);

  const results = useMemo(() => searchAreas(citySlug, query), [citySlug, query]);

  // 当前用途下该区片的价格
  const areaPrice = selectedArea
    ? selectedArea.prices[selectedUseType]
    : undefined;

  const handleSelect = (area: AreaResult) => {
    setSelectedArea(area);
  };

  const handleFill = () => {
    if (areaPrice && areaPrice > 0) {
      onFill(areaPrice);
    }
  };

  return (
    <div className="space-y-2.5 p-3 bg-white rounded-lg border border-slate-200">
      {/* 步骤 1：选用途 */}
      <p className="text-xs font-semibold text-slate-700">步骤一：选择土地用途</p>
      <div className="grid grid-cols-5 gap-1.5">
        {USE_TYPES.map((ut) => (
          <button
            key={ut}
            onClick={() => { setSelectedUseType(ut); setSelectedArea(null); }}
            className={`px-1.5 py-1.5 text-[11px] rounded-md border font-medium transition-all ${
              selectedUseType === ut
                ? 'border-blue-400 bg-blue-50 text-blue-700 shadow-sm'
                : 'border-slate-200 text-slate-500 hover:border-slate-300 hover:bg-slate-50'
            }`}
          >
            {LAND_USE_TYPE_LABELS[ut].replace('类', '')}
          </button>
        ))}
      </div>

      <div className="border-t border-slate-100 pt-2.5">
        <p className="text-xs font-semibold text-slate-700 mb-2">步骤二：搜索区片</p>

        {/* 搜索框 */}
        <input
          type="text"
          value={query}
          onChange={(e) => { setQuery(e.target.value); setSelectedArea(null); }}
          placeholder="输入区片编码（如 Ⅰ-01）或级别（如 一级）..."
          className="w-full h-8 px-2.5 text-xs border border-slate-300 rounded bg-white focus:outline-none focus:border-blue-400 placeholder:text-slate-400"
        />

        {/* 区片列表 */}
        <div className="mt-2 max-h-[200px] overflow-y-auto border border-slate-200 rounded">
          {results.length === 0 ? (
            <p className="text-[10px] text-slate-400 text-center py-4">无匹配区片</p>
          ) : (
            results.map((area) => {
              const p = area.prices[selectedUseType];
              const hasPrice = p > 0;
              const isSelected = selectedArea?.code === area.code && selectedArea?.level === area.level;
              return (
                <button
                  key={`${area.level}-${area.code}`}
                  onClick={() => handleSelect(area)}
                  className={`w-full flex items-center justify-between px-2.5 py-1.5 text-xs text-left hover:bg-slate-50 transition-colors border-b border-slate-100 last:border-b-0 ${
                    isSelected ? 'bg-blue-50 hover:bg-blue-50 ring-1 ring-inset ring-blue-200' : ''
                  }`}
                >
                  <span>
                    <span className="text-slate-400 mr-1.5">{area.levelLabel}</span>
                    <span className="font-mono font-semibold text-slate-800">{area.code}</span>
                  </span>
                  <span className={`text-[10px] font-mono ${hasPrice ? 'text-slate-600' : 'text-red-400'}`}>
                    {hasPrice ? p.toLocaleString('zh-CN') : '—'}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* 步骤 3：价格 & 填入 */}
      {selectedArea && (
        <div className="flex items-center justify-between pt-2.5 border-t border-slate-100">
          <div>
            <span className="text-[10px] text-slate-400">
              {selectedArea.levelLabel} · {selectedArea.code}
            </span>
            {areaPrice !== undefined && areaPrice > 0 ? (
              <span className="ml-2 text-sm font-bold text-slate-900">
                {areaPrice.toLocaleString('zh-CN')} 元/㎡
              </span>
            ) : (
              <span className="ml-2 text-[10px] text-red-400">
                该区片无{LAND_USE_TYPE_LABELS[selectedUseType]}地价
              </span>
            )}
          </div>
          {areaPrice !== undefined && areaPrice > 0 && (
            <button
              onClick={handleFill}
              className="px-3 py-1 text-[11px] font-medium rounded-md bg-slate-900 text-white hover:bg-black transition-colors"
            >
              填入基准地价
            </button>
          )}
        </div>
      )}
    </div>
  );
}
