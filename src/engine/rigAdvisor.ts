import { isSpeciesClosedOnDate } from '../data/species.ts';
import type {
  DynamicRigAdvice,
  FishingStyle,
  HourlyCondition,
  SpeciesProfile,
} from '../types/index.ts';

export const STYLE_LABELS: Record<FishingStyle, string> = {
  shore_bait: 'Kıyı Yemli / Surf',
  spin: 'Spin / At-Çek',
  lrf: 'LRF (Hafif)',
  boat_jig: 'Tekne / Jig',
};

/**
 * Generates uncluttered, weather-reactive Tackle Specs & Bait/Color advice
 * for the selected species, fishing style, live hourly conditions, and water depth.
 */
export function buildDynamicRigAdvice(
  species: SpeciesProfile,
  requestedStyle: FishingStyle,
  hour: HourlyCondition,
  depthM: number | null
): DynamicRigAdvice {
  const spec =
    species.styles.find((s) => s.style === requestedStyle) ?? species.styles[0];

  const wind = hour.windSpeedKmh;
  const wave = hour.waveHeightM ?? 0;
  const current = hour.currentSpeedMs ?? 0;
  const effectiveDepth = depthM ?? species.depthRangeM[1];

  // ---- 1. Dynamic Sinker / Jig / Lure Weight Scaling ----
  const [baseMin, baseMax] = spec.baseWeightGr;
  let multiplier = 1.0;
  const weightReasons: string[] = [];

  if (spec.style === 'shore_bait') {
    if (current >= 0.75) {
      multiplier += 0.45;
      weightReasons.push(`sert akıntı (${current.toFixed(2)} m/s)`);
    } else if (current >= 0.35) {
      multiplier += 0.22;
      weightReasons.push(`orta akıntı (${current.toFixed(2)} m/s)`);
    }

    if (wind >= 30 || wave >= 1.2) {
      multiplier += 0.3;
      weightReasons.push(`kuvvetli ${hour.windRoseTr} (${Math.round(wind)} km/s)`);
    } else if (wind >= 18 || wave >= 0.7) {
      multiplier += 0.15;
      weightReasons.push(`çırpıntılı su`);
    } else if (wind <= 8 && current < 0.15) {
      multiplier -= 0.15;
      weightReasons.push('durgun su — hafif takım yeterli');
    }
  } else if (spec.style === 'spin') {
    if (wind >= 24) {
      multiplier += 0.25;
      weightReasons.push(`rüzgâra karşı erim için (${Math.round(wind)} km/s)`);
    } else if (wind <= 8) {
      multiplier -= 0.1;
      weightReasons.push('sakin havada doğal aksiyon');
    }
  } else if (spec.style === 'lrf') {
    if (wind >= 18 || current >= 0.3) {
      multiplier += 0.35;
      weightReasons.push('rüzgâr/akıntıda dibi hissetmek için');
    } else {
      weightReasons.push('hafif jighead ile yavaş süzülüş');
    }
  } else if (spec.style === 'boat_jig') {
    if (effectiveDepth >= 45) {
      multiplier += 0.35;
      weightReasons.push(`derin su (~${Math.round(effectiveDepth)} m)`);
    }
    if (current >= 0.45) {
      multiplier += 0.3;
      weightReasons.push(`akıntı (${current.toFixed(2)} m/s)`);
    }
  }

  const dynMin = Math.max(1, Math.round((baseMin * multiplier) / (baseMin >= 20 ? 5 : 1)) * (baseMin >= 20 ? 5 : 1));
  const dynMax = Math.max(
    dynMin + (baseMin >= 20 ? 10 : 1),
    Math.round((baseMax * multiplier) / (baseMax >= 20 ? 5 : 1)) * (baseMax >= 20 ? 5 : 1)
  );

  const unitLabel =
    spec.style === 'shore_bait'
      ? 'gr kurşun'
      : spec.style === 'lrf'
      ? 'gr jighead / mikro jig'
      : spec.style === 'boat_jig'
      ? 'gr jig / kurşun'
      : 'gr sahte / jig';

  const recommendedWeightText = `${dynMin} – ${dynMax} ${unitLabel}`;
  const weightReason =
    weightReasons.length > 0
      ? `Şu anki koşullara göre ayarlandı: ${weightReasons.join(', ')}.`
      : 'Normal hava koşulları için standart ağırlık.';

  // ---- 2. Dynamic Lure Color & Water Clarity Rule ----
  const isNightOrTwilight = hour.sunAltitudeDeg <= 2;
  const isMurkyOrOvercast =
    hour.cloudCoverPct >= 60 || wave >= 0.85 || hour.precipMm >= 0.4;

  let recommendedLureColors: string[];
  let colorReason: string;
  let waterClarityGuess: string;

  if (isNightOrTwilight) {
    recommendedLureColors = species.lureColors.nightOrDawn;
    waterClarityGuess = hour.sunAltitudeDeg < -6 ? 'Gece / Düşük Işık' : 'Alacakaranlık';
    colorReason =
      hour.moonIllumination >= 65
        ? 'Gece + yüksek ay ışığı: kontrastlı beyaz, pembe veya hafif glow tonlar öne çıkar.'
        : 'Karanlık / alacakaranlık: yüksek görünürlüklü beyaz, limon veya glow renkler seç.';
  } else if (isMurkyOrOvercast) {
    recommendedLureColors = species.lureColors.overcastOrMurky;
    waterClarityGuess = wave >= 0.85 ? 'Çırpıntılı / Hafif Bulanık' : 'Kapalı / Bulutlu';
    colorReason =
      'Bulutlu veya çırpıntılı suda ışık kırılması düşer; canlı/parlak renkler (limon, turuncu, pembe, altın) daha erken fark edilir.';
  } else {
    recommendedLureColors = species.lureColors.clearDay;
    waterClarityGuess = 'Güneşli / Berrak Su';
    colorReason =
      'Güneşli ve berrak suda balıklar sahteyi net inceler; doğal gümüş, şeffaf veya gerçek yem balığı desenleri en güvenlidir.';
  }

  // ---- 3. Tactical Note tailored to current weather ----
  const tacticalParts: string[] = [spec.tip];
  if (hour.pressureDelta3h <= -0.8) {
    tacticalParts.push('Basınç düşüyor: balık agresifleşebilir, aramayı sıklaştır.');
  } else if (hour.pressureDelta3h >= 1.5) {
    tacticalParts.push('Basınç hızla yükseliyor: balık dibe yatabilir, daha yavaş ve sabırlı sunum yap.');
  }
  if (wind >= 28 && spec.style === 'shore_bait') {
    tacticalParts.push('Rüzgâr yüksek: kamış ucunu suya yakın tutarak misina karın yapmasını azalt.');
  }

  const legalStatus = isSpeciesClosedOnDate(species, new Date(hour.timestamp));

  return {
    species,
    spec,
    recommendedWeightText,
    weightReason,
    recommendedLureColors,
    colorReason,
    waterClarityGuess,
    naturalBaits: species.naturalBaits,
    tacticalNote: tacticalParts.join(' '),
    isClosedToday: legalStatus.closed,
    closedReason: legalStatus.note,
  };
}

/**
 * Generates an instant, hour-specific Turkish tactical tip when the user taps
 * any hour bar inside a species' 24-hour activity modal.
 */
export function buildHourlyFishTip(
  species: SpeciesProfile,
  hour: HourlyCondition,
  hourScore: number,
  depthM: number | null
): {
  headline: string;
  tactic: string;
  quickPick: string;
} {
  const defaultStyle =
    species.styles.find((s) => s.style !== 'boat_jig')?.style ??
    species.styles[0]?.style ??
    'shore_bait';
  const adv = buildDynamicRigAdvice(species, defaultStyle, hour, depthM);
  const hhmm = hour.time.slice(11, 16);

  const timeCue = hour.isTwilight
    ? 'alacakaranlık geçişinde'
    : hour.isGoldenHour
    ? 'altın saatte (şafak/akşam suyu)'
    : hour.sunAltitudeDeg < -6
    ? 'gece suyunda'
    : hour.cloudCoverPct >= 60
    ? 'bulutlu gündüz saatinde'
    : 'parlak gündüz ışığında';

  const headline =
    hourScore >= 76
      ? `${hhmm} — ${species.nameTr} için en verimli pencere (%${hourScore})`
      : hourScore >= 58
      ? `${hhmm} — ${species.nameTr} avına uygun saat (%${hourScore})`
      : `${hhmm} — ${species.nameTr} daha çekingen (%${hourScore})`;

  const pressureCue =
    hour.pressureDelta3h <= -0.6
      ? 'Barometrik basınç düşüyor, yemlenmeye istekli.'
      : hour.pressureDelta3h >= 1.2
      ? 'Basınç yükseliyor; daha yavaş ve dibe yakın sunum yap.'
      : 'Basınç dengeli.';

  const windCue = `${hour.windRoseTr} ${Math.round(hour.windSpeedKmh)} km/s (${hour.coastalWind.label.toLowerCase()}).`;

  const tactic = `Saat ${hhmm}'de ${timeCue} su ${hour.waterTempC}°C. ${windCue} ${pressureCue} ${adv.spec.tip}`;

  const topColor =
    adv.recommendedLureColors[0] && !adv.recommendedLureColors[0].includes('Doğal Yem')
      ? ` • Renk: ${adv.recommendedLureColors[0]}`
      : '';
  const topBait = adv.naturalBaits[0]?.name ?? adv.spec.rigType;
  const quickPick = `${adv.recommendedWeightText}${topColor} • Yem: ${topBait}`;

  return { headline, tactic, quickPick };
}
