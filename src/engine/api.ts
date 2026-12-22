import type {
  CatchEntry,
  ForecastBundle,
  MarineHour,
  Spot,
  WeatherHour,
} from '../types/index.ts';
import { getCachedRawForecast, saveCachedRawForecast } from '../storage/store.ts';
import { detectBasin } from './basin.ts';
import {
  buildHourlyConditions,
  findBestWindowToday,
  rankSpeciesForLocation,
} from './scoring.ts';

export interface GeocodingHit {
  id: number;
  name: string;
  admin1?: string;
  country?: string;
  country_code?: string;
  latitude: number;
  longitude: number;
}

export interface RawForecastCache {
  fetchedAt: number;
  weatherHours: WeatherHour[];
  marineHours: MarineHour[];
  depthM: number | null;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 12000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Queries EMODnet Bathymetry REST API for the modeled depth at a coordinate.
 * Returns positive depth in meters (e.g., 14.2) if over water, or null if on land / unavailable.
 */
export async function fetchPointDepthM(lat: number, lon: number): Promise<number | null> {
  try {
    const geom = encodeURIComponent(`POINT(${lon.toFixed(5)} ${lat.toFixed(5)})`);
    const url = `https://rest.emodnet-bathymetry.eu/depth_sample?geom=${geom}`;
    const data = await fetchJsonWithTimeout<{ avg?: number | null; smoothed?: number | null }>(
      url,
      8000
    );
    const val = typeof data.smoothed === 'number' ? data.smoothed : data.avg;
    if (typeof val === 'number' && !Number.isNaN(val) && val < -0.2) {
      return Number(Math.abs(val).toFixed(1));
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Fetches hourly weather (with 3 past days for real barometric pressure ΔP & freshwater temp lag)
 * and hourly marine oceanography (SST, waves, currents, sea level) from Open-Meteo.
 */
export async function fetchRawWeatherAndMarine(
  lat: number,
  lon: number
): Promise<{ weatherHours: WeatherHour[]; marineHours: MarineHour[] }> {
  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&hourly=temperature_2m,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,precipitation,weather_code` +
    `&past_days=3&forecast_days=5&timezone=auto`;

  const marineUrl =
    `https://marine-api.open-meteo.com/v1/marine` +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&hourly=wave_height,wave_direction,wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl` +
    `&past_days=1&forecast_days=5&cell_selection=sea&timezone=auto`;

  const [weatherResp, marineResp] = await Promise.all([
    fetchJsonWithTimeout<{
      hourly: {
        time: string[];
        temperature_2m: (number | null)[];
        pressure_msl: (number | null)[];
        wind_speed_10m: (number | null)[];
        wind_direction_10m: (number | null)[];
        wind_gusts_10m: (number | null)[];
        cloud_cover: (number | null)[];
        precipitation: (number | null)[];
        weather_code: (number | null)[];
      };
    }>(weatherUrl, 12000),
    fetchJsonWithTimeout<{
      hourly?: {
        time: string[];
        wave_height?: (number | null)[];
        wave_direction?: (number | null)[];
        wave_period?: (number | null)[];
        sea_surface_temperature?: (number | null)[];
        ocean_current_velocity?: (number | null)[];
        ocean_current_direction?: (number | null)[];
        sea_level_height_msl?: (number | null)[];
      };
    }>(marineUrl, 12000).catch(() => ({ hourly: undefined })),
  ]);

  const wh = weatherResp.hourly;
  const weatherHours: WeatherHour[] = wh.time.map((t, i) => ({
    time: t,
    timestamp: new Date(t).getTime(),
    airTempC: wh.temperature_2m[i] ?? 15,
    pressureHpa: wh.pressure_msl[i] ?? 1015,
    windSpeedKmh: wh.wind_speed_10m[i] ?? 0,
    windGustKmh: wh.wind_gusts_10m[i] ?? wh.wind_speed_10m[i] ?? 0,
    windDirDeg: wh.wind_direction_10m[i] ?? 0,
    cloudCoverPct: wh.cloud_cover[i] ?? 0,
    precipMm: wh.precipitation[i] ?? 0,
    weatherCode: wh.weather_code[i] ?? 0,
  }));

  const mh = marineResp.hourly;
  const marineHours: MarineHour[] = mh
    ? mh.time.map((t, i) => ({
        time: t,
        sstC: mh.sea_surface_temperature?.[i] ?? null,
        waveHeightM: mh.wave_height?.[i] ?? null,
        waveDirDeg: mh.wave_direction?.[i] ?? null,
        wavePeriodS: mh.wave_period?.[i] ?? null,
        currentSpeedMs: mh.ocean_current_velocity?.[i] ?? null,
        currentDirDeg: mh.ocean_current_direction?.[i] ?? null,
        seaLevelM: mh.sea_level_height_msl?.[i] ?? null,
      }))
    : [];

  return { weatherHours, marineHours };
}

/**
 * Searches Turkish (and nearby) locations using Open-Meteo's free Turkish geocoding API.
 */
export async function searchLocations(query: string): Promise<GeocodingHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
    q
  )}&count=10&language=tr&format=json`;
  const data = await fetchJsonWithTimeout<{ results?: GeocodingHit[] }>(url, 8000);
  const items = data.results ?? [];
  // Prioritize Turkey hits first
  return items.sort((a, b) => {
    const aTr = a.country_code === 'TR' ? 0 : 1;
    const bTr = b.country_code === 'TR' ? 0 : 1;
    return aTr - bTr;
  });
}

function cacheKeyForSpot(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

/**
 * Loads complete ForecastBundle for a Spot with automatic offline caching.
 * If offline or request fails, transparently falls back to cached forecast data.
 */
export async function loadForecastForSpot(
  spot: Spot,
  catchLog: CatchEntry[],
  forceRefresh = false
): Promise<ForecastBundle> {
  const key = cacheKeyForSpot(spot.lat, spot.lon);
  const cached = getCachedRawForecast(key);
  const cacheFreshMs = 30 * 60 * 1000; // 30 minutes fresh window

  let raw: RawForecastCache | null = null;
  let fromCache = false;

  if (!forceRefresh && cached && Date.now() - cached.fetchedAt < cacheFreshMs) {
    raw = cached;
    fromCache = false; // fresh cache
  } else {
    try {
      const [{ weatherHours, marineHours }, depthSample] = await Promise.all([
        fetchRawWeatherAndMarine(spot.lat, spot.lon),
        spot.waterMode === 'freshwater'
          ? Promise.resolve(spot.knownDepthM ?? null)
          : fetchPointDepthM(spot.lat, spot.lon).then((d) => d ?? spot.knownDepthM ?? null),
      ]);
      raw = {
        fetchedAt: Date.now(),
        weatherHours,
        marineHours,
        depthM: depthSample,
      };
      saveCachedRawForecast(key, raw);
      fromCache = false;
    } catch (err) {
      if (cached) {
        raw = cached;
        fromCache = true;
      } else {
        throw err;
      }
    }
  }

  const hasMarineData = raw.marineHours.some(
    (m) => m.sstC !== null || m.waveHeightM !== null
  );
  const basin =
    spot.waterMode && spot.waterMode !== 'auto'
      ? detectBasin(spot.lat, spot.lon, spot.waterMode, hasMarineData)
      : spot.basin && spot.waterMode === undefined && !hasMarineData
      ? spot.basin
      : detectBasin(spot.lat, spot.lon, spot.waterMode ?? 'auto', hasMarineData);

  const isFreshwater = basin === 'freshwater';
  const depthM = spot.knownDepthM ?? raw.depthM;

  const { hours, solunarToday, solunarTomorrow } = buildHourlyConditions(
    spot.lat,
    spot.lon,
    raw.weatherHours,
    raw.marineHours,
    isFreshwater
  );

  const bestWindowToday = findBestWindowToday(hours);
  const speciesRanking = rankSpeciesForLocation(hours, 0, basin, depthM, catchLog);

  return {
    spot,
    basin,
    isFreshwater,
    depthM,
    fetchedAt: raw.fetchedAt,
    fromCache,
    hours,
    solunarToday,
    solunarTomorrow,
    bestWindowToday,
    speciesRanking,
  };
}
