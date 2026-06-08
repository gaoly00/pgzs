// ═══════════════════════════════════════════════════════════════
// 基准地价数据类型定义
// ═══════════════════════════════════════════════════════════════

export type LandUseType = 'commercial' | 'office' | 'residential' | 'industrial' | 'public-service';

export const LAND_USE_TYPE_LABELS: Record<LandUseType, string> = {
  commercial: '商业类',
  office: '办公类',
  residential: '住宅类',
  industrial: '工业类',
  'public-service': '公共服务类',
};

export interface BenchmarkLevel {
  level: number;
  label: string;               // e.g. "一级"
  prices: Record<LandUseType, number>;
  areas: BenchmarkArea[];      // 隶属于该级别的区片
}

/** 区片 */
export interface BenchmarkArea {
  code: string;                // e.g. "Ⅰ-01", "Ⅴ-通1"
  prices: Record<LandUseType, number>;
}

export interface GeoBounds {
  southWest: [number, number];
  northEast: [number, number];
}

export interface CityBenchmarkData {
  city: string;
  cityLabel: string;
  documentRef: string;
  effectiveDate: string;
  levels: BenchmarkLevel[];
  defaultCenter: [number, number];
  defaultZoom: number;
  zoneImage?: {
    imagePath: string;
    bounds: GeoBounds;
  };
}
