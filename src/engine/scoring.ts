import { SPECIES_DATABASE, isSpeciesClosedOnDate } from '../data/species.ts';
import type {
  BasinId,
  CatchEntry,
  HourlyCondition,
  MarineHour,
  ScoreFactor,
  SolunarDay,
  SpeciesPrediction,
  SpeciesProfile,
  WeatherHour,
} from '../types/index.ts';
import { getTurkishWindRose } from './basin.ts';
import {
  computeSolunarDay,
  getMoonPhaseInfo,
  getSolunarWindowAt,
  getSunAltitudeDeg,
} from './solunar.ts';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Soft-compresses extreme highs so scores differentiate smoothly across 75..96 instead of saturating flat at 98 */
function compressScore(raw: number, maxAllowed = 96): number {
  const softened = raw > 74 ? 74 + (raw - 74) * 0.58 : raw;
  return clamp(Math.round(softened), 8, maxAllowed);
}

/**
 * Estimates freshwater surface temperature (°C) from rolling 72h air temp
 * with thermal inertia so winter lakes stay physically plausible (never below 3.5°C).
 */
export function estimateFreshwaterTempC(
  weatherHours: WeatherHour[],
  idx: number
): number {
  const start = Math.max(0, idx - 72);
  let sum = 0;
  let count = 0;
  for (let i = start; i <= idx; i++) {
    sum += weatherHours[i].airTempC;
    count++;
  }
  const avg72 = count > 0 ? sum / count : weatherHours[idx].airTempC;
  const cur = weatherHours[idx].airTempC;
  const month = new Date(weatherHours[idx].timestamp).getMonth();
  // Seasonal deep lake thermal anchor for Turkey (~6°C winter -> ~24°C late summer)
  const seasonalAnchor = [6.5, 6.5, 8.5, 12, 16.5, 20.5, 23.5, 24.5, 21.5, 17, 12.5, 8.5][month];
  const raw = avg72 * 0.52 + seasonalAnchor * 0.38 + cur * 0.1;
  return Number(clamp(raw, 3.5, 29.5).toFixed(1));
}

function classifyPressureTrend(delta3h: number, delta6h: number, pressure: number): {
  label: string;
  baseDelta: number;
  impact: 'positive' | 'neutral' | 'negative';
} {
  if (delta3h <= -2.4 || delta6h <= -4.5) {
    return { label: 'Hızla Düşüyor (Cephe Öncesi)', baseDelta: 14, impact: 'positive' };
  }
  if (delta3h <= -0.6) {
    return { label: 'Yavaş Düşüyor (İdeal)', baseDelta: 15, impact: 'positive' };
  }
  if (delta3h >= 2.2 || delta6h >= 4.0) {
    return { label: 'Hızla Yükseliyor (Cephe Sonrası)', baseDelta: -16, impact: 'negative' };
  }
  if (delta3h >= 0.8) {
    return { label: 'Yükseliyor', baseDelta: -7, impact: 'negative' };
  }
  if (pressure >= 1012 && pressure <= 1024) {
    return { label: 'Stabil Yüksek (Çok İyi)', baseDelta: 10, impact: 'positive' };
  }
  if (pressure > 1026) {
    return { label: 'Çok Yüksek Basınç', baseDelta: -4, impact: 'neutral' };
  }
  return { label: 'Stabil Alçak', baseDelta: 6, impact: 'positive' };
}

function classifySeaLevelTrend(delta3h: number | null): string {
  if (delta3h === null) return 'Veri yok';
  if (delta3h >= 0.04) return 'Yükseliyor (Kabarma)';
  if (delta3h <= -0.04) return 'Alçalıyor (Çekilme)';
  return 'Durgun Seviye';
}

export function getRatingLabel(score: number): string {
  if (score >= 82) return 'Mükemmel';
  if (score >= 68) return 'Çok İyi';
  if (score >= 54) return 'İyi';
  if (score >= 40) return 'Orta';
  return 'Zorlu / Zayıf';
}

/**
 * Builds hourly combined environmental + astronomical + overall activity scores
 * starting from the current local hour through +96 hours (4 full days).
 */
export function buildHourlyConditions(
  lat: number,
  lon: number,
  weatherHours: WeatherHour[],
  marineHours: MarineHour[],
  isFreshwater: boolean,
  nowMs: number = Date.now()
): {
  hours: HourlyCondition[];
  solunarToday: SolunarDay;
  solunarTomorrow: SolunarDay;
} {
  const marineMap = new Map<string, MarineHour>();
  for (const m of marineHours) {
    marineMap.set(m.time, m);
  }

  // Compute Solunar days covering yesterday through +5 days
  const todayDate = new Date(nowMs);
  const solunarDays: SolunarDay[] = [];
  for (let offset = -1; offset <= 5; offset++) {
    const d = new Date(
      todayDate.getFullYear(),
      todayDate.getMonth(),
      todayDate.getDate() + offset
    );
    solunarDays.push(computeSolunarDay(d, lat, lon));
  }
  const solunarToday = solunarDays[1];
  const solunarTomorrow = solunarDays[2];

  // Start from current hour floor
  const nowHourFloor = nowMs - (nowMs % 3600000);
  const result: HourlyCondition[] = [];

  for (let i = 0; i < weatherHours.length; i++) {
    const w = weatherHours[i];
    if (w.timestamp < nowHourFloor) continue;
    if (result.length >= 96) break;

    const prev3 = weatherHours[Math.max(0, i - 3)];
    const prev6 = weatherHours[Math.max(0, i - 6)];
    const delta3h = Number((w.pressureHpa - prev3.pressureHpa).toFixed(2));
    const delta6h = Number((w.pressureHpa - prev6.pressureHpa).toFixed(2));
    const pInfo = classifyPressureTrend(delta3h, delta6h, w.pressureHpa);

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
    const windRose = getTurkishWindRose(w.windDirDeg);

    // ---- Composite General Activity Score (0..100) ----
    // Baseline 52, adjusted transparently by each scientific factor
    let score = 52;
    const factors: ScoreFactor[] = [];
    const safetyWarnings: string[] = [];

    // 1. Pressure Trend (~25% influence)
    score += pInfo.baseDelta;
    factors.push({
      label: `Basınç ${Math.round(w.pressureHpa)} hPa`,
      detail: `${pInfo.label} (3s: ${delta3h >= 0 ? '+' : ''}${delta3h})`,
      impact: pInfo.impact,
      points: pInfo.baseDelta,
    });

    // 2. Light / Golden Hour / Cloud Cover (~18% influence)
    let lightPts = 0;
    let lightDetail = 'Gündüz';
    if (isTwilight || isGoldenHour) {
      lightPts = 13;
      lightDetail = sunAlt <= 1 ? 'Alacakaranlık (Altın Pencere)' : 'Gün Doğumu / Batımı Suyu';
    } else if (!isDaylight) {
      lightPts = 4;
      lightDetail = 'Gece avı';
    } else if (w.cloudCoverPct >= 55) {
      lightPts = 5;
      lightDetail = `Bulutlu gündüz (%${Math.round(w.cloudCoverPct)})`;
    } else {
      lightPts = -4;
      lightDetail = 'Parlak güneşli öğle saatleri';
    }
    score += lightPts;
    factors.push({
      label: isGoldenHour ? 'Altın Saat' : isDaylight ? 'Işık / Bulut' : 'Gece',
      detail: lightDetail,
      impact: lightPts > 0 ? 'positive' : lightPts < 0 ? 'negative' : 'neutral',
      points: lightPts,
    });

    // 3. Wind, Wave & Safety (~18% influence)
    let windPts = 0;
    if (w.windSpeedKmh >= 42 || w.windGustKmh >= 60) {
      windPts = -20;
      safetyWarnings.push(`Şiddetli ${windRose.name} (${Math.round(w.windSpeedKmh)} km/s, hamle ${Math.round(w.windGustKmh)} km/s) — kıyı/tekne riski!`);
    } else if (w.windSpeedKmh >= 30) {
      windPts = -8;
      safetyWarnings.push(`Kuvvetli ${windRose.name} (${Math.round(w.windSpeedKmh)} km/s) — ağır kurşun/takım gerekir.`);
    } else if (w.windSpeedKmh >= 8 && w.windSpeedKmh <= 22) {
      windPts = 8;
    } else {
      windPts = 3;
    }
    if (waveHeightM !== null) {
      if (waveHeightM >= 1.8) {
        windPts -= 12;
        safetyWarnings.push(`Yüksek dalga (${waveHeightM.toFixed(1)} m) — tekne ve kayalık kıyılar tehlikeli!`);
      } else if (waveHeightM >= 0.3 && waveHeightM <= 1.0) {
        windPts += 4;
      }
    }
    score += windPts;
    factors.push({
      label: `${windRose.name} ${Math.round(w.windSpeedKmh)} km/s`,
      detail:
        waveHeightM !== null
          ? `Dalga ${waveHeightM.toFixed(1)} m`
          : w.windSpeedKmh <= 22
          ? 'Atış ve su çırpıntısı uygun'
          : 'Sert rüzgâr',
      impact: windPts >= 4 ? 'positive' : windPts <= -6 ? 'negative' : 'neutral',
      points: windPts,
    });

    // 4. Water Temp Stability & Current/Sea Level (~18% influence)
    let waterPts = 0;
    if (Math.abs(waterTempDelta24h) >= 2.0) {
      waterPts -= 9;
      factors.push({
        label: `Su ${waterTempC}°C`,
        detail: `24s ani değişim (${waterTempDelta24h > 0 ? '+' : ''}${waterTempDelta24h}°C) şok etkisi`,
        impact: 'negative',
        points: -9,
      });
    } else if (waterTempC >= 13 && waterTempC <= 23) {
      waterPts += 7;
      factors.push({
        label: `Su ${waterTempC}°C${hasRealSst ? '' : ' (Tahm.)'}`,
        detail: 'Balık metabolizması için verimli sıcaklık bandı',
        impact: 'positive',
        points: 7,
      });
    } else if (waterTempC < 9 || waterTempC > 27.5) {
      waterPts -= 6;
      factors.push({
        label: `Su ${waterTempC}°C${hasRealSst ? '' : ' (Tahm.)'}`,
        detail: waterTempC < 9 ? 'Soğuk su (metabolizma yavaş)' : 'Çok sıcak yüzey suyu',
        impact: 'negative',
        points: -6,
      });
    } else {
      waterPts += 2;
      factors.push({
        label: `Su ${waterTempC}°C${hasRealSst ? '' : ' (Tahm.)'}`,
        detail: 'Kabul edilebilir sıcaklık',
        impact: 'neutral',
        points: 2,
      });
    }

    if (currentSpeedMs !== null) {
      if (currentSpeedMs >= 0.15 && currentSpeedMs <= 0.85) {
        waterPts += 6;
        factors.push({
          label: `Akıntı ${currentSpeedMs.toFixed(2)} m/s`,
          detail: 'Aktif akıntı yem balığını hareketlendiriyor',
          impact: 'positive',
          points: 6,
        });
      } else if (currentSpeedMs > 0.85) {
        waterPts += 3;
        factors.push({
          label: `Sert Akıntı ${currentSpeedMs.toFixed(2)} m/s`,
          detail: 'Avcı balık aktif ama ağır kurşun şart',
          impact: 'neutral',
          points: 3,
        });
      }
    }
    if (seaLevelDelta3h !== null && Math.abs(seaLevelDelta3h) >= 0.04) {
      waterPts += 4;
    }
    score += waterPts;

    // 5. Solunar + Syzygy Overlap (~12% influence — realistic scientific cap)
    let solPts = 0;
    if (solunarWindow === 'major') {
      solPts = isGoldenHour || isTwilight ? 11 : 7;
    } else if (solunarWindow === 'minor') {
      solPts = 4;
    }
    // Mild boost near New Moon / Full Moon
    if (moonInfo.illumination >= 88 || moonInfo.illumination <= 12) {
      solPts += 3;
    }
    score += solPts;
    if (solPts > 0) {
      factors.push({
        label:
          solunarWindow === 'major'
            ? 'Solunar Majör'
            : solunarWindow === 'minor'
            ? 'Solunar Minör'
            : moonInfo.phaseName,
        detail:
          solunarWindow === 'major' && (isGoldenHour || isTwilight)
            ? 'Majör dönem + Altın saat çakışması!'
            : `${moonInfo.phaseName} (%${moonInfo.illumination})`,
        impact: 'positive',
        points: solPts,
      });
    }

    // 6. Heavy Rain penalty
    if (w.precipMm >= 4.0) {
      score -= 8;
      safetyWarnings.push(`Kuvvetli yağış (${w.precipMm.toFixed(1)} mm/s) bekleniyor.`);
    } else if (w.precipMm >= 0.3 && w.precipMm < 2.0) {
      // Light drizzle actually helps break surface tension!
      score += 3;
    }

    const finalScore = compressScore(score, 96);

    result.push({
      time: w.time,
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
      moonIllumination: moonInfo.illumination,
      moonPhaseName: moonInfo.phaseName,
      overallScore: finalScore,
      ratingLabel: getRatingLabel(finalScore),
      factors,
      safetyWarnings,
    });
  }

  return { hours: result, solunarToday, solunarTomorrow };
}

/** Smooth 0..1 curve for temperature or depth suitability */
function rangeMatch(val: number, range: [number, number, number, number]): number {
  const [minActive, optLow, optHigh, maxActive] = range;
  if (val >= optLow && val <= optHigh) return 1.0;
  if (val >= minActive && val < optLow) {
    return 0.35 + 0.65 * ((val - minActive) / Math.max(0.1, optLow - minActive));
  }
  if (val > optHigh && val <= maxActive) {
    return 0.35 + 0.65 * ((maxActive - val) / Math.max(0.1, maxActive - optHigh));
  }
  if (val < minActive) {
    return clamp(0.35 - (minActive - val) * 0.08, 0.04, 0.35);
  }
  return clamp(0.35 - (val - maxActive) * 0.08, 0.04, 0.35);
}

/**
 * Computes personal local calibration adjustment (-12..+12) from the user's & friend's
 * logged catches + blank trips in similar conditions.
 */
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

  const ratio = (positiveWeight - blankWeight) / total; // -1..+1
  const adjustment = clamp(Math.round(ratio * 12), -12, 12);
  if (Math.abs(adjustment) < 2) return { adjustment: 0 };

  return {
    adjustment,
    note:
      adjustment > 0
        ? `Günlüğünde benzer havada başarılı av var (+${adjustment})`
        : `Günlüğünde benzer havada verimsiz/boş av kaydı var (${adjustment})`,
  };
}

/**
 * Scores a specific fish species at a single hour using biological + meteorological + solunar weights.
 */
export function scoreSpeciesAtHour(
  species: SpeciesProfile,
  hour: HourlyCondition,
  basin: BasinId,
  depthM: number | null,
  catchLog: CatchEntry[]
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
  const tempMatch = rangeMatch(hour.waterTempC, species.tempRangeC);
  const depthMatch =
    depthM !== null && depthM > 0
      ? rangeMatch(depthM, species.depthRangeM)
      : 0.84;

  // Presence Probability (0..100): "Bu bölgede, bu mevsimde, bu sıcaklık/derinlikte olma ihtimali"
  const rawPresence =
    basinWeight * (0.42 * seasonWeight + 0.38 * tempMatch + 0.2 * depthMatch);
  const presencePct = clamp(Math.round(rawPresence * 100), 0, 99);

  const reasons: ScoreFactor[] = [];

  // Base from biological presence (scaled 0..55)
  let score = presencePct * 0.56;

  // Temperature reason
  if (tempMatch >= 0.9) {
    reasons.push({
      label: `Su ${hour.waterTempC}°C`,
      detail: `${species.nameTr} için ideal band (${species.tempRangeC[1]}–${species.tempRangeC[2]}°C)`,
      impact: 'positive',
      points: 12,
    });
  } else if (tempMatch <= 0.4) {
    reasons.push({
      label: `Su ${hour.waterTempC}°C`,
      detail: `İdeal aralığın (${species.tempRangeC[1]}–${species.tempRangeC[2]}°C) dışında`,
      impact: 'negative',
      points: -12,
    });
  }

  // Depth reason if known
  if (depthM !== null && depthM > 0) {
    if (depthMatch >= 0.85) {
      reasons.push({
        label: `Derinlik ~${Math.round(depthM)} m`,
        detail: `${species.nameTr} derinlik bandına uyumlu`,
        impact: 'positive',
        points: 6,
      });
    } else if (depthMatch < 0.45) {
      reasons.push({
        label: `Derinlik ~${Math.round(depthM)} m`,
        detail: `Bu tür genelde ${species.depthRangeM[1]}–${species.depthRangeM[2]} m sever`,
        impact: 'negative',
        points: -8,
      });
    }
  }

  // Barometric Pressure (species-specific sensitivity, -14..+16)
  let pPts = 0;
  const d3 = hour.pressureDelta3h;
  if (species.pressurePref === 'falling_strong') {
    if (d3 <= -0.7) pPts = 15;
    else if (d3 >= 1.5) pPts = -14;
    else if (d3 >= 0.7) pPts = -7;
    else pPts = 6;
  } else if (species.pressurePref === 'stable_high') {
    if (Math.abs(d3) <= 0.8 && hour.pressureHpa >= 1012) pPts = 13;
    else if (d3 <= -0.7 && d3 > -2.5) pPts = 9;
    else if (d3 >= 1.8) pPts = -12;
    else pPts = 2;
  } else if (species.pressurePref === 'falling_or_stable') {
    if (d3 <= -0.6) pPts = 13;
    else if (Math.abs(d3) <= 0.7) pPts = 9;
    else if (d3 >= 1.8) pPts = -12;
    else pPts = -4;
  } else {
    pPts = d3 >= 2.2 ? -6 : 5;
  }
  score += pPts;
  reasons.push({
    label: `Basınç ${d3 >= 0 ? '+' : ''}${d3} hPa`,
    detail: hour.pressureTrendLabel,
    impact: pPts >= 6 ? 'positive' : pPts <= -5 ? 'negative' : 'neutral',
    points: pPts,
  });

  // Light / Time of Day (species-specific, -14..+16)
  let lPts = 0;
  const sunAlt = hour.sunAltitudeDeg;
  const isNight = sunAlt < -6;
  const isGolden = hour.isGoldenHour || hour.isTwilight;
  if (species.lightPref === 'dawn_dusk') {
    if (isGolden) lPts = 16;
    else if (hour.isDaylight && hour.cloudCoverPct >= 60) lPts = 8;
    else if (hour.isDaylight) lPts = -4;
    else lPts = 1;
  } else if (species.lightPref === 'dawn_dusk_night') {
    if (isGolden) lPts = 15;
    else if (isNight) lPts = 11;
    else if (hour.cloudCoverPct >= 70) lPts = 4;
    else lPts = -8;
  } else if (species.lightPref === 'night') {
    if (isNight) lPts = 16;
    else if (hour.isTwilight) lPts = 10;
    else lPts = -14;
  } else if (species.lightPref === 'day') {
    if (hour.isDaylight && hour.hourOfDay >= 6 && hour.hourOfDay <= 13) lPts = 14;
    else if (hour.isDaylight) lPts = 9;
    else if (isGolden) lPts = 7;
    else lPts = -12;
  } else {
    lPts = isGolden ? 8 : 4;
  }
  score += lPts;
  if (Math.abs(lPts) >= 7) {
    reasons.push({
      label: isGolden ? 'Altın Saat' : isNight ? 'Gece Suyu' : 'Gündüz',
      detail: lPts > 0 ? `${species.nameTr} için aktif saat dilimi` : `${species.nameTr} bu ışıkta çekingen`,
      impact: lPts > 0 ? 'positive' : 'negative',
      points: lPts,
    });
  }

  // Wind, Wave & Current (species-specific, -16..+15)
  let wPts = 0;
  const wind = hour.windSpeedKmh;
  const wave = hour.waveHeightM ?? 0;
  const cur = hour.currentSpeedMs ?? 0;

  if (species.windWavePref === 'choppy_preferred') {
    if (wind >= 12 && wind <= 32 && wave <= 1.4) {
      wPts = 14;
      reasons.push({
        label: `${hour.windRoseTr} ${Math.round(wind)} km/s`,
        detail: `${species.nameTr} için ideal çırpıntılı/köpüklü hava!`,
        impact: 'positive',
        points: 14,
      });
    } else if (wind > 40 || wave > 2.0) {
      wPts = -14;
    } else if (wind < 7) {
      wPts = -3;
    } else {
      wPts = 6;
    }
  } else if (species.windWavePref === 'calm_preferred') {
    if (wind <= 13 && wave <= 0.45 && cur <= 0.25) {
      wPts = 11;
    } else if (wind > 24 || wave > 0.95 || cur > 0.55) {
      wPts = -12;
      reasons.push({
        label: `Dalga/Akıntı Sert`,
        detail: `${species.nameTr} sakin ve durgun suyu tercih eder`,
        impact: 'negative',
        points: -12,
      });
    } else {
      wPts = -2;
    }
  } else if (species.windWavePref === 'current_lover') {
    wPts = cur >= 0.3 ? 15 : cur >= 0.15 ? 11 : 2;
    if (wind > 38 || wave > 1.8) wPts -= 12;
    if (cur >= 0.2) {
      reasons.push({
        label: `Akıntı ${cur.toFixed(2)} m/s`,
        detail: 'Akıntı avcı sürüsünü hareketlendiriyor',
        impact: 'positive',
        points: wPts,
      });
    }
  } else {
    if (wind >= 6 && wind <= 24 && wave <= 1.1) wPts = 9;
    else if (wind > 36 || wave > 1.8) wPts = -12;
    else wPts = 3;
  }
  score += wPts;

  // Solunar & Moon (species-specific micro-timing, 0..+11)
  let mPts = 0;
  if (hour.solunarWindow === 'major') mPts += 6;
  else if (hour.solunarWindow === 'minor') mPts += 3;

  if (species.moonPref === 'bright_night' && isNight && hour.moonIllumination >= 60) {
    mPts += 5;
  } else if (species.moonPref === 'dark_night' && isNight && hour.moonIllumination <= 35) {
    mPts += 5;
  } else if (
    species.moonPref === 'new_full' &&
    (hour.moonIllumination >= 85 || hour.moonIllumination <= 15)
  ) {
    mPts += 4;
  }
  score += mPts;

  // 24h SST thermal shock
  if (Math.abs(hour.waterTempDelta24h) >= 2.0) {
    score -= 7;
  }

  // Personal catch-log calibration
  const cal = computePersonalCalibration(species.id, basin, hour, catchLog);
  score += cal.adjustment;
  if (cal.note) {
    reasons.push({
      label: 'Kişisel Kalibrasyon',
      detail: cal.note,
      impact: cal.adjustment > 0 ? 'positive' : 'negative',
      points: cal.adjustment,
    });
  }

  // Cap score by basin presence so out-of-basin fish never rank falsely high
  const maxAllowed = basinWeight <= 0.1 ? 15 : 96;
  const finalScore = compressScore(score, maxAllowed);

  return {
    score: finalScore,
    presencePct,
    reasons: reasons.slice(0, 5),
    personalAdjustment: cal.adjustment,
  };
}

/**
 * Ranks all relevant species for the selected location, basin, depth, and hour,
 * also finding each species' peak hour in the next 24 hours and checking 6/2 Tebliğ legal status.
 */
export function rankSpeciesForLocation(
  hours: HourlyCondition[],
  selectedHourIdx: number,
  basin: BasinId,
  depthM: number | null,
  catchLog: CatchEntry[]
): SpeciesPrediction[] {
  if (hours.length === 0) return [];
  const targetHour = hours[clamp(selectedHourIdx, 0, hours.length - 1)];
  const targetDate = new Date(targetHour.timestamp);
  const next24 = hours.slice(0, Math.min(24, hours.length));

  const candidates = SPECIES_DATABASE.filter((sp) => (sp.basins[basin] ?? 0) >= 0.15);

  const predictions: SpeciesPrediction[] = candidates.map((species) => {
    const cur = scoreSpeciesAtHour(species, targetHour, basin, depthM, catchLog);

    let bestHourToday = { time: targetHour.time, score: cur.score };
    for (const h of next24) {
      const s = scoreSpeciesAtHour(species, h, basin, depthM, catchLog).score;
      if (s > bestHourToday.score) {
        bestHourToday = { time: h.time, score: s };
      }
    }

    const legalStatus = isSpeciesClosedOnDate(species, targetDate);

    return {
      species,
      score: cur.score,
      presencePct: cur.presencePct,
      bestHourToday,
      reasons: cur.reasons,
      isClosedToday: legalStatus.closed,
      closedReason: legalStatus.note,
      personalAdjustment: cur.personalAdjustment,
    };
  });

  // Sort: open-season species by combined score + presence first, closed species clearly flagged below if low
  predictions.sort((a, b) => {
    if (a.isClosedToday !== b.isClosedToday) return a.isClosedToday ? 1 : -1;
    const rankA = a.score * 0.65 + a.presencePct * 0.35;
    const rankB = b.score * 0.65 + b.presencePct * 0.35;
    return rankB - rankA;
  });

  return predictions;
}

/** Finds the highest-scoring contiguous 2–3 hour window in the next 24 hours */
export function findBestWindowToday(hours: HourlyCondition[]): {
  startTime: string;
  endTime: string;
  peakScore: number;
  summary: string;
} {
  const slice = hours.slice(0, Math.min(24, hours.length));
  if (slice.length === 0) {
    return { startTime: '--:--', endTime: '--:--', peakScore: 0, summary: 'Veri yok' };
  }

  let bestIdx = 0;
  let bestAvg = -1;
  for (let i = 0; i < slice.length; i++) {
    const h1 = slice[i].overallScore;
    const h2 = slice[Math.min(i + 1, slice.length - 1)].overallScore;
    const h3 = slice[Math.min(i + 2, slice.length - 1)].overallScore;
    const avg = h1 * 0.4 + h2 * 0.38 + h3 * 0.22;
    if (avg > bestAvg) {
      bestAvg = avg;
      bestIdx = i;
    }
  }

  const start = slice[bestIdx];
  const end = slice[Math.min(bestIdx + 2, slice.length - 1)];
  const peak = Math.max(
    start.overallScore,
    slice[Math.min(bestIdx + 1, slice.length - 1)].overallScore,
    end.overallScore
  );

  const fmt = (iso: string) => iso.slice(11, 16);
  const cues: string[] = [];
  if (start.isGoldenHour || end.isGoldenHour) cues.push('Altın saat');
  if (start.solunarWindow === 'major' || end.solunarWindow === 'major') cues.push('Solunar Majör');
  if (start.pressureDelta3h <= -0.6) cues.push('Düşen basınç');
  if (cues.length === 0) cues.push(`${start.windRoseTr} ${Math.round(start.windSpeedKmh)} km/s`);

  return {
    startTime: fmt(start.time),
    endTime: fmt(end.time),
    peakScore: peak,
    summary: cues.join(' • '),
  };
}
