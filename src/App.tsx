import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Geolocation } from '@capacitor/geolocation';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  Activity,
  BookOpen,
  ChevronDown,
  Fish,
  Loader2,
  Map as MapIcon,
  MapPin,
  Palette,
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
import {
  loadForecastForSpot,
  reverseGeocodeTurkish,
  runNetworkDiagnostics,
} from './engine/api.ts';
import { BASIN_LABELS } from './engine/basin.ts';
import { rankSpeciesForDay } from './engine/scoring.ts';
import {
  addCatchEntry,
  deleteCatchEntry,
  deleteFavoriteSpot,
  getCatchLog,
  getFavoriteSpots,
  getSavedActiveSpot,
  getSavedTheme,
  getShowBoatSpecies,
  hasUserPickedSpot,
  markUserPickedSpot,
  saveActiveSpot,
  saveFavoriteSpot,
  saveShowBoatSpecies,
  saveTheme,
} from './storage/store.ts';
import { triggerHaptic } from './utils/haptics.ts';
import type { AppTheme, CatchEntry, ForecastBundle, Spot } from './types/index.ts';

type TabId = 'forecast' | 'species' | 'advice' | 'map' | 'log';

const TABS: { id: TabId; label: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: 'forecast', label: 'Tahmin', Icon: Activity },
  { id: 'species', label: 'Balıklar', Icon: Fish },
  { id: 'advice', label: 'Öneri', Icon: Wrench },
  { id: 'map', label: 'Harita', Icon: MapIcon },
  { id: 'log', label: 'Günlük', Icon: BookOpen },
];

const THEME_OPTIONS: { id: AppTheme; label: string; bg: string; swatch: string }[] = [
  { id: 'ocean', label: 'Derin Okyanus', bg: '#08111e', swatch: '#22d3ee' },
  { id: 'aegean', label: 'Ege Turkuazı', bg: '#061519', swatch: '#2dd4bf' },
  { id: 'dawn', label: 'Şafak Altın', bg: '#0c0f1d', swatch: '#fb923c' },
  { id: 'night', label: 'Gece Kırmızı', bg: '#090203', swatch: '#ef4444' },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('forecast');
  const [tabDir, setTabDir] = useState<'none' | 'right' | 'left'>('none');
  const [mapEverOpened, setMapEverOpened] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number; blocked: boolean } | null>(null);

  const [theme, setTheme] = useState<AppTheme>(() => getSavedTheme());
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [showBoatSpecies, setShowBoatSpecies] = useState<boolean>(() => getShowBoatSpecies());

  const [activeSpot, setActiveSpot] = useState<Spot>(() => getSavedActiveSpot());
  const [favorites, setFavorites] = useState<Spot[]>(() => getFavoriteSpots());
  const [catches, setCatches] = useState<CatchEntry[]>(() => getCatchLog());

  const [bundle, setBundle] = useState<ForecastBundle | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [gpsInitStatus, setGpsInitStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diagLines, setDiagLines] = useState<string[] | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);

  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(0);
  const [selectedHourIdx, setSelectedHourIdx] = useState<number>(0);
  const [selectedSpeciesId, setSelectedSpeciesId] = useState<string>('levrek');
  const [locationModalOpen, setLocationModalOpen] = useState<boolean>(false);

  // Monotonic fetch sequence ID so stale network responses never overwrite newer GPS/spot requests
  const fetchSeqRef = useRef(0);

  // Keep MapTab mounted once opened so returning to Map is instant (0ms, zero extra tile downloads)
  useEffect(() => {
    if (tab === 'map' && !mapEverOpened) {
      setMapEverOpened(true);
    }
  }, [tab, mapEverOpened]);

  // Battery optimization: pause ambient ocean/fish animations when app is hidden/screen off
  useEffect(() => {
    const onVis = () => {
      document.documentElement.classList.toggle('mp-paused', document.hidden);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  // Apply chosen color theme & sync Android StatusBar color
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    saveTheme(theme);
    const meta = THEME_OPTIONS.find((t) => t.id === theme) ?? THEME_OPTIONS[0];
    StatusBar.setBackgroundColor({ color: meta.bg }).catch(() => {});
    StatusBar.setStyle({ style: Style.Dark }).catch(() => {});
  }, [theme]);

  // Auto-GPS on First Launch -> resolves exact Turkish İlçe, İl
  useEffect(() => {
    if (hasUserPickedSpot()) return;
    let cancelled = false;

    const autoLocate = async () => {
      setGpsInitStatus('GPS ile bulunduğun ilçe tespit ediliyor...');
      try {
        let lat: number;
        let lon: number;
        try {
          const perm = await Geolocation.requestPermissions();
          if (perm.location === 'denied' && perm.coarseLocation === 'denied') {
            throw new Error('denied');
          }
          const pos = await Geolocation.getCurrentPosition({
            enableHighAccuracy: true,
            timeout: 10000,
          });
          lat = pos.coords.latitude;
          lon = pos.coords.longitude;
        } catch {
          const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
            navigator.geolocation.getCurrentPosition(resolve, reject, {
              enableHighAccuracy: true,
              timeout: 9000,
            })
          );
          lat = pos.coords.latitude;
          lon = pos.coords.longitude;
        }

        if (cancelled) return;
        const geo = await reverseGeocodeTurkish(lat, lon);
        if (cancelled) return;

        const gpsSpot: Spot = {
          id: `gps-auto-${lat.toFixed(3)}-${lon.toFixed(3)}`,
          name: geo.name,
          regionLabel: geo.regionLabel,
          lat: Number(lat.toFixed(5)),
          lon: Number(lon.toFixed(5)),
          waterMode: 'auto',
        };
        markUserPickedSpot();
        setActiveSpot(gpsSpot);
      } catch {
        // Keep default spot cleanly if GPS declined
      } finally {
        if (!cancelled) setGpsInitStatus(null);
      }
    };

    autoLocate();
    return () => {
      cancelled = true;
    };
  }, []);

  // Android Hardware / Gesture Back button handler
  useEffect(() => {
    let removeListener: (() => void) | undefined;
    CapApp.addListener('backButton', () => {
      if (themeMenuOpen) {
        setThemeMenuOpen(false);
      } else if (locationModalOpen) {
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
  }, [themeMenuOpen, locationModalOpen, tab]);

  // Upgrade any old raw coordinate spot name ("Konum (41.xxx...)") into exact Turkish District
  useEffect(() => {
    if (/^Konum\s*\(/.test(activeSpot.name)) {
      reverseGeocodeTurkish(activeSpot.lat, activeSpot.lon).then((geo) => {
        setActiveSpot((prev) =>
          /^Konum\s*\(/.test(prev.name)
            ? { ...prev, name: geo.name, regionLabel: geo.regionLabel }
            : prev
        );
      });
    }
  }, [activeSpot.lat, activeSpot.lon, activeSpot.name]);

  // Network-First live loader with race protection
  const fetchSpotData = useCallback(async (spot: Spot) => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    setError(null);
    setDiagLines(null);
    try {
      const res = await loadForecastForSpot(spot);
      if (seq !== fetchSeqRef.current) return;
      setBundle(res);
      setSelectedDayIdx(0);
      setSelectedHourIdx(0);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      setError(
        err instanceof Error
          ? `Canlı veri alınamadı (${err.message}).`
          : 'Canlı veri alınamadı.'
      );
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    saveActiveSpot(activeSpot);
    fetchSpotData(activeSpot);
  }, [activeSpot, fetchSpotData]);

  // Auto-refresh live data when returning to foreground (avoiding double fetch within 60s)
  useEffect(() => {
    let removeStateListener: (() => void) | undefined;
    CapApp.addListener('appStateChange', ({ isActive }) => {
      document.documentElement.classList.toggle('mp-paused', !isActive);
      if (isActive && (!bundle || Date.now() - bundle.fetchedAt > 60000)) {
        fetchSpotData(activeSpot);
      }
    })
      .then((h) => {
        removeStateListener = () => {
          h.remove();
        };
      })
      .catch(() => {});
    return () => {
      if (removeStateListener) removeStateListener();
    };
  }, [activeSpot, bundle, fetchSpotData]);

  const activeDay = bundle?.days[selectedDayIdx] ?? bundle?.days[0] ?? null;

  const daySpeciesRanking = useMemo(() => {
    if (!bundle || !activeDay) return [];
    return rankSpeciesForDay(
      activeDay.hours,
      selectedHourIdx,
      bundle.basin,
      bundle.depthM,
      catches,
      showBoatSpecies,
      activeSpot.substrate
    );
  }, [bundle, activeDay, selectedHourIdx, catches, showBoatSpecies, activeSpot.substrate]);

  const switchTab = useCallback(
    (nextTab: TabId) => {
      if (nextTab === tab) return;
      const curIdx = TABS.findIndex((t) => t.id === tab);
      const nextIdx = TABS.findIndex((t) => t.id === nextTab);
      setTabDir(nextIdx > curIdx ? 'right' : 'left');
      setThemeMenuOpen(false);
      setTab(nextTab);
    },
    [tab]
  );

  const handleTouchStart = (e: React.TouchEvent) => {
    if (tab === 'map' || e.touches.length !== 1) return;
    const target = e.target as HTMLElement | null;
    const insideHScroll = Boolean(target?.closest('.overflow-x-auto, input, select, textarea'));
    swipeStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
      blocked: insideHScroll,
    };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    const start = swipeStartRef.current;
    swipeStartRef.current = null;
    if (!start || start.blocked || tab === 'map' || e.changedTouches.length !== 1) return;
    const dx = e.changedTouches[0].clientX - start.x;
    const dy = e.changedTouches[0].clientY - start.y;
    if (Math.abs(dx) < 68 || Math.abs(dx) < Math.abs(dy) * 1.65) return;

    const curIdx = TABS.findIndex((t) => t.id === tab);
    if (dx < 0 && curIdx < TABS.length - 1) {
      triggerHaptic('light');
      switchTab(TABS[curIdx + 1].id);
    } else if (dx > 0 && curIdx > 0) {
      triggerHaptic('light');
      switchTab(TABS[curIdx - 1].id);
    }
  };

  useEffect(() => {
    if (daySpeciesRanking.length === 0) return;
    if (!daySpeciesRanking.some((r) => r.species.id === selectedSpeciesId)) {
      setSelectedSpeciesId(daySpeciesRanking[0].species.id);
    }
  }, [daySpeciesRanking, selectedSpeciesId]);

  const handleSelectDay = (dayIdx: number) => {
    setSelectedDayIdx(dayIdx);
    setSelectedHourIdx(0);
  };

  const handleSelectSpot = (spot: Spot) => {
    markUserPickedSpot();
    setActiveSpot(spot);
    if (tab === 'map') setTab('forecast');
  };

  const handleToggleBoatSpecies = () => {
    setShowBoatSpecies((prev) => {
      const next = !prev;
      saveShowBoatSpecies(next);
      return next;
    });
  };

  const handleJumpToAdvice = (speciesId: string) => {
    setSelectedSpeciesId(speciesId);
    switchTab('advice');
  };

  const currentLiveHour = activeDay?.hours[selectedHourIdx] ?? bundle?.hours[0] ?? null;
  const liveWindForMap = currentLiveHour
    ? {
        speedKmh: currentLiveHour.windSpeedKmh,
        dirDeg: currentLiveHour.windDirDeg,
        roseTr: currentLiveHour.windRoseTr,
      }
    : null;
  const tabAnimClass =
    tabDir === 'right'
      ? 'slide-from-right'
      : tabDir === 'left'
      ? 'slide-from-left'
      : 'animate-tab-in';

  const fetchedTimeLabel = bundle
    ? `${String(new Date(bundle.fetchedAt).getHours()).padStart(2, '0')}:${String(
        new Date(bundle.fetchedAt).getMinutes()
      ).padStart(2, '0')}`
    : '';

  const activeTabIndex = TABS.findIndex((t) => t.id === tab);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Sleek Top Header */}
      <header className="sticky top-0 z-30 safe-top bg-[var(--bg-glass)] backdrop-blur-xl border-b border-[var(--border-subtle)] px-3.5 pb-2.5">
        <div className="flex items-center justify-between gap-2 max-w-xl mx-auto">
          <button
            onClick={() => {
              triggerHaptic('light');
              setLocationModalOpen(true);
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left py-1 active:opacity-80"
          >
            <div className="w-9 h-9 rounded-2xl mp-accent-pill flex items-center justify-center shrink-0">
              <MapPin className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="font-extrabold text-sm truncate">{activeSpot.name}</span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] truncate flex items-center gap-1.5">
                <span>{bundle ? BASIN_LABELS[bundle.basin] : activeSpot.regionLabel}</span>
                {bundle && !bundle.fromCache && (
                  <span className="inline-flex items-center gap-1 text-emerald-400 font-semibold">
                    • <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 pulse-live inline-block" /> Canlı {fetchedTimeLabel}
                  </span>
                )}
                {bundle?.fromCache && (
                  <span className="inline-flex items-center gap-0.5 text-amber-300 font-semibold">
                    • <WifiOff className="w-3 h-3" /> Çevrimdışı
                  </span>
                )}
              </div>
            </div>
          </button>

          {/* Theme Palette & Live Refresh */}
          <div className="flex items-center gap-1.5 shrink-0 relative">
            <button
              onClick={() => {
                triggerHaptic('light');
                setThemeMenuOpen((v) => !v);
              }}
              className="p-2 rounded-xl mp-card-soft text-[var(--accent)]"
              aria-label="Tema Rengi"
            >
              <Palette className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                triggerHaptic('light');
                fetchSpotData(activeSpot);
              }}
              disabled={loading}
              className="p-2 rounded-xl mp-card-soft text-[var(--text-secondary)]"
              aria-label="Canlı Yenile"
            >
              <RefreshCw
                className={`w-4 h-4 ${loading ? 'animate-spin text-[var(--accent)]' : ''}`}
              />
            </button>

            {themeMenuOpen && (
              <div className="absolute right-0 top-11 w-48 mp-card p-2 space-y-1 shadow-2xl z-40 animate-modal-up">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)] font-bold px-2 py-1">
                  Renk Teması
                </div>
                {THEME_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    onClick={() => {
                      triggerHaptic('light');
                      setTheme(opt.id);
                      setThemeMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-semibold transition-colors ${
                      theme === opt.id ? 'mp-accent-pill' : 'hover:bg-white/5 text-[var(--text-primary)]'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/25"
                      style={{ backgroundColor: opt.swatch }}
                    />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>

        {gpsInitStatus && (
          <div className="max-w-xl mx-auto mt-1.5 flex items-center gap-1.5 text-[11px] text-[var(--accent)] px-1">
            <Loader2 className="w-3 h-3 animate-spin" />
            <span>{gpsInitStatus}</span>
          </div>
        )}
      </header>

      {/* Main Content (Swipe left/right between screens smoothly) */}
      <main
        className="flex-1 w-full max-w-xl mx-auto px-3.5 pt-3.5 pb-20"
        onTouchStart={handleTouchStart}
        onTouchEnd={handleTouchEnd}
      >
        {error && (
          <div className="mp-card p-4 text-center space-y-2.5 mb-3 border-rose-500/35">
            <p className="text-xs text-rose-300 break-words">{error}</p>
            <div className="flex items-center justify-center gap-2">
              <button
                onClick={() => fetchSpotData(activeSpot)}
                className="px-4 py-2 rounded-xl mp-accent-btn text-xs"
              >
                Tekrar Dene
              </button>
              <button
                onClick={async () => {
                  setDiagRunning(true);
                  const res = await runNetworkDiagnostics();
                  setDiagLines(res);
                  setDiagRunning(false);
                }}
                disabled={diagRunning}
                className="px-3.5 py-2 rounded-xl mp-card-soft text-xs font-semibold text-[var(--text-primary)]"
              >
                {diagRunning ? 'Test Ediliyor...' : 'Bağlantıyı Tanıla'}
              </button>
            </div>
            {diagLines && (
              <div className="text-left text-[11px] font-mono bg-black/30 rounded-xl p-2.5 space-y-1 text-slate-200">
                {diagLines.map((line, i) => (
                  <div key={i} className="break-all">
                    {line}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {loading && !bundle && tab !== 'map' && tab !== 'log' && (
          <div className="space-y-3.5 animate-pulse mt-2">
            <div className="grid grid-cols-4 gap-1.5">
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="h-12 rounded-2xl bg-white/5" />
              ))}
            </div>
            <div className="h-36 rounded-2xl bg-white/5" />
            <div className="h-40 rounded-2xl bg-white/5" />
          </div>
        )}

        {/* Persistent Memory-Cached MapTab (opens in 0ms on subsequent visits, saves mobile data!) */}
        {mapEverOpened && (
          <div className={tab === 'map' ? `block ${tabAnimClass}` : 'hidden'}>
            <MapTab
              visible={tab === 'map'}
              activeSpot={activeSpot}
              favorites={favorites}
              liveWind={liveWindForMap}
              onSelectSpot={handleSelectSpot}
              onSaveFavorite={(sp) => setFavorites(saveFavoriteSpot(sp))}
            />
          </div>
        )}

        {tab !== 'map' && (
          <div key={`${tab}-${selectedDayIdx}`} className={tabAnimClass}>
            {tab === 'forecast' && bundle && activeDay && (
              <ForecastTab
                bundle={bundle}
                selectedDayIdx={selectedDayIdx}
                selectedHourIdx={selectedHourIdx}
                daySpeciesRanking={daySpeciesRanking}
                onSelectDay={handleSelectDay}
                onSelectHour={setSelectedHourIdx}
                onSelectSpeciesForAdvice={handleJumpToAdvice}
                onOpenSpeciesTab={() => switchTab('species')}
              />
            )}

            {tab === 'species' && bundle && activeDay && (
              <SpeciesTab
                bundle={bundle}
                activeDay={activeDay}
                selectedDayIdx={selectedDayIdx}
                selectedHourIdx={selectedHourIdx}
                speciesRanking={daySpeciesRanking}
                showBoatSpecies={showBoatSpecies}
                onToggleBoatSpecies={handleToggleBoatSpecies}
                onSelectDay={handleSelectDay}
                onSelectHour={setSelectedHourIdx}
                onSelectSpeciesForAdvice={handleJumpToAdvice}
              />
            )}

            {tab === 'advice' && bundle && activeDay && (
              <AdviceTab
                bundle={bundle}
                activeDay={activeDay}
                selectedHourIdx={selectedHourIdx}
                daySpeciesRanking={daySpeciesRanking}
                catches={catches}
                showBoatSpecies={showBoatSpecies}
                selectedSpeciesId={selectedSpeciesId}
                onSelectSpeciesId={setSelectedSpeciesId}
              />
            )}

            {tab === 'log' && (
              <LogTab
                bundle={bundle}
                catches={catches}
                favorites={favorites}
                onAddCatch={(e) => setCatches(addCatchEntry(e))}
                onDeleteCatch={(id) => setCatches(deleteCatchEntry(id))}
                onSelectSpot={handleSelectSpot}
                onDeleteFavorite={(id) => setFavorites(deleteFavoriteSpot(id))}
                onBackupImported={(favs, logs) => {
                  setFavorites(favs);
                  setCatches(logs);
                }}
              />
            )}
          </div>
        )}
      </main>

      {/* Fixed Bottom Navigation with Smooth Sliding Active Pill */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 safe-bottom bg-[var(--bg-glass)] backdrop-blur-xl border-t border-[var(--border-subtle)]">
        <div className="max-w-xl mx-auto px-2 pt-1.5 relative">
          {/* Gliding Active Pill Indicator */}
          <div className="relative grid grid-cols-5">
            <div
              className="absolute inset-y-0 left-0 w-1/5 px-1 transition-transform duration-300 ease-out pointer-events-none"
              style={{ transform: `translateX(${Math.max(0, activeTabIndex) * 100}%)` }}
            >
              <div className="w-full h-full rounded-2xl bg-[var(--accent-soft)] border border-[var(--border-accent)]" />
            </div>

            {TABS.map(({ id, label, Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  onClick={() => {
                    triggerHaptic('light');
                    switchTab(id);
                  }}
                  className={`relative z-10 flex flex-col items-center justify-center py-1.5 rounded-2xl transition-all duration-200 ${
                    active ? 'text-[var(--accent)] scale-[1.04]' : 'text-[var(--text-secondary)]'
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
        </div>
      </nav>

      {/* Location & District Modal */}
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
