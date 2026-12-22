import React, { useEffect, useMemo, useState } from 'react';
import { Geolocation } from '@capacitor/geolocation';
import {
  Bookmark,
  ChevronRight,
  Loader2,
  LocateFixed,
  MapPin,
  Search,
  X,
} from 'lucide-react';
import { getProvinces, TURKISH_DISTRICTS } from '../data/districts.ts';
import {
  reverseGeocodeTurkish,
  searchLocations,
  type GeocodingHit,
} from '../engine/api.ts';
import { BASIN_LABELS } from '../engine/basin.ts';
import type { Spot, WaterMode } from '../types/index.ts';

interface LocationModalProps {
  open: boolean;
  activeSpot: Spot;
  favorites: Spot[];
  onClose: () => void;
  onSelectSpot: (spot: Spot) => void;
}

export const LocationModal: React.FC<LocationModalProps> = ({
  open,
  activeSpot,
  favorites,
  onClose,
  onSelectSpot,
}) => {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<GeocodingHit[]>([]);
  const [gpsLoading, setGpsLoading] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [waterModeOverride, setWaterModeOverride] = useState<WaterMode>(
    activeSpot.waterMode ?? 'auto'
  );
  const [selectedProvince, setSelectedProvince] = useState<string>('Trabzon');

  useEffect(() => {
    setWaterModeOverride(activeSpot.waterMode ?? 'auto');
  }, [activeSpot.id, activeSpot.waterMode]);

  const provinces = useMemo(() => getProvinces(), []);
  const provinceDistricts = useMemo(
    () => TURKISH_DISTRICTS.filter((d) => d.province === selectedProvince),
    [selectedProvince]
  );

  // Real-time debounced search as user types any Turkish il / ilçe / köy / göl
  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const hits = await searchLocations(trimmed);
        setResults(hits);
      } catch {
        setResults([]);
      } finally {
        setSearching(false);
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [query, open]);

  if (!open) return null;

  const handleLocateMe = async () => {
    setGpsLoading(true);
    setGpsError(null);
    try {
      let lat: number;
      let lon: number;
      try {
        await Geolocation.requestPermissions();
        const pos = await Geolocation.getCurrentPosition({
          enableHighAccuracy: true,
          timeout: 12000,
        });
        lat = pos.coords.latitude;
        lon = pos.coords.longitude;
      } catch {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 10000,
          })
        );
        lat = pos.coords.latitude;
        lon = pos.coords.longitude;
      }

      const geo = await reverseGeocodeTurkish(lat, lon);
      onSelectSpot({
        id: `gps-${lat.toFixed(3)}-${lon.toFixed(3)}`,
        name: geo.name,
        regionLabel: geo.regionLabel,
        lat: Number(lat.toFixed(5)),
        lon: Number(lon.toFixed(5)),
        waterMode: waterModeOverride,
      });
      onClose();
    } catch {
      setGpsError('GPS konumu alınamadı. Konum izninin ve GPS’in açık olduğundan emin ol.');
    } finally {
      setGpsLoading(false);
    }
  };

  const handlePickHit = (hit: GeocodingHit) => {
    onSelectSpot({
      id: hit.id,
      name: hit.name,
      regionLabel: hit.subtitle,
      lat: hit.latitude,
      lon: hit.longitude,
      waterMode: hit.waterMode ?? waterModeOverride,
    });
    onClose();
  };

  const handleApplyModeOnly = (mode: WaterMode) => {
    setWaterModeOverride(mode);
    onSelectSpot({ ...activeSpot, waterMode: mode });
  };

  return (
    <div className="fixed inset-0 z-50 bg-[var(--bg-app)]/98 backdrop-blur-md flex flex-col animate-tab-in">
      <div className="safe-top px-4 pb-3 pt-3 border-b border-[var(--border-subtle)] flex items-center justify-between">
        <h2 className="text-base font-extrabold">İl, İlçe veya Mera Seç</h2>
        <button
          onClick={onClose}
          className="p-2 rounded-xl mp-card-soft text-[var(--text-secondary)]"
          aria-label="Kapat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* GPS Button with Radar Pulse while locating */}
        <button
          onClick={handleLocateMe}
          disabled={gpsLoading}
          className="w-full py-3.5 px-4 rounded-2xl mp-accent-btn text-sm flex items-center justify-center gap-2.5 shadow-lg active:scale-[0.98] transition-transform"
        >
          <span className="relative flex items-center justify-center">
            {gpsLoading && (
              <span className="absolute w-6 h-6 rounded-full bg-current/35 radar-ping" />
            )}
            {gpsLoading ? (
              <Loader2 className="w-4 h-4 animate-spin relative z-10" />
            ) : (
              <LocateFixed className="w-4 h-4 relative z-10" />
            )}
          </span>
          <span>{gpsLoading ? 'GPS & İlçe Tespit Ediliyor...' : 'GPS ile Konumumu Bul'}</span>
        </button>

        {gpsError && (
          <p className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded-xl p-2.5">
            {gpsError}
          </p>
        )}

        {/* Instant Live District / Village / Lake Search */}
        <div className="relative">
          <Search className="w-4 h-4 text-[var(--text-secondary)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="İlçe, belde, koy veya göl yaz (örn. Akçaabat, Sürmene, Urla)"
            className="w-full bg-[var(--bg-card)] border border-[var(--border-subtle)] rounded-2xl pl-10 pr-9 py-3 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent)]"
          />
          {searching && (
            <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)] absolute right-3.5 top-1/2 -translate-y-1/2" />
          )}
        </div>

        {/* Live Search Results */}
        {results.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] uppercase tracking-wider text-[var(--accent)] font-bold">
              Eşleşen İlçeler & Yerler
            </div>
            {results.map((hit) => (
              <button
                key={hit.id}
                onClick={() => handlePickHit(hit)}
                className="w-full mp-card-soft px-3.5 py-2.5 flex items-center justify-between text-left active:scale-[0.99] transition-transform"
              >
                <div className="min-w-0">
                  <div className="text-sm font-bold truncate">{hit.name}</div>
                  <div className="text-xs text-[var(--text-secondary)] truncate">{hit.subtitle}</div>
                </div>
                <MapPin className="w-4 h-4 text-[var(--accent)] shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* Türkiye İl -> İlçe Hızlı Seçici */}
        <div className="mp-card p-3.5 space-y-3">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-secondary)] font-bold">
            İl & İlçe Seçici (Kıyı ve Göller)
          </div>

          {/* Province horizontal selector */}
          <div className="flex gap-1.5 overflow-x-auto pb-1">
            {provinces.map((prov) => (
              <button
                key={prov}
                onClick={() => setSelectedProvince(prov)}
                className={`px-3 py-1.5 rounded-xl text-xs whitespace-nowrap shrink-0 font-semibold transition-colors ${
                  selectedProvince === prov
                    ? 'mp-accent-btn'
                    : 'mp-card-soft text-[var(--text-secondary)]'
                }`}
              >
                {prov}
              </button>
            ))}
          </div>

          {/* Districts inside selected province */}
          <div className="grid grid-cols-2 gap-1.5">
            {provinceDistricts.map((d) => (
              <button
                key={d.id}
                onClick={() => {
                  onSelectSpot({
                    id: d.id,
                    name: `${d.district}, ${d.province}`,
                    regionLabel: BASIN_LABELS[d.basin],
                    lat: d.lat,
                    lon: d.lon,
                    basin: d.basin,
                    waterMode: d.waterMode,
                  });
                  onClose();
                }}
                className="mp-card-soft px-3 py-2 text-left flex items-center justify-between gap-1 active:scale-[0.98] transition-transform"
              >
                <span className="text-xs font-semibold truncate">{d.district}</span>
                <ChevronRight className="w-3.5 h-3.5 text-[var(--accent)] shrink-0" />
              </button>
            ))}
          </div>
        </div>

        {/* Water Mode Override */}
        <div className="mp-card p-3 space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-[var(--text-secondary)] font-bold">
            Su Tipi (Aktif Konum İçin)
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                ['auto', 'Otomatik'],
                ['marine', 'Deniz'],
                ['freshwater', 'Tatlı Su'],
              ] as const
            ).map(([m, lbl]) => (
              <button
                key={m}
                onClick={() => handleApplyModeOnly(m)}
                className={`py-1.5 rounded-xl text-xs font-semibold ${
                  waterModeOverride === m
                    ? 'mp-accent-btn'
                    : 'mp-card-soft text-[var(--text-secondary)]'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* Saved Favorites */}
        {favorites.length > 0 && (
          <div className="space-y-1.5 pb-6">
            <div className="text-[11px] uppercase tracking-wider text-amber-300 font-bold flex items-center gap-1">
              <Bookmark className="w-3.5 h-3.5" /> Kayıtlı Özel Meralarım
            </div>
            {favorites.map((sp) => (
              <button
                key={sp.id}
                onClick={() => {
                  onSelectSpot(sp);
                  onClose();
                }}
                className="w-full mp-card-soft px-3.5 py-2.5 text-left flex items-center justify-between"
              >
                <div>
                  <div className="text-sm font-bold">{sp.name}</div>
                  <div className="text-[11px] text-[var(--text-secondary)]">
                    {sp.regionLabel}
                    {sp.userDepthM
                      ? ` • ${sp.userDepthM} m (Senin)`
                      : sp.knownDepthM
                      ? ` • ~${sp.knownDepthM} m`
                      : ''}
                  </div>
                </div>
                <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
