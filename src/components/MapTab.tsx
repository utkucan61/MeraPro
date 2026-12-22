import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  BookmarkPlus,
  Compass,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  X,
} from 'lucide-react';
import { fetchPointDepthM } from '../engine/api.ts';
import { BASIN_LABELS, detectBasin } from '../engine/basin.ts';
import type { Spot } from '../types/index.ts';

interface MapTabProps {
  activeSpot: Spot;
  favorites: Spot[];
  onSelectSpot: (spot: Spot) => void;
  onSaveFavorite: (spot: Spot) => void;
}

interface TappedPoint {
  lat: number;
  lon: number;
  loadingDepth: boolean;
  depthM: number | null;
}

const TILE_URLS = {
  satellite:
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  dark: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
  depth:
    'https://tiles.emodnet-bathymetry.eu/latest/mean_multicolour/web_mercator/{z}/{x}/{y}.png',
  seamark: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
  sst: 'https://wmts.marine.copernicus.eu/teroWmts/?service=WMTS&version=1.0.0&request=GetTile&format=image%2Fpng&layer=SST_GLO_SST_L4_NRT_OBSERVATIONS_010_001%2FMETOFFICE-GLO-SST-L4-NRT-OBS-SST-V2%2Fanalysed_sst&tilematrixset=EPSG:3857&tilematrix={z}&tilerow={y}&tilecol={x}',
  chl: 'https://wmts.marine.copernicus.eu/teroWmts/?service=WMTS&version=1.0.0&request=GetTile&format=image%2Fpng&layer=OCEANCOLOUR_GLO_BGC_L4_NRT_009_102%2Fcmems_obs-oc_glo_bgc-plankton_nrt_l4-gapfree-multi-4km_P1D_202311%2FCHL&tilematrixset=EPSG:3857&tilematrix={z}&tilerow={y}&tilecol={x}',
} as const;

export const MapTab: React.FC<MapTabProps> = ({
  activeSpot,
  favorites,
  onSelectSpot,
  onSaveFavorite,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const tapMarkerRef = useRef<maplibregl.Marker | null>(null);
  const activeMarkerRef = useRef<maplibregl.Marker | null>(null);
  const favMarkersRef = useRef<maplibregl.Marker[]>([]);

  const [baseLayer, setBaseLayer] = useState<'satellite' | 'dark'>('satellite');
  const [showDepth, setShowDepth] = useState(true);
  const [showSeamark, setShowSeamark] = useState(true);
  const [showSst, setShowSst] = useState(false);
  const [showChl, setShowChl] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [styleReady, setStyleReady] = useState(false);

  const [tapped, setTapped] = useState<TappedPoint | null>(null);
  const [saveName, setSaveName] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);

  // Initialize MapLibre instance
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      center: [activeSpot.lon, activeSpot.lat],
      zoom: 10.5,
      attributionControl: { compact: true },
      style: {
        version: 8,
        sources: {
          satellite: {
            type: 'raster',
            tiles: [TILE_URLS.satellite],
            tileSize: 256,
            maxzoom: 17,
            attribution: 'Esri World Imagery',
          },
          dark: {
            type: 'raster',
            tiles: [TILE_URLS.dark],
            tileSize: 256,
            maxzoom: 18,
            attribution: 'CartoDB / OSM',
          },
          depth: {
            type: 'raster',
            tiles: [TILE_URLS.depth],
            tileSize: 256,
            maxzoom: 12,
            attribution: 'EMODnet Bathymetry',
          },
          sst: {
            type: 'raster',
            tiles: [TILE_URLS.sst],
            tileSize: 256,
            maxzoom: 9,
            attribution: 'Copernicus Marine SST',
          },
          chl: {
            type: 'raster',
            tiles: [TILE_URLS.chl],
            tileSize: 256,
            maxzoom: 9,
            attribution: 'Copernicus Marine CHL',
          },
          seamark: {
            type: 'raster',
            tiles: [TILE_URLS.seamark],
            tileSize: 256,
            maxzoom: 18,
            attribution: 'OpenSeaMap',
          },
        },
        layers: [
          {
            id: 'base-satellite',
            type: 'raster',
            source: 'satellite',
            layout: { visibility: 'visible' },
          },
          {
            id: 'base-dark',
            type: 'raster',
            source: 'dark',
            layout: { visibility: 'none' },
          },
          {
            id: 'overlay-depth',
            type: 'raster',
            source: 'depth',
            paint: { 'raster-opacity': 0.58 },
            layout: { visibility: 'visible' },
          },
          {
            id: 'overlay-sst',
            type: 'raster',
            source: 'sst',
            paint: { 'raster-opacity': 0.65 },
            layout: { visibility: 'none' },
          },
          {
            id: 'overlay-chl',
            type: 'raster',
            source: 'chl',
            paint: { 'raster-opacity': 0.68 },
            layout: { visibility: 'none' },
          },
          {
            id: 'overlay-seamark',
            type: 'raster',
            source: 'seamark',
            paint: { 'raster-opacity': 0.9 },
            layout: { visibility: 'visible' },
          },
        ],
      },
    });

    map.on('load', () => {
      setStyleReady(true);
    });

    map.on('click', (e) => {
      const lat = Number(e.lngLat.lat.toFixed(5));
      const lon = Number(e.lngLat.lng.toFixed(5));

      if (tapMarkerRef.current) tapMarkerRef.current.remove();
      tapMarkerRef.current = new maplibregl.Marker({ color: '#f59e0b' })
        .setLngLat([lon, lat])
        .addTo(map);

      setShowSaveInput(false);
      setSaveName('');
      setTapped({ lat, lon, loadingDepth: true, depthM: null });

      fetchPointDepthM(lat, lon).then((depthM) => {
        setTapped((prev) =>
          prev && prev.lat === lat && prev.lon === lon
            ? { ...prev, loadingDepth: false, depthM }
            : prev
        );
      });
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      tapMarkerRef.current = null;
      activeMarkerRef.current = null;
      favMarkersRef.current = [];
    };
  }, []);

  // Sync active spot marker & camera
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (activeMarkerRef.current) activeMarkerRef.current.remove();
    activeMarkerRef.current = new maplibregl.Marker({ color: '#22d3ee' })
      .setLngLat([activeSpot.lon, activeSpot.lat])
      .addTo(map);

    map.flyTo({ center: [activeSpot.lon, activeSpot.lat], zoom: Math.max(map.getZoom(), 10), duration: 700 });
  }, [activeSpot.lat, activeSpot.lon]);

  // Sync favorite markers
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    favMarkersRef.current.forEach((m) => m.remove());
    favMarkersRef.current = favorites.map((fav) =>
      new maplibregl.Marker({ color: '#34d399', scale: 0.78 })
        .setLngLat([fav.lon, fav.lat])
        .addTo(map)
    );
  }, [favorites]);

  // Toggle layers dynamically without recreating map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    const setVis = (id: string, on: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      }
    };
    setVis('base-satellite', baseLayer === 'satellite');
    setVis('base-dark', baseLayer === 'dark');
    setVis('overlay-depth', showDepth);
    setVis('overlay-seamark', showSeamark);
    setVis('overlay-sst', showSst);
    setVis('overlay-chl', showChl);
  }, [styleReady, baseLayer, showDepth, showSeamark, showSst, showChl]);

  const handleUseTappedPoint = () => {
    if (!tapped) return;
    const hasDepth = tapped.depthM !== null;
    const basin = detectBasin(tapped.lat, tapped.lon, 'auto', hasDepth);
    const spot: Spot = {
      id: `point-${tapped.lat.toFixed(4)}-${tapped.lon.toFixed(4)}`,
      name: `Harita Noktası (${tapped.lat.toFixed(3)}, ${tapped.lon.toFixed(3)})`,
      regionLabel: BASIN_LABELS[basin],
      lat: tapped.lat,
      lon: tapped.lon,
      basin,
      waterMode: 'auto',
      knownDepthM: tapped.depthM,
    };
    onSelectSpot(spot);
    setTapped(null);
  };

  const handleSaveTappedSpot = () => {
    if (!tapped) return;
    const label = saveName.trim() || `Özel Mera (${tapped.lat.toFixed(2)}, ${tapped.lon.toFixed(2)})`;
    const hasDepth = tapped.depthM !== null;
    const basin = detectBasin(tapped.lat, tapped.lon, 'auto', hasDepth);
    const spot: Spot = {
      id: `fav-${Date.now()}`,
      name: label,
      regionLabel: BASIN_LABELS[basin],
      lat: tapped.lat,
      lon: tapped.lon,
      basin,
      waterMode: 'auto',
      knownDepthM: tapped.depthM,
      isFavorite: true,
    };
    onSaveFavorite(spot);
    onSelectSpot(spot);
    setShowSaveInput(false);
    setTapped(null);
  };

  return (
    <div className="relative w-full h-[calc(100vh-146px)] min-h-[420px] rounded-2xl overflow-hidden border border-slate-700/50">
      <div ref={containerRef} className="w-full h-full" />

      {/* Top Hint + Layer Drawer Button */}
      <div className="absolute top-3 left-3 right-3 flex items-start justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto bg-slate-950/85 backdrop-blur-md border border-slate-700/60 rounded-xl px-3 py-1.5 text-[11px] text-slate-200 max-w-[68%]">
          Derinlik ölçmek veya tahmin açmak için denizde herhangi bir noktaya dokun.
        </div>

        <button
          onClick={() => setLayersOpen((v) => !v)}
          className="pointer-events-auto bg-slate-950/90 backdrop-blur-md border border-cyan-500/40 text-cyan-300 rounded-xl px-3 py-2 text-xs font-semibold flex items-center gap-1.5 shadow-lg"
        >
          <Layers className="w-4 h-4" />
          Katmanlar
        </button>
      </div>

      {/* Expandable Layer Panel */}
      {layersOpen && (
        <div className="absolute top-14 right-3 w-64 bg-slate-950/95 backdrop-blur-md border border-slate-700/70 rounded-2xl p-3 space-y-2.5 shadow-2xl z-20 text-xs">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-200">Harita & Uydu Katmanları</span>
            <button onClick={() => setLayersOpen(false)} className="text-slate-400">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <button
              onClick={() => setBaseLayer('satellite')}
              className={`py-1.5 rounded-lg font-medium ${
                baseLayer === 'satellite'
                  ? 'bg-cyan-500 text-slate-950 font-bold'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              Uydu
            </button>
            <button
              onClick={() => setBaseLayer('dark')}
              className={`py-1.5 rounded-lg font-medium ${
                baseLayer === 'dark'
                  ? 'bg-cyan-500 text-slate-950 font-bold'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              Koyu Harita
            </button>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-slate-800">
            {[
              {
                label: 'EMODnet Derinlik (Batimetri)',
                checked: showDepth,
                toggle: () => setShowDepth((v) => !v),
              },
              {
                label: 'OpenSeaMap (Fener/Şamandıra)',
                checked: showSeamark,
                toggle: () => setShowSeamark((v) => !v),
              },
              {
                label: 'Copernicus Su Sıcaklığı (SST)',
                checked: showSst,
                toggle: () => setShowSst((v) => !v),
              },
              {
                label: 'Copernicus Klorofil (Plankton)',
                checked: showChl,
                toggle: () => setShowChl((v) => !v),
              },
            ].map((item) => (
              <label
                key={item.label}
                className="flex items-center justify-between gap-2 py-1 cursor-pointer"
              >
                <span className="text-slate-200">{item.label}</span>
                <input
                  type="checkbox"
                  checked={item.checked}
                  onChange={item.toggle}
                  className="accent-cyan-400 w-4 h-4"
                />
              </label>
            ))}
          </div>

          {showSst && (
            <p className="text-[10px] text-cyan-300/90 bg-cyan-950/40 rounded-lg p-2">
              SST katmanı sıcak–soğuk su kırılmalarını gösterir; haritayı biraz uzaklaştırdığında (z6–z9) en net görünür.
            </p>
          )}
        </div>
      )}

      {/* Tapped Point Depth & Action Sheet */}
      {tapped && (
        <div className="absolute bottom-9 left-3 right-3 bg-slate-950/95 backdrop-blur-md border border-cyan-500/40 rounded-2xl p-3.5 shadow-2xl z-20 space-y-2.5">
          <div className="flex items-start justify-between">
            <div>
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
                <MapPin className="w-3.5 h-3.5" />
                <span>
                  {tapped.lat.toFixed(4)}, {tapped.lon.toFixed(4)}
                </span>
              </div>
              <div className="text-sm font-bold text-white mt-1 flex items-center gap-2">
                {tapped.loadingDepth ? (
                  <span className="flex items-center gap-1.5 text-slate-300 text-xs">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> EMODnet derinliği ölçülüyor...
                  </span>
                ) : tapped.depthM !== null ? (
                  <>
                    <span>Yaklaşık Derinlik: {tapped.depthM} m</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-medium">
                      EMODnet
                    </span>
                  </>
                ) : (
                  <span className="text-slate-300 text-xs">
                    Kara veya çok sığ kıyı (~0–1 m / iç su)
                  </span>
                )}
              </div>
            </div>
            <button onClick={() => setTapped(null)} className="text-slate-400 p-1">
              <X className="w-4 h-4" />
            </button>
          </div>

          {showSaveInput ? (
            <div className="flex gap-2">
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder="Mera adı (örn. Gizli Burun)"
                className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-cyan-400"
              />
              <button
                onClick={handleSaveTappedSpot}
                className="px-3.5 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs"
              >
                Kaydet
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={handleUseTappedPoint}
                className="py-2 px-3 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <Compass className="w-3.5 h-3.5" /> Tahmini Aç
              </button>
              <button
                onClick={() => setShowSaveInput(true)}
                className="py-2 px-3 rounded-xl bg-slate-800 border border-slate-600 text-slate-100 font-semibold text-xs flex items-center justify-center gap-1.5"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-emerald-400" /> Mera Kaydet
              </button>
            </div>
          )}
        </div>
      )}

      {/* Navigation Disclaimer Bar */}
      <div className="absolute bottom-1.5 left-2 right-2 pointer-events-none flex justify-center">
        <div className="bg-slate-950/80 text-[10px] text-slate-400 px-2.5 py-0.5 rounded-full border border-slate-800 flex items-center gap-1">
          <Navigation className="w-2.5 h-2.5 text-amber-400 shrink-0" />
          <span>Yaklaşık planlama haritasıdır (~115 m ızgara); deniz seyrüseferi için kullanılamaz.</span>
        </div>
      </div>
    </div>
  );
};
