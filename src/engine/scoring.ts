import { SPECIES_DATABASE, isSpeciesClosedOnDate } from '../data/species.ts';
import type {
  ActiveTimeWindow,
  BasinId,
  CatchEntry,
  DayGroup,
  HourlyCondition,
  MarineHour,
  ScoreFactor,
  SolunarDay,
  SpeciesPrediction,
  SpeciesProfile,
  SubstrateType,
  WeatherHour,
} from '../types/index.ts';
import { getCoastalWindEffect, getTurkishWindRose } from './basin.ts';
import {
  computeSolunarDay,
  getContinuousSolunarForce,
  getMoonPhaseInfo,
  getSolunarWindowAt,
  getSunAltitudeDeg,
} from './solunar.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Asymmetric Gaussian membership function in [0, 1] */
function asymGaussian(x: number, mu: number, sigmaLeft: number, sigmaRight: number): number {
  const sigma = x < mu ? sigmaLeft : sigmaRight;
  const d = (x - mu) / Math.max(0.01, sigma);
  return Math.exp(-0.5 * d * d);
}

/** Smooth plateau Gaussian for biological optimal band [optLow, optHigh] */
function bandGaussian(
  val: number,
  range: [number, number, number, number]
): number {
  const [minActive, optLow, optHigh, maxActive] = range;
  if (val >= optLow && val <= optHigh) return 1.0;
  if (val < optLow) {
    const sigma = Math.max(1.5, (optLow - minActive) * 0.72);
    const d = (optLow - val) / sigma;
    return clamp(Math.exp(-0.5 * d * d), 0.04, 1.0);
  }
  const sigma = Math.max(1.5, (maxActive - optHigh) * 0.72);
  const d = (val - optHigh) / sigma;
  return clamp(Math.exp(-0.5 * d * d), 0.04, 1.0);
}

/**
 * Estimates freshwater surface temperature (°C) from rolling 48–72h air temp
 * anchored by seasonal Turkish lake thermal inertia.
 */
export function estimateFreshwaterTempC(
  weatherHours: WeatherHour[],
  idx: number
): number {
  const start = Math.max(0, idx - 48);
  let sum = 0;
  let count = 0;
  for (let i = start; i <= idx; i++) {
    sum += weatherHours[i].airTempC;
    count++;
  }
  const avg = count > 0 ? sum / count : weatherHours[idx].airTempC;
  const cur = weatherHours[idx].airTempC;
  const month = new Date(weatherHours[idx].timestamp).getMonth();
  const seasonalAnchor = [6.5, 6.5, 8.5, 12, 16.5, 20.5, 23.5, 24.5, 21.5, 17, 12.5, 8.5][month];
  const raw = avg * 0.5 + seasonalAnchor * 0.38 + cur * 0.12;
  return Number(clamp(raw, 3.5, 29.5).toFixed(1));
}

/**
 * Continuous Gaussian barometric favorability f_press in [0, 1].
 * Optimal zone: gentle pre-frontal drop (-0.8 to -1.5 hPa / 3h) or stable high (~1015–1021 hPa).
 * Post-frontal rapid rise (> +1.5 hPa / 3h) decays steeply (lockjaw effect).
 */
function continuousPressureIndex(
  delta3h: number,
  delta6h: number,
  pressureHpa: number
): {
  index: number; // 0..1
  label: string;
  impact: 'positive' | 'neutral' | 'negative';
} {
  // Combine 3h rate and 6h normalized rate for smooth stability
  const effRate = delta3h * 0.65 + (delta6h / 2) * 0.35;
  // Peak at -1.25 hPa/3h (pre-front bite trigger); flat 0.0 hPa sits honestly around ~0.58 (not 0.90!)
  const trendScore = asymGaussian(effRate, -1.25, 2.1, 1.05);
  const absScore = asymGaussian(pressureHpa, 1014, 12, 10);
  const index = clamp(trendScore * 0.8 + absScore * 0.2, 0.08, 1.0);

  let label = 'Stabil';
  let impact: 'positive' | 'neutral' | 'negative' = 'neutral';
  if (delta3h <= -2.2 || delta6h <= -4.2) {
    label = 'Hızla Düşüyor (Cephe Öncesi)';
    impact = 'positive';
  } else if (delta3h <= -0.5) {
    label = 'Yavaş Düşüyor (İdeal)';
    impact = 'positive';
  } else if (delta3h >= 2.0 || delta6h >= 3.8) {
    label = 'Hızla Yükseliyor (Cephe Sonrası)';
    impact = 'negative';
  } else if (delta3h >= 0.7) {
    label = 'Yükseliyor';
    impact = 'negative';
  } else if (pressureHpa >= 1012 && pressureHpa <= 1024) {
    label = 'Stabil Yüksek';
    impact = 'positive';
  } else {
    label = 'Stabil Alçak';
    impact = 'neutral';
  }

  return { index, label, impact };
}

/**
 * Continuous Solar Altitude × Cloud Cover light favorability f_light in [0, 1].
 * Eliminates sudden step-function cliffs (e.g. 54% vs 56% clouds) and models
 * dawn/dusk twilight peak + overcast midday mitigation smoothly.
 */
function continuousLightIndex(
  sunAltDeg: number,
  cloudPct: number,
  moonIllum: number
): {
  index: number; // 0..1
  label: string;
  detail: string;
  impact: 'positive' | 'neutral' | 'negative';
} {
  const c = clamp(cloudPct / 100, 0, 1);

  // Peak crepuscular bell centered at +1.5° solar elevation (golden hour / twilight)
  const goldenBell = asymGaussian(sunAltDeg, 1.5, 6.5, 8.5);

  // Daytime glare vs overcast mitigation (honest gap below dawn/dusk!)
  const middayHarshness = sunAltDeg > 5 ? clamp((sunAltDeg - 5) / 45, 0, 1) : 0;
  // Optimal cloud cover during bright day is ~0.80, but midday overcast (~0.56) stays well below dawn (~0.95)
  const cloudRelief = asymGaussian(c, 0.8, 0.48, 0.42);
  const daylightBase = 0.24 + 0.34 * cloudRelief - 0.18 * middayHarshness * (1 - c);

  // Night baseline smoothly modulated by moon illumination and closeness to twilight
  const nightBase =
    sunAltDeg < -6
      ? 0.38 + 0.14 * (moonIllum / 100) + 0.08 * Math.exp(-Math.abs(sunAltDeg + 6) / 14)
      : 0;

  let index: number;
  if (sunAltDeg < -6) {
    index = Math.max(nightBase, goldenBell);
  } else {
    index = Math.max(daylightBase, 0.28 + 0.68 * goldenBell);
  }
  index = clamp(index, 0.12, 1.0);

  let label = 'Gündüz';
  let detail = `Bulut %${Math.round(cloudPct)}`;
  let impact: 'positive' | 'neutral' | 'negative' = 'neutral';

  if (sunAltDeg >= -6 && sunAltDeg <= 10) {
    label = sunAltDeg <= 1 ? 'Alacakaranlık' : 'Altın Saat';
    detail = sunAltDeg <= 1 ? 'Şafak / Akşam geçişi (Yüksek aktivite)' : 'Gün doğumu / batımı suyu';
    impact = 'positive';
  } else if (sunAltDeg < -6) {
    label = 'Gece Suyu';
    detail = `Ay aydınlığı %${moonIllum}`;
    impact = index >= 0.62 ? 'positive' : 'neutral';
  } else if (cloudPct >= 55) {
    label = `Bulutlu (%${Math.round(cloudPct)})`;
    detail = 'Güneş parlaması kırılıyor';
    impact = 'positive';
  } else {
    label = 'Açık Gündüz';
    detail = sunAltDeg > 28 ? 'Parlak güneşli öğle saatleri' : 'Açık gökyüzü';
    impact = index < 0.48 ? 'negative' : 'neutral';
  }

  return { index, label, detail, impact };
}

function classifySeaLevelTrend(delta3h: number | null): string {
  if (delta3h === null) return 'Veri yok';
  if (delta3h >= 0.04) return 'Yükseliyor (Kabarma)';
  if (delta3h <= -0.04) return 'Alçalıyor (Çekilme)';
  return 'Durgun Seviye';
}

export function getRatingLabel(score: number): string {
  if (score >= 80) return 'Mükemmel';
  if (score >= 66) return 'Çok İyi';
  if (score >= 52) return 'İyi';
  if (score >= 38) return 'Orta';
  return 'Zorlu';
}

function formatDayTabLabels(dateStr: string, todayStr: string): { shortLabel: string; fullLabel: string } {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d, 12, 0);
  const [ty, tm, td] = todayStr.split('-').map(Number);
  const todayDt = new Date(ty, tm - 1, td, 12, 0);
  const diffDays = Math.round((dt.getTime() - todayDt.getTime()) / 86400000);

  const daysShort = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  const daysFull = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
  const months = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

  const fullLabel = `${d} ${months[m - 1]} ${daysFull[dt.getDay()]}`;
  if (diffDays === 0) return { shortLabel: 'Bugün', fullLabel };
  if (diffDays === 1) return { shortLabel: 'Yarın', fullLabel };
  return { shortLabel: `${daysShort[dt.getDay()]} ${d}`, fullLabel };
}

/**
 * Builds continuous Gaussian hourly scores + clean 4-day DayGroup tabs.
 */
export function buildHourlyConditions(
  lat: number,
  lon: number,
  basin: BasinId,
  weatherHours: WeatherHour[],
  marineHours: MarineHour[],
  isFreshwater: boolean,
  nowMs: number = Date.now()
): {
  hours: HourlyCondition[];
  days: DayGroup[];
  solunarByDate: Record<string, SolunarDay>;
} {
  const marineMap = new Map<string, MarineHour>();
  for (const m of marineHours) {
    marineMap.set(m.time, m);
  }

  const todayDate = new Date(nowMs);
  const solunarDays: SolunarDay[] = [];
  const solunarByDate: Record<string, SolunarDay> = {};
  for (let offset = -1; offset <= 4; offset++) {
    const d = new Date(
      todayDate.getFullYear(),
      todayDate.getMonth(),
      todayDate.getDate() + offset
    );
    const sol = computeSolunarDay(d, lat, lon);
    solunarDays.push(sol);
    solunarByDate[sol.dateStr] = sol;
  }

  const todayStr = solunarDays[1].dateStr;
  const nowHourFloor = nowMs - (nowMs % 3600000);
  const result: HourlyCondition[] = [];

  for (let i = 0; i < weatherHours.length; i++) {
    const w = weatherHours[i];
    // Include from start of today (00:00) or current hour? Keep full today from current hour onward,
    // plus full 00:00..23:00 for tomorrow and next 2 days (up to 4 calendar days)
    if (w.timestamp < nowHourFloor) continue;

    const dateStr = w.time.slice(0, 10);
    if (!solunarByDate[dateStr]) continue;

    const prev3 = weatherHours[Math.max(0, i - 3)];
    const prev6 = weatherHours[Math.max(0, i - 6)];
    const delta3h = Number((w.pressureHpa - prev3.pressureHpa).toFixed(2));
    const delta6h = Number((w.pressureHpa - prev6.pressureHpa).toFixed(2));
    const pInfo = continuousPressureIndex(delta3h, delta6h, w.pressureHpa);

    const m = marineMap.get(w.time);
    const mPrev3 = marineMap.get(prev3.time);
    const prev24 = weatherHours[Math.max(0, i - 24)];
    const mPrev24 = marineMap.get(prev24.time);

    const hasRealSst = !isFreshwater && m !== undefined && m.sstC !== null;
    const waterTempC = hasRealSst
      ? Number(m!.sstC!.toFixed(1))
      : estimateFreshwaterTempC(weatherHours, i);
    const prev24Temp =
      hasRealSst && mPrev24 && mPrev24.sstC !== null
        ? mPrev24.sstC
        : estimateFreshwaterTempC(weatherHours, Math.max(0, i - 24));
    const waterTempDelta24h = Number((waterTempC - prev24Temp).toFixed(1));

    const waveHeightM = !isFreshwater && m ? m.waveHeightM : null;
    const wavePeriodS = !isFreshwater && m ? m.wavePeriodS : null;
    const waveDirDeg = !isFreshwater && m ? m.waveDirDeg : null;
    const currentSpeedMs = !isFreshwater && m ? m.currentSpeedMs : null;
    const currentDirDeg = !isFreshwater && m ? m.currentDirDeg : null;
    const seaLevelM = !isFreshwater && m ? m.seaLevelM : null;
    const seaLevelDelta3h =
      seaLevelM !== null && mPrev3 && mPrev3.seaLevelM !== null
        ? Number((seaLevelM - mPrev3.seaLevelM).toFixed(3))
        : null;

    const dateObj = new Date(w.timestamp);
    const sunAlt = getSunAltitudeDeg(dateObj, lat, lon);
    const isDaylight = sunAlt > 0;
    const isTwilight = sunAlt >= -7 && sunAlt <= 1;
    const isGoldenHour = sunAlt >= -4 && sunAlt <= 10;
    const solunarWindow = getSolunarWindowAt(w.timestamp, solunarDays);
    const moonInfo = getMoonPhaseInfo(dateObj);
    const solunarForce = getContinuousSolunarForce(w.timestamp, solunarDays, moonInfo.phaseFraction);

    const windRose = getTurkishWindRose(w.windDirDeg);
    const coastalWind = getCoastalWindEffect(w.windDirDeg, w.windSpeedKmh, basin);
    const lInfo = continuousLightIndex(sunAlt, w.cloudCoverPct, moonInfo.illumination);

    // ---- Continuous Gaussian Multi-Factor Aggregation ----
    // 1. Pressure (weight 0.28)
    const fPress = pInfo.index;

    // 2. Water Temperature & 24h Stability (weight 0.20) — prime coastal metabolism 15.5–21.5°C
    const tempOpt = bandGaussian(waterTempC, [6, 15.5, 21.5, 28]);
    const tempShock = Math.exp(-(waterTempDelta24h * waterTempDelta24h) / 6.5);
    const fTemp = clamp(tempOpt * (0.74 + 0.26 * tempShock), 0.1, 1.0);

    // 3. Light / Solar Elevation × Cloud Cover (weight 0.24)
    const fLight = lInfo.index;

    // 4. Wind, Wave, Current & Onshore/Offshore Coastal Effect (weight 0.20)
    const windCurve = asymGaussian(w.windSpeedKmh, 15.0, 9.5, 13.5);
    let waveCurve = 0.72;
    if (waveHeightM !== null) {
      waveCurve = asymGaussian(waveHeightM, 0.6, 0.42, 0.65);
    }
    let currentBoost = 0.48;
    if (currentSpeedMs !== null) {
      currentBoost = asymGaussian(currentSpeedMs, 0.4, 0.3, 0.55);
    }
    const seaLevelBonus =
      seaLevelDelta3h !== null ? clamp(Math.abs(seaLevelDelta3h) / 0.1, 0, 1) * 0.1 : 0;
    const coastalDirMod =
      coastalWind.relation === 'onshore' && w.windSpeedKmh >= 8 && w.windSpeedKmh <= 28
        ? 0.08
        : coastalWind.relation === 'offshore'
        ? -0.08
        : 0;
    const fWindMarine = clamp(
      windCurve * 0.5 + waveCurve * 0.32 + currentBoost * 0.18 + seaLevelBonus + coastalDirMod,
      0.06,
      1.0
    );

    // 5. Continuous Solunar Force (weight 0.10) + Golden Hour synergy
    const synergyBonus =
      solunarForce > 0.65 && (isGoldenHour || isTwilight) ? 0.05 : 0;

    // Weighted Convex Sum -> Realistic Non-Inflated Power Curve [10..93]
    // Ordinary winter midday sits ~45-58%; strong dawn/dusk ~68-78%; 85%+ reserved for true prime alignments!
    let combined =
      0.26 * fPress +
      0.20 * fTemp +
      0.24 * fLight +
      0.20 * fWindMarine +
      0.10 * solunarForce +
      synergyBonus;

    // Rain continuous modifier: light drizzle (+0.03), heavy downpour penalty
    if (w.precipMm > 0.15 && w.precipMm <= 1.8) {
      combined += 0.03;
    } else if (w.precipMm > 2.5) {
      combined -= clamp((w.precipMm - 2.5) * 0.035, 0, 0.2);
    }

    // Severe safety warnings & storm cap
    const safetyWarnings: string[] = [];
    if (w.windSpeedKmh >= 40 || w.windGustKmh >= 58) {
      safetyWarnings.push(
        `Şiddetli ${windRose.name} (${Math.round(w.windSpeedKmh)} km/s, hamle ${Math.round(w.windGustKmh)} km/s) — kıyı atışı ve kayalıklar riskli!`
      );
      combined *= 0.62;
    } else if (w.windSpeedKmh >= 29) {
      safetyWarnings.push(
        `Kuvvetli ${windRose.name} (${Math.round(w.windSpeedKmh)} km/s) — ${coastalWind.label.toLowerCase()}, ağır kurşun gerekir.`
      );
    }
    if (waveHeightM !== null && waveHeightM >= 1.7) {
      safetyWarnings.push(
        `Yüksek dalga (${waveHeightM.toFixed(1)} m) — kayalık kıyılar ve mendirek uçları tehlikeli!`
      );
      combined *= 0.68;
    }
    if (w.precipMm >= 4.0) {
      safetyWarnings.push(`Kuvvetli yağış (${w.precipMm.toFixed(1)} mm/s).`);
    }

    const shaped = Math.pow(clamp(combined, 0.05, 1.0), 1.55);
    const finalScore = clamp(Math.round(5 + shaped * 88), 6, 93);

    // Transparent Pro Factors
    const factors: ScoreFactor[] = [
      {
        label: `Barometrik Basınç ${Math.round(w.pressureHpa)} hPa`,
        detail: `${pInfo.label} (Δ3s: ${delta3h >= 0 ? '+' : ''}${delta3h})`,
        impact: pInfo.impact,
        points: Math.round((fPress - 0.5) * 28),
      },
      {
        label: lInfo.label,
        detail: lInfo.detail,
        impact: lInfo.impact,
        points: Math.round((fLight - 0.5) * 20),
      },
      {
        label: `${windRose.name} ${Math.round(w.windSpeedKmh)} km/s`,
        detail: `${coastalWind.label}${waveHeightM !== null ? ` • Dalga ${waveHeightM.toFixed(1)} m` : ''}`,
        impact: fWindMarine >= 0.65 ? 'positive' : fWindMarine <= 0.35 ? 'negative' : 'neutral',
        points: Math.round((fWindMarine - 0.5) * 20),
      },
      {
        label: `Su ${waterTempC}°C${hasRealSst ? ' (SST)' : ' (Tahm.)'}`,
        detail:
          Math.abs(waterTempDelta24h) >= 2.0
            ? `24s ani değişim (${waterTempDelta24h > 0 ? '+' : ''}${waterTempDelta24h}°C)`
            : fTemp >= 0.78
            ? 'Metabolizma için ideal aralık'
            : 'Mevsimsel su sıcaklığı',
        impact: fTemp >= 0.75 ? 'positive' : fTemp <= 0.45 ? 'negative' : 'neutral',
        points: Math.round((fTemp - 0.5) * 20),
      },
    ];

    if (solunarWindow !== 'none') {
      factors.push({
        label: solunarWindow === 'major' ? 'Solunar Majör' : 'Solunar Minör',
        detail:
          solunarWindow === 'major' && (isGoldenHour || isTwilight)
            ? 'Majör + Altın Saat çakışması!'
            : `${moonInfo.phaseName} (%${moonInfo.illumination})`,
        impact: 'positive',
        points: Math.round(solunarForce * 10),
      });
    }

    result.push({
      time: w.time,
      dateStr,
      timestamp: w.timestamp,
      hourOfDay: dateObj.getHours(),
      airTempC: Number(w.airTempC.toFixed(1)),
      pressureHpa: Number(w.pressureHpa.toFixed(1)),
      pressureDelta3h: delta3h,
      pressureDelta6h: delta6h,
      pressureTrendLabel: pInfo.label,
      windSpeedKmh: Number(w.windSpeedKmh.toFixed(1)),
      windGustKmh: Number(w.windGustKmh.toFixed(1)),
      windDirDeg: Math.round(w.windDirDeg),
      windRoseTr: windRose.name,
      coastalWind,
      cloudCoverPct: Math.round(w.cloudCoverPct),
      precipMm: Number(w.precipMm.toFixed(1)),
      isFreshwater,
      waterTempC,
      waterTempEstimated: !hasRealSst,
      waterTempDelta24h,
      waveHeightM: waveHeightM !== null ? Number(waveHeightM.toFixed(2)) : null,
      wavePeriodS: wavePeriodS !== null ? Number(wavePeriodS.toFixed(1)) : null,
      waveDirDeg: waveDirDeg !== null ? Math.round(waveDirDeg) : null,
      currentSpeedMs: currentSpeedMs !== null ? Number(currentSpeedMs.toFixed(2)) : null,
      currentDirDeg: currentDirDeg !== null ? Math.round(currentDirDeg) : null,
      seaLevelM: seaLevelM !== null ? Number(seaLevelM.toFixed(2)) : null,
      seaLevelDelta3h,
      seaLevelTrendLabel: classifySeaLevelTrend(seaLevelDelta3h),
      sunAltitudeDeg: Number(sunAlt.toFixed(1)),
      isDaylight,
      isGoldenHour,
      isTwilight,
      solunarWindow,
      solunarForce,
      moonIllumination: moonInfo.illumination,
      moonPhaseName: moonInfo.phaseName,
      overallScore: finalScore,
      ratingLabel: getRatingLabel(finalScore),
      factors,
      safetyWarnings,
    });
  }

  // Group hourly points into clean DayGroup tabs (Bugün, Yarın, +2, +3)
  const dayMap = new Map<string, HourlyCondition[]>();
  for (const h of result) {
    const arr = dayMap.get(h.dateStr);
    if (arr) arr.push(h);
    else dayMap.set(h.dateStr, [h]);
  }

  const days: DayGroup[] = [];
  for (const [dStr, dHours] of dayMap.entries()) {
    if (days.length >= 4) break;
    const labels = formatDayTabLabels(dStr, todayStr);
    const sol = solunarByDate[dStr] ?? solunarDays[1];
    days.push({
      dateStr: dStr,
      shortLabel: labels.shortLabel,
      fullLabel: labels.fullLabel,
      hours: dHours,
      solunar: sol,
      bestWindow: findBestWindowForHours(dHours),
    });
  }

  return { hours: result, days, solunarByDate };
}

/** Finds best 2–3 hour window inside any given day's hours array */
export function findBestWindowForHours(hours: HourlyCondition[]): {
  startTime: string;
  endTime: string;
  peakScore: number;
  summary: string;
} {
  if (hours.length === 0) {
    return { startTime: '--:--', endTime: '--:--', peakScore: 0, summary: 'Veri yok' };
  }
  if (hours.length === 1) {
    const h = hours[0];
    return {
      startTime: h.time.slice(11, 16),
      endTime: `${String((h.hourOfDay + 1) % 24).padStart(2, '0')}:00`,
      peakScore: h.overallScore,
      summary: h.pressureTrendLabel,
    };
  }

  let bestIdx = 0;
  let bestAvg = -1;
  for (let i = 0; i < hours.length; i++) {
    const h1 = hours[i].overallScore;
    const h2 = hours[Math.min(i + 1, hours.length - 1)].overallScore;
    const h3 = hours[Math.min(i + 2, hours.length - 1)].overallScore;
    const avg = h1 * 0.4 + h2 * 0.38 + h3 * 0.22;
    if (avg > bestAvg) {
      bestAvg = avg;
      bestIdx = i;
    }
  }

  const start = hours[bestIdx];
  const end = hours[Math.min(bestIdx + 2, hours.length - 1)];
  const peak = Math.max(
    start.overallScore,
    hours[Math.min(bestIdx + 1, hours.length - 1)].overallScore,
    end.overallScore
  );

  const cues: string[] = [];
  if (start.isGoldenHour || end.isGoldenHour) cues.push('Altın Saat');
  if (start.solunarWindow === 'major' || end.solunarWindow === 'major') cues.push('Solunar Majör');
  if (start.pressureDelta3h <= -0.5) cues.push('Düşen Basınç');
  if (cues.length === 0) cues.push(`${start.windRoseTr} ${Math.round(start.windSpeedKmh)} km/s`);

  return {
    startTime: start.time.slice(11, 16),
    endTime: end.time.slice(11, 16),
    peakScore: peak,
    summary: cues.join(' • '),
  };
}

export function findBestWindowToday(hours: HourlyCondition[]) {
  return findBestWindowForHours(hours.slice(0, Math.min(24, hours.length)));
}

/** Personal catch-log calibration (-12..+12) */
export function computePersonalCalibration(
  speciesId: string,
  basin: BasinId,
  hour: HourlyCondition,
  catchLog: CatchEntry[]
): { adjustment: number; note?: string } {
  const relevant = catchLog.filter(
    (c) =>
      c.basin === basin &&
      (c.speciesId === speciesId || c.speciesId === 'blank') &&
      Math.abs(c.env.waterTempC - hour.waterTempC) <= 3.5 &&
      Math.abs(c.env.windSpeedKmh - hour.windSpeedKmh) <= 14
  );

  if (relevant.length < 2) return { adjustment: 0 };

  let positiveWeight = 0;
  let blankWeight = 0;
  for (const entry of relevant) {
    const samePressureSign =
      (entry.env.pressureDelta3h <= 0 && hour.pressureDelta3h <= 0) ||
      (entry.env.pressureDelta3h > 0 && hour.pressureDelta3h > 0);
    const samePeriod = Math.abs(entry.env.hourOfDay - hour.hourOfDay) <= 3;
    const sim = 1 + (samePressureSign ? 0.5 : 0) + (samePeriod ? 0.5 : 0);

    if (entry.speciesId === speciesId && entry.count > 0) {
      positiveWeight += sim * Math.min(3, entry.count);
    } else if (entry.speciesId === 'blank') {
      blankWeight += sim;
    }
  }

  const total = positiveWeight + blankWeight;
  if (total < 1.5) return { adjustment: 0 };

  const ratio = (positiveWeight - blankWeight) / total;
  const adjustment = clamp(Math.round(ratio * 12), -12, 12);
  if (Math.abs(adjustment) < 2) return { adjustment: 0 };

  return {
    adjustment,
    note:
      adjustment > 0
        ? `Av günlüğünde benzer havada başarılı kayıt (+${adjustment})`
        : `Av günlüğünde benzer havada boş av kaydı (${adjustment})`,
  };
}

/** Continuous species-specific hourly score (optionally calibrated by user's known bottom substrate) */
export function scoreSpeciesAtHour(
  species: SpeciesProfile,
  hour: HourlyCondition,
  basin: BasinId,
  depthM: number | null,
  catchLog: CatchEntry[],
  substrate?: SubstrateType
): {
  score: number;
  presencePct: number;
  reasons: ScoreFactor[];
  personalAdjustment: number;
} {
  const dateObj = new Date(hour.timestamp);
  const monthIdx = dateObj.getMonth();

  const basinWeight = species.basins[basin] ?? 0;
  const seasonWeight = species.monthlyWeight[monthIdx];
  const tempMatch = bandGaussian(hour.waterTempC, species.tempRangeC);
  const depthMatch =
    depthM !== null && depthM > 0
      ? bandGaussian(depthM, species.depthRangeM)
      : 0.86;

  const rawPresence =
    basinWeight * (0.42 * seasonWeight + 0.38 * tempMatch + 0.2 * depthMatch);
  const presencePct = clamp(Math.round(rawPresence * 100), 0, 98);

  const reasons: ScoreFactor[] = [];

  // 1. Pressure match per species
  const d3 = hour.pressureDelta3h;
  let fPress = 0.6;
  if (species.pressurePref === 'falling_strong') {
    fPress = asymGaussian(d3, -1.3, 2.5, 1.4);
  } else if (species.pressurePref === 'stable_high') {
    fPress = asymGaussian(d3, -0.2, 1.8, 1.3) * 0.7 + asymGaussian(hour.pressureHpa, 1018, 10, 10) * 0.3;
  } else if (species.pressurePref === 'falling_or_stable') {
    fPress = asymGaussian(d3, -0.8, 2.4, 1.6);
  } else {
    fPress = asymGaussian(d3, -0.3, 3.2, 2.4);
  }

  // 2. Light / Time-of-day match per species (smooth!)
  const sunAlt = hour.sunAltitudeDeg;
  const c = hour.cloudCoverPct / 100;
  const goldenBell = asymGaussian(sunAlt, 1.5, 8.5, 10.5);
  let fLight = 0.55;
  if (species.lightPref === 'dawn_dusk') {
    const cloudHelp = sunAlt > 4 ? 0.32 + 0.36 * c : 0.45;
    fLight = Math.max(goldenBell, cloudHelp);
  } else if (species.lightPref === 'dawn_dusk_night') {
    const nightVal = sunAlt < -5 ? 0.78 : 0.28 + 0.3 * c;
    fLight = Math.max(goldenBell, nightVal);
  } else if (species.lightPref === 'night') {
    fLight = sunAlt < -6 ? 0.92 : sunAlt <= 2 ? 0.62 : 0.16 + 0.12 * c;
  } else if (species.lightPref === 'day') {
    fLight = sunAlt > 2 ? 0.74 + 0.16 * asymGaussian(hour.hourOfDay, 10, 3.5, 5) : 0.22;
  } else {
    fLight = 0.6 + 0.28 * goldenBell;
  }

  // 3. Wind / Wave / Current match per species (smooth!)
  const wind = hour.windSpeedKmh;
  const wave = hour.waveHeightM ?? 0;
  const cur = hour.currentSpeedMs ?? 0;
  let fWind = 0.6;
  if (species.windWavePref === 'choppy_preferred') {
    fWind = asymGaussian(wind, 20, 12, 14) * 0.65 + asymGaussian(wave, 0.75, 0.6, 0.75) * 0.35;
    if (hour.coastalWind.relation === 'onshore' && wind >= 10 && wind <= 28) {
      fWind = Math.min(1, fWind + 0.12);
    }
  } else if (species.windWavePref === 'calm_preferred') {
    fWind = asymGaussian(wind, 6, 8, 10) * 0.65 + asymGaussian(wave, 0.2, 0.3, 0.5) * 0.35;
  } else if (species.windWavePref === 'current_lover') {
    const curScore = asymGaussian(cur, 0.45, 0.35, 0.6);
    fWind = curScore * 0.55 + asymGaussian(wind, 15, 11, 14) * 0.45;
  } else {
    fWind = asymGaussian(wind, 13, 10, 13) * 0.7 + asymGaussian(wave, 0.45, 0.45, 0.65) * 0.3;
  }

  // 4. Solunar & Moon match
  let fSolunar = hour.solunarForce;
  if (species.moonPref === 'bright_night' && sunAlt < -4) {
    fSolunar = clamp(fSolunar * 0.6 + (hour.moonIllumination / 100) * 0.4, 0, 1);
  } else if (species.moonPref === 'dark_night' && sunAlt < -4) {
    fSolunar = clamp(fSolunar * 0.6 + (1 - hour.moonIllumination / 100) * 0.4, 0, 1);
  }

  // Combined species activity score (realistic spread without artificial inflation)
  const envIndex =
    0.24 * fPress + 0.34 * fLight + 0.22 * fWind + 0.12 * fSolunar + 0.08 * tempMatch;
  const shapedEnv = Math.pow(clamp(envIndex, 0.05, 1.0), 1.4);
  let rawScore = presencePct * 0.3 + shapedEnv * 54;

  // Enforce real habitat depth gate when reliable bathymetry is known (>= 2.5m):
  // prevents 2m shore fish (e.g. İskorpit/Levrek) from scoring 65% in 100m-2000m open sea!
  if (depthM !== null && depthM >= 2.5) {
    const depthGate = 0.2 + 0.8 * Math.pow(depthMatch, 0.72);
    rawScore *= depthGate;
  }

  if (Math.abs(hour.waterTempDelta24h) >= 2.0) {
    rawScore -= 6;
  }

  const cal = computePersonalCalibration(species.id, basin, hour, catchLog);
  rawScore += cal.adjustment;

  // Real user-supplied bottom substrate habitat match (sandy beach vs rocky pier!)
  if (substrate) {
    if (species.substrates.includes(substrate)) {
      rawScore += 6;
      reasons.push({
        label: substrate === 'sandy' ? 'Kumluk Zemin ✓' : substrate === 'rocky' ? 'Taşlık Zemin ✓' : 'Zemin Uyumlu',
        detail: `${species.nameTr} bu dip yapısını sever`,
        impact: 'positive',
        points: 6,
      });
    } else if (substrate !== 'mixed') {
      rawScore -= 7;
    }
  }

  // Build concise transparent tags
  if (tempMatch >= 0.85) {
    reasons.push({
      label: `Su ${hour.waterTempC}°C`,
      detail: `İdeal band (${species.tempRangeC[1]}–${species.tempRangeC[2]}°C)`,
      impact: 'positive',
      points: 10,
    });
  } else if (tempMatch <= 0.42) {
    reasons.push({
      label: `Su ${hour.waterTempC}°C`,
      detail: `İdeal aralığın (${species.tempRangeC[1]}–${species.tempRangeC[2]}°C) dışında`,
      impact: 'negative',
      points: -10,
    });
  }

  reasons.push({
    label: `Basınç ${d3 >= 0 ? '+' : ''}${d3} hPa`,
    detail: hour.pressureTrendLabel,
    impact: fPress >= 0.65 ? 'positive' : fPress <= 0.38 ? 'negative' : 'neutral',
    points: Math.round((fPress - 0.5) * 16),
  });

  if (fLight >= 0.72) {
    reasons.push({
      label: sunAlt < -6 ? 'Gece Suyu' : hour.isGoldenHour ? 'Altın Saat' : 'Uygun Işık',
      detail: `${species.nameTr} için aktif saat`,
      impact: 'positive',
      points: 10,
    });
  } else if (fLight <= 0.35) {
    reasons.push({
      label: sunAlt < -6 ? 'Gece' : 'Parlak Güneş',
      detail: `${species.nameTr} bu ışıkta çekingen`,
      impact: 'negative',
      points: -8,
    });
  }

  if (fWind >= 0.74) {
    reasons.push({
      label: `${hour.windRoseTr} (${hour.coastalWind.label})`,
      detail: `${species.nameTr} için uygun su/çırpıntı`,
      impact: 'positive',
      points: 8,
    });
  } else if (fWind <= 0.34) {
    reasons.push({
      label: `Rüzgâr/Dalga Sert`,
      detail: `${species.nameTr} için zorlu koşul`,
      impact: 'negative',
      points: -9,
    });
  }

  if (cal.note) {
    reasons.push({
      label: 'Kişisel Günlük',
      detail: cal.note,
      impact: cal.adjustment > 0 ? 'positive' : 'negative',
      points: cal.adjustment,
    });
  }

  const maxAllowed = basinWeight <= 0.1 ? 15 : 95;
  const finalScore = clamp(Math.round(rawScore), 4, maxAllowed);

  return {
    score: finalScore,
    presencePct,
    reasons: reasons.slice(0, 4),
    personalAdjustment: cal.adjustment,
  };
}

/** Extracts sharp, realistic productive time ranges (e.g. "06:00–09:00 • 17:00–20:00") */
function extractActiveWindows(
  hourlyScores: { hourOfDay: number; time: string; score: number }[]
): ActiveTimeWindow[] {
  if (hourlyScores.length === 0) return [];
  const maxScore = Math.max(...hourlyScores.map((h) => h.score));
  const minScore = Math.min(...hourlyScores.map((h) => h.score));
  const spread = maxScore - minScore;
  // Adaptive threshold targeting the genuine top peak hours (~top 25–35% of the day)
  const threshold = Math.max(
    56,
    spread >= 8 ? Math.round(maxScore - Math.min(6, spread * 0.35)) : maxScore - 3
  );

  const fmtEnd = (hr: number) =>
    hr === 23 ? '24:00' : `${String(hr + 1).padStart(2, '0')}:00`;

  const windows: ActiveTimeWindow[] = [];
  let startIdx: number | null = null;
  let peak = 0;

  for (let i = 0; i < hourlyScores.length; i++) {
    const h = hourlyScores[i];
    if (h.score >= threshold) {
      if (startIdx === null) {
        startIdx = i;
        peak = h.score;
      } else {
        peak = Math.max(peak, h.score);
      }
    } else if (startIdx !== null) {
      const endH = hourlyScores[i - 1];
      windows.push({
        startHour: hourlyScores[startIdx].time.slice(11, 16),
        endHour: fmtEnd(endH.hourOfDay),
        peakScore: peak,
      });
      startIdx = null;
    }
  }
  if (startIdx !== null) {
    const endH = hourlyScores[hourlyScores.length - 1];
    windows.push({
      startHour: hourlyScores[startIdx].time.slice(11, 16),
      endHour: fmtEnd(endH.hourOfDay),
      peakScore: peak,
    });
  }

  // If a single window spans >=16 hours (unusually flat high day), tighten to best 3h peak slice
  if (windows.length === 1 && windows[0].startHour === '00:00' && windows[0].endHour === '24:00') {
    let bestI = 0;
    for (let i = 1; i < hourlyScores.length; i++) {
      if (hourlyScores[i].score > hourlyScores[bestI].score) bestI = i;
    }
    const lo = Math.max(0, bestI - 1);
    const hi = Math.min(hourlyScores.length - 1, bestI + 1);
    return [
      {
        startHour: hourlyScores[lo].time.slice(11, 16),
        endHour: fmtEnd(hourlyScores[hi].hourOfDay),
        peakScore: maxScore,
      },
    ];
  }

  return windows.sort((a, b) => b.peakScore - a.peakScore).slice(0, 2);
}

/**
 * Ranks relevant species for the selected day & hour.
 * Defaults to 100% Shore Fishing (`includeBoatSpecies = false`).
 */
export function rankSpeciesForDay(
  dayHours: HourlyCondition[],
  selectedHourInDayIdx: number,
  basin: BasinId,
  depthM: number | null,
  catchLog: CatchEntry[],
  includeBoatSpecies = false,
  substrate?: SubstrateType
): SpeciesPrediction[] {
  if (dayHours.length === 0) return [];
  const targetHour = dayHours[clamp(selectedHourInDayIdx, 0, dayHours.length - 1)];
  const targetDate = new Date(targetHour.timestamp);

  const candidates = SPECIES_DATABASE.filter((sp) => {
    if (!includeBoatSpecies && sp.boatPrimary) return false;
    return (sp.basins[basin] ?? 0) >= 0.15;
  });

  const predictions: SpeciesPrediction[] = candidates.map((species) => {
    const cur = scoreSpeciesAtHour(species, targetHour, basin, depthM, catchLog, substrate);
    const hourlyScores = dayHours.map((h) => ({
      hourOfDay: h.hourOfDay,
      time: h.time,
      score: scoreSpeciesAtHour(species, h, basin, depthM, catchLog, substrate).score,
    }));
    const dayPeakScore = Math.max(...hourlyScores.map((x) => x.score));
    const activeWindows = extractActiveWindows(hourlyScores);
    const legalStatus = isSpeciesClosedOnDate(species, targetDate);

    return {
      species,
      score: cur.score,
      dayPeakScore,
      presencePct: cur.presencePct,
      activeWindows,
      hourlyScores,
      reasons: cur.reasons,
      isClosedToday: legalStatus.closed,
      closedReason: legalStatus.note,
      personalAdjustment: cur.personalAdjustment,
    };
  });

  predictions.sort((a, b) => {
    if (a.isClosedToday !== b.isClosedToday) return a.isClosedToday ? 1 : -1;
    const rankA = a.score * 0.55 + a.dayPeakScore * 0.2 + a.presencePct * 0.25;
    const rankB = b.score * 0.55 + b.dayPeakScore * 0.2 + b.presencePct * 0.25;
    return rankB - rankA;
  });

  return predictions;
}
