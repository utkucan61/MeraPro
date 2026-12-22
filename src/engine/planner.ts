import type {
  DayGroup,
  DayPlanBriefing,
  SpeciesPrediction,
} from '../types/index.ts';
import { buildDynamicRigAdvice } from './rigAdvisor.ts';

/**
 * Smart Local AI-Style Fishing Trip Advisor ("Yarın Balığa Gideceğim" / Av Planlayıcı).
 * Synthesizes 24h weather, barometric trend, coastal wind direction, waves, solunar peaks,
 * shore-accessible species rankings, and dynamic tackle advice into clear Turkish guidance.
 */
export function buildDayPlanBriefing(
  spotName: string,
  day: DayGroup,
  rankedSpecies: SpeciesPrediction[],
  depthM: number | null
): DayPlanBriefing {
  const hours = day.hours;
  if (hours.length === 0) {
    return {
      dateStr: day.dateStr,
      dayLabel: day.shortLabel,
      verdict: 'fair',
      verdictTitle: 'Veri Hazırlanıyor',
      avgScore: 0,
      peakScore: 0,
      bestWindowsText: '--',
      avoidText: null,
      summaryParagraph: 'Bu gün için yeterli saatlik veri bulunamadı.',
      windAndSeaNote: '--',
      gearChecklist: [],
      topTargets: [],
    };
  }

  const avgScore = Math.round(
    hours.reduce((acc, h) => acc + h.overallScore, 0) / hours.length
  );
  const peakHour = hours.reduce((best, h) =>
    h.overallScore > best.overallScore ? h : best
  );
  const worstHour = hours.reduce((worst, h) =>
    h.overallScore < worst.overallScore ? h : worst
  );

  const maxWind = Math.max(...hours.map((h) => h.windSpeedKmh));
  const maxWave = Math.max(...hours.map((h) => h.waveHeightM ?? 0));
  const totalRain = hours.reduce((acc, h) => acc + h.precipMm, 0);
  const hasDanger = maxWind >= 38 || maxWave >= 1.7;

  // Extract 1-2 best windows
  const bestStart = day.bestWindow.startTime;
  const bestEnd = day.bestWindow.endTime;
  const bestWindowsText = `${bestStart} – ${bestEnd} (Zirve %${day.bestWindow.peakScore})`;

  // Identify low-productivity midday slump if clearly weaker than peak
  let avoidText: string | null = null;
  if (peakHour.overallScore - worstHour.overallScore >= 16) {
    const endAvoid = `${String((worstHour.hourOfDay + 2) % 24).padStart(2, '0')}:00`;
    avoidText = `${worstHour.time.slice(11, 16)} – ${endAvoid} arası verim daha düşük (%${worstHour.overallScore}); o saatte boşuna yorulma.`;
  }

  // Verdict classification
  let verdict: DayPlanBriefing['verdict'] = 'good';
  let verdictTitle = 'Kıyı Avına Uygun';
  if (hasDanger) {
    verdict = 'risky';
    verdictTitle = 'Sert Hava — Kıyıda Dikkatli Ol';
  } else if (day.bestWindow.peakScore >= 76 && avgScore >= 60) {
    verdict = 'excellent';
    verdictTitle = 'Gidilir — Çok Verimli Pencere Var';
  } else if (day.bestWindow.peakScore >= 62) {
    verdict = 'good';
    verdictTitle = 'Fırsat Penceresi Yakalanır';
  } else {
    verdict = 'fair';
    verdictTitle = 'Zorlu Gün — Sabırlı Av Gerekir';
  }

  // Top 3 open-season shore targets
  const openTop = rankedSpecies.filter((s) => !s.isClosedToday).slice(0, 3);
  const topTargets = openTop.map((s) => {
    const w = s.activeWindows[0];
    return w
      ? `${s.species.nameTr} (${w.startHour}–${w.endHour})`
      : `${s.species.nameTr} (%${s.dayPeakScore})`;
  });

  // Pressure trajectory across the day
  const pStart = hours[0].pressureHpa;
  const pEnd = hours[hours.length - 1].pressureHpa;
  const pDiff = Number((pEnd - pStart).toFixed(1));
  const pressureSentence =
    pDiff <= -2.5
      ? `Gün boyu barometrik basınç düşüşte (${Math.round(pStart)} → ${Math.round(pEnd)} hPa), balık yemlenmeye istekli olacak.`
      : pDiff >= 2.5
      ? `Basınç gün içinde yükselişe geçiyor (${Math.round(pStart)} → ${Math.round(pEnd)} hPa); sert yükseliş öncesi erken saatleri yakala.`
      : `Barometrik basınç dengeli seyrediyor (~${Math.round(peakHour.pressureHpa)} hPa).`;

  const targetListStr =
    openTop.length > 0
      ? openTop.map((t) => t.species.nameTr).join(', ')
      : 'bölgesel kıyı türleri';

  const summaryParagraph =
    `${day.shortLabel} (${day.fullLabel}) ${spotName} kıyısı için en keskin av aralığı ${bestStart}–${bestEnd} görünüyor. ` +
    `${pressureSentence} ` +
    `Su ~${peakHour.waterTempC}°C civarında; kıyıdan öne çıkan hedefler: ${targetListStr}.`;

  // Wind + Rain coastal comfort note
  const rainPart =
    totalRain >= 5
      ? `Toplam ~${totalRain.toFixed(1)} mm yağış bekleniyor (yağmurluk al).`
      : totalRain >= 0.8
      ? 'Hafif çisenti ihtimali var.'
      : 'Yağış beklenmiyor.';

  const windAndSeaNote =
    `${peakHour.windRoseTr} rüzgârı (${Math.round(peakHour.windSpeedKmh)} km/s, en yüksek ${Math.round(maxWind)} km/s) — ` +
    `${peakHour.coastalWind.label}. ${peakHour.coastalWind.castingNote} ${rainPart}`;

  // Ready-to-pack gear checklist derived from #1 target species at peak hour!
  const gearChecklist: string[] = [];
  if (openTop[0]) {
    const primary = openTop[0].species;
    const style = primary.styles[0]?.style ?? 'shore_bait';
    const advice = buildDynamicRigAdvice(primary, style, peakHour, depthM);
    gearChecklist.push(`Ağırlık (${primary.nameTr}): ${advice.recommendedWeightText}`);
    if (advice.recommendedLureColors[0] && !advice.recommendedLureColors[0].includes('Doğal Yem')) {
      gearChecklist.push(`Sahte Rengi: ${advice.recommendedLureColors.slice(0, 2).join(' veya ')}`);
    }
    if (advice.naturalBaits[0]) {
      gearChecklist.push(`Doğal Yem: ${advice.naturalBaits[0].name}`);
    }
  }
  if (peakHour.sunAltitudeDeg < 0 || day.bestWindow.endTime >= '19:00') {
    gearChecklist.push('Kafa lambası (kırmızı ışık modu) & fosfor/şamandıra');
  }

  return {
    dateStr: day.dateStr,
    dayLabel: `${day.shortLabel} • ${day.fullLabel}`,
    verdict,
    verdictTitle,
    avgScore,
    peakScore: day.bestWindow.peakScore,
    bestWindowsText,
    avoidText,
    summaryParagraph,
    windAndSeaNote,
    gearChecklist,
    topTargets,
  };
}
