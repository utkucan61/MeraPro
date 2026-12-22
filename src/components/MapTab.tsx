import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  BookmarkPlus,
  Compass,
  ExternalLink,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  X,
} from 'lucide-react';
import { fetchPointDepthM, reverseGeocodeTurkish } from '../engine/api.ts';
import { BASIN_LABELS, detectBasin } from '../engine/basin.ts';
import { triggerHaptic } from '../utils/haptics.ts';
import type { Spot } from '../types/index.ts';

interface MapTabProps {
  visible: boolean;
  activeSpot: Spot;
  favorites: Spot[];
  onSelectSpot: (spot: Spot) => void;
  onSaveFavorite: (spot: Spot) => void;
}

type BaseMapMode = 'satellite' | 'osm' | 'dark';

interface TappedPoint {
  lat: number;
  lon: number;
  loading: boolean;
  depthM: number | null;
  placeName: string | null;
  regionLabel: string | null;
}

const TILE_URLS = {
  satellite:
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  esriLabels:
    'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  osm: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  dark: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
  darkLabels: 'https://basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}.png',
  depth:
    'https://tiles.emodnet-bathymetry.eu/latest/mean_multicolour/web_mercator/{z}/{x}/{y}.png',
  seamark: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
  sst: 'https://wmts.marine.copernicus.eu/teroWmts/?service=WMTS&version=1.0.0&request=GetTile&format=image%2Fpng&layer=SST_GLO_SST_L4_NRT_OBSERVATIONS_010_001%2FMETOFFICE-GLO-SST-L4-NRT-OBS-SST-V2%2Fanalysed_sst&tilematrixset=EPSG:3857&tilematrix={z}&tilerow={y}&tilecol={x}',
  chl: 'https://wmts.marine.copernicus.eu/teroWmts/?service=WMTS&version=1.0.0&request=GetTile&format=image%2Fpng&layer=OCEANCOLOUR_GLO_BGC_L4_NRT_009_102%2Fcmems_obs-oc_glo_bgc-plankton_nrt_l4-gapfree-multi-4km_P1D_202311%2FCHL&tilematrixset=EPSG:3857&tilematrix={z}&tilerow={y}&tilecol={x}',
} as const;

export const MapTab: React.FC<MapTabProps> = ({
  visible,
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

  const [baseLayer, setBaseLayer] = useState<BaseMapMode>('satellite');
  const [showLabels, setShowLabels] = useState(true);
  const [showDepth, setShowDepth] = useState(true);
  const [showSeamark, setShowSeamark] = useState(true);
  const [showSst, setShowSst] = useState(false);
  const [showChl, setShowChl] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [styleReady, setStyleReady] = useState(false);

  const [tapped, setTapped] = useState<TappedPoint | null>(null);
  const [saveName, setSaveName] = useState('');
  const [showSaveInput, setShowSaveInput] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      center: [activeSpot.lon, activeSpot.lat],
      zoom: 11,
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
          osm: {
            type: 'raster',
            tiles: [TILE_URLS.osm],
            tileSize: 256,
            maxzoom: 18,
            attribution: '© OpenStreetMap',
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
          esriLabels: {
            type: 'raster',
            tiles: [TILE_URLS.esriLabels],
            tileSize: 256,
            maxzoom: 16,
            attribution: 'Esri Yer İsimleri',
          },
          darkLabels: {
            type: 'raster',
            tiles: [TILE_URLS.darkLabels],
            tileSize: 256,
            maxzoom: 18,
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
            id: 'base-osm',
            type: 'raster',
            source: 'osm',
            layout: { visibility: 'none' },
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
            paint: { 'raster-opacity': 0.54 },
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
            paint: { 'raster-opacity': 0.88 },
            layout: { visibility: 'visible' },
          },
          {
            id: 'overlay-esri-labels',
            type: 'raster',
            source: 'esriLabels',
            paint: { 'raster-opacity': 0.95 },
            layout: { visibility: 'visible' },
          },
          {
            id: 'overlay-dark-labels',
            type: 'raster',
            source: 'darkLabels',
            paint: { 'raster-opacity': 0.95 },
            layout: { visibility: 'none' },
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
      setTapped({
        lat,
        lon,
        loading: true,
        depthM: null,
        placeName: null,
        regionLabel: null,
      });

      Promise.all([
        fetchPointDepthM(lat, lon),
        reverseGeocodeTurkish(lat, lon),
      ]).then(([depthM, geo]) => {
        setTapped((prev) =>
          prev && prev.lat === lat && prev.lon === lon
            ? {
                ...prev,
                loading: false,
                depthM,
                placeName: geo.name,
                regionLabel: geo.regionLabel,
              }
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

  // Resize cleanly when returning to the cached MapTab without re-downloading tiles
  useEffect(() => {
    if (visible && mapRef.current) {
      requestAnimationFrame(() => {
        mapRef.current?.resize();
      });
    }
  }, [visible]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (activeMarkerRef.current) activeMarkerRef.current.remove();
    activeMarkerRef.current = new maplibregl.Marker({ color: '#22d3ee' })
      .setLngLat([activeSpot.lon, activeSpot.lat])
      .addTo(map);

    map.flyTo({
      center: [activeSpot.lon, activeSpot.lat],
      zoom: Math.max(map.getZoom(), 10.5),
      duration: 650,
    });
  }, [activeSpot.lat, activeSpot.lon]);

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

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReady) return;
    const setVis = (id: string, on: boolean) => {
      if (map.getLayer(id)) {
        map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
      }
    };
    setVis('base-satellite', baseLayer === 'satellite');
    setVis('base-osm', baseLayer === 'osm');
    setVis('base-dark', baseLayer === 'dark');
    setVis('overlay-esri-labels', baseLayer === 'satellite' && showLabels);
    setVis('overlay-dark-labels', baseLayer === 'dark' && showLabels);
    setVis('overlay-depth', showDepth);
    setVis('overlay-seamark', showSeamark);
    setVis('overlay-sst', showSst);
    setVis('overlay-chl', showChl);
  }, [styleReady, baseLayer, showLabels, showDepth, showSeamark, showSst, showChl]);

  const handleUseTappedPoint = () => {
    if (!tapped) return;
    const hasDepth = tapped.depthM !== null;
    const basin = detectBasin(tapped.lat, tapped.lon, 'auto', hasDepth);
    const spot: Spot = {
      id: `point-${tapped.lat.toFixed(4)}-${tapped.lon.toFixed(4)}`,
      name: tapped.placeName || `Harita Noktası (${tapped.lat.toFixed(3)}, ${tapped.lon.toFixed(3)})`,
      regionLabel: tapped.regionLabel || BASIN_LABELS[basin],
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
    const label =
      saveName.trim() ||
      tapped.placeName ||
      `Özel Mera (${tapped.lat.toFixed(2)}, ${tapped.lon.toFixed(2)})`;
    const hasDepth = tapped.depthM !== null;
    const basin = detectBasin(tapped.lat, tapped.lon, 'auto', hasDepth);
    const spot: Spot = {
      id: `fav-${Date.now()}`,
      name: label,
      regionLabel: tapped.regionLabel || BASIN_LABELS[basin],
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
    <div className="relative w-full h-[calc(100vh-146px)] min-h-[430px] rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
      <div ref={containerRef} className="w-full h-full" />

      {/* Top Quick Base Switcher + Layers Button */}
      <div className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto flex bg-slate-950/90 backdrop-blur-md border border-slate-700/60 rounded-xl p-1 gap-1 text-[11px]">
          {(
            [
              ['satellite', 'Uydu'],
              ['osm', 'Güncel OSM'],
              ['dark', 'Koyu'],
            ] as const
          ).map(([mode, lbl]) => (
            <button
              key={mode}
              onClick={() => setBaseLayer(mode)}
              className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                baseLayer === mode ? 'mp-accent-btn' : 'text-slate-300'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <button
          onClick={() => setLayersOpen((v) => !v)}
          className="pointer-events-auto bg-slate-950/90 backdrop-blur-md border border-[var(--border-accent)] text-[var(--accent)] rounded-xl px-3 py-2 text-xs font-bold flex items-center gap-1.5 shadow-lg"
        >
          <Layers className="w-4 h-4" />
          Katmanlar
        </button>
      </div>

      {/* Expandable Marine Overlay Panel */}
      {layersOpen && (
        <div className="absolute top-14 right-3 w-64 bg-slate-950/95 backdrop-blur-md border border-slate-700/70 rounded-2xl p-3 space-y-2 shadow-2xl z-20 text-xs animate-modal-up">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-200">Deniz & İsim Katmanları</span>
            <button onClick={() => setLayersOpen(false)} className="text-slate-400">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-slate-800">
            {[
              {
                label: 'İl / İlçe / Yer İsimleri',
                checked: showLabels,
                toggle: () => setShowLabels((v) => !v),
              },
              {
                label: 'EMODnet Derinlik (Batimetri)',
                checked: showDepth,
                toggle: () => setShowDepth((v) => !v),
              },
              {
                label: 'OpenSeaMap (Fener / Şamandıra)',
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

          {(showSst || showChl) && (
            <p className="text-[10px] text-cyan-300/90 bg-cyan-950/40 rounded-lg p-2">
              Copernicus SST ve Klorofil uydu katmanları haritayı biraz uzaklaştırdığında en net görünür.
            </p>
          )}
        </div>
      )}

      {/* Tapped Point Depth & Place Sheet */}
      {tapped && (
        <div className="absolute bottom-9 left-3 right-3 bg-slate-950/95 backdrop-blur-md border border-[var(--border-accent)] rounded-2xl p-3.5 shadow-2xl z-20 space-y-2.5 animate-modal-up">
          <div className="flex items-start justify-between">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300 truncate">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">
                  {tapped.placeName ?? `${tapped.lat.toFixed(4)}, ${tapped.lon.toFixed(4)}`}
                </span>
              </div>
              <div className="text-sm font-bold text-white mt-1 flex items-center gap-2">
                {tapped.loading ? (
                  <span className="flex items-center gap-1.5 text-slate-300 text-xs">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> İlçe & derinlik sorgulanıyor...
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
                    Kıyı şeridi / Çok sığ (~0–1 m veya iç su)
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
                placeholder={tapped.placeName ?? 'Mera adı (örn. Akçaabat Mendirek)'}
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
            <div className="grid grid-cols-3 gap-1.5">
              <button
                onClick={() => {
                  triggerHaptic('medium');
                  handleUseTappedPoint();
                }}
                className="py-2 px-2 rounded-xl mp-accent-btn text-[11px] flex items-center justify-center gap-1"
              >
                <Compass className="w-3.5 h-3.5 shrink-0" /> Tahmin
              </button>
              <button
                onClick={() => {
                  triggerHaptic('light');
                  setShowSaveInput(true);
                }}
                className="py-2 px-2 rounded-xl bg-slate-800 border border-slate-600 text-slate-100 font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> Kaydet
              </button>
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${tapped.lat.toFixed(
                  5
                )},${tapped.lon.toFixed(5)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => triggerHaptic('light')}
                className="py-2 px-2 rounded-xl bg-slate-800 border border-slate-600 text-amber-300 font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <ExternalLink className="w-3.5 h-3.5 shrink-0" /> Yol Tarifi
              </a>
            </div>
          )}
        </div>
      )}

      {/* Navigation Disclaimer */}
      <div className="absolute bottom-1.5 left-2 right-2 pointer-events-none flex justify-center">
        <div className="bg-slate-950/80 text-[10px] text-slate-400 px-2.5 py-0.5 rounded-full border border-slate-800 flex items-center gap-1">
          <Navigation className="w-2.5 h-2.5 text-amber-400 shrink-0" />
          <span>Planlama haritasıdır; kıyı derinliği yaklaşıktır, seyrüsefer için kullanılmaz.</span>
        </div>
      </div>
    </div>
  );
};
