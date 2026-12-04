import L from 'leaflet';
import { useEffect, useRef } from 'react';

export interface MapMarkerItem {
  id: string;
  label: string;
  x: number;
  y: number;
  color: string;
}

interface RustMapCanvasProps {
  mapSize: number;
  oceanMargin?: number;
  imageUrl?: string | null;
  mapOpacity?: number;
  showGrid?: boolean;
  gridOpacity?: number;
  markers: MapMarkerItem[];
}

function columnLabel(idx: number): string {
  if (idx < 26) return String.fromCharCode(65 + idx);
  return String.fromCharCode(65 + Math.floor(idx / 26) - 1) + String.fromCharCode(65 + (idx % 26));
}

export function RustMapCanvas({
  mapSize,
  oceanMargin = 0,
  imageUrl,
  mapOpacity = 1,
  showGrid = true,
  gridOpacity = 0.35,
  markers,
}: RustMapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const overlayRef = useRef<L.ImageOverlay | null>(null);
  const gridLayerRef = useRef<L.LayerGroup | null>(null);
  const layerMapRef = useRef<Map<string, L.CircleMarker>>(new Map());

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const half = mapSize / 2;
    const extent = half + oceanMargin;
    const bounds: L.LatLngBoundsExpression = [
      [-extent, -extent],
      [extent, extent],
    ];

    const map = L.map(containerRef.current, {
      crs: L.CRS.Simple,
      preferCanvas: true,
      minZoom: -4,
      maxZoom: 2,
      zoomSnap: 0.25,
      zoomDelta: 0.5,
      maxBounds: L.latLngBounds(bounds).pad(0.15),
      maxBoundsViscosity: 0.8,
      zoomControl: false,
      attributionControl: false,
    });

    map.fitBounds(bounds);
    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
      gridLayerRef.current = null;
      layerMapRef.current.clear();
    };
  }, [mapSize, oceanMargin]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (overlayRef.current) {
      overlayRef.current.remove();
      overlayRef.current = null;
    }

    if (imageUrl) {
      const extent = mapSize / 2 + oceanMargin;
      overlayRef.current = L.imageOverlay(
        imageUrl,
        [
          [-extent, -extent],
          [extent, extent],
        ],
        { interactive: false, opacity: mapOpacity },
      ).addTo(map);
    }
  }, [imageUrl, mapSize, oceanMargin]);

  useEffect(() => {
    overlayRef.current?.setOpacity(mapOpacity);
  }, [mapOpacity]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (gridLayerRef.current) {
      gridLayerRef.current.remove();
      gridLayerRef.current = null;
    }

    if (!showGrid || gridOpacity <= 0) return;

    const group = L.layerGroup();
    const half = mapSize / 2;
    const cellSize = 146.28571428571428; // Rust official grid cell size in meters
    const cols = Math.floor(mapSize / cellSize);

    for (let i = 0; i <= cols; i++) {
      const pos = -half + i * cellSize;
      L.polyline(
        [
          [-half, pos],
          [half, pos],
        ],
        { color: '#ffffff', opacity: gridOpacity * 0.6, weight: 1, interactive: false },
      ).addTo(group);
      L.polyline(
        [
          [pos, -half],
          [pos, half],
        ],
        { color: '#ffffff', opacity: gridOpacity * 0.6, weight: 1, interactive: false },
      ).addTo(group);
    }

    const labelStep = (containerRef.current?.clientWidth ?? 600) < 460 ? 2 : 1;
    for (let col = 0; col < cols; col += labelStep) {
      for (let row = 0; row < cols; row += labelStep) {
        const x = -half + col * cellSize + cellSize * 0.14;
        const y = half - row * cellSize - cellSize * 0.18;
        L.marker([y, x], {
          interactive: false,
          icon: L.divIcon({
            className: 'rust-grid-label',
            html: `<span style="color:rgba(255,255,255,${Math.min(1, gridOpacity + 0.15).toFixed(2)});font-size:9px;font-family:monospace;text-shadow:0 1px 2px rgba(0,0,0,.85);">${columnLabel(col)}${row}</span>`,
            iconSize: [24, 12],
          }),
        }).addTo(group);
      }
    }

    group.addTo(map);
    gridLayerRef.current = group;
  }, [mapSize, oceanMargin, showGrid, gridOpacity]);

  // Direct Leaflet layer mutation by entity id (avoids full React tree re-renders)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const seen = new Set<string>();
    for (const m of markers) {
      seen.add(m.id);
      const existing = layerMapRef.current.get(m.id);
      if (existing) {
        existing.setLatLng([m.y, m.x]);
      } else {
        const circle = L.circleMarker([m.y, m.x], {
          radius: 7,
          color: m.color,
          fillColor: m.color,
          fillOpacity: 0.85,
          weight: 2,
        })
          .bindTooltip(m.label)
          .addTo(map);
        layerMapRef.current.set(m.id, circle);
      }
    }

    for (const [id, layer] of layerMapRef.current) {
      if (!seen.has(id)) {
        layer.remove();
        layerMapRef.current.delete(id);
      }
    }
  }, [markers]);

  return <div ref={containerRef} className="h-full w-full rounded-xl bg-app-surface" style={{ backgroundColor: '#0b1622' }} />;
}
