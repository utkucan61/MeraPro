import {
  findNearestTurkishDistrict,
  TURKISH_DISTRICTS,
} from '../data/districts.ts';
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

/**
 * Resilient Dual-Transport JSON Fetcher:
 * 1. On Android/iOS Capacitor native runtime: uses CapacitorHttp.get() (native OkHttp/HttpURLConnection)
 *    which bypasses WebView CORS, Chromium DNS/IPv6 bugs, and AbortController quirks.
 * 2. Automatically falls back to standard window.fetch() (and retries once on mobile hiccup).
 */
async function fetchJsonResilient<T>(
  url: string,
  timeoutMs = 15000,
  extraHeaders: Record<string, string> = {}
): Promise<T> {
  const errors: string[] = [];

  // Attempt 1: Native CapacitorHttp (only on native Android/iOS)
  if (typeof window !== 'undefined') {
    try {
      const { Capacitor, CapacitorHttp } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const resp = await CapacitorHttp.get({
          url,
          headers: {
            Accept: 'application/json',
            ...extraHeaders,
          },
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
        });
        if (resp.status >= 200 && resp.status < 300) {
          const parsed =
            typeof resp.data === 'string' ? JSON.parse(resp.data) : resp.data;
          return parsed as T;
        }
        errors.push(`NativeHTTP ${resp.status}`);
      }
    } catch (e) {
      errors.push(`NativeHTTP: ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  // Attempt 2: Standard fetch() with Promise.race timeout (works in browser, Node, and WebView fallback)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fetchPromise = fetch(url, {
        headers: {
          Accept: 'application/json',
          ...extraHeaders,
        },
      });
      const timeoutPromise = new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error(`Timeout ${timeoutMs}ms`)), timeoutMs)
      );
      const res = await Promise.race([fetchPromise, timeoutPromise]);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      return (await res.json()) as T;
    } catch (e) {
      errors.push(`Fetch#${attempt + 1}: ${e instanceof Error ? e.message : String(e)}`);
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 600));
      }
    }
  }

  throw new Error(errors.join(' | '));
}

/**
 * 3-Layer Turkish District Resolver (NEVER returns ugly coordinate numbers!):
 * Layer 1: BigDataCloud adminLevel=6 (İlçe) + adminLevel=4 (İl)
 * Layer 2: OpenStreetMap Nominatim (zoom=10 district level)
 * Layer 3: Built-in 100% Offline Haversine Nearest Turkish District
 */
export async function reverseGeocodeTurkish(
  lat: number,
  lon: number
): Promise<{ name: string; regionLabel: string; matchedDistrict?: boolean }> {
  // Layer 1: BigDataCloud Turkish admin levels (adminLevel 6 = İlçe, adminLevel 4 = İl)
  try {
    const url = `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat.toFixed(
      5
    )}&longitude=${lon.toFixed(5)}&localityLanguage=tr`;
    const d = await fetchJsonResilient<{
      locality?: string;
      city?: string;
      principalSubdivision?: string;
      localityInfo?: {
        administrative?: { name?: string; adminLevel?: number }[];
      };
    }>(url, 8000);

    const admins = d.localityInfo?.administrative ?? [];
    const ilceObj = admins.find((a) => a.adminLevel === 6 && a.name);
    const ilObj = admins.find((a) => a.adminLevel === 4 && a.name);

    const ilce = (ilceObj?.name || d.city || d.locality || '').trim();
    const il = (ilObj?.name || d.principalSubdivision || '').trim();

    if (ilce && il && ilce !== il) {
      return { name: `${ilce}, ${il}`, regionLabel: il, matchedDistrict: true };
    }
    if (ilce || il) {
      return {
        name: ilce || il,
        regionLabel: il || 'Türkiye',
        matchedDistrict: true,
      };
    }
  } catch {
    // Proceed to Layer 2
  }

  // Layer 2: OpenStreetMap Nominatim (zoom=10 = district level, not tiny street/neighborhood)
  try {
    const nomUrl = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat.toFixed(
      5
    )}&lon=${lon.toFixed(5)}&accept-language=tr&zoom=10`;
    const nom = await fetchJsonResilient<{
      address?: {
        town?: string;
        county?: string;
        city_district?: string;
        municipality?: string;
        city?: string;
        province?: string;
        state?: string;
      };
    }>(nomUrl, 8000, { 'User-Agent': 'MeraProApp/2.1' });

    const addr = nom.address;
    if (addr) {
      const ilce = (
        addr.town ||
        addr.county ||
        addr.city_district ||
        addr.municipality ||
        ''
      ).trim();
      const il = (addr.province || addr.state || addr.city || '').trim();
      if (ilce && il && ilce !== il) {
        return { name: `${ilce}, ${il}`, regionLabel: il, matchedDistrict: true };
      }
      if (ilce || il) {
        return { name: ilce || il, regionLabel: il || 'Türkiye', matchedDistrict: true };
      }
    }
  } catch {
    // Proceed to Layer 3 Offline Fallback
  }

  // Layer 3: 100% Offline Haversine Nearest Turkish District (NEVER raw coordinates!)
  const nearest = findNearestTurkishDistrict(lat, lon);
  return {
    name: `${nearest.district.district}, ${nearest.district.province}`,
    regionLabel: `${nearest.district.province} (~${nearest.distanceKm} km)`,
    matchedDistrict: true,
  };
}

export async function fetchPointDepthM(lat: number, lon: number): Promise<number | null> {
  try {
    const geom = encodeURIComponent(`POINT(${lon.toFixed(5)} ${lat.toFixed(5)})`);
    const url = `https://rest.emodnet-bathymetry.eu/depth_sample?geom=${geom}`;
    const data = await fetchJsonResilient<{ avg?: number | null; smoothed?: number | null }>(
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
 * Backup Weather Provider: Norwegian Meteorological Institute (MET Norway, api.met.no).
 * Free, reliable ECMWF/MEPS global hourly forecast used automatically if Open-Meteo is unreachable.
 */
async function fetchWeatherFromMetNorway(lat: number, lon: number): Promise<WeatherHour[]> {
  const url = `https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${lat.toFixed(
    4
  )}&lon=${lon.toFixed(4)}`;
  const resp = await fetchJsonResilient<{
    properties?: {
      timeseries?: {
        time: string;
        data?: {
          instant?: {
            details?: {
              air_temperature?: number;
              air_pressure_at_sea_level?: number;
              wind_speed?: number;
              wind_from_direction?: number;
              cloud_area_fraction?: number;
            };
          };
          next_1_hours?: {
            details?: { precipitation_amount?: number };
          };
        };
      }[];
    };
  }>(url, 14000, { 'User-Agent': 'MeraProApp/2.1 github.com/utkucan61/MeraPro' });

  const list = resp.properties?.timeseries ?? [];
  if (list.length === 0) throw new Error('MET Norway empty timeseries');

  return list.map((item) => {
    const d = new Date(item.time);
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const det = item.data?.instant?.details;
    const windKmh = (det?.wind_speed ?? 0) * 3.6;
    return {
      time: `${y}-${m}-${dd}T${hh}:00`,
      timestamp: d.getTime(),
      airTempC: det?.air_temperature ?? 15,
      pressureHpa: det?.air_pressure_at_sea_level ?? 1015,
      windSpeedKmh: Number(windKmh.toFixed(1)),
      windGustKmh: Number((windKmh * 1.35).toFixed(1)),
      windDirDeg: det?.wind_from_direction ?? 0,
      cloudCoverPct: det?.cloud_area_fraction ?? 0,
      precipMm: item.data?.next_1_hours?.details?.precipitation_amount ?? 0,
      weatherCode: 0,
    };
  });
}

/**
 * Fetches live 4-day weather (Open-Meteo primary -> MET Norway automatic fallback)
 * and live Open-Meteo marine oceanography (SST, waves, currents, sea level).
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

  let weatherHours: WeatherHour[];
  try {
    const weatherResp = await fetchJsonResilient<{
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
    }>(weatherUrl, 15000);

    const wh = weatherResp.hourly;
    weatherHours = wh.time.map((t, i) => ({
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
  } catch (openMeteoErr) {
    // Automatic independent weather fallback (MET Norway)
    try {
      weatherHours = await fetchWeatherFromMetNorway(lat, lon);
    } catch (metErr) {
      throw new Error(
        `Open-Meteo: ${openMeteoErr instanceof Error ? openMeteoErr.message : String(openMeteoErr)} | MET: ${
          metErr instanceof Error ? metErr.message : String(metErr)
        }`
      );
    }
  }

  let marineHours: MarineHour[] = [];
  try {
    const marineResp = await fetchJsonResilient<{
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
    }>(marineUrl, 14000);

    const mh = marineResp.hourly;
    if (mh) {
      marineHours = mh.time.map((t, i) => ({
        time: t,
        sstC: mh.sea_surface_temperature?.[i] ?? null,
        waveHeightM: mh.wave_height?.[i] ?? null,
        waveDirDeg: mh.wave_direction?.[i] ?? null,
        wavePeriodS: mh.wave_period?.[i] ?? null,
        currentSpeedMs: mh.ocean_current_velocity?.[i] ?? null,
        currentDirDeg: mh.ocean_current_direction?.[i] ?? null,
        seaLevelM: mh.sea_level_height_msl?.[i] ?? null,
      }));
    }
  } catch {
    // Marine layer optional — weather still renders cleanly even if marine endpoint fails
  }

  return { weatherHours, marineHours };
}

/** Built-in connection diagnostic tool callable from error UI */
export async function runNetworkDiagnostics(): Promise<string[]> {
  const checks: [string, string][] = [
    ['Open-Meteo', 'https://api.open-meteo.com/v1/forecast?latitude=41.0&longitude=39.7&hourly=pressure_msl&forecast_days=1'],
    ['MET Norway', 'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=41.0&lon=39.7'],
    ['BigDataCloud (İlçe)', 'https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=41.028&longitude=39.585&localityLanguage=tr'],
  ];
  const lines: string[] = [];
  for (const [label, url] of checks) {
    try {
      await fetchJsonResilient(url, 8000, { 'User-Agent': 'MeraProApp/2.1' });
      lines.push(`✓ ${label}: Bağlandı`);
    } catch (e) {
      lines.push(`✗ ${label}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return lines;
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

export async function searchLocations(query: string): Promise<GeocodingHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  const qNorm = normalizeTr(q);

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

  try {
    const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(
      q
    )}&count=10&language=tr&format=json`;
    const data = await fetchJsonResilient<{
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
    }>(url, 7000);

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

    const seen = new Set(localHits.map((h) => normalizeTr(h.name)));
    for (const rh of remoteHits) {
      const k = normalizeTr(rh.name);
      if (!seen.has(k)) {
        seen.add(k);
        localHits.push(rh);
      }
    }
  } catch {
    // Offline: local Turkish district list still returns instant matches
  }

  return localHits.slice(0, 12);
}

function cacheKeyForSpot(lat: number, lon: number): string {
  return `${lat.toFixed(2)},${lon.toFixed(2)}`;
}

function buildBundleFromRaw(
  spot: Spot,
  raw: RawForecastCache,
  fromCache: boolean
): ForecastBundle {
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
  // Filter coarse EMODnet < 2.5m coastal cells (harbor/shore distortion), while always trusting userDepthM
  const reliableRawDepth =
    raw.depthM !== null && raw.depthM >= 2.5 ? raw.depthM : null;
  const reliableKnownDepth =
    spot.knownDepthM !== undefined && spot.knownDepthM !== null && spot.knownDepthM >= 2.5
      ? spot.knownDepthM
      : null;
  const depthM =
    typeof spot.userDepthM === 'number' && spot.userDepthM > 0
      ? spot.userDepthM
      : reliableKnownDepth ?? reliableRawDepth;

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

/**
 * Synchronous 0ms cache lookup so the UI renders immediately on app launch
 * while live data silently refreshes in the background.
 */
export function getInstantCachedBundle(spot: Spot): ForecastBundle | null {
  const key = cacheKeyForSpot(spot.lat, spot.lon);
  const cached = getCachedRawForecast(key);
  if (!cached) return null;
  // Only show instant snapshot if < 24h old and still has future hours
  if (Date.now() - cached.fetchedAt > 24 * 3600 * 1000) return null;
  const bundle = buildBundleFromRaw(spot, cached, true);
  return bundle.hours.length > 0 ? bundle : null;
}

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
        : fetchPointDepthM(spot.lat, spot.lon).then((d) =>
            d !== null && d >= 2.5 ? d : spot.knownDepthM ?? null
          ),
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

  return buildBundleFromRaw(spot, raw, fromCache);
}
