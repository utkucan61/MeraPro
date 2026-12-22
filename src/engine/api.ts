import { TURKISH_DISTRICTS } from '../data/districts.ts';
import type {
  ForecastBundle,
  MarineHour,
  Spot,
  WeatherHour,
} from '../types/index.ts';
import { getCachedRawForecast, saveCachedRawForecast } from '../storage/store.ts';
import { BASIN_LABELS, detectBasin } from './basin.ts';
import { buildHourlyConditions } from './scoring.ts';

export interface GeocodingHit {
  id: string;
  name: string;
  subtitle: string;
  latitude: number;
  longitude: number;
  waterMode?: 'auto' | 'marine' | 'freshwater';
}

export interface RawForecastCache {
  fetchedAt: number;
  weatherHours: WeatherHour[];
  marineHours: MarineHour[];
  depthM: number | null;
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 11000): Promise<T> {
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
 * Reverse-geocodes GPS or tapped map coordinates to exact Turkish District + Province
 * (e.g. "Akçaabat, Trabzon") using free keyless BigDataCloud client API.
 */
export async function reverseGeocodeTurkish(
  lat: number,
  lon: number
): Promise<{ name: string; regionLabel: string }> {
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat.toFixed(
      5
    )}&longitude=${lon.toFixed(5)}&localityLanguage=tr`;
    const d = await fetchJsonWithTimeout<{
      locality?: string;
      city?: string;
      principalSubdivision?: string;
    }>(url, 6000);
    const district = d.locality || d.city || '';
    const province = d.principalSubdivision || '';
    if (district && province && district !== province) {
      return { name: `${district}, ${province}`, regionLabel: province };
    }
    if (district || province) {
      return { name: district || province, regionLabel: province || 'Türkiye' };
    }
  } catch {
    // Graceful fallback below
  }
  const basin = detectBasin(lat, lon, 'auto', true);
  return {
    name: `Konum (${lat.toFixed(3)}, ${lon.toFixed(3)})`,
    regionLabel: BASIN_LABELS[basin],
  };
}

export async function fetchPointDepthM(lat: number, lon: number): Promise<number | null> {
  try {
    const geom = encodeURIComponent(`POINT(${lon.toFixed(5)} ${lat.toFixed(5)})`);
    const url = `https://rest.emodnet-bathymetry.eu/depth_sample?geom=${geom}`;
    const data = await fetchJsonWithTimeout<{ avg?: number | null; smoothed?: number | null }>(
      url,
      7000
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
 * Lean, live 4-day forecast (Today + 3 days) + 2 past days solely for real ΔP pressure trends.
 * Fast download, fresh data every launch when online!
 */
export async function fetchRawWeatherAndMarine(
  lat: number,
  lon: number
): Promise<{ weatherHours: WeatherHour[]; marineHours: MarineHour[] }> {
  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast` +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&hourly=temperature_2m,pressure_msl,wind_speed_10m,wind_direction_10m,wind_gusts_10m,cloud_cover,precipitation,weather_code` +
    `&past_days=2&forecast_days=4&timezone=auto`;

  const marineUrl =
    `https://marine-api.open-meteo.com/v1/marine` +
    `?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}` +
    `&hourly=wave_height,wave_direction,wave_period,sea_surface_temperature,ocean_current_velocity,ocean_current_direction,sea_level_height_msl` +
    `&past_days=1&forecast_days=4&cell_selection=sea&timezone=auto`;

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
    }>(weatherUrl, 11000),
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
    }>(marineUrl, 11000).catch(() => ({ hourly: undefined })),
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

function normalizeTr(s: string): string {
  return s
    .toLocaleLowerCase('tr-TR')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ı/g, 'i')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c');
}

/**
 * Searches instant curated Turkish districts FIRST + live Open-Meteo Turkish geocoding
 * so every district, village, cove, lake, and dam in Turkey is searchable!
 */
export async function searchLocations(query: string): Promise<GeocodingHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const qNorm = normalizeTr(q);

  // 1. Instant local Turkish district matches
  const localHits: GeocodingHit[] = TURKISH_DISTRICTS.filter((d) => {
    const haystack = normalizeTr(`${d.district} ${d.province}`);
    return haystack.includes(qNorm);
  })
    .slice(0, 8)
    .map((d) => ({
      id: d.id,
      name: `${d.district}, ${d.province}`,
      subtitle: BASIN_LABELS[d.basin],
      latitude: d.lat,
      longitude: d.lon,
      waterMode: d.waterMode,
    }));

  // 2. Live online geocoding for any village/town/bay/lake across all 81 provinces
  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      q
    )}&count=10&language=tr&format=json`;
    const data = await fetchJsonWithTimeout<{
      results?: {
        id: number;
        name: string;
        admin1?: string;
        admin2?: string;
        country?: string;
        country_code?: string;
        latitude: number;
        longitude: number;
      }[];
    }>(url, 6000);

    const remoteHits: GeocodingHit[] = (data.results ?? [])
      .filter((r) => r.country_code === 'TR' || !r.country_code)
      .map((r) => ({
        id: `geo-${r.id}`,
        name: r.admin1 && r.admin1 !== r.name ? `${r.name}, ${r.admin1}` : r.name,
        subtitle: [r.admin2, r.admin1, r.country].filter(Boolean).join(' • ') || 'Türkiye',
        latitude: r.latitude,
        longitude: r.longitude,
        waterMode: 'auto' as const,
      }));

    // Merge deduplicated by name
    const seen = new Set(localHits.map((h) => normalizeTr(h.name)));
    for (const rh of remoteHits) {
      const k = normalizeTr(rh.name);
      if (!seen.has(k)) {
        seen.add(k);
        localHits.push(rh);
      }
    }
  } catch {
    // Offline: local district matches still work!
  }

  return localHits.slice(0, 12);
}

function cacheKeyForSpot(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

/**
 * NETWORK-FIRST forecast loader:
 * Always pulls LIVE fresh data when online (no stale 30-min wait!).
 * Transparently falls back to last cached snapshot only when offline / unreachable.
 */
export async function loadForecastForSpot(spot: Spot): Promise<ForecastBundle> {
  const key = cacheKeyForSpot(spot.lat, spot.lon);
  const cached = getCachedRawForecast(key);

  let raw: RawForecastCache;
  let fromCache = false;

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

  const { hours, days, solunarByDate } = buildHourlyConditions(
    spot.lat,
    spot.lon,
    basin,
    raw.weatherHours,
    raw.marineHours,
    isFreshwater
  );

  return {
    spot,
    basin,
    isFreshwater,
    depthM,
    fetchedAt: raw.fetchedAt,
    fromCache,
    hours,
    days,
    solunarByDate,
  };
}
