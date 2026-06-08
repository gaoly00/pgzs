import { beijing2022 } from './beijing-2022';
import type { CityBenchmarkData, LandUseType, BenchmarkLevel, BenchmarkArea } from './types';

export { beijing2022 };

// ═══════════════════════════════════════════════════════════════
// 城市注册表 — 新增城市只需在此注册
// ═══════════════════════════════════════════════════════════════

export const CITY_REGISTRY: Record<string, CityBenchmarkData> = {
  beijing: beijing2022,
};

export function getCity(slug: string): CityBenchmarkData | undefined {
  return CITY_REGISTRY[slug];
}

export function getBenchmarkPrice(
  citySlug: string,
  level: number,
  useType: LandUseType,
): number | undefined {
  const city = CITY_REGISTRY[citySlug];
  if (!city) return undefined;
  const lv = city.levels.find((l) => l.level === level);
  return lv?.prices[useType];
}

export function getCityLevels(citySlug: string): BenchmarkLevel[] {
  return CITY_REGISTRY[citySlug]?.levels ?? [];
}

export function listCities(): { slug: string; label: string }[] {
  return Object.entries(CITY_REGISTRY).map(([slug, data]) => ({
    slug,
    label: data.cityLabel,
  }));
}

// ═══════════════════════════════════════════════════════════════
// 区片查询
// ═══════════════════════════════════════════════════════════════

export interface AreaResult {
  code: string;
  level: number;
  levelLabel: string;
  prices: Record<LandUseType, number>;
}

/** 展平所有区片 */
export function getAllAreas(citySlug: string): AreaResult[] {
  const city = CITY_REGISTRY[citySlug];
  if (!city) return [];
  const results: AreaResult[] = [];
  for (const lv of city.levels) {
    for (const area of lv.areas) {
      results.push({
        code: area.code,
        level: lv.level,
        levelLabel: lv.label,
        prices: area.prices,
      });
    }
  }
  return results;
}

/** 按区片编码精确查询 */
export function getAreaByCode(citySlug: string, code: string): AreaResult | undefined {
  // 区片编码在各级别内唯一，跨级别可能重复（极少），优先返回先匹配的
  const city = CITY_REGISTRY[citySlug];
  if (!city) return undefined;
  for (const lv of city.levels) {
    const area = lv.areas.find((a) => a.code === code);
    if (area) {
      return { code: area.code, level: lv.level, levelLabel: lv.label, prices: area.prices };
    }
  }
  return undefined;
}

/** 搜索区片：按编码或级别名模糊匹配 */
export function searchAreas(citySlug: string, query: string): AreaResult[] {
  const all = getAllAreas(citySlug);
  if (!query.trim()) return all.slice(0, 30); // 未输入时展示前30条
  const q = query.trim().toLowerCase();
  return all
    .filter(
      (a) =>
        a.code.toLowerCase().includes(q) ||
        a.levelLabel.includes(q) ||
        String(a.level) === q,
    )
    .slice(0, 50);
}

/** 按区片编码+用途查价 */
export function getAreaPrice(
  citySlug: string,
  areaCode: string,
  useType: LandUseType,
): number | undefined {
  const area = getAreaByCode(citySlug, areaCode);
  return area?.prices[useType];
}
