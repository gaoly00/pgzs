'use client';

import { useState, useRef, useCallback } from 'react';
import { Search, Loader2 } from 'lucide-react';

// ═══════════════════════════════════════════════════════════════
// 地址搜索 — ArcGIS Geocoding（全球 CDN，国内可用）
// ═══════════════════════════════════════════════════════════════

interface SearchResult {
  address: string;
  lat: number;
  lng: number;
}

interface Props {
  onSelect: (lat: number, lng: number, address: string) => void;
}

export default function AddressSearch({ onSelect }: Props) {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const containerRef = useRef<HTMLDivElement>(null);

  const doSearch = useCallback(async (q: string) => {
    if (q.trim().length < 2) { setResults([]); setOpen(false); return; }
    setLoading(true);
    try {
      // ArcGIS World Geocoding — 免费、无 key、全球 CDN
      const url = `https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/findAddressCandidates?f=json&outFields=*&maxLocations=8&SingleLine=${encodeURIComponent(q + ' 北京')}`;
      const res = await fetch(url);
      const data = await res.json();
      const items: SearchResult[] = (data.candidates || []).map((c: any) => ({
        address: c.address,
        lat: c.location.y,
        lng: c.location.x,
      }));
      setResults(items);
      setOpen(items.length > 0);
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleInput = (v: string) => {
    setQuery(v);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => doSearch(v), 400);
  };

  const handleSelect = (r: SearchResult) => {
    setQuery(r.address);
    setOpen(false);
    onSelect(r.lat, r.lng, r.address);
  };

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center gap-1.5 px-2.5 h-8 bg-white border border-slate-300 rounded focus-within:border-blue-400 transition-colors">
        {loading ? (
          <Loader2 className="h-3.5 w-3.5 text-slate-400 animate-spin flex-shrink-0" />
        ) : (
          <Search className="h-3.5 w-3.5 text-slate-400 flex-shrink-0" />
        )}
        <input
          type="text"
          value={query}
          onChange={(e) => handleInput(e.target.value)}
          onFocus={() => { if (results.length > 0) setOpen(true); }}
          onBlur={() => setTimeout(() => setOpen(false), 200)}
          placeholder="搜索北京地址（如 朝阳区国贸）..."
          className="flex-1 bg-transparent text-xs outline-none placeholder:text-slate-400"
        />
      </div>

      {open && results.length > 0 && (
        <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-slate-200 rounded-lg shadow-lg z-[1000] max-h-[200px] overflow-y-auto">
          {results.map((r, i) => (
            <button
              key={i}
              onMouseDown={() => handleSelect(r)}
              className="w-full text-left px-3 py-2 text-xs hover:bg-slate-50 border-b border-slate-100 last:border-b-0 transition-colors"
            >
              <span className="text-slate-700">{r.address}</span>
              <span className="ml-2 text-[10px] text-slate-400">
                {r.lat.toFixed(4)}, {r.lng.toFixed(4)}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
