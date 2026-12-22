import React, { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import {
  BookmarkPlus,
  Camera,
  Compass,
  ExternalLink,
  Fish,
  Layers,
  Loader2,
  MapPin,
  Navigation,
  Ruler,
  Satellite,
  X,
} from 'lucide-react';
import { findNearestTurkishDistrict } from '../data/districts.ts';
import { SPECIES_DATABASE, isSpeciesClosedOnDate } from '../data/species.ts';
import { fetchPointDepthM, reverseGeocodeTurkish } from '../engine/api.ts';
import { SUBSTRATE_LABELS } from '../engine/baitMatcher.ts';
import { BASIN_LABELS, detectBasin } from '../engine/basin.ts';
import { scoreSpeciesAtHour } from '../engine/scoring.ts';
import { triggerHaptic } from '../utils/haptics.ts';
import type { BasinId, HourlyCondition, Spot, SubstrateType } from '../types/index.ts';

interface MapTabProps {
  visible: boolean;
  activeSpot: Spot;
  activeBasin?: BasinId | null;
  favorites: Spot[];
  liveWind?: { speedKmh: number; dirDeg: number; roseTr: string } | null;
  liveHour?: HourlyCondition | null;
  onSelectSpot: (spot: Spot) => void;
  onSaveFavorite: (spot: Spot) => void;
}

type BaseMapMode = 'satellite' | 'street' | 'dark';

interface TappedPoint {
  lat: number;
  lon: number;
  loading: boolean;
  depthM: number | null;
  placeName: string | null;
  regionLabel: string | null;
}

interface RulerState {
  start: { lat: number; lon: number } | null;
  end: { lat: number; lon: number } | null;
}

const TILE_URLS = {
  satellite:
    'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
  s2_2025:
    'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2025_3857/default/GoogleMapsCompatible/{z}/{y}/{x}.jpg',
  esriLabels:
    'https://server.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
  street: 'https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png',
  dark: 'https://basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
  darkLabels: 'https://basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}.png',
  depth:
    'https://tiles.emodnet-bathymetry.eu/latest/mean_multicolour/web_mercator/{z}/{x}/{y}.png',
  seamark: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
  sst: 'https://wmts.marine.copernicus.eu/teroWmts/?service=WMTS&version=1.0.0&request=GetTile&format=image%2Fpng&layer=SST_GLO_SST_L4_NRT_OBSERVATIONS_010_001%2FMETOFFICE-GLO-SST-L4-NRT-OBS-SST-V2%2Fanalysed_sst&tilematrixset=EPSG:3857&tilematrix={z}&tilerow={y}&tilecol={x}',
  chl: 'https://wmts.marine.copernicus.eu/teroWmts/?service=WMTS&version=1.0.0&request=GetTile&format=image%2Fpng&layer=OCEANCOLOUR_GLO_BGC_L4_NRT_009_102%2Fcmems_obs-oc_glo_bgc-plankton_nrt_l4-gapfree-multi-4km_P1D_202311%2FCHL&tilematrixset=EPSG:3857&tilematrix={z}&tilerow={y}&tilecol={x}',
} as const;

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingDegrees(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δλ = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

/** Compresses a chosen camera/gallery photo into a lightweight ~30KB JPEG Data URL for local storage */
async function compressImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxW = 480;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas error'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.65));
      };
      img.onerror = () => reject(new Error('Image load error'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('File read error'));
    reader.readAsDataURL(file);
  });
}

export const MapTab: React.FC<MapTabProps> = ({
  visible,
  activeSpot,
  activeBasin,
  favorites,
  liveWind,
  liveHour,
  onSelectSpot,
  onSaveFavorite,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const tapMarkerRef = useRef<maplibregl.Marker | null>(null);
  const activeMarkerRef = useRef<maplibregl.Marker | null>(null);
  const favMarkersRef = useRef<maplibregl.Marker[]>([]);
  const rulerMarkersRef = useRef<maplibregl.Marker[]>([]);

  const [baseLayer, setBaseLayer] = useState<BaseMapMode>('satellite');
  const [showLabels, setShowLabels] = useState(true);
  const [showS2Overlay, setShowS2Overlay] = useState(false);
  const [showDepth, setShowDepth] = useState(true);
  const [showSeamark, setShowSeamark] = useState(true);
  const [showSst, setShowSst] = useState(false);
  const [showChl, setShowChl] = useState(false);
  const [layersOpen, setLayersOpen] = useState(false);
  const [styleReady, setStyleReady] = useState(false);

  // Casting Distance & Wind Angle Ruler Mode
  const [rulerMode, setRulerMode] = useState(false);
  const rulerModeRef = useRef(false);
  rulerModeRef.current = rulerMode;
  const [ruler, setRuler] = useState<RulerState>({ start: null, end: null });

  // Tapped Point & Custom Mera Card Form
  const [tapped, setTapped] = useState<TappedPoint | null>(null);
  const [showSaveForm, setShowSaveForm] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveSubstrate, setSaveSubstrate] = useState<SubstrateType>('sandy');
  const [saveUserDepth, setSaveUserDepth] = useState('');
  const [savePhoto, setSavePhoto] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      center: [activeSpot.lon, activeSpot.lat],
      zoom: 12,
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
          s2_2025: {
            type: 'raster',
            tiles: [TILE_URLS.s2_2025],
            tileSize: 256,
            maxzoom: 14,
            attribution: 'ESA Sentinel-2 2025 (EOX)',
          },
          street: {
            type: 'raster',
            tiles: [TILE_URLS.street],
            tileSize: 256,
            maxzoom: 19,
            attribution: '© CartoDB / OSM',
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
            attribution: 'Copernicus SST',
          },
          chl: {
            type: 'raster',
            tiles: [TILE_URLS.chl],
            tileSize: 256,
            maxzoom: 9,
            attribution: 'Copernicus CHL',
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
          rulerLine: {
            type: 'geojson',
            data: { type: 'FeatureCollection', features: [] },
          },
        },
        layers: [
          { id: 'base-satellite', type: 'raster', source: 'satellite', layout: { visibility: 'visible' } },
          { id: 'base-street', type: 'raster', source: 'street', layout: { visibility: 'none' } },
          { id: 'base-dark', type: 'raster', source: 'dark', layout: { visibility: 'none' } },
          { id: 'overlay-s2-2025', type: 'raster', source: 's2_2025', paint: { 'raster-opacity': 0.92 }, layout: { visibility: 'none' } },
          { id: 'overlay-depth', type: 'raster', source: 'depth', paint: { 'raster-opacity': 0.5 }, layout: { visibility: 'visible' } },
          { id: 'overlay-sst', type: 'raster', source: 'sst', paint: { 'raster-opacity': 0.65 }, layout: { visibility: 'none' } },
          { id: 'overlay-chl', type: 'raster', source: 'chl', paint: { 'raster-opacity': 0.68 }, layout: { visibility: 'none' } },
          { id: 'overlay-seamark', type: 'raster', source: 'seamark', paint: { 'raster-opacity': 0.88 }, layout: { visibility: 'visible' } },
          { id: 'overlay-esri-labels', type: 'raster', source: 'esriLabels', paint: { 'raster-opacity': 0.95 }, layout: { visibility: 'visible' } },
          { id: 'overlay-dark-labels', type: 'raster', source: 'darkLabels', paint: { 'raster-opacity': 0.95 }, layout: { visibility: 'none' } },
          {
            id: 'ruler-line-layer',
            type: 'line',
            source: 'rulerLine',
            paint: {
              'line-color': '#22d3ee',
              'line-width': 3.5,
              'line-dasharray': [2, 1.5],
            },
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
      triggerHaptic('light');

      // Casting Ruler Mode: pick Point A (stand) -> Point B (cast landing)
      if (rulerModeRef.current) {
        setRuler((prev) => {
          if (!prev.start || (prev.start && prev.end)) {
            return { start: { lat, lon }, end: null };
          }
          return { start: prev.start, end: { lat, lon } };
        });
        return;
      }

      if (tapMarkerRef.current) tapMarkerRef.current.remove();
      tapMarkerRef.current = new maplibregl.Marker({ color: '#f59e0b' })
        .setLngLat([lon, lat])
        .addTo(map);

      setShowSaveForm(false);
      setSaveName('');
      setSaveUserDepth('');
      setSavePhoto(undefined);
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
      rulerMarkersRef.current = [];
    };
  }, []);

  // Sync ruler markers & glowing GeoJSON line
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    rulerMarkersRef.current.forEach((m) => m.remove());
    rulerMarkersRef.current = [];

    if (ruler.start) {
      rulerMarkersRef.current.push(
        new maplibregl.Marker({ color: '#34d399', scale: 0.85 })
          .setLngLat([ruler.start.lon, ruler.start.lat])
          .addTo(map)
      );
    }
    if (ruler.end) {
      rulerMarkersRef.current.push(
        new maplibregl.Marker({ color: '#22d3ee', scale: 0.85 })
          .setLngLat([ruler.end.lon, ruler.end.lat])
          .addTo(map)
      );
    }

    if (styleReady) {
      const src = map.getSource('rulerLine') as maplibregl.GeoJSONSource | undefined;
      if (src) {
        src.setData(
          ruler.start && ruler.end
            ? {
                type: 'FeatureCollection',
                features: [
                  {
                    type: 'Feature',
                    properties: {},
                    geometry: {
                      type: 'LineString',
                      coordinates: [
                        [ruler.start.lon, ruler.start.lat],
                        [ruler.end.lon, ruler.end.lat],
                      ],
                    },
                  },
                ],
              }
            : { type: 'FeatureCollection', features: [] }
        );
      }
    }
  }, [ruler, styleReady]);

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
      zoom: Math.max(map.getZoom(), 11.5),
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
    setVis('base-street', baseLayer === 'street');
    setVis('base-dark', baseLayer === 'dark');
    setVis('overlay-s2-2025', showS2Overlay);
    setVis('overlay-esri-labels', baseLayer === 'satellite' && showLabels);
    setVis('overlay-dark-labels', baseLayer === 'dark' && showLabels);
    setVis('overlay-depth', showDepth);
    setVis('overlay-seamark', showSeamark);
    setVis('overlay-sst', showSst);
    setVis('overlay-chl', showChl);
  }, [styleReady, baseLayer, showS2Overlay, showLabels, showDepth, showSeamark, showSst, showChl]);

  const resolveTappedBasin = (pt: TappedPoint): BasinId => {
    if (pt.depthM !== null) {
      return detectBasin(pt.lat, pt.lon, 'auto', true);
    }
    const nearest = findNearestTurkishDistrict(pt.lat, pt.lon);
    if (nearest.district.waterMode === 'freshwater') {
      return 'freshwater';
    }
    return detectBasin(pt.lat, pt.lon, 'auto', true);
  };

  /** Smooth 0..1 habitat depth compatibility helper for regional preview */
  const depthFitForRange = (depthM: number | null, range: [number, number, number, number]): number => {
    if (depthM === null || depthM < 2.5) return 0.88;
    const [minOk, optMin, optMax, maxOk] = range;
    if (depthM >= optMin && depthM <= optMax) return 1.0;
    if (depthM < optMin) {
      const span = Math.max(0.5, optMin - minOk);
      return Math.exp(-0.5 * Math.pow((optMin - depthM) / span, 2));
    }
    const span = Math.max(2, maxOk - optMax);
    return Math.exp(-0.5 * Math.pow((depthM - optMax) / span, 2));
  };

  // Scientifically honest zone + depth-aware species preview (only rendered after depth resolves -> zero flicker!)
  const tappedPreview = (() => {
    if (!tapped || tapped.loading) return null;
    const basin = resolveTappedBasin(tapped);
    const nowDate = new Date();
    const monthIdx = nowDate.getMonth();
    const depth = tapped.depthM !== null && tapped.depthM >= 2.5 ? tapped.depthM : null;

    // Zone 3: Deep Open Sea (> 130 m) — Black Sea is anoxic below ~150 m; other seas are offshore deep trenches
    if (basin !== 'freshwater' && depth !== null && depth > 130) {
      const deepNote =
        basin === 'black_sea' && depth >= 150
          ? `Karadeniz’de 150 m altı hidrojen sülfür nedeniyle oksijensizdir; dip balığı yaşamaz. Sadece üst 0–40 m yüzeyde mevsimlik göçmen sürüler (Palamut, Lüfer, Hamsi) geçer.`
          : `Açık deniz derin çukuru (~${Math.round(depth)} m). Kıyı olta menzili dışındadır; kıyı balıkları için sahil hattına dokun.`;
      return {
        basin,
        basinLabel: BASIN_LABELS[basin],
        zoneType: 'deep' as const,
        zoneTitle: 'Derin Açık Deniz • Kıyı Menzili Dışı',
        deepNote,
        topFish: [] as { name: string; score: number; boatOnly: boolean }[],
      };
    }

    // Zone 2: Mid-Offshore / Boat Band (15 m .. 130 m) vs Zone 1: Shore / Shallow Coastal (< 15 m)
    const isBoatZone = basin !== 'freshwater' && depth !== null && depth >= 15;
    const resolvedActiveBasin = activeBasin ?? activeSpot.basin ?? null;
    const canUseLiveHour = Boolean(liveHour && resolvedActiveBasin === basin);

    const candidates = SPECIES_DATABASE.filter((sp) => {
      if ((sp.basins[basin] ?? 0) < 0.35) return false;
      // On shore (<15m) show shore species; in offshore boat depths (15..130m) allow pelagic/deep species too!
      if (!isBoatZone && sp.boatPrimary) return false;
      return true;
    });

    const scored = candidates
      .filter((sp) => !isSpeciesClosedOnDate(sp, nowDate).closed)
      .map((sp) => {
        const dFit = depthFitForRange(depth, sp.depthRangeM);
        if (canUseLiveHour && liveHour) {
          const s = scoreSpeciesAtHour(sp, liveHour, basin, depth, []);
          return { name: sp.nameTr, score: s.score, dFit, boatOnly: Boolean(sp.boatPrimary) };
        }
        const basinW = sp.basins[basin] ?? 0.5;
        const seasonW = sp.monthlyWeight[monthIdx];
        const rawApprox = (basinW * 0.45 + seasonW * 0.35 + dFit * 0.2) * 88;
        const gated = depth !== null ? rawApprox * (0.2 + 0.8 * Math.pow(dFit, 0.72)) : rawApprox;
        return {
          name: sp.nameTr,
          score: Math.max(8, Math.min(92, Math.round(gated))),
          dFit,
          boatOnly: Boolean(sp.boatPrimary),
        };
      })
      .filter((item) => item.dFit >= 0.18 && item.score >= 24)
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);

    return {
      basin,
      basinLabel: BASIN_LABELS[basin],
      zoneType: isBoatZone ? ('boat' as const) : ('shore' as const),
      zoneTitle: isBoatZone
        ? `Açık Su / Tekne Bandı (~${depth} m) — Bu Derinlikte Olası Türler`
        : 'Bu Kıyı & Derinlik Bandında Olası Türler',
      deepNote: null as string | null,
      topFish: scored,
    };
  })();

  // Casting Ruler Wind Angle & Distance Calculation
  const rulerStats = (() => {
    if (!ruler.start || !ruler.end) return null;
    const distM = Math.round(
      haversineMeters(ruler.start.lat, ruler.start.lon, ruler.end.lat, ruler.end.lon)
    );
    const castBearing = Math.round(
      bearingDegrees(ruler.start.lat, ruler.start.lon, ruler.end.lat, ruler.end.lon)
    );
    let windAdvice = 'Canlı rüzgâr bilgisi bekleniyor.';
    if (liveWind) {
      // Wind blows FROM liveWind.dirDeg -> TO (dirDeg + 180)
      const windToDeg = (liveWind.dirDeg + 180) % 360;
      let diff = Math.abs(castBearing - windToDeg);
      if (diff > 180) diff = 360 - diff;
      if (diff <= 45) {
        windAdvice = `${liveWind.roseTr} (${Math.round(liveWind.speedKmh)} km/s) tam arkandan itiyor — atış mesafen uzar!`;
      } else if (diff >= 135) {
        windAdvice = `${liveWind.roseTr} (${Math.round(liveWind.speedKmh)} km/s) tam karşıdan vuruyor — daha ağır kurşun/aerodinamik sahte seç.`;
      } else {
        windAdvice = `${liveWind.roseTr} (${Math.round(liveWind.speedKmh)} km/s) ${Math.round(diff)}° yandan esiyor — atış sonrası kamış ucunu suya yakın tut.`;
      }
    }
    return { distM, castBearing, windAdvice };
  })();

  const handleUseTappedPoint = () => {
    if (!tapped) return;
    const basin = resolveTappedBasin(tapped);
    const spot: Spot = {
      id: `point-${tapped.lat.toFixed(4)}-${tapped.lon.toFixed(4)}`,
      name: tapped.placeName || BASIN_LABELS[basin],
      regionLabel: tapped.regionLabel || BASIN_LABELS[basin],
      lat: tapped.lat,
      lon: tapped.lon,
      basin,
      waterMode: basin === 'freshwater' ? 'freshwater' : 'auto',
      knownDepthM: tapped.depthM && tapped.depthM >= 2.5 ? tapped.depthM : null,
    };
    onSelectSpot(spot);
    setTapped(null);
  };

  const handleSaveTappedSpot = () => {
    if (!tapped) return;
    triggerHaptic('success');
    const label = saveName.trim() || tapped.placeName || 'Özel Kıyı Merası';
    const basin = resolveTappedBasin(tapped);
    const parsedUserDepth = saveUserDepth ? Number(saveUserDepth) : null;
    const spot: Spot = {
      id: `fav-${Date.now()}`,
      name: label,
      regionLabel: tapped.regionLabel || BASIN_LABELS[basin],
      lat: tapped.lat,
      lon: tapped.lon,
      basin,
      waterMode: basin === 'freshwater' ? 'freshwater' : 'auto',
      knownDepthM: tapped.depthM && tapped.depthM >= 2.5 ? tapped.depthM : null,
      userDepthM: parsedUserDepth && parsedUserDepth > 0 ? parsedUserDepth : null,
      substrate: saveSubstrate,
      photoDataUrl: savePhoto,
      isFavorite: true,
    };
    onSaveFavorite(spot);
    onSelectSpot(spot);
    setShowSaveForm(false);
    setTapped(null);
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const dataUrl = await compressImageFile(file);
      setSavePhoto(dataUrl);
    } catch {
      // Ignore invalid image gracefully
    }
  };

  return (
    <div className="relative w-full h-[calc(100vh-146px)] min-h-[430px] rounded-2xl overflow-hidden border border-[var(--border-subtle)]">
      <div ref={containerRef} className="w-full h-full" />

      {/* Top Floating Controls: 4 Base Maps + Casting Ruler + Layers */}
      <div className="absolute top-3 left-2.5 right-2.5 flex items-center justify-between gap-1.5 pointer-events-none">
        <div className="pointer-events-auto flex bg-slate-950/94 border border-slate-700/70 rounded-xl p-1 gap-0.5 text-[11px]">
          {(
            [
              ['satellite', 'Uydu'],
              ['street', 'Harita'],
              ['dark', 'Koyu'],
            ] as const
          ).map(([mode, lbl]) => (
            <button
              key={mode}
              onClick={() => {
                triggerHaptic('light');
                setBaseLayer(mode);
              }}
              className={`px-2.5 py-1 rounded-lg font-bold transition-colors ${
                baseLayer === mode ? 'mp-accent-btn' : 'text-slate-300'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            onClick={() => {
              triggerHaptic('medium');
              setRulerMode((v) => {
                const next = !v;
                if (!next) setRuler({ start: null, end: null });
                else setTapped(null);
                return next;
              });
            }}
            className={`rounded-xl px-2.5 py-2 text-[11px] font-bold flex items-center gap-1 shadow-lg border ${
              rulerMode
                ? 'mp-accent-btn border-transparent'
                : 'bg-slate-950/90 border-slate-700/70 text-slate-200'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
            Cetvel
          </button>

          <button
            onClick={() => {
              triggerHaptic('light');
              setLayersOpen((v) => !v);
            }}
            className="bg-slate-950/94 border border-[var(--border-accent)] text-[var(--accent)] rounded-xl px-2.5 py-2 text-[11px] font-bold flex items-center gap-1 shadow-lg"
          >
            <Layers className="w-3.5 h-3.5" />
            Katman
          </button>
        </div>
      </div>

      {/* Casting Distance & Wind Angle Ruler Banner */}
      {rulerMode && (
        <div className="absolute bottom-9 left-3 right-3 bg-slate-950/96 border border-[var(--border-accent)] rounded-2xl p-3.5 shadow-2xl z-20 space-y-1.5 text-xs animate-modal-up">
          <div className="flex items-center justify-between">
            <span className="font-bold text-[var(--accent)] flex items-center gap-1.5">
              <Ruler className="w-4 h-4" /> Atış Mesafesi & Rüzgâr Cetveli
            </span>
            <button
              onClick={() => {
                setRuler({ start: null, end: null });
                setRulerMode(false);
              }}
              className="text-slate-400 p-0.5"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {!ruler.start ? (
            <p className="text-slate-300">1) Haritada durduğun kıyı noktasına dokun.</p>
          ) : !ruler.end ? (
            <p className="text-slate-300">2) Şimdi oltayı attığın deniz noktasına dokun.</p>
          ) : (
            rulerStats && (
              <div className="space-y-1">
                <div className="flex items-baseline justify-between">
                  <span className="text-lg font-black text-white">
                    {rulerStats.distM >= 1000
                      ? `${(rulerStats.distM / 1000).toFixed(2)} km`
                      : `${rulerStats.distM} metre`}
                  </span>
                  <span className="text-[11px] text-cyan-300 font-semibold">
                    Atış Açısı: {rulerStats.castBearing}°
                  </span>
                </div>
                <p className="text-[11px] text-emerald-300">{rulerStats.windAdvice}</p>
                <button
                  onClick={() => setRuler({ start: null, end: null })}
                  className="text-[11px] text-amber-300 underline pt-0.5"
                >
                  Yeni ölçüm yap
                </button>
              </div>
            )
          )}
        </div>
      )}

      {/* Expandable Overlay Panel */}
      {layersOpen && (
        <div className="absolute top-14 right-3 w-64 bg-slate-950/96 border border-slate-700/70 rounded-2xl p-3 space-y-2 shadow-2xl z-20 text-xs animate-modal-up">
          <div className="flex items-center justify-between">
            <span className="font-bold text-slate-200">Deniz & İsim Katmanları</span>
            <button onClick={() => setLayersOpen(false)} className="text-slate-400">
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="space-y-1.5 pt-1 border-t border-slate-800">
            {[
              { label: 'İl / İlçe / Yer İsimleri', checked: showLabels, toggle: () => setShowLabels((v) => !v) },
              { label: 'EMODnet Derinlik (Açık Deniz)', checked: showDepth, toggle: () => setShowDepth((v) => !v) },
              { label: 'OpenSeaMap (Fener / Şamandıra)', checked: showSeamark, toggle: () => setShowSeamark((v) => !v) },
              { label: 'Copernicus Su Sıcaklığı (SST)', checked: showSst, toggle: () => setShowSst((v) => !v) },
              { label: 'Copernicus Klorofil (Plankton)', checked: showChl, toggle: () => setShowChl((v) => !v) },
              { label: '2025 Sentinel-2 (Geniş Kıyı)', checked: showS2Overlay, toggle: () => setShowS2Overlay((v) => !v) },
            ].map((item) => (
              <label key={item.label} className="flex items-center justify-between gap-2 py-1 cursor-pointer">
                <span className="text-slate-200">{item.label}</span>
                <input type="checkbox" checked={item.checked} onChange={item.toggle} className="accent-cyan-400 w-4 h-4" />
              </label>
            ))}
          </div>

          {showS2Overlay && (
            <p className="text-[10px] text-emerald-300 bg-emerald-950/40 rounded-lg p-2">
              Sentinel-2 2025 (10 m çözünürlük) geniş açıda yeni kıyı dolgularını görmek içindir; çok yaklaşınca bulanıklaşır.
            </p>
          )}
        </div>
      )}

      {/* Tapped Point Depth, Honest Coastal Notice & Custom Mera Save Form */}
      {tapped && !rulerMode && (
        <div className="absolute bottom-9 left-3 right-3 bg-slate-950/96 border border-[var(--border-accent)] rounded-2xl p-3.5 shadow-2xl z-20 space-y-2.5 animate-modal-up max-h-[68vh] overflow-y-auto">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300 truncate">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{tapped.placeName ?? 'Nokta taranıyor...'}</span>
              </div>
              <div className="text-sm font-bold text-white mt-1">
                {tapped.loading ? (
                  <span className="flex items-center gap-1.5 text-slate-300 text-xs">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" /> İlçe & derinlik sorgulanıyor...
                  </span>
                ) : tapped.depthM !== null && tapped.depthM >= 2.5 ? (
                  <div className="flex items-center gap-2">
                    <span>Yaklaşık Derinlik: {tapped.depthM} m</span>
                    <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 font-medium">
                      EMODnet
                    </span>
                  </div>
                ) : (
                  <div className="text-xs font-semibold text-cyan-200">
                    {tappedPreview?.basinLabel ?? 'Kıyı Şeridi'} •{' '}
                    {tappedPreview?.basin === 'freshwater' ? 'Göl / Baraj Kıyısı' : 'Kıyı / Sığ Hat'}
                  </div>
                )}
              </div>
            </div>
            <button onClick={() => setTapped(null)} className="text-slate-400 p-1">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Zone & Depth-Aware Species Preview (Waits for depth so numbers never jump!) */}
          {!showSaveForm && (
            tapped.loading ? (
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2 text-[11px] text-slate-400 flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-400" />
                <span>Derinlik ve bölge türleri hesaplanıyor...</span>
              </div>
            ) : tappedPreview?.zoneType === 'deep' ? (
              <div className="bg-amber-950/45 border border-amber-500/35 rounded-xl px-3 py-2 space-y-1 text-[11px]">
                <div className="font-bold text-amber-300">{tappedPreview.zoneTitle}</div>
                <p className="text-amber-100/90 leading-snug">{tappedPreview.deepNote}</p>
              </div>
            ) : tappedPreview && tappedPreview.topFish.length > 0 ? (
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-2.5 py-2 space-y-1.5">
                <div className="flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                  <Fish className="w-3 h-3 shrink-0" />
                  <span className="truncate">{tappedPreview.zoneTitle}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {tappedPreview.topFish.map((f) => (
                    <span
                      key={f.name}
                      className="text-[11px] px-2 py-0.5 rounded-lg bg-slate-800 text-slate-100 border border-slate-700 font-medium"
                    >
                      {f.name} <span className="text-emerald-400 font-bold">%{f.score}</span>
                    </span>
                  ))}
                </div>
                <p className="text-[10px] text-slate-400">
                  Bölge & derinlik önizlemesi • Bu noktanın canlı saatlik verisi için “Tahmini Aç”a bas.
                </p>
              </div>
            ) : (
              <div className="bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2 text-[11px] text-slate-300">
                Bu derinlikte öne çıkan kıyı türü yok — canlı saatlik tahmin için “Tahmini Aç”a dokunabilirsin.
              </div>
            )
          )}

          {showSaveForm ? (
            <div className="space-y-2 pt-1 border-t border-slate-800 text-xs">
              <input
                type="text"
                value={saveName}
                onChange={(e) => setSaveName(e.target.value)}
                placeholder={tapped.placeName ? `${tapped.placeName} Kumsal` : 'Mera adı (örn. Beşikdüzü Yeni Kumsal)'}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white outline-none focus:border-cyan-400"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={saveSubstrate}
                  onChange={(e) => setSaveSubstrate(e.target.value as SubstrateType)}
                  className="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-white"
                >
                  {Object.entries(SUBSTRATE_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      Dip: {lbl}
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.5"
                  min="0.5"
                  max="100"
                  value={saveUserDepth}
                  onChange={(e) => setSaveUserDepth(e.target.value)}
                  placeholder="Gerçek derinlik (m)"
                  className="bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-white"
                />
              </div>

              <div className="flex items-center justify-between gap-2">
                <label className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-200 cursor-pointer">
                  <Camera className="w-3.5 h-3.5 text-cyan-400" />
                  <span>{savePhoto ? 'Fotoğraf Eklendi ✓' : 'Kıyı Fotoğrafı Ekle'}</span>
                  <input type="file" accept="image/*" onChange={handlePhotoUpload} className="hidden" />
                </label>
                <button
                  onClick={handleSaveTappedSpot}
                  className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold"
                >
                  Merayı Kaydet
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-1.5">
              <button
                onClick={() => {
                  triggerHaptic('medium');
                  handleUseTappedPoint();
                }}
                className="py-2 px-2.5 rounded-xl mp-accent-btn text-[11px] flex items-center justify-center gap-1"
              >
                <Compass className="w-3.5 h-3.5 shrink-0" /> Tahmini Aç
              </button>
              <button
                onClick={() => {
                  triggerHaptic('light');
                  setShowSaveForm(true);
                }}
                className="py-2 px-2.5 rounded-xl bg-slate-800 border border-slate-600 text-slate-100 font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-emerald-400 shrink-0" /> Özel Mera Kaydet
              </button>
              <a
                href={`https://www.google.com/maps/@?api=1&map_action=map&center=${tapped.lat.toFixed(
                  5
                )},${tapped.lon.toFixed(5)}&zoom=18&basemap=satellite`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => triggerHaptic('light')}
                className="py-2 px-2.5 rounded-xl bg-slate-800 border border-slate-700 text-cyan-300 font-semibold text-[11px] flex items-center justify-center gap-1"
              >
                <Satellite className="w-3.5 h-3.5 shrink-0" /> Google Uydu'da Gör
              </a>
              <a
                href={`https://www.google.com/maps/dir/?api=1&destination=${tapped.lat.toFixed(
                  5
                )},${tapped.lon.toFixed(5)}`}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => triggerHaptic('light')}
                className="py-2 px-2.5 rounded-xl bg-slate-800 border border-slate-700 text-amber-300 font-semibold text-[11px] flex items-center justify-center gap-1"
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
          <span>Planlama haritasıdır; seyrüsefer için kullanılmaz.</span>
        </div>
      </div>
    </div>
  );
};
