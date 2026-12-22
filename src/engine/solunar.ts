import type { SolunarDay, SolunarPeriod } from '../types/index.ts';

/**
 * Pure, zero-dependency astronomical Solunar calculator based on Jean Meeus
 * "Astronomical Algorithms" low/medium-precision solar & lunar ephemerides.
 * Accuracy:
 * - Sunrise / Sunset / Civil Twilight: ~1 minute
 * - Moon Phase & Illumination: ~0.5%
 * - Moon Upper/Lower Transit (Major) & Rise/Set (Minor): ~2-4 minutes
 */

const RAD = Math.PI / 180;
const DEG = 180 / Math.PI;
const J2000 = 2451545.0;
const DAY_MS = 86400000;

function toJulian(date: Date): number {
  return date.getTime() / DAY_MS + 2440587.5;
}

function daysSinceJ2000(date: Date): number {
  return toJulian(date) - J2000;
}

function normDeg(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

function gmstDeg(d: number): number {
  return normDeg(280.46061837 + 360.98564736629 * d);
}

/** Sun equatorial coordinates (RA deg, Dec deg) + ecliptic longitude */
export function getSunCoords(date: Date): {
  raDeg: number;
  decDeg: number;
  eclLonDeg: number;
} {
  const d = daysSinceJ2000(date);
  const g = normDeg(357.5291 + 0.98560028 * d); // mean anomaly
  const q = normDeg(280.459 + 0.98564736 * d); // mean longitude
  const L = normDeg(q + 1.915 * Math.sin(g * RAD) + 0.02 * Math.sin(2 * g * RAD)); // ecliptic lon
  const e = 23.4393 - 0.0000003563 * d; // obliquity

  const sinL = Math.sin(L * RAD);
  const cosL = Math.cos(L * RAD);
  const raDeg = normDeg(Math.atan2(Math.cos(e * RAD) * sinL, cosL) * DEG);
  const decDeg = Math.asin(Math.sin(e * RAD) * sinL) * DEG;
  return { raDeg, decDeg, eclLonDeg: L };
}

/** Sun altitude in degrees above horizon at (lat, lon) */
export function getSunAltitudeDeg(date: Date, lat: number, lon: number): number {
  const d = daysSinceJ2000(date);
  const { raDeg, decDeg } = getSunCoords(date);
  const lst = normDeg(gmstDeg(d) + lon);
  const ha = (lst - raDeg) * RAD;
  const sinAlt =
    Math.sin(lat * RAD) * Math.sin(decDeg * RAD) +
    Math.cos(lat * RAD) * Math.cos(decDeg * RAD) * Math.cos(ha);
  return Math.asin(Math.max(-1, Math.min(1, sinAlt))) * DEG;
}

/**
 * Moon equatorial coordinates using key Meeus periodic terms
 * (~0.15° precision, plenty for accurate Moonrise/Moonset/Transit & Illumination)
 */
export function getMoonCoords(date: Date): {
  raDeg: number;
  decDeg: number;
  eclLonDeg: number;
  eclLatDeg: number;
} {
  const d = daysSinceJ2000(date);
  const L = normDeg(218.316 + 13.176396 * d); // mean longitude
  const M = normDeg(134.963 + 13.064993 * d); // moon mean anomaly
  const F = normDeg(93.272 + 13.22935 * d); // argument of latitude
  const Ms = normDeg(357.529 + 0.98560028 * d); // sun mean anomaly
  const D = normDeg(297.85 + 12.190749 * d); // mean elongation

  // Periodic perturbations in longitude (degrees)
  const lon =
    L +
    6.289 * Math.sin(M * RAD) +
    1.274 * Math.sin((2 * D - M) * RAD) +
    0.658 * Math.sin(2 * D * RAD) +
    0.214 * Math.sin(2 * M * RAD) -
    0.186 * Math.sin(Ms * RAD) -
    0.114 * Math.sin(2 * F * RAD);

  // Periodic perturbations in latitude (degrees)
  const latEcl =
    5.128 * Math.sin(F * RAD) +
    0.281 * Math.sin((M + F) * RAD) +
    0.278 * Math.sin((M - F) * RAD) +
    0.173 * Math.sin((2 * D - F) * RAD);

  const e = (23.4393 - 0.0000003563 * d) * RAD;
  const lonR = lon * RAD;
  const latR = latEcl * RAD;

  const sinRa = Math.sin(lonR) * Math.cos(e) - Math.tan(latR) * Math.sin(e);
  const cosRa = Math.cos(lonR);
  const raDeg = normDeg(Math.atan2(sinRa, cosRa) * DEG);
  const decDeg =
    Math.asin(
      Math.sin(latR) * Math.cos(e) + Math.cos(latR) * Math.sin(e) * Math.sin(lonR)
    ) * DEG;

  return { raDeg, decDeg, eclLonDeg: normDeg(lon), eclLatDeg: latEcl };
}

/** Local Hour Angle of the Moon in range (-180, +180] degrees */
function getMoonHourAngleDeg(date: Date, lon: number): number {
  const d = daysSinceJ2000(date);
  const { raDeg } = getMoonCoords(date);
  const lst = normDeg(gmstDeg(d) + lon);
  let ha = normDeg(lst - raDeg);
  if (ha > 180) ha -= 360;
  return ha;
}

/** Moon topocentric-adjusted altitude in degrees */
function getMoonAltitudeDeg(date: Date, lat: number, lon: number): number {
  const d = daysSinceJ2000(date);
  const { raDeg, decDeg } = getMoonCoords(date);
  const lst = normDeg(gmstDeg(d) + lon);
  const ha = (lst - raDeg) * RAD;
  const sinAlt =
    Math.sin(lat * RAD) * Math.sin(decDeg * RAD) +
    Math.cos(lat * RAD) * Math.cos(decDeg * RAD) * Math.cos(ha);
  const geocentricAlt = Math.asin(Math.max(-1, Math.min(1, sinAlt))) * DEG;
  // Horizontal parallax (~0.95°) pulls apparent altitude down by ~0.95 * cos(alt)
  // Atmospheric refraction (~0.57°) lifts horizon objects up
  return geocentricAlt - 0.95 * Math.cos(geocentricAlt * RAD) + 0.57;
}

/** Moon illumination percentage (0..100), lunar age (0..29.53 days) and Turkish phase name */
export function getMoonPhaseInfo(date: Date): {
  illumination: number;
  ageDays: number;
  phaseFraction: number; // 0=new, 0.5=full
  phaseName: string;
  emoji: string;
} {
  const sun = getSunCoords(date);
  const moon = getMoonCoords(date);
  const elongation = normDeg(moon.eclLonDeg - sun.eclLonDeg);
  const phaseFraction = elongation / 360;
  const ageDays = phaseFraction * 29.530588853;
  const illumination = Math.round(((1 - Math.cos(elongation * RAD)) / 2) * 100);

  let phaseName = 'Yeniay';
  let emoji = '🌑';
  if (ageDays < 1.85 || ageDays >= 27.68) {
    phaseName = 'Yeniay';
    emoji = '🌑';
  } else if (ageDays < 5.54) {
    phaseName = 'Büyüyen Hilal';
    emoji = '🌒';
  } else if (ageDays < 9.23) {
    phaseName = 'İlk Dördün';
    emoji = '🌓';
  } else if (ageDays < 12.92) {
    phaseName = 'Büyüyen Şişkin Ay';
    emoji = '🌔';
  } else if (ageDays < 16.61) {
    phaseName = 'Dolunay';
    emoji = '🌕';
  } else if (ageDays < 20.30) {
    phaseName = 'Küçülen Şişkin Ay';
    emoji = '🌖';
  } else if (ageDays < 23.99) {
    phaseName = 'Son Dördün';
    emoji = '🌗';
  } else {
    phaseName = 'Küçülen Hilal';
    emoji = '🌘';
  }

  return { illumination, ageDays: Number(ageDays.toFixed(1)), phaseFraction, phaseName, emoji };
}

/** Binary-search exact crossing time of a continuous function between t1 and t2 */
function refineCrossing(
  fn: (t: number) => number,
  t1: number,
  t2: number,
  iterations = 10
): Date {
  let lo = t1;
  let hi = t2;
  const vLo = fn(lo);
  for (let i = 0; i < iterations; i++) {
    const mid = (lo + hi) / 2;
    const vMid = fn(mid);
    if ((vLo <= 0 && vMid <= 0) || (vLo > 0 && vMid > 0)) {
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return new Date(Math.round((lo + hi) / 2));
}

/**
 * Computes full Solunar schedule for a local calendar day (`YYYY-MM-DD` in user's local timezone
 * or given `dayStart` local midnight Date).
 */
export function computeSolunarDay(dayDate: Date, lat: number, lon: number): SolunarDay {
  const start = new Date(
    dayDate.getFullYear(),
    dayDate.getMonth(),
    dayDate.getDate(),
    0,
    0,
    0,
    0
  );
  const startMs = start.getTime();
  const stepMs = 15 * 60 * 1000; // 15-min coarse scan -> refined to ~1 sec
  const steps = 96;

  let sunrise: Date | null = null;
  let sunset: Date | null = null;
  let civilDawn: Date | null = null;
  let civilDusk: Date | null = null;
  let moonrise: Date | null = null;
  let moonset: Date | null = null;
  let moonTransit: Date | null = null;
  let moonNadir: Date | null = null;

  const sunFn = (t: number) => getSunAltitudeDeg(new Date(t), lat, lon) + 0.833;
  const civilFn = (t: number) => getSunAltitudeDeg(new Date(t), lat, lon) + 6.0;
  const moonAltFn = (t: number) => getMoonAltitudeDeg(new Date(t), lat, lon);
  const moonHaFn = (t: number) => getMoonHourAngleDeg(new Date(t), lon);

  let prevSun = sunFn(startMs);
  let prevCivil = civilFn(startMs);
  let prevMoonAlt = moonAltFn(startMs);
  let prevMoonHa = moonHaFn(startMs);

  for (let i = 1; i <= steps; i++) {
    const tPrev = startMs + (i - 1) * stepMs;
    const tCurr = startMs + i * stepMs;

    const curSun = sunFn(tCurr);
    if (prevSun < 0 && curSun >= 0 && !sunrise) {
      sunrise = refineCrossing(sunFn, tPrev, tCurr);
    } else if (prevSun >= 0 && curSun < 0 && !sunset) {
      sunset = refineCrossing(sunFn, tPrev, tCurr);
    }

    const curCivil = civilFn(tCurr);
    if (prevCivil < 0 && curCivil >= 0 && !civilDawn) {
      civilDawn = refineCrossing(civilFn, tPrev, tCurr);
    } else if (prevCivil >= 0 && curCivil < 0 && !civilDusk) {
      civilDusk = refineCrossing(civilFn, tPrev, tCurr);
    }

    const curMoonAlt = moonAltFn(tCurr);
    if (prevMoonAlt < 0 && curMoonAlt >= 0 && !moonrise) {
      moonrise = refineCrossing(moonAltFn, tPrev, tCurr);
    } else if (prevMoonAlt >= 0 && curMoonAlt < 0 && !moonset) {
      moonset = refineCrossing(moonAltFn, tPrev, tCurr);
    }

    const curMoonHa = moonHaFn(tCurr);
    // Upper transit: HA crosses 0 from negative to positive (without wrap)
    if (prevMoonHa < 0 && curMoonHa >= 0 && Math.abs(curMoonHa - prevMoonHa) < 90 && !moonTransit) {
      moonTransit = refineCrossing(moonHaFn, tPrev, tCurr);
    }
    // Lower transit (Nadir): HA wraps from +180 to -180
    if (prevMoonHa > 90 && curMoonHa < -90 && !moonNadir) {
      const nadirFn = (t: number) => {
        const ha = moonHaFn(t);
        return ha >= 0 ? ha - 180 : ha + 180;
      };
      moonNadir = refineCrossing(nadirFn, tPrev, tCurr);
    }

    prevSun = curSun;
    prevCivil = curCivil;
    prevMoonAlt = curMoonAlt;
    prevMoonHa = curMoonHa;
  }

  const periods: SolunarPeriod[] = [];
  const addWindow = (
    peak: Date | null,
    type: 'major' | 'minor',
    label: string,
    halfMin: number
  ) => {
    if (!peak) return;
    periods.push({
      type,
      label,
      peak,
      start: new Date(peak.getTime() - halfMin * 60000),
      end: new Date(peak.getTime() + halfMin * 60000),
    });
  };

  addWindow(moonTransit, 'major', 'Majör Dönem (Ay Tepede)', 60);
  addWindow(moonNadir, 'major', 'Majör Dönem (Ay Altta)', 60);
  addWindow(moonrise, 'minor', 'Minör Dönem (Ay Doğuşu)', 30);
  addWindow(moonset, 'minor', 'Minör Dönem (Ay Batışı)', 30);
  periods.sort((a, b) => a.start.getTime() - b.start.getTime());

  const noon = new Date(startMs + 12 * 3600000);
  const moonInfo = getMoonPhaseInfo(noon);

  // Day baseline solunar rating: higher near New Moon & Full Moon + overlap with dawn/dusk
  const syzygyStrength = Math.abs(Math.cos(moonInfo.phaseFraction * 2 * Math.PI)); // 1 at new/full, 0 at quarters
  let dayRating = 52 + Math.round(syzygyStrength * 30);

  // Bonus if any Major period overlaps Sunrise or Sunset within 60 min
  const sunEvents = [sunrise, sunset].filter((d): d is Date => d !== null);
  for (const p of periods) {
    if (p.type === 'major') {
      for (const se of sunEvents) {
        if (Math.abs(p.peak.getTime() - se.getTime()) <= 75 * 60000) {
          dayRating = Math.min(98, dayRating + 14);
        }
      }
    }
  }

  const y = start.getFullYear();
  const m = String(start.getMonth() + 1).padStart(2, '0');
  const dd = String(start.getDate()).padStart(2, '0');

  return {
    dateStr: `${y}-${m}-${dd}`,
    sunrise,
    sunset,
    civilDawn,
    civilDusk,
    moonrise,
    moonset,
    moonTransit,
    moonNadir,
    moonIllumination: moonInfo.illumination,
    moonAgeDays: moonInfo.ageDays,
    moonPhaseName: moonInfo.phaseName,
    moonPhaseEmoji: moonInfo.emoji,
    periods,
    dayRating,
  };
}

/** Checks whether a specific timestamp falls inside any Major or Minor solunar period */
export function getSolunarWindowAt(
  timestamp: number,
  solunarDays: SolunarDay[]
): 'major' | 'minor' | 'none' {
  for (const day of solunarDays) {
    for (const p of day.periods) {
      if (timestamp >= p.start.getTime() && timestamp <= p.end.getTime()) {
        if (p.type === 'major') return 'major';
      }
    }
  }
  for (const day of solunarDays) {
    for (const p of day.periods) {
      if (timestamp >= p.start.getTime() && timestamp <= p.end.getTime()) {
        if (p.type === 'minor') return 'minor';
      }
    }
  }
  return 'none';
}

export function formatHHMM(date: Date | null): string {
  if (!date) return '--:--';
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}
