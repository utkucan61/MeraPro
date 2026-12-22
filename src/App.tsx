import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { App as CapApp } from '@capacitor/app';
import { Geolocation } from '@capacitor/geolocation';
import { StatusBar, Style } from '@capacitor/status-bar';
import {
  Activity,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  Download,
  ExternalLink,
  Fish,
  HelpCircle,
  Loader2,
  Map as MapIcon,
  MapPin,
  Palette,
  RefreshCw,
  Sparkles,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { AdviceTab, type AdviceSubTab } from './components/AdviceTab.tsx';
import { ForecastTab } from './components/ForecastTab.tsx';
import { LocationModal } from './components/LocationModal.tsx';
import { LogTab } from './components/LogTab.tsx';
import { SpeciesTab } from './components/SpeciesTab.tsx';
import {
  getInstantCachedBundle,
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
import {
  applyLiveOtaUpdate,
  checkForAppUpdate,
  CURRENT_APP_VERSION,
  type UpdateCheckResult,
} from './utils/updater.ts';
import type { AppTheme, CatchEntry, ForecastBundle, Spot } from './types/index.ts';

// Code-split MapLibre (~800KB) so the initial Tahmin screen opens significantly faster!
const LazyMapTab = React.lazy(() =>
  import('./components/MapTab.tsx').then((m) => ({ default: m.MapTab }))
);

type TabId = 'forecast' | 'species' | 'advice' | 'map' | 'log';

const TABS: { id: TabId; label: string; Icon: React.FC<{ className?: string }> }[] = [
  { id: 'forecast', label: 'Tahmin', Icon: Activity },
  { id: 'species', label: 'Balıklar', Icon: Fish },
  { id: 'advice', label: 'Öneri', Icon: Wrench },
  { id: 'map', label: 'Harita', Icon: MapIcon },
  { id: 'log', label: 'Günlük', Icon: BookOpen },
];

const THEME_OPTIONS: { id: AppTheme; label: string; bg: string; swatch: string }[] = [
  { id: 'ocean', label: 'Canlı Okyanus', bg: '#061326', swatch: '#00e5ff' },
  { id: 'aegean', label: 'Ege Turkuazı', bg: '#04191e', swatch: '#00f5d4' },
  { id: 'dawn', label: 'Şafak Mercan', bg: '#100d24', swatch: '#ff8a3d' },
  { id: 'night', label: 'Gece Kırmızı', bg: '#0c0204', swatch: '#ff4444' },
];

export default function App() {
  const [tab, setTab] = useState<TabId>('forecast');
  const [tabDir, setTabDir] = useState<'none' | 'right' | 'left'>('none');
  const [mapEverOpened, setMapEverOpened] = useState(false);
  const swipeStartRef = useRef<{ x: number; y: number; blocked: boolean } | null>(null);

  const [theme, setTheme] = useState<AppTheme>(() => getSavedTheme());
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [helpModalOpen, setHelpModalOpen] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateDownloading, setUpdateDownloading] = useState(false);
  const [updateProgress, setUpdateProgress] = useState(0);
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [updateApplyMsg, setUpdateApplyMsg] = useState<string | null>(null);
  const [updateBannerDismissed, setUpdateBannerDismissed] = useState(false);
  const [showBoatSpecies, setShowBoatSpecies] = useState<boolean>(() => getShowBoatSpecies());

  const [activeSpot, setActiveSpot] = useState<Spot>(() => getSavedActiveSpot());
  const [favorites, setFavorites] = useState<Spot[]>(() => getFavoriteSpots());
  const [catches, setCatches] = useState<CatchEntry[]>(() => getCatchLog());

  // 0ms Instant Startup: hydrate cached snapshot immediately while fresh live data loads silently
  const [bundle, setBundle] = useState<ForecastBundle | null>(() =>
    getInstantCachedBundle(getSavedActiveSpot())
  );
  const [loading, setLoading] = useState<boolean>(true);
  const [gpsInitStatus, setGpsInitStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [diagLines, setDiagLines] = useState<string[] | null>(null);
  const [diagRunning, setDiagRunning] = useState(false);

  const [selectedDayIdx, setSelectedDayIdx] = useState<number>(0);
  const [selectedHourIdx, setSelectedHourIdx] = useState<number>(0);
  const [selectedSpeciesId, setSelectedSpeciesId] = useState<string>('levrek');
  const [adviceSubTab, setAdviceSubTab] = useState<AdviceSubTab>('rig');
  const [locationModalOpen, setLocationModalOpen] = useState<boolean>(false);

  // Track open 24h Species Modal so Android Back button closes it cleanly
  const [speciesModalOpen, setSpeciesModalOpen] = useState(false);
  const [closeSpeciesModalSignal, setCloseSpeciesModalSignal] = useState(0);

  const fetchSeqRef = useRef(0);

  // Keep MapTab mounted once opened so returning to Map is 0ms instant & saves mobile data
  useEffect(() => {
    if (tab === 'map' && !mapEverOpened) {
      setMapEverOpened(true);
    }
  }, [tab, mapEverOpened]);

  // Battery & GPU saver: pause ambient orb animations when app is hidden OR away from Forecast tab
  useEffect(() => {
    const syncPaused = () => {
      document.documentElement.classList.toggle('mp-paused', document.hidden || tab !== 'forecast');
    };
    syncPaused();
    document.addEventListener('visibilitychange', syncPaused);
    return () => document.removeEventListener('visibilitychange', syncPaused);
  }, [tab]);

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

  // Silent background check for new MeraPro updates 2.5s after app opens (zero launch lag!)
  useEffect(() => {
    const timer = setTimeout(() => {
      checkForAppUpdate()
        .then((res) => {
          if (res.status === 'update_available' || res.status === 'native_apk_required') {
            setUpdateResult(res);
          }
        })
        .catch(() => {});
    }, 2500);
    return () => clearTimeout(timer);
  }, []);

  const handleCheckUpdates = useCallback(async () => {
    triggerHaptic('light');
    setUpdateChecking(true);
    setUpdateApplyMsg(null);
    const res = await checkForAppUpdate();
    setUpdateResult(res);
    setUpdateChecking(false);
  }, []);

  const handleApplyLiveUpdate = useCallback(async () => {
    if (!updateResult?.manifest) return;
    triggerHaptic('medium');
    setUpdateDownloading(true);
    setUpdateProgress(5);
    setUpdateApplyMsg(null);
    const res = await applyLiveOtaUpdate(updateResult.manifest, (pct) => setUpdateProgress(pct));
    setUpdateApplyMsg(res.message);
    if (!res.ok) {
      setUpdateDownloading(false);
    }
  }, [updateResult]);

  // Android Hardware / Gesture Back button handler (closes overlays cleanly before switching tab)
  useEffect(() => {
    let removeListener: (() => void) | undefined;
    CapApp.addListener('backButton', () => {
      if (updateModalOpen) {
        setUpdateModalOpen(false);
      } else if (helpModalOpen) {
        setHelpModalOpen(false);
      } else if (themeMenuOpen) {
        setThemeMenuOpen(false);
      } else if (locationModalOpen) {
        setLocationModalOpen(false);
      } else if (speciesModalOpen) {
        setCloseSpeciesModalSignal((n) => n + 1);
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
  }, [updateModalOpen, helpModalOpen, themeMenuOpen, locationModalOpen, speciesModalOpen, tab]);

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

  // 0ms Instant Cache-First Render + Silent Live Network Refresh
  const fetchSpotData = useCallback(async (spot: Spot) => {
    const seq = ++fetchSeqRef.current;
    const instant = getInstantCachedBundle(spot);
    if (instant) {
      setBundle(instant);
      setSelectedDayIdx(0);
      setSelectedHourIdx(0);
    } else {
      setBundle((prev) => (prev && prev.spot.id === spot.id ? prev : null));
    }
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
      if (!instant) {
        setError(
          err instanceof Error
            ? `Canlı veri alınamadı (${err.message}).`
            : 'Canlı veri alınamadı.'
        );
      }
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    saveActiveSpot(activeSpot);
    fetchSpotData(activeSpot);
  }, [activeSpot, fetchSpotData]);

  // Auto-refresh live data when returning to foreground (>60s old)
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

  const handleSelectDay = useCallback((dayIdx: number) => {
    setSelectedDayIdx(dayIdx);
    setSelectedHourIdx(0);
  }, []);

  const handleSelectSpot = useCallback(
    (spot: Spot) => {
      markUserPickedSpot();
      setActiveSpot(spot);
      if (tab === 'map') setTab('forecast');
    },
    [tab]
  );

  const handleToggleBoatSpecies = useCallback(() => {
    setShowBoatSpecies((prev) => {
      const next = !prev;
      saveShowBoatSpecies(next);
      return next;
    });
  }, []);

  const handleJumpToAdvice = useCallback(
    (speciesId: string) => {
      setSelectedSpeciesId(speciesId);
      setAdviceSubTab('rig');
      switchTab('advice');
    },
    [switchTab]
  );

  const handleOpenBaitMatcher = useCallback(() => {
    setAdviceSubTab('my_bait');
    switchTab('advice');
  }, [switchTab]);

  const handleOpenSpeciesTab = useCallback(() => {
    switchTab('species');
  }, [switchTab]);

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
    <div className="min-h-screen flex flex-col mp-hero-glow text-[var(--text-primary)]">
      {/* Crisp High-FPS Top Header (No expensive backdrop-blur on scroll!) */}
      <header className="sticky top-0 z-30 safe-top bg-[var(--bg-glass)] border-b border-[var(--border-subtle)] px-3.5 pb-2.5">
        <div className="flex items-center justify-between gap-2 max-w-xl mx-auto">
          <button
            onClick={() => {
              triggerHaptic('light');
              setLocationModalOpen(true);
            }}
            className="flex items-center gap-2.5 min-w-0 flex-1 text-left py-1 active:opacity-80"
          >
            <div className="relative w-9 h-9 rounded-2xl mp-accent-pill flex items-center justify-center shrink-0">
              {gpsInitStatus && (
                <span className="absolute inset-0 rounded-2xl bg-[var(--accent)]/30 radar-ping" />
              )}
              <MapPin className="w-4 h-4 relative z-10" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <span className="font-extrabold text-sm truncate">{activeSpot.name}</span>
                <ChevronDown className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] truncate flex items-center gap-1.5">
                <span>{bundle ? BASIN_LABELS[bundle.basin] : activeSpot.regionLabel}</span>
                {loading && bundle ? (
                  <span className="inline-flex items-center gap-1 text-[var(--accent)] font-semibold">
                    • Yenileniyor...
                  </span>
                ) : bundle && !bundle.fromCache ? (
                  <span className="inline-flex items-center gap-1 text-emerald-300 font-semibold">
                    • <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 pulse-live inline-block" /> Canlı {fetchedTimeLabel}
                  </span>
                ) : bundle?.fromCache ? (
                  <span className="inline-flex items-center gap-0.5 text-amber-300 font-semibold">
                    • <WifiOff className="w-3 h-3" /> Önbellek
                  </span>
                ) : null}
              </div>
            </div>
          </button>

          {/* Update Checker + Mini Guide (?) + Theme Palette + Live Refresh */}
          <div className="flex items-center gap-1 shrink-0 relative">
            <button
              onClick={() => {
                triggerHaptic('light');
                setThemeMenuOpen(false);
                setUpdateModalOpen(true);
                if (!updateResult) {
                  handleCheckUpdates();
                }
              }}
              className="relative p-2 rounded-xl mp-card-soft text-emerald-300 active:scale-90 transition-transform"
              aria-label="Güncellemeyi Kontrol Et"
              title="Güncellemeyi Kontrol Et"
            >
              <Download className="w-4 h-4" />
              {(updateResult?.status === 'update_available' ||
                updateResult?.status === 'native_apk_required') && (
                <span className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border border-[#061326] pulse-live" />
              )}
            </button>
            <button
              onClick={() => {
                triggerHaptic('light');
                setThemeMenuOpen(false);
                setHelpModalOpen(true);
              }}
              className="p-2 rounded-xl mp-card-soft text-amber-300 active:scale-90 transition-transform"
              aria-label="Hızlı Rehber"
              title="Hızlı Rehber"
            >
              <HelpCircle className="w-4 h-4" />
            </button>
            <button
              onClick={() => {
                triggerHaptic('light');
                setThemeMenuOpen((v) => !v);
              }}
              className="p-2 rounded-xl mp-card-soft text-[var(--accent)] active:scale-90 transition-transform"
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
              className="p-2 rounded-xl mp-card-soft text-[var(--text-secondary)] active:scale-90 transition-transform"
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
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                      theme === opt.id ? 'mp-accent-pill' : 'hover:bg-white/6 text-[var(--text-primary)]'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-white/30 shadow-sm"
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

        {!updateBannerDismissed &&
          (updateResult?.status === 'update_available' ||
            updateResult?.status === 'native_apk_required') &&
          updateResult.manifest && (
            <div className="max-w-xl mx-auto mt-2 flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/45 text-xs">
              <button
                onClick={() => {
                  triggerHaptic('medium');
                  setUpdateModalOpen(true);
                }}
                className="flex items-center gap-1.5 text-emerald-200 font-bold truncate flex-1 text-left"
              >
                <Sparkles className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span className="truncate">
                  Yeni güncelleme hazır (v{updateResult.manifest.version}) — Güncelle →
                </span>
              </button>
              <button
                onClick={() => setUpdateBannerDismissed(true)}
                className="text-emerald-200/70 p-0.5 shrink-0"
                aria-label="Kapat"
              >
                <X className="w-3.5 h-3.5" />
              </button>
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
          <div className="mp-card p-4 text-center space-y-2.5 mb-3 border-rose-500/40">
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
              <div className="text-left text-[11px] font-mono bg-black/35 rounded-xl p-2.5 space-y-1 text-slate-200">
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
            <div className="grid grid-cols-4 gap-2">
              {[0, 1, 2, 3].map((k) => (
                <div key={k} className="h-12 rounded-2xl bg-white/8" />
              ))}
            </div>
            <div className="h-44 rounded-2xl bg-white/8" />
            <div className="h-36 rounded-2xl bg-white/8" />
          </div>
        )}

        {/* Lazy-Loaded & Memory-Cached MapTab (opens in 0ms on subsequent visits!) */}
        {mapEverOpened && (
          <div className={tab === 'map' ? `block ${tabAnimClass}` : 'hidden'}>
            <Suspense
              fallback={
                <div className="mp-card h-[calc(100vh-146px)] min-h-[430px] flex flex-col items-center justify-center gap-2.5 text-xs text-[var(--text-secondary)]">
                  <Loader2 className="w-7 h-7 animate-spin text-[var(--accent)]" />
                  <span className="font-semibold">Uydu ve Deniz Haritası hazırlanıyor...</span>
                </div>
              }
            >
              <LazyMapTab
                visible={tab === 'map'}
                activeSpot={activeSpot}
                activeBasin={bundle?.basin ?? null}
                favorites={favorites}
                liveWind={liveWindForMap}
                liveHour={currentLiveHour}
                onSelectSpot={handleSelectSpot}
                onSaveFavorite={(sp) => setFavorites(saveFavoriteSpot(sp))}
              />
            </Suspense>
          </div>
        )}

        {tab !== 'map' && (
          <div key={tab} className={tabAnimClass}>
            {tab === 'forecast' && bundle && activeDay && (
              <ForecastTab
                bundle={bundle}
                selectedDayIdx={selectedDayIdx}
                selectedHourIdx={selectedHourIdx}
                daySpeciesRanking={daySpeciesRanking}
                onSelectDay={handleSelectDay}
                onSelectHour={setSelectedHourIdx}
                onSelectSpeciesForAdvice={handleJumpToAdvice}
                onOpenSpeciesTab={handleOpenSpeciesTab}
                onOpenBaitMatcher={handleOpenBaitMatcher}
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
                closeModalSignal={closeSpeciesModalSignal}
                onDetailModalChange={setSpeciesModalOpen}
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
                subTab={adviceSubTab}
                onChangeSubTab={setAdviceSubTab}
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

      {/* Fixed Bottom Navigation with Smooth Gliding Active Pill (Zero blur lag!) */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 safe-bottom bg-[var(--bg-glass)] border-t border-[var(--border-subtle)]">
        <div className="max-w-xl mx-auto px-2 pt-1.5 relative">
          <div className="relative grid grid-cols-5">
            <div
              className="absolute inset-y-0 left-0 w-1/5 px-1 transition-transform duration-300 ease-out pointer-events-none"
              style={{ transform: `translateX(${Math.max(0, activeTabIndex) * 100}%)` }}
            >
              <div className="w-full h-full rounded-2xl bg-[var(--accent-soft)] border border-[var(--border-accent)] shadow-sm" />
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
                    active ? 'text-[var(--accent)] scale-[1.05]' : 'text-[var(--text-secondary)]'
                  }`}
                >
                  <Icon className={`w-5 h-5 ${active ? 'stroke-[2.5]' : 'stroke-[1.8]'}`} />
                  <span className={`text-[10px] mt-0.5 ${active ? 'font-extrabold' : 'font-semibold'}`}>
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

      {/* 10-Second Plain-Turkish Mini Guide Modal (?) */}
      {helpModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-black/80 flex items-end sm:items-center justify-center p-3 safe-bottom"
            onClick={() => setHelpModalOpen(false)}
          >
            <div
              className="w-full max-w-xl mp-card p-4 space-y-3 animate-modal-up max-h-[85vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-base font-black text-[var(--accent)]">
                    10 Saniyede MeraPro Rehberi
                  </h3>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Teknik kelimelere takılmadan tek bakışta anla
                  </p>
                </div>
                <button
                  onClick={() => setHelpModalOpen(false)}
                  className="p-2 rounded-xl mp-card-soft text-[var(--text-secondary)]"
                  aria-label="Kapat"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2 text-xs">
                <div className="mp-card-soft p-3 space-y-1.5">
                  <div className="font-extrabold text-white">1. Renkler Ne Anlama Geliyor?</div>
                  <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                    <span className="px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-200 font-bold">
                      🟢 76+ Çok İyi (Kaçırma)
                    </span>
                    <span className="px-2 py-1 rounded-lg bg-cyan-500/20 text-cyan-200 font-bold">
                      🔵 58–75 İyi (Verimli)
                    </span>
                    <span className="px-2 py-1 rounded-lg bg-amber-500/20 text-amber-200 font-bold">
                      🟡 42–57 Orta (Sabırlı Ol)
                    </span>
                    <span className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-200 font-bold">
                      🔴 41- Zayıf / Bekle
                    </span>
                  </div>
                </div>

                <div className="mp-card-soft p-3 space-y-1">
                  <div className="font-extrabold text-emerald-300">2. Elindeki Yeme Göre Balık Bul</div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    Ana ekrandaki yeşil <strong className="text-white">“Elindeki Yeme Göre Balık Bul”</strong> butonuna veya alttan <strong className="text-white">Öneri → Yemime Göre</strong> sekmesine gir; elindeki yemi (tavuk ciğeri, boru kurdu, sahte...) ve zemini seç, hangi balığın geleceğini anında gör.
                  </p>
                </div>

                <div className="mp-card-soft p-3 space-y-1">
                  <div className="font-extrabold text-cyan-300">3. Barometrik Basınç & Kartlar</div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    Basınç düşerken balıklar hava değişimi öncesi kıyıda yemlenir. Ana ekrandaki 6 hava/deniz kartından <strong className="text-white">hangisine dokunursan dokun</strong> 1 cümlelik Türkçe anlamı açılır.
                  </p>
                </div>

                <div className="mp-card-soft p-3 space-y-1">
                  <div className="font-extrabold text-amber-300">4. Solunar Majör & Altın Saat</div>
                  <p className="text-[var(--text-secondary)] leading-relaxed">
                    <strong className="text-amber-200">Sarı nokta (Solunar Majör)</strong> Ay’ın çekim gücünün balığı yemlendirdiği 2 saatlik zirvedir. <strong className="text-orange-300">Turuncu nokta (Altın Saat)</strong> gün doğumu/batımı alacakaranlığıdır — ikisi çakışırsa en iyi saattir!
                  </p>
                </div>
              </div>

              <div className="flex gap-2">
                <button
                  onClick={() => {
                    setHelpModalOpen(false);
                    setUpdateModalOpen(true);
                    handleCheckUpdates();
                  }}
                  className="flex-1 py-2.5 rounded-xl mp-card-soft text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Güncelleme (v{CURRENT_APP_VERSION})
                </button>
                <button
                  onClick={() => setHelpModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl mp-accent-btn text-xs"
                >
                  Anladım, Kapat
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* In-App Live OTA Update Modal ("Güncellemeyi Kontrol Et" -> 2s update without reinstalling APK!) */}
      {updateModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-black/80 flex items-end sm:items-center justify-center p-3 safe-bottom"
            onClick={() => !updateDownloading && setUpdateModalOpen(false)}
          >
            <div
              className="w-full max-w-xl mp-card p-4 space-y-3.5 animate-modal-up"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-black text-emerald-300 flex items-center gap-1.5">
                    <Download className="w-4 h-4" /> MeraPro Canlı Güncelleme
                  </h3>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Mevcut Sürüm: <strong className="text-white">v{CURRENT_APP_VERSION}</strong> • Kayıtların silinmez
                  </p>
                </div>
                {!updateDownloading && (
                  <button
                    onClick={() => setUpdateModalOpen(false)}
                    className="p-2 rounded-xl mp-card-soft text-[var(--text-secondary)]"
                    aria-label="Kapat"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {updateChecking ? (
                <div className="mp-card-soft p-4 flex items-center justify-center gap-2.5 text-xs text-[var(--accent)]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span className="font-bold">Yeni sürüm kontrol ediliyor...</span>
                </div>
              ) : updateResult ? (
                <div className="mp-card-soft p-3.5 space-y-2.5 text-xs">
                  {updateResult.status === 'up_to_date' && (
                    <div className="flex items-center gap-2 text-emerald-300 font-bold">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>{updateResult.message}</span>
                    </div>
                  )}

                  {(updateResult.status === 'update_available' ||
                    updateResult.status === 'native_apk_required') &&
                    updateResult.manifest && (
                      <>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-black text-sm text-emerald-300">
                            Yeni Sürüm: v{updateResult.manifest.version}
                          </span>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 font-bold">
                            {updateResult.status === 'update_available' ? 'Anlık Güncelleme' : 'APK Güncelleme'}
                          </span>
                        </div>
                        <p className="text-[var(--text-primary)] leading-relaxed bg-black/25 rounded-xl p-2.5 text-[11px]">
                          {updateResult.manifest.notes}
                        </p>

                        {updateDownloading && (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] font-bold text-[var(--accent)]">
                              <span>İndiriliyor & uygulanıyor...</span>
                              <span>%{updateProgress}</span>
                            </div>
                            <div className="w-full h-2.5 rounded-full bg-black/40 overflow-hidden">
                              <div
                                className="h-full rounded-full mp-accent-btn transition-[width] duration-200"
                                style={{ width: `${Math.max(8, updateProgress)}%` }}
                              />
                            </div>
                          </div>
                        )}

                        {updateResult.status === 'update_available' && !updateDownloading && (
                          <button
                            onClick={handleApplyLiveUpdate}
                            className="w-full py-3 rounded-xl bg-emerald-400 text-slate-950 font-black text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
                          >
                            <Sparkles className="w-4 h-4" /> Şimdi Güncelle (2 sn — Silmeden!)
                          </button>
                        )}

                        <a
                          href={updateResult.manifest.apkUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="w-full py-2.5 rounded-xl mp-card-soft border border-white/15 text-[var(--accent)] font-bold text-xs flex items-center justify-center gap-1.5"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          {updateResult.status === 'native_apk_required'
                            ? 'Yeni APK Dosyasını İndir'
                            : 'Alternatif: Tam APK İndir'}
                        </a>
                      </>
                    )}

                  {updateResult.status === 'error' && (
                    <p className="text-amber-200 leading-relaxed">{updateResult.message}</p>
                  )}

                  {updateApplyMsg && (
                    <p className="text-[11px] text-cyan-200 font-semibold">{updateApplyMsg}</p>
                  )}
                </div>
              ) : null}

              {!updateDownloading && (
                <button
                  onClick={handleCheckUpdates}
                  disabled={updateChecking}
                  className="w-full py-2.5 rounded-xl mp-accent-btn text-xs flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${updateChecking ? 'animate-spin' : ''}`} />
                  Güncellemeyi Kontrol Et
                </button>
              )}
            </div>
          </div>,
          document.body
        )}
    </div>
  );
}
