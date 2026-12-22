import React, { useCallback, useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  Activity,
  BookOpen,
  ChevronDown,
  Eye,
  Fish,
  Map as MapIcon,
  MapPin,
  RefreshCw,
  WifiOff,
  Wrench,
} from 'lucide-react';
import { AdviceTab } from './components/AdviceTab.tsx';
import { ForecastTab } from './components/ForecastTab.tsx';
import { LocationModal } from './components/LocationModal.tsx';
import { LogTab } from './components/LogTab.tsx';
import { MapTab } from './components/MapTab.tsx';
import { SpeciesTab } from './components/SpeciesTab.tsx';
import { loadForecastForSpot } from './engine/api.ts';
import { BASIN_LABELS } from './engine/basin.ts';
import { rankSpeciesForLocation } from './engine/scoring.ts';
import {
  addCatchEntry,
  deleteCatchEntry,
  deleteFavoriteSpot,
  getCatchLog,
  getFavoriteSpots,
  getSavedActiveSpot,
  getSavedTheme,
  saveActiveSpot,
  saveFavoriteSpot,
  saveTheme,
  type AppTheme,
} from './storage/store.ts';
import type { CatchEntry, ForecastBundle, Spot } from './types/index.ts';

type TabId = 'forecast' | 'species' | 'advice' | 'map' | 'log';

export default function App() {
  const [tab, setTab] = useState<TabId>('forecast');
  const [theme, setTheme] = useState<AppTheme>(() => getSavedTheme());
  const [activeSpot, setActiveSpot] = useState<Spot>(() => getSavedActiveSpot());
  const [favorites, setFavorites] = useState<Spot[]>(() => getFavoriteSpots());
  const [catches, setCatches] = useState<CatchEntry[]>(() => getCatchLog());

  const [bundle, setBundle] = useState<ForecastBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedHourIdx, setSelectedHourIdx] = useState<number>(0);
  const [selectedSpeciesId, setSelectedSpeciesId] = useState<string>('levrek');
  const [locationModalOpen, setLocationModalOpen] = useState<boolean>(false);

  // Sync HTML theme attribute + Android StatusBar color
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    saveTheme(theme);
    const bg = theme === 'night' ? '#090304' : '#07111f';
    StatusBar.setBackgroundColor({ color: bg }).catch(() => {});
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  }, [theme]);

  // Handle Android hardware / gesture Back button cleanly
  useEffect(() => {
    let removeListener: (() => void) | undefined;
    CapApp.addListener('backButton', () => {
      if (locationModalOpen) {
        setLocationModalOpen(false);
      } else if (tab !== 'forecast') {
        setTab('forecast');
      } else {
        CapApp.exitApp();
      }
    })
      .then((handle) => {
        removeListener = () => {
          handle.remove();
        };
      })
      .catch(() => {});
    return () => {
      if (removeListener) removeListener();
    };
  }, [locationModalOpen, tab]);

  const fetchSpotData = useCallback(
    async (spot: Spot, catchList: CatchEntry[], forceRefresh = false) => {
      setLoading(true);
      setError(null);
      try {
        const res = await loadForecastForSpot(spot, catchList, forceRefresh);
        setBundle(res);
        setSelectedHourIdx(0);
        if (res.speciesRanking.length > 0) {
          setSelectedSpeciesId((prev) =>
            res.speciesRanking.some((r) => r.species.id === prev)
              ? prev
              : res.speciesRanking[0].species.id
          );
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? `Veri alınamadı (${err.message}). İnternet bağlantını kontrol edip tekrar dene.`
            : 'Veri alınamadı.'
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // Load whenever activeSpot changes
  useEffect(() => {
    saveActiveSpot(activeSpot);
    fetchSpotData(activeSpot, catches, false);
  }, [activeSpot]);

  // Re-rank species instantly whenever user taps another hour OR updates catch log
  const activeBundle: ForecastBundle | null = bundle
    ? {
        ...bundle,
        speciesRanking: rankSpeciesForLocation(
          bundle.hours,
          selectedHourIdx,
          bundle.basin,
          bundle.depthM,
          catches
        ),
      }
    : null;

  const handleSelectSpot = (spot: Spot) => {
    setActiveSpot(spot);
    if (tab === 'map') setTab('forecast');
  };

  const handleSaveFavorite = (spot: Spot) => {
    setFavorites(saveFavoriteSpot(spot));
  };

  const handleDeleteFavorite = (id: string) => {
    setFavorites(deleteFavoriteSpot(id));
  };

  const handleAddCatch = (entry: CatchEntry) => {
    setCatches(addCatchEntry(entry));
  };

  const handleDeleteCatch = (id: string) => {
    setCatches(deleteCatchEntry(id));
  };

  const handleJumpToAdvice = (speciesId: string) => {
    setSelectedSpeciesId(speciesId);
    setTab('advice');
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-30 safe-top bg-[var(--bg-app)]/95 backdrop-blur-md border-b border-[var(--border-subtle)] px-3.5 pb-2.5">
        <div className="flex items-center justify-between gap-2 max-w-xl mx-auto">
          {/* Spot Selector Button */}
          <button
            onClick={() => setLocationModalOpen(true)}
            className="flex items-center gap-2 min-w-0 flex-1 text-left py-1"
          >
            <div className="w-8 h-8 rounded-xl bg-cyan-500/15 border border-cyan-500/30 flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4 text-cyan-400" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="font-bold text-sm truncate">{activeSpot.name}</span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </div>
              <div className="text-[11px] text-slate-400 truncate flex items-center gap-1.5">
                <span>
                  {activeBundle ? BASIN_LABELS[activeBundle.basin] : activeSpot.regionLabel}
                </span>
                {activeBundle?.fromCache && (
                  <span className="inline-flex items-center gap-0.5 text-amber-300 font-semibold">
                    • <WifiOff className="w-3 h-3" /> Çevrimdışı
                  </span>
                )}
              </div>
            </div>
          </button>

          {/* Right Quick Actions: Night Red Mode + Refresh */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => setTheme((t) => (t === 'ocean' ? 'night' : 'ocean'))}
              className={`px-2.5 py-1.5 rounded-xl border text-[11px] font-semibold flex items-center gap-1 ${
                theme === 'night'
                  ? 'bg-red-600/25 border-red-500/50 text-red-300'
                  : 'bg-slate-800/70 border-slate-700/60 text-slate-300'
              }`}
              title="Gece Avı Kırmızı Işık Modu"
            >
              <Eye className="w-3.5 h-3.5" />
              <span>{theme === 'night' ? 'Gece' : 'Mod'}</span>
            </button>
            <button
              onClick={() => fetchSpotData(activeSpot, catches, true)}
              disabled={loading}
              className="p-2 rounded-xl bg-slate-800/70 border border-slate-700/60 text-slate-300"
              aria-label="Yenile"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-xl mx-auto px-3.5 pt-3 pb-20">
        {error && !activeBundle && (
          <div className="mp-card p-5 text-center space-y-3 mt-4">
            <p className="text-sm text-rose-300">{error}</p>
            <button
              onClick={() => fetchSpotData(activeSpot, catches, true)}
              className="px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs"
            >
              Tekrar Dene
            </button>
          </div>
        )}

        {loading && !activeBundle && (
          <div className="space-y-3 animate-pulse mt-2">
            <div className="h-44 rounded-2xl bg-slate-800/60" />
            <div className="h-36 rounded-2xl bg-slate-800/60" />
            <div className="grid grid-cols-2 gap-2.5">
              <div className="h-24 rounded-2xl bg-slate-800/60" />
              <div className="h-24 rounded-2xl bg-slate-800/60" />
            </div>
          </div>
        )}

        {tab === 'forecast' && activeBundle && (
          <ForecastTab
            bundle={activeBundle}
            selectedHourIdx={selectedHourIdx}
            onSelectHour={setSelectedHourIdx}
            onSelectSpeciesForAdvice={handleJumpToAdvice}
            onOpenSpeciesTab={() => setTab('species')}
          />
        )}

        {tab === 'species' && activeBundle && (
          <SpeciesTab
            bundle={activeBundle}
            selectedHourIdx={selectedHourIdx}
            onSelectSpeciesForAdvice={handleJumpToAdvice}
          />
        )}

        {tab === 'advice' && activeBundle && (
          <AdviceTab
            bundle={activeBundle}
            selectedHourIdx={selectedHourIdx}
            selectedSpeciesId={selectedSpeciesId}
            onSelectSpeciesId={setSelectedSpeciesId}
          />
        )}

        {tab === 'map' && (
          <MapTab
            activeSpot={activeSpot}
            favorites={favorites}
            onSelectSpot={handleSelectSpot}
            onSaveFavorite={handleSaveFavorite}
          />
        )}

        {tab === 'log' && (
          <LogTab
            bundle={activeBundle}
            catches={catches}
            favorites={favorites}
            onAddCatch={handleAddCatch}
            onDeleteCatch={handleDeleteCatch}
            onSelectSpot={handleSelectSpot}
            onDeleteFavorite={handleDeleteFavorite}
            onBackupImported={(favs, logs) => {
              setFavorites(favs);
              setCatches(logs);
            }}
          />
        )}
      </main>

      {/* Fixed Bottom Navigation */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 safe-bottom bg-[var(--bg-app)]/95 backdrop-blur-md border-t border-[var(--border-subtle)]">
        <div className="max-w-xl mx-auto grid grid-cols-5 px-1 pt-1.5">
          {(
            [
              { id: 'forecast', label: 'Tahmin', Icon: Activity },
              { id: 'species', label: 'Balıklar', Icon: Fish },
              { id: 'advice', label: 'Öneri', Icon: Wrench },
              { id: 'map', label: 'Harita', Icon: MapIcon },
              { id: 'log', label: 'Günlük', Icon: BookOpen },
            ] as const
          ).map(({ id, label, Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`flex flex-col items-center justify-center py-1 rounded-xl transition-colors ${
                  active ? 'text-[var(--accent)]' : 'text-[var(--text-secondary)]'
                }`}
              >
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                <span className={`text-[10px] mt-0.5 ${active ? 'font-bold' : 'font-medium'}`}>
                  {label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Location Picker Modal */}
      <LocationModal
        open={locationModalOpen}
        activeSpot={activeSpot}
        favorites={favorites}
        onClose={() => setLocationModalOpen(false)}
        onSelectSpot={handleSelectSpot}
      />
    </div>
  );
}
