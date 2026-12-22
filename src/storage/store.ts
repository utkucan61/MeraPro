import { PRESET_SPOTS } from '../data/spots.ts';
import type { RawForecastCache } from '../engine/api.ts';
import type { AppTheme, CatchEntry, Spot } from '../types/index.ts';

const KEYS = {
  FAVORITES: 'merapro_favorites_v1',
  CATCHES: 'merapro_catches_v1',
  ACTIVE_SPOT: 'merapro_active_spot_v1',
  USER_PICKED_SPOT: 'merapro_user_picked_v2',
  THEME: 'merapro_theme_v2',
  SHOW_BOAT: 'merapro_show_boat_v2',
  CACHE: 'merapro_forecast_cache_v2',
} as const;

const VALID_THEMES: AppTheme[] = ['ocean', 'aegean', 'dawn', 'night'];

function hasStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';
}

function readJson<T>(key: string, fallback: T): T {
  if (!hasStorage()) return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, value: unknown): void {
  if (!hasStorage()) return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

// ---- Theme (4 curated palettes) ----
export function getSavedTheme(): AppTheme {
  const t = readJson<AppTheme>(KEYS.THEME, 'ocean');
  return VALID_THEMES.includes(t) ? t : 'ocean';
}

export function saveTheme(theme: AppTheme): void {
  writeJson(KEYS.THEME, theme);
}

// ---- Shore-First vs Boat Toggle (Default: false = 100% Shore Fishing!) ----
export function getShowBoatSpecies(): boolean {
  return readJson<boolean>(KEYS.SHOW_BOAT, false);
}

export function saveShowBoatSpecies(val: boolean): void {
  writeJson(KEYS.SHOW_BOAT, val);
}

// ---- Active Spot & Auto-GPS First Launch Flag ----
export function hasUserPickedSpot(): boolean {
  return readJson<boolean>(KEYS.USER_PICKED_SPOT, false);
}

export function markUserPickedSpot(): void {
  writeJson(KEYS.USER_PICKED_SPOT, true);
}

export function getSavedActiveSpot(): Spot {
  return readJson<Spot>(KEYS.ACTIVE_SPOT, PRESET_SPOTS[0]);
}

export function saveActiveSpot(spot: Spot): void {
  writeJson(KEYS.ACTIVE_SPOT, spot);
}

// ---- Favorite Custom Spots ----
export function getFavoriteSpots(): Spot[] {
  return readJson<Spot[]>(KEYS.FAVORITES, []);
}

export function saveFavoriteSpot(spot: Spot): Spot[] {
  const existing = getFavoriteSpots();
  const tagged: Spot = {
    ...spot,
    isFavorite: true,
    createdAt: spot.createdAt ?? new Date().toISOString(),
  };
  const next = [tagged, ...existing.filter((s) => s.id !== spot.id)];
  writeJson(KEYS.FAVORITES, next);
  return next;
}

export function deleteFavoriteSpot(id: string): Spot[] {
  const next = getFavoriteSpots().filter((s) => s.id !== id);
  writeJson(KEYS.FAVORITES, next);
  return next;
}

// ---- Private Catch Log ----
export function getCatchLog(): CatchEntry[] {
  return readJson<CatchEntry[]>(KEYS.CATCHES, []);
}

export function addCatchEntry(entry: CatchEntry): CatchEntry[] {
  const next = [entry, ...getCatchLog()];
  writeJson(KEYS.CATCHES, next);
  return next;
}

export function deleteCatchEntry(id: string): CatchEntry[] {
  const next = getCatchLog().filter((c) => c.id !== id);
  writeJson(KEYS.CATCHES, next);
  return next;
}

// ---- Offline Fallback Cache ----
export function getCachedRawForecast(coordKey: string): RawForecastCache | null {
  const map = readJson<Record<string, RawForecastCache>>(KEYS.CACHE, {});
  return map[coordKey] ?? null;
}

export function saveCachedRawForecast(coordKey: string, data: RawForecastCache): void {
  const map = readJson<Record<string, RawForecastCache>>(KEYS.CACHE, {});
  map[coordKey] = data;
  const entries = Object.entries(map).sort((a, b) => b[1].fetchedAt - a[1].fetchedAt);
  const pruned: Record<string, RawForecastCache> = {};
  for (const [k, v] of entries.slice(0, 5)) {
    pruned[k] = v;
  }
  writeJson(KEYS.CACHE, pruned);
}

// ---- Serverless Friend Share (WhatsApp JSON Export & Import) ----
export interface MeraProBackup {
  app: 'MeraPro';
  version: 1;
  exportedAt: string;
  favorites: Spot[];
  catches: CatchEntry[];
}

export function buildBackupJson(): string {
  const payload: MeraProBackup = {
    app: 'MeraPro',
    version: 1,
    exportedAt: new Date().toISOString(),
    favorites: getFavoriteSpots(),
    catches: getCatchLog(),
  };
  return JSON.stringify(payload, null, 2);
}

export function mergeBackupJson(jsonText: string): {
  addedSpots: number;
  addedCatches: number;
  favorites: Spot[];
  catches: CatchEntry[];
} {
  const parsed = JSON.parse(jsonText) as Partial<MeraProBackup>;
  if (
    parsed.app !== 'MeraPro' ||
    (!Array.isArray(parsed.favorites) && !Array.isArray(parsed.catches))
  ) {
    throw new Error('Geçersiz MeraPro yedek dosyası.');
  }

  const curFav = getFavoriteSpots();
  const favIds = new Set(curFav.map((s) => s.id));
  const incomingFavs = (parsed.favorites ?? []).filter((s) => s && s.id && !favIds.has(s.id));
  const nextFavs = [...incomingFavs, ...curFav];
  writeJson(KEYS.FAVORITES, nextFavs);

  const curCatches = getCatchLog();
  const catchIds = new Set(curCatches.map((c) => c.id));
  const incomingCatches = (parsed.catches ?? []).filter(
    (c) => c && c.id && !catchIds.has(c.id)
  );
  const nextCatches = [...incomingCatches, ...curCatches].sort(
    (a, b) => b.timestamp - a.timestamp
  );
  writeJson(KEYS.CATCHES, nextCatches);

  return {
    addedSpots: incomingFavs.length,
    addedCatches: incomingCatches.length,
    favorites: nextFavs,
    catches: nextCatches,
  };
}

export interface CatchInsights {
  totalTrips: number;
  successfulTrips: number;
  totalFish: number;
  topSpeciesName: string | null;
  bestWindRose: string | null;
  fallingPressureSuccessRate: number | null;
  bestHourBucket: string | null;
}

export function summarizeCatchInsights(catches: CatchEntry[]): CatchInsights {
  if (catches.length === 0) {
    return {
      totalTrips: 0,
      successfulTrips: 0,
      totalFish: 0,
      topSpeciesName: null,
      bestWindRose: null,
      fallingPressureSuccessRate: null,
      bestHourBucket: null,
    };
  }

  const successes = catches.filter((c) => c.speciesId !== 'blank' && c.count > 0);
  const totalFish = successes.reduce((acc, c) => acc + c.count, 0);

  const speciesCounts = new Map<string, number>();
  const windCounts = new Map<string, number>();
  const hourBuckets = new Map<string, number>();

  for (const c of successes) {
    speciesCounts.set(c.speciesName, (speciesCounts.get(c.speciesName) ?? 0) + c.count);
    windCounts.set(c.env.windRoseTr, (windCounts.get(c.env.windRoseTr) ?? 0) + c.count);
    const h = c.env.hourOfDay;
    const bucket =
      h >= 5 && h < 9
        ? 'Şafak / Sabah (05-09)'
        : h >= 9 && h < 16
        ? 'Gündüz (09-16)'
        : h >= 16 && h < 21
        ? 'Akşam Suyu (16-21)'
        : 'Gece (21-05)';
    hourBuckets.set(bucket, (hourBuckets.get(bucket) ?? 0) + c.count);
  }

  const pickTop = (m: Map<string, number>): string | null => {
    let best: string | null = null;
    let max = 0;
    for (const [k, v] of m.entries()) {
      if (v > max) {
        max = v;
        best = k;
      }
    }
    return best;
  };

  const fallingTrips = catches.filter((c) => c.env.pressureDelta3h <= -0.3);
  const fallingSuccesses = fallingTrips.filter((c) => c.speciesId !== 'blank' && c.count > 0);

  return {
    totalTrips: catches.length,
    successfulTrips: successes.length,
    totalFish,
    topSpeciesName: pickTop(speciesCounts),
    bestWindRose: pickTop(windCounts),
    fallingPressureSuccessRate:
      fallingTrips.length >= 2
        ? Math.round((fallingSuccesses.length / fallingTrips.length) * 100)
        : null,
    bestHourBucket: pickTop(hourBuckets),
  };
}
