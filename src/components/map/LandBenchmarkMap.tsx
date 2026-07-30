'use client';

import { useEffect } from 'react';
import { MapContainer, TileLayer, Marker, useMapEvents, useMap } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { getCity } from '@/lib/benchmark-land';
import type { GeoBounds } from '@/lib/benchmark-land';

// ═══════════════════════════════════════════════════════════════
// 自定义 marker
// ═══════════════════════════════════════════════════════════════

const markerIcon = L.divIcon({
  className: '',
  html: `<div style="
    width:24px;height:24px;border-radius:50%;
    background:#e11d48;border:3px solid white;
    box-shadow:0 2px 8px rgba(0,0,0,.35);
    transform:translate(-50%,-50%);
  "></div>`,
  iconSize: [24, 24],
  iconAnchor: [12, 12],
});

// ═══════════════════════════════════════════════════════════════
// 地图就绪后 invalidateSize
// ═══════════════════════════════════════════════════════════════

function FitMap() {
  const map = useMap();
  useEffect(() => {
    setTimeout(() => map.invalidateSize(), 150);
  }, [map]);
  return null;
}

// ═══════════════════════════════════════════════════════════════
// 飞到位 — 外部坐标变化时平滑飞入
// ═══════════════════════════════════════════════════════════════

function FlyTo({ pos }: { pos: [number, number] | null }) {
  const map = useMap();
  useEffect(() => {
    if (pos) map.flyTo(pos, 16, { duration: 1 });
  }, [map, pos]);
  return null;
}

// ═══════════════════════════════════════════════════════════════
// 地图点击处理
// ═══════════════════════════════════════════════════════════════

function MapClickHandler({ onSelect }: { onSelect: (lat: number, lng: number) => void }) {
  useMapEvents({
    click(e) { onSelect(e.latlng.lat, e.latlng.lng); },
  });
  return null;
}

// ═══════════════════════════════════════════════════════════════
// 区位图叠加
// ═══════════════════════════════════════════════════════════════

function ZoneImageLayer({ imagePath, bounds }: { imagePath: string; bounds: GeoBounds }) {
  const map = useMap();

  useEffect(() => {
    const img = new Image();
    img.onload = () => {
      L.imageOverlay(imagePath, L.latLngBounds(bounds.southWest, bounds.northEast), { opacity: 0.45 }).addTo(map);
    };
    img.onerror = () => {};
    img.src = imagePath;
  }, [map, imagePath, bounds]);

  return null;
}

// ═══════════════════════════════════════════════════════════════
// 主地图组件
// ═══════════════════════════════════════════════════════════════

interface Props {
  citySlug: string;
  selectedPosition: [number, number] | null;
  flyToPosition: [number, number] | null;
  onLocationSelect: (lat: number, lng: number) => void;
}

export default function LandBenchmarkMap({ citySlug, selectedPosition, flyToPosition, onLocationSelect }: Props) {
  const city = getCity(citySlug);
  const center = city?.defaultCenter ?? [39.9042, 116.4074];
  const zoom = city?.defaultZoom ?? 10;

  return (
    <div style={{ width: '100%', height: 380 }} className="rounded-lg overflow-hidden border border-slate-300">
      <MapContainer
        center={center}
        zoom={zoom}
        style={{ width: '100%', height: 380 }}
        zoomControl={true}
      >
        <TileLayer
          attribution='&copy; Esri'
          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
        />
        <FitMap />
        <FlyTo pos={flyToPosition} />
        <MapClickHandler onSelect={onLocationSelect} />
        {selectedPosition && <Marker position={selectedPosition} icon={markerIcon} />}
        {city?.zoneImage && (
          <ZoneImageLayer imagePath={city.zoneImage.imagePath} bounds={city.zoneImage.bounds} />
        )}
      </MapContainer>
    </div>
  );
}
