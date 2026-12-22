import React, { useState } from 'react';
import { Geolocation } from '@capacitor/geolocation';
import { Bookmark, Loader2, LocateFixed, MapPin, Search, X } from 'lucide-react';
import { PRESET_SPOTS } from '../data/spots.ts';
import { searchLocations, type GeocodingHit } from '../engine/api.ts';
import { BASIN_LABELS, detectBasin } from '../engine/basin.ts';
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

  if (!open) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (query.trim().length < 2) return;
    setSearching(true);
    setGpsError(null);
    try {
      const hits = await searchLocations(query);
      setResults(hits);
    } catch {
      setGpsError('Arama yapılamadı. İnternet bağlantını kontrol et.');
    } finally {
      setSearching(false);
    }
  };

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
        // Fallback for web browser preview
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 10000,
          })
        );
        lat = pos.coords.latitude;
        lon = pos.coords.longitude;
      }

      const basin = detectBasin(lat, lon, waterModeOverride, true);
      onSelectSpot({
        id: `gps-${lat.toFixed(3)}-${lon.toFixed(3)}`,
        name: 'Bulunduğum Konum (GPS)',
        regionLabel: BASIN_LABELS[basin],
        lat: Number(lat.toFixed(5)),
        lon: Number(lon.toFixed(5)),
        waterMode: waterModeOverride,
      });
      onClose();
    } catch {
      setGpsError('GPS konumu alınamadı. Konum izninin açık olduğundan emin ol.');
    } finally {
      setGpsLoading(false);
    }
  };

  const handlePickGeocoding = (hit: GeocodingHit) => {
    const spot: Spot = {
      id: `geo-${hit.id}`,
      name: hit.name,
      regionLabel: [hit.admin1, hit.country].filter(Boolean).join(', ') || 'Türkiye',
      lat: hit.latitude,
      lon: hit.longitude,
      waterMode: waterModeOverride,
    };
    onSelectSpot(spot);
    onClose();
  };

  const handleApplyModeOnly = (mode: WaterMode) => {
    setWaterModeOverride(mode);
    onSelectSpot({ ...activeSpot, waterMode: mode });
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-sm flex flex-col">
      <div className="safe-top px-4 pb-3 pt-3 border-b border-slate-800 flex items-center justify-between bg-slate-950">
        <h2 className="text-base font-bold text-white">Konum & Mera Seç</h2>
        <button
          onClick={onClose}
          className="p-2 rounded-xl bg-slate-800 text-slate-300"
          aria-label="Kapat"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* GPS Button */}
        <button
          onClick={handleLocateMe}
          disabled={gpsLoading}
          className="w-full py-3 px-4 rounded-2xl bg-cyan-500 text-slate-950 font-bold text-sm flex items-center justify-center gap-2"
        >
          {gpsLoading ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <LocateFixed className="w-4 h-4" />
          )}
          <span>{gpsLoading ? 'GPS Konumu Alınıyor...' : 'GPS ile Konumumu Bul'}</span>
        </button>

        {gpsError && (
          <p className="text-xs text-rose-300 bg-rose-950/50 border border-rose-500/30 rounded-xl p-2.5">
            {gpsError}
          </p>
        )}

        {/* Search Box */}
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="İlçe, koy, göl ara (örn. Urla, Kaş, Sapanca)"
              className="w-full bg-slate-900 border border-slate-700 rounded-xl pl-9 pr-3 py-2.5 text-sm text-white outline-none focus:border-cyan-400"
            />
          </div>
          <button
            type="submit"
            disabled={searching}
            className="px-4 py-2.5 rounded-xl bg-slate-800 border border-slate-600 text-xs font-bold text-cyan-300"
          >
            {searching ? '...' : 'Ara'}
          </button>
        </form>

        {/* Search Results */}
        {results.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
              Arama Sonuçları
            </div>
            {results.map((hit) => (
              <button
                key={hit.id}
                onClick={() => handlePickGeocoding(hit)}
                className="w-full mp-card-soft px-3 py-2.5 flex items-center justify-between text-left"
              >
                <div>
                  <div className="text-sm font-semibold text-white">{hit.name}</div>
                  <div className="text-xs text-slate-400">
                    {[hit.admin1, hit.country].filter(Boolean).join(', ')}
                  </div>
                </div>
                <MapPin className="w-4 h-4 text-cyan-400 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* Water Mode Override */}
        <div className="mp-card p-3 space-y-2">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Su Tipi (Aktif Mera İçin)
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
                    ? 'bg-cyan-500 text-slate-950'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {/* User Favorites */}
        {favorites.length > 0 && (
          <div className="space-y-1.5">
            <div className="text-[11px] uppercase tracking-wider text-amber-300 font-semibold flex items-center gap-1">
              <Bookmark className="w-3.5 h-3.5" /> Kayıtlı Özel Meralarım
            </div>
            {favorites.map((sp) => (
              <button
                key={sp.id}
                onClick={() => {
                  onSelectSpot(sp);
                  onClose();
                }}
                className="w-full mp-card-soft px-3 py-2.5 text-left flex items-center justify-between"
              >
                <div>
                  <div className="text-sm font-bold text-white">{sp.name}</div>
                  <div className="text-[11px] text-slate-400">
                    {sp.regionLabel}
                    {sp.knownDepthM ? ` • ~${sp.knownDepthM} m` : ''}
                  </div>
                </div>
                <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
              </button>
            ))}
          </div>
        )}

        {/* Preset Curated Turkish Spots */}
        <div className="space-y-1.5 pb-6">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
            Hazır Türkiye Meraları (Deniz & Tatlı Su)
          </div>
          {PRESET_SPOTS.map((sp) => (
            <button
              key={sp.id}
              onClick={() => {
                onSelectSpot(sp);
                onClose();
              }}
              className={`w-full mp-card-soft px-3 py-2.5 text-left transition-colors ${
                sp.id === activeSpot.id ? 'border-cyan-400/60 bg-cyan-950/30' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-white">{sp.name}</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-cyan-300 shrink-0">
                  {sp.regionLabel}
                </span>
              </div>
              {sp.notes && <p className="text-[11px] text-slate-400 mt-0.5">{sp.notes}</p>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
