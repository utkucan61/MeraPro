import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Clock,
  Compass,
  Droplets,
  Gauge,
  HelpCircle,
  Moon,
  Share2,
  Sparkles,
  Sunrise,
  Sunset,
  Thermometer,
  Utensils,
  Waves,
  Wind,
} from 'lucide-react';
import { buildDayPlanBriefing } from '../engine/planner.ts';
import { formatHHMM } from '../engine/solunar.ts';
import { triggerHaptic } from '../utils/haptics.ts';
import { scheduleFishingReminder } from '../utils/notifications.ts';
import type {
  DayGroup,
  ForecastBundle,
  SpeciesPrediction,
} from '../types/index.ts';

interface ForecastTabProps {
  bundle: ForecastBundle;
  selectedDayIdx: number;
  selectedHourIdx: number;
  daySpeciesRanking: SpeciesPrediction[];
  onSelectDay: (dayIdx: number) => void;
  onSelectHour: (hourIdx: number) => void;
  onSelectSpeciesForAdvice: (speciesId: string) => void;
  onOpenSpeciesTab: () => void;
  onOpenBaitMatcher: () => void;
}

type TelemetryCardId = 'pressure' | 'temp' | 'wind' | 'wave' | 'current' | 'depth';

function scoreColorHex(score: number): string {
  if (score >= 76) return '#10f0a0';
  if (score >= 58) return '#00e5ff';
  if (score >= 42) return '#ffc83d';
  return '#ff5c77';
}

function scoreTextClass(score: number): string {
  if (score >= 76) return 'text-emerald-300';
  if (score >= 58) return 'text-cyan-300';
  if (score >= 42) return 'text-amber-300';
  return 'text-rose-400';
}

function badgeClass(tone: 'good' | 'mid' | 'bad' | 'info'): string {
  if (tone === 'good') return 'bg-emerald-500/20 text-emerald-300 border-emerald-400/35';
  if (tone === 'mid') return 'bg-amber-500/20 text-amber-300 border-amber-400/35';
  if (tone === 'bad') return 'bg-rose-500/20 text-rose-300 border-rose-400/35';
  return 'bg-cyan-500/20 text-cyan-200 border-cyan-400/35';
}

/** Smooth 60fps rolling integer counter for the Hero Score Orb */
function useAnimatedNumber(target: number): number {
  const [display, setDisplay] = useState(target);
  const currentRef = useRef(target);

  useEffect(() => {
    const startVal = currentRef.current;
    if (startVal === target) return;
    const duration = 320;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(startVal + (target - startVal) * eased);
      currentRef.current = next;
      setDisplay(next);
      if (t < 1) raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [target]);

  return display;
}

/** Computes friendly live countdown to today's best fishing window */
function getBestWindowCountdown(day: DayGroup, isToday: boolean): string | null {
  if (!isToday || day.hours.length === 0) return null;
  const startStr = day.bestWindow.startTime;
  const endStr = day.bestWindow.endTime;
  if (!startStr || startStr === '--:--') return null;

  const now = new Date();
  const [sh, sm] = startStr.split(':').map(Number);
  const [eh, em] = endStr.split(':').map(Number);
  const startDt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), sh, sm || 0);
  const endDt = new Date(now.getFullYear(), now.getMonth(), now.getDate(), eh, em || 0);
  if (endDt.getTime() <= startDt.getTime()) {
    endDt.setHours(endDt.getHours() + 2);
  }

  const nowMs = now.getTime();
  if (nowMs >= startDt.getTime() && nowMs <= endDt.getTime()) {
    return 'Şu an en verimli saatlerdesin!';
  }
  const diffMin = Math.round((startDt.getTime() - nowMs) / 60000);
  if (diffMin > 0 && diffMin < 1440) {
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    return hrs > 0 ? `En iyi saate ${hrs} sa ${mins} dk kaldı` : `En iyi saate ${mins} dk kaldı`;
  }
  return null;
}

export const ForecastTab: React.FC<ForecastTabProps> = React.memo(
  ({
    bundle,
    selectedDayIdx,
    selectedHourIdx,
    daySpeciesRanking,
    onSelectDay,
    onSelectHour,
    onSelectSpeciesForAdvice,
    onOpenSpeciesTab,
    onOpenBaitMatcher,
  }) => {
    // Collapsible by default so the Home screen feels ultra-clean & spacious!
    const [plannerOpen, setPlannerOpen] = useState(false);
    const [detailsOpen, setDetailsOpen] = useState(false);
    const [openTelemetryInfo, setOpenTelemetryInfo] = useState<TelemetryCardId | null>(null);
    const [shareToast, setShareToast] = useState<string | null>(null);
    const [alarmToast, setAlarmToast] = useState<string | null>(null);

    const activeDay: DayGroup | undefined =
      bundle.days[selectedDayIdx] ?? bundle.days[0];
    const hour = activeDay?.hours[selectedHourIdx] ?? activeDay?.hours[0];

    const animatedScore = useAnimatedNumber(hour?.overallScore ?? 0);

    const briefing = useMemo(() => {
      if (!activeDay) return null;
      return buildDayPlanBriefing(
        bundle.spot.name,
        activeDay,
        daySpeciesRanking,
        bundle.depthM
      );
    }, [bundle.spot.name, activeDay, daySpeciesRanking, bundle.depthM]);

    if (!activeDay || !hour || !briefing) return null;

    const top3 = daySpeciesRanking.filter((s) => !s.isClosedToday).slice(0, 3);
    const topFish = top3[0] ?? null;
    const liquidTopPct = Math.max(8, Math.min(92, 100 - hour.overallScore));
    const orbColor = scoreColorHex(hour.overallScore);
    const countdownText = getBestWindowCountdown(activeDay, selectedDayIdx === 0);

    const bestDayPeak = Math.max(...bundle.days.map((d) => d.bestWindow.peakScore));

    // 3-Second Instant Decision Verdict (Baby-Simple Clarity)
    const quickDecision =
      briefing.verdict === 'excellent'
        ? {
            label: 'KESİN GİDİLİR',
            cls: 'bg-emerald-400/20 text-emerald-200 border-emerald-400/50',
            dot: 'bg-emerald-400',
          }
        : briefing.verdict === 'good'
        ? {
            label: 'GİDİLİR',
            cls: 'bg-cyan-400/20 text-cyan-200 border-cyan-400/50',
            dot: 'bg-cyan-400',
          }
        : briefing.verdict === 'risky'
        ? {
            label: 'RİSKLİ HAVA',
            cls: 'bg-rose-500/22 text-rose-200 border-rose-400/50',
            dot: 'bg-rose-400',
          }
        : {
            label: 'SAATİ BEKLE',
            cls: 'bg-amber-400/20 text-amber-200 border-amber-400/50',
            dot: 'bg-amber-400',
          };

    const verdictStyle =
      briefing.verdict === 'excellent'
        ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/40'
        : briefing.verdict === 'good'
        ? 'bg-cyan-500/18 text-cyan-200 border-cyan-400/40'
        : briefing.verdict === 'risky'
        ? 'bg-rose-500/18 text-rose-200 border-rose-400/40'
        : 'bg-amber-500/18 text-amber-200 border-amber-400/40';

    const handleShareTripPlan = async () => {
      triggerHaptic('medium');
      const mapsLink = `https://maps.google.com/?q=${bundle.spot.lat.toFixed(5)},${bundle.spot.lon.toFixed(5)}`;
      const targetsLine =
        briefing.topTargets.length > 0 ? briefing.topTargets.join(', ') : 'Kıyı türleri';
      const gearLine =
        briefing.gearChecklist.length > 0 ? briefing.gearChecklist.join(' | ') : 'Standart kıyı takımı';

      const message = [
        `🎣 MeraPro Av Planı — ${bundle.spot.name}`,
        `📅 ${activeDay.shortLabel} (${activeDay.fullLabel})`,
        `⏰ En Verimli Saat: ${briefing.bestWindowsText}`,
        `🐟 Öne Çıkanlar: ${targetsLine}`,
        `💨 Hava: ${hour.windRoseTr} ${Math.round(hour.windSpeedKmh)} km/s (${hour.coastalWind.label}) • Su: ${hour.waterTempC}°C • ${Math.round(hour.pressureHpa)} hPa`,
        `🎒 Yanına Al: ${gearLine}`,
        `📍 Konum: ${mapsLink}`,
      ].join('\n');

      try {
        if (navigator.share) {
          await navigator.share({
            title: `MeraPro Av Planı — ${bundle.spot.name}`,
            text: message,
          });
          setShareToast('Paylaşım penceresi açıldı.');
          setTimeout(() => setShareToast(null), 3000);
          return;
        }
      } catch {
        // Fallback to clipboard
      }

      try {
        await navigator.clipboard.writeText(message);
        setShareToast('Av planı kopyalandı — WhatsApp’a yapıştırabilirsin!');
        setTimeout(() => setShareToast(null), 3500);
      } catch {
        setShareToast('Paylaşım kopyalanamadı.');
        setTimeout(() => setShareToast(null), 3000);
      }
    };

    const toggleInfo = (id: TelemetryCardId) => {
      triggerHaptic('light');
      setOpenTelemetryInfo((prev) => (prev === id ? null : id));
    };

    // Traffic-light status + plain 1-sentence Turkish meaning for all 6 pro telemetry cards
    const pressureMeta =
      hour.pressureDelta3h <= -0.4 && hour.pressureDelta3h >= -3.0
        ? {
            tag: 'Çok İyi',
            tone: 'good' as const,
            explain: 'Basınç tatlı şekilde düşüyor: Balıklar hava değişimi öncesi kıyıda yemlenmeye başlar, vuruş artar!',
          }
        : Math.abs(hour.pressureDelta3h) < 0.4
        ? {
            tag: 'Dengeli',
            tone: 'info' as const,
            explain: 'Basınç sabit: Balıklar normal beslenme düzeninde, sabah/akşam saatleri verimli olur.',
          }
        : hour.pressureDelta3h >= 1.5
        ? {
            tag: 'Zayıf',
            tone: 'bad' as const,
            explain: 'Basınç hızla yükseliyor: Balıkların iştahı genelde azalır; yavaş ve küçük yemler kullan.',
          }
        : {
            tag: 'Normal',
            tone: 'mid' as const,
            explain: 'Basınçta hafif hareket var; kıyı şeridinde standart av verimi beklenir.',
          };

    const tempMeta =
      hour.waterTempC >= 12 && hour.waterTempC <= 23
        ? {
            tag: 'İdeal',
            tone: 'good' as const,
            explain: `Su sıcaklığı (${hour.waterTempC.toFixed(1)}°C) kıyı balıklarının aktif beslendiği ideal aralıkta.`,
          }
        : hour.waterTempC < 12
        ? {
            tag: 'Soğuk',
            tone: 'mid' as const,
            explain: 'Su soğuk: Balıklar daha yavaş hareket eder, canlı/kokulu doğal yem ve ağır aksiyon daha iyi iş yapar.',
          }
        : {
            tag: 'Sıcak',
            tone: 'mid' as const,
            explain: 'Su sıcak: Gündüz balıklar derine çekilir, şafak ve gece kıyıya yaklaşırlar.',
          };

    const windMeta =
      hour.windSpeedKmh <= 20
        ? {
            tag: 'Rahat',
            tone: 'good' as const,
            explain: `${hour.windRoseTr} rüzgârı (${Math.round(hour.windSpeedKmh)} km/s) atış için konforlu. ${hour.coastalWind.castingNote}`,
          }
        : hour.windSpeedKmh <= 32
        ? {
            tag: 'Orta',
            tone: 'mid' as const,
            explain: `${hour.windRoseTr} biraz sertleşiyor: Daha ağır kurşun/sahte seç ve kamış ucunu suya yakın tut.`,
          }
        : {
            tag: 'Sert !',
            tone: 'bad' as const,
            explain: 'Rüzgâr çok sert: Açık burunlarda atış zor ve riskli olur, kuytu liman içi tercih et.',
          };

    const waveMeta = hour.isFreshwater
      ? {
          tag: hour.precipMm > 1 ? 'Yağışlı' : 'Açık',
          tone: (hour.precipMm > 1 ? 'mid' : 'good') as 'mid' | 'good',
          explain: 'İç sularda hafif çırpıntı ve bulutlu gökyüzü kıyı balıklarını su yüzeyine yaklaştırır.',
        }
      : hour.waveHeightM !== null && hour.waveHeightM <= 0.85
      ? {
          tag: 'Uygun',
          tone: 'good' as const,
          explain: `Dalga ${hour.waveHeightM.toFixed(1)} m: Kıyı avı için rahat; hafif köpük levrek ve eşkinayı kıyıya çeker.`,
        }
      : hour.waveHeightM !== null && hour.waveHeightM <= 1.5
      ? {
          tag: 'Çalkantı',
          tone: 'mid' as const,
          explain: 'Dalga yükseliyor: Kayalık üstünde dikkatli ol, ağır kurşunlu dip takımı kullan.',
        }
      : {
          tag: hour.waveHeightM === null ? 'Sakin' : 'Yüksek !',
          tone: (hour.waveHeightM === null ? 'info' : 'bad') as 'info' | 'bad',
          explain:
            hour.waveHeightM === null
              ? 'Anlık dalga verisi ölçülmedi; kıyıdan gözle kontrol et.'
              : 'Yüksek dalga kıyı kayalıklarında tehlikelidir; mendirek arkasına geç.',
        };

    const currentMeta = hour.isFreshwater
      ? {
          tag: 'İç Su',
          tone: 'info' as const,
          explain: 'Göl / baraj avlarında rüzgârın vurduğu kıyı şeridi yem balığını ve avcıları toplar.',
        }
      : hour.currentSpeedMs !== null && hour.currentSpeedMs >= 0.15 && hour.currentSpeedMs <= 0.7
      ? {
          tag: 'Besleyici',
          tone: 'good' as const,
          explain: 'Tatlı akıntı yem balıklarını hareketlendirir ve büyük balıkları meraya çeker.',
        }
      : {
          tag: 'Normal',
          tone: 'info' as const,
          explain: `Su seviyesi: ${hour.seaLevelTrendLabel}. Akıntı hızlandıkça kurşunu 15–20 g ağırlaştır.`,
        };

    const isUserMeasuredDepth =
      typeof bundle.spot.userDepthM === 'number' && bundle.spot.userDepthM > 0;
    const depthMeta = isUserMeasuredDepth
      ? {
          tag: 'Senin',
          tone: 'good' as const,
          explain: `Bu meraya senin girdiğin gerçek derinlik (~${bundle.depthM} m) balık tahmin hesabında kullanılıyor.`,
        }
      : bundle.depthM !== null
      ? {
          tag: 'Açık Hat',
          tone: 'info' as const,
          explain: `EMODnet uydu deniz haritası bu noktada ~${bundle.depthM} m derinlik ölçtü.`,
        }
      : {
          tag: 'Kıyı',
          tone: 'info' as const,
          explain: 'Kıyı ve liman dibi uydudan net ölçülmez; Harita sekmesinden merayı kaydederken kendi derinliğini yazabilirsin.',
        };

    const waveAmp =
      hour.waveHeightM !== null ? Math.min(8, Math.max(2, hour.waveHeightM * 5)) : 2;

    return (
      <div className="space-y-4 pb-6">
        {/* 4-Day Vibrant Selector Strip */}
        <div className="grid grid-cols-4 gap-2">
          {bundle.days.map((d, idx) => {
            const active = idx === selectedDayIdx;
            const isTopDay = d.bestWindow.peakScore === bestDayPeak && bundle.days.length > 1;
            return (
              <button
                key={d.dateStr}
                onClick={() => {
                  triggerHaptic('light');
                  onSelectDay(idx);
                }}
                className={`relative rounded-2xl py-2.5 px-1.5 text-center transition-all duration-200 active:scale-[0.96] ${
                  active
                    ? 'mp-accent-btn scale-[1.03]'
                    : 'mp-card-soft text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {isTopDay && (
                  <span
                    className={`absolute -top-1.5 right-1.5 text-[9px] px-1.5 rounded-full font-black ${
                      active ? 'bg-black/35 text-white' : 'bg-amber-400/25 text-amber-300'
                    }`}
                  >
                    ★
                  </span>
                )}
                <div className="text-xs font-extrabold truncate">{d.shortLabel}</div>
                <div
                  className={`text-[10px] mt-0.5 font-bold ${
                    active ? 'opacity-90' : scoreTextClass(d.bestWindow.peakScore)
                  }`}
                >
                  Zirve %{d.bestWindow.peakScore}
                </div>
              </button>
            );
          })}
        </div>

        {/* Severe Safety Warning */}
        {hour.safetyWarnings.length > 0 && (
          <div className="rounded-2xl border border-amber-400/50 bg-amber-950/45 p-3 text-xs text-amber-100 space-y-1">
            <div className="flex items-center gap-2 font-extrabold text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Kıyı & Deniz Güvenlik Uyarısı</span>
            </div>
            {hour.safetyWarnings.map((w, idx) => (
              <p key={idx} className="leading-snug opacity-95">
                • {w}
              </p>
            ))}
          </div>
        )}

        {/* HERO GLASS CARD: 3-Second Decision Strip + Liquid Wave & Fish Orb */}
        <div className="mp-card p-4 overflow-hidden relative space-y-3.5">
          {/* 3-Second Instant Decision Strip (Zero Jargon!) */}
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-white/10">
            <div
              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full border text-xs font-black tracking-wide ${quickDecision.cls}`}
            >
              <span className={`w-2 h-2 rounded-full ${quickDecision.dot} pulse-live`} />
              <span>{quickDecision.label}</span>
            </div>

            {topFish && (
              <button
                onClick={() => {
                  triggerHaptic('light');
                  onSelectSpeciesForAdvice(topFish.species.id);
                }}
                className="flex items-center gap-1 px-2.5 py-1 rounded-full bg-white/8 border border-white/15 text-[11px] font-bold text-[var(--text-primary)] active:scale-95 transition-transform truncate"
              >
                <span className="truncate">#1 {topFish.species.nameTr}</span>
                <span className="text-emerald-300 font-black">%{topFish.score}</span>
                <ChevronRight className="w-3 h-3 text-[var(--accent)] shrink-0" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-4">
            {/* Animated Liquid Ocean Wave + Swimming Fish Orb */}
            <div
              className="relative w-28 h-28 rounded-full overflow-hidden shrink-0 border-2 flex items-center justify-center"
              style={{
                borderColor: `${orbColor}77`,
                boxShadow: `0 0 32px -4px ${orbColor}55`,
                backgroundColor: 'rgba(5, 16, 32, 0.8)',
              }}
            >
              <div
                className="absolute inset-x-0 bottom-0 transition-all duration-700 ease-out"
                style={{ top: `${liquidTopPct}%` }}
              >
                <svg
                  className="absolute -top-3 left-0 w-[200%] h-5 wave-drift-1"
                  viewBox="0 0 200 20"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M0 10 Q25 2 50 10 T100 10 T150 10 T200 10 L200 20 L0 20 Z"
                    fill={orbColor}
                    fillOpacity="0.44"
                  />
                </svg>
                <svg
                  className="absolute -top-2.5 left-0 w-[200%] h-5 wave-drift-2"
                  viewBox="0 0 200 20"
                  preserveAspectRatio="none"
                >
                  <path
                    d="M0 12 Q25 18 50 12 T100 12 T150 12 T200 12 L200 20 L0 20 Z"
                    fill={orbColor}
                    fillOpacity="0.28"
                  />
                </svg>

                <div
                  className="w-full h-full relative overflow-hidden"
                  style={{
                    background: `linear-gradient(180deg, ${orbColor}55 0%, ${orbColor}18 100%)`,
                  }}
                >
                  <svg
                    viewBox="0 0 36 18"
                    className={`w-7 h-3.5 absolute top-3 left-0 ${
                      hour.overallScore >= 65 ? 'fish-swim-active' : 'fish-swim-calm'
                    }`}
                  >
                    <path
                      d="M32 9 C26 3, 14 2, 7 8 L2 4 C3 7, 3 11, 2 14 L7 10 C14 16, 26 15, 32 9 Z"
                      fill={orbColor}
                      fillOpacity="0.72"
                    />
                    <circle cx="26" cy="8" r="1.2" fill="#061326" />
                  </svg>

                  <span
                    className="w-1.5 h-1.5 rounded-full absolute bottom-1 left-7 bubble-rise-1"
                    style={{ backgroundColor: `${orbColor}bb` }}
                  />
                  <span
                    className="w-1 h-1 rounded-full absolute bottom-1 right-8 bubble-rise-2"
                    style={{ backgroundColor: `${orbColor}aa` }}
                  />
                </div>
              </div>

              {/* Rolling Score Foreground */}
              <div className="relative z-10 text-center">
                <div className={`text-4xl font-black leading-none tracking-tight ${scoreTextClass(hour.overallScore)}`}>
                  {animatedScore}
                </div>
                <div className="text-[11px] font-bold text-white/90 mt-1">
                  {hour.ratingLabel}
                </div>
              </div>
            </div>

            {/* Right: Selected Time + Best Window + 1-Tap Reminder + Countdown */}
            <div className="flex-1 min-w-0 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="mp-accent-pill text-[11px] font-extrabold px-2.5 py-0.5 rounded-full">
                  {selectedDayIdx === 0 && selectedHourIdx === 0
                    ? `Şimdi • ${hour.time.slice(11, 16)}`
                    : `${activeDay.shortLabel} • ${hour.time.slice(11, 16)}`}
                </span>
                {(selectedDayIdx !== 0 || selectedHourIdx !== 0) && (
                  <button
                    onClick={() => {
                      triggerHaptic('light');
                      onSelectDay(0);
                      onSelectHour(0);
                    }}
                    className="text-[11px] font-bold text-[var(--accent)] underline"
                  >
                    Şimdi
                  </button>
                )}
              </div>

              <div className="mp-card-soft p-2.5">
                <div className="flex items-center justify-between gap-1">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)] font-bold">
                    {activeDay.shortLabel} En İyi Saat
                  </div>
                  <button
                    onClick={async () => {
                      triggerHaptic('medium');
                      const res = await scheduleFishingReminder({
                        spotName: bundle.spot.name,
                        dateStr: activeDay.dateStr,
                        windowStartHHMM: activeDay.bestWindow.startTime,
                        windowEndHHMM: activeDay.bestWindow.endTime,
                        peakScore: activeDay.bestWindow.peakScore,
                        topFishName: top3[0]?.species.nameTr,
                      });
                      setAlarmToast(res.message);
                      setTimeout(() => setAlarmToast(null), 4500);
                    }}
                    className="text-[10px] px-2 py-0.5 rounded-lg mp-accent-pill font-bold flex items-center gap-1 shrink-0 active:scale-95 transition-transform"
                    title="30 dk önce hatırlat"
                  >
                    <Bell className="w-2.5 h-2.5" /> Hatırlat
                  </button>
                </div>
                <div className="flex items-baseline justify-between mt-0.5">
                  <span className="text-base font-black text-[var(--text-primary)]">
                    {activeDay.bestWindow.startTime} – {activeDay.bestWindow.endTime}
                  </span>
                  <span className="text-xs font-black text-emerald-300">
                    %{activeDay.bestWindow.peakScore}
                  </span>
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                  {activeDay.bestWindow.summary}
                </div>
              </div>

              {alarmToast && (
                <div className="text-[10px] text-emerald-200 bg-emerald-950/60 border border-emerald-400/40 rounded-xl px-2.5 py-1.5 leading-snug animate-tab-in">
                  🔔 {alarmToast}
                </div>
              )}

              {countdownText && (
                <div className="flex items-center gap-1.5 text-[11px] font-bold text-amber-300 px-1">
                  <Clock className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{countdownText}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Interactive 24-Hour Bar Chart with Staggered Wave Rise */}
        <div className="mp-card p-3.5">
          <div className="flex items-center justify-between mb-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
              {activeDay.fullLabel} — Saatlik Grafik
            </h2>
            <span className="text-[11px] font-semibold text-[var(--accent)]">Saate dokun</span>
          </div>

          <div className="overflow-x-auto pb-1 -mx-1 px-1">
            <div key={activeDay.dateStr} className="flex items-end gap-1.5 min-w-max h-32 pt-2">
              {activeDay.hours.map((h, idx) => {
                const isSelected = idx === selectedHourIdx;
                const barH = Math.max(12, Math.round((h.overallScore / 100) * 76));
                const cHex = scoreColorHex(h.overallScore);
                return (
                  <button
                    key={h.time}
                    onClick={() => {
                      triggerHaptic('light');
                      onSelectHour(idx);
                    }}
                    className={`flex flex-col items-center justify-end w-8 rounded-xl py-1 transition-all duration-200 ${
                      isSelected
                        ? 'bg-white/14 ring-1 ring-[var(--accent)] scale-[1.06]'
                        : 'hover:bg-white/6'
                    }`}
                  >
                    <span
                      className={`text-[10px] font-extrabold mb-1 ${
                        isSelected ? 'text-white' : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      {h.overallScore}
                    </span>
                    <div
                      className="w-4 rounded-t-md animate-bar-rise"
                      style={{
                        height: `${barH}px`,
                        animationDelay: `${Math.min(idx, 12) * 18}ms`,
                        background: `linear-gradient(180deg, ${cHex} 0%, ${cHex}66 100%)`,
                        boxShadow: isSelected ? `0 0 12px ${cHex}88` : 'none',
                        opacity: isSelected ? 1 : 0.84,
                      }}
                    />
                    <div className="h-2 flex items-center justify-center gap-0.5 mt-0.5">
                      {h.solunarWindow === 'major' && (
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-300" />
                      )}
                      {h.isGoldenHour && (
                        <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />
                      )}
                    </div>
                    <span className="text-[10px] font-semibold text-[var(--text-secondary)] mt-0.5">
                      {String(h.hourOfDay).padStart(2, '0')}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)] mt-1.5 pt-1.5 border-t border-white/8">
            <div className="flex items-center gap-3">
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-amber-300 inline-block" /> Solunar Majör
              </span>
              <span className="flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-orange-400 inline-block" /> Altın Saat
              </span>
            </div>
            <span className="font-semibold">
              {activeDay.solunar.moonPhaseEmoji} {activeDay.solunar.moonPhaseName} (%
              {activeDay.solunar.moonIllumination})
            </span>
          </div>
        </div>

        {/* IMPOSSIBLE-TO-MISS VIBRANT SHORTCUT: "Elimdeki Yeme Göre Balık Bul" */}
        <button
          onClick={() => {
            triggerHaptic('medium');
            onOpenBaitMatcher();
          }}
          className="w-full mp-cta-bait rounded-2xl p-3.5 flex items-center justify-between gap-3 text-left active:scale-[0.98] transition-transform"
        >
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-400/25 border border-emerald-300/45 flex items-center justify-center shrink-0">
              <Utensils className="w-5 h-5 text-emerald-200" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-black text-white flex items-center gap-1.5">
                <span>Elindeki Yeme Göre Balık Bul</span>
              </div>
              <p className="text-[11px] text-emerald-100/90 truncate mt-0.5">
                Tavuk ciğeri, boru kurdu, sahte… Yanındakini seç, şansını gör!
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1.5 rounded-xl bg-emerald-400 text-slate-950 font-black text-xs shrink-0 flex items-center gap-0.5">
            Seç <ChevronRight className="w-3.5 h-3.5" />
          </span>
        </button>

        {/* Top 3 Shore Fish Preview */}
        {top3.length > 0 && (
          <div className="mp-card p-3.5">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
                {activeDay.shortLabel} Kıyıdan En Olası 3 Balık
              </h2>
              <button
                onClick={onOpenSpeciesTab}
                className="text-xs text-[var(--accent)] font-bold flex items-center gap-0.5"
              >
                Tümü <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-2">
              {top3.map((item, i) => {
                const rangeText =
                  item.activeWindows.length > 0
                    ? item.activeWindows.map((w) => `${w.startHour}–${w.endHour}`).join(' • ')
                    : 'Gün boyu dağınık';
                return (
                  <button
                    key={item.species.id}
                    onClick={() => {
                      triggerHaptic('light');
                      onSelectSpeciesForAdvice(item.species.id);
                    }}
                    className="w-full mp-card-soft p-2.5 flex items-center justify-between text-left active:scale-[0.98] transition-transform"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-black text-[var(--accent)]">#{i + 1}</span>
                        <span className="font-extrabold text-sm truncate">{item.species.nameTr}</span>
                      </div>
                      <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                        Aktif saat: <span className="text-amber-300 font-semibold">{rangeText}</span>
                      </p>
                    </div>
                    <div className="text-right shrink-0 pl-2">
                      <div className={`text-base font-black ${scoreTextClass(item.score)}`}>
                        %{item.score}
                      </div>
                      <div className="text-[10px] font-bold text-[var(--accent)]">Takım →</div>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* 6-Tile Crisp Pro Telemetry Grid with Traffic-Light Badges + Tap-to-Explain Turkish */}
        <div className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--text-secondary)]">
              Canlı Deniz & Hava Durumu
            </span>
            <span className="text-[10px] text-[var(--accent)] flex items-center gap-1 font-semibold">
              <HelpCircle className="w-3 h-3" /> Anlamı için karta dokun
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            {/* Pressure */}
            <button
              onClick={() => toggleInfo('pressure')}
              className="mp-card p-3 text-left active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] truncate">
                  <Gauge className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="truncate">Barometrik Basınç</span>
                </span>
                <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full border shrink-0 ${badgeClass(pressureMeta.tone)}`}>
                  {pressureMeta.tag}
                </span>
              </div>
              <div className="text-xl font-black mt-1">{Math.round(hour.pressureHpa)} hPa</div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                Δ3s: {hour.pressureDelta3h >= 0 ? '+' : ''}
                {hour.pressureDelta3h} • {hour.pressureTrendLabel.split(' ')[0]}
              </div>
              {openTelemetryInfo === 'pressure' && (
                <p className="mt-2 pt-2 border-t border-white/10 text-[11px] text-emerald-200 leading-snug animate-tab-in">
                  {pressureMeta.explain}
                </p>
              )}
            </button>

            {/* Water Temp */}
            <button
              onClick={() => toggleInfo('temp')}
              className="mp-card p-3 text-left active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] truncate">
                  <Thermometer className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">Su {hour.waterTempEstimated ? '(Tahm.)' : '(SST)'}</span>
                </span>
                <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full border shrink-0 ${badgeClass(tempMeta.tone)}`}>
                  {tempMeta.tag}
                </span>
              </div>
              <div className="text-xl font-black mt-1">{hour.waterTempC.toFixed(1)} °C</div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Hava {hour.airTempC}°C • 24s: {hour.waterTempDelta24h >= 0 ? '+' : ''}
                {hour.waterTempDelta24h}°
              </div>
              {openTelemetryInfo === 'temp' && (
                <p className="mt-2 pt-2 border-t border-white/10 text-[11px] text-cyan-200 leading-snug animate-tab-in">
                  {tempMeta.explain}
                </p>
              )}
            </button>

            {/* Wind */}
            <button
              onClick={() => toggleInfo('wind')}
              className="mp-card p-3 text-left active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] truncate">
                  <Wind className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span className="truncate">{hour.windRoseTr}</span>
                </span>
                <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full border shrink-0 ${badgeClass(windMeta.tone)}`}>
                  {windMeta.tag}
                </span>
              </div>
              <div className="text-xl font-black mt-1 flex items-center gap-2">
                <span>{Math.round(hour.windSpeedKmh)} km/s</span>
                <span
                  className="inline-block text-sm text-[var(--accent)] transition-transform duration-500"
                  style={{ transform: `rotate(${hour.windDirDeg + 180}deg)` }}
                >
                  ↑
                </span>
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                {hour.coastalWind.label} • Bulut %{hour.cloudCoverPct}
              </div>
              {openTelemetryInfo === 'wind' && (
                <p className="mt-2 pt-2 border-t border-white/10 text-[11px] text-sky-200 leading-snug animate-tab-in">
                  {windMeta.explain}
                </p>
              )}
            </button>

            {/* Live Wave */}
            <button
              onClick={() => toggleInfo('wave')}
              className="mp-card p-3 text-left overflow-hidden relative active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] truncate">
                  <Waves className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span className="truncate">{hour.isFreshwater ? 'Yağış' : 'Dalga'}</span>
                </span>
                <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full border shrink-0 ${badgeClass(waveMeta.tone)}`}>
                  {waveMeta.tag}
                </span>
              </div>
              {hour.isFreshwater ? (
                <>
                  <div className="text-xl font-black mt-1">{hour.precipMm} mm/s</div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    Bulutluluk %{hour.cloudCoverPct}
                  </div>
                </>
              ) : (
                <>
                  <div className="flex items-center justify-between mt-1">
                    <span className="text-xl font-black">
                      {hour.waveHeightM !== null ? `${hour.waveHeightM.toFixed(1)} m` : '--'}
                    </span>
                    <div className="w-12 h-5 overflow-hidden relative">
                      <svg
                        viewBox="0 0 100 20"
                        className="w-[200%] h-full wave-drift-1"
                        preserveAspectRatio="none"
                      >
                        <path
                          d={`M0 10 Q12.5 ${10 - waveAmp} 25 10 T50 10 T75 10 T100 10`}
                          fill="none"
                          stroke="#00e5ff"
                          strokeWidth="2.6"
                          strokeLinecap="round"
                        />
                      </svg>
                    </div>
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                    Periyot: {hour.wavePeriodS !== null ? `${hour.wavePeriodS} sn` : '--'}
                  </div>
                </>
              )}
              {openTelemetryInfo === 'wave' && (
                <p className="mt-2 pt-2 border-t border-white/10 text-[11px] text-blue-200 leading-snug animate-tab-in">
                  {waveMeta.explain}
                </p>
              )}
            </button>

            {/* Current */}
            <button
              onClick={() => toggleInfo('current')}
              className="mp-card p-3 text-left active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] truncate">
                  <Compass className="w-3.5 h-3.5 text-teal-300 shrink-0" />
                  <span className="truncate">{hour.isFreshwater ? 'Su Tipi' : 'Akıntı'}</span>
                </span>
                <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full border shrink-0 ${badgeClass(currentMeta.tone)}`}>
                  {currentMeta.tag}
                </span>
              </div>
              {hour.isFreshwater ? (
                <>
                  <div className="text-lg font-black mt-1">İç Su</div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">Göl / Baraj</div>
                </>
              ) : (
                <>
                  <div className="text-xl font-black mt-1">
                    {hour.currentSpeedMs !== null ? `${hour.currentSpeedMs.toFixed(2)} m/s` : '--'}
                  </div>
                  <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                    {hour.seaLevelTrendLabel}
                  </div>
                </>
              )}
              {openTelemetryInfo === 'current' && (
                <p className="mt-2 pt-2 border-t border-white/10 text-[11px] text-teal-200 leading-snug animate-tab-in">
                  {currentMeta.explain}
                </p>
              )}
            </button>

            {/* Depth */}
            <button
              onClick={() => toggleInfo('depth')}
              className="mp-card p-3 text-left active:scale-[0.98] transition-transform"
            >
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] truncate">
                  <Droplets className="w-3.5 h-3.5 text-indigo-300 shrink-0" />
                  <span className="truncate">Derinlik</span>
                </span>
                <span className={`text-[9px] font-extrabold px-1.5 py-0.5 rounded-full border shrink-0 ${badgeClass(depthMeta.tone)}`}>
                  {depthMeta.tag}
                </span>
              </div>
              <div className="text-xl font-black mt-1">
                {bundle.depthM !== null ? `~${bundle.depthM} m` : 'Kıyı'}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                {isUserMeasuredDepth
                  ? 'Senin Ölçümün'
                  : bundle.depthM !== null
                  ? 'EMODnet Batimetri'
                  : 'Kıyı / Sığ Hat'}
              </div>
              {openTelemetryInfo === 'depth' && (
                <p className="mt-2 pt-2 border-t border-white/10 text-[11px] text-indigo-200 leading-snug animate-tab-in">
                  {depthMeta.explain}
                </p>
              )}
            </button>
          </div>
        </div>

        {/* Clean Collapsible Smart "Av Planlayıcı" + 1-Tap WhatsApp Share */}
        <div className="mp-card overflow-hidden">
          <div className="p-3.5 flex items-center justify-between gap-2">
            <button
              onClick={() => {
                triggerHaptic('light');
                setPlannerOpen((v) => !v);
              }}
              className="flex items-center gap-2.5 text-left flex-1 min-w-0"
            >
              <div className="w-8 h-8 rounded-xl mp-accent-pill flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-[var(--text-primary)] truncate">
                  Akıllı Av Planlayıcı ({activeDay.shortLabel})
                </div>
                <div className="text-[11px] text-[var(--text-secondary)] truncate">
                  {briefing.verdictTitle} • {briefing.bestWindowsText}
                </div>
              </div>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                onClick={handleShareTripPlan}
                className="px-2.5 py-1.5 rounded-xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-transform"
                title="WhatsApp'ta paylaş"
              >
                <Share2 className="w-3.5 h-3.5" /> Paylaş
              </button>
              <button
                onClick={() => {
                  triggerHaptic('light');
                  setPlannerOpen((v) => !v);
                }}
                className="p-1.5 text-[var(--text-secondary)]"
                aria-label="Av Planlayıcı Aç/Kapat"
              >
                {plannerOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {shareToast && !plannerOpen && (
            <p className="px-3.5 pb-2.5 text-[11px] text-emerald-300 font-semibold">{shareToast}</p>
          )}

          {plannerOpen && (
            <div className="px-3.5 pb-3.5 space-y-2.5 text-xs animate-tab-in border-t border-white/8 pt-3">
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold ${verdictStyle}`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>
                  {briefing.verdictTitle} • En İyi: {briefing.bestWindowsText}
                </span>
              </div>

              <p className="text-[var(--text-primary)] leading-relaxed">{briefing.summaryParagraph}</p>

              <div className="mp-card-soft p-2.5 text-[11px] text-[var(--text-primary)] leading-relaxed">
                <span className="font-bold text-[var(--accent)]">Kıyı & Rüzgâr: </span>
                {briefing.windAndSeaNote}
              </div>

              {briefing.avoidText && (
                <p className="text-[11px] text-amber-300">• {briefing.avoidText}</p>
              )}

              {briefing.gearChecklist.length > 0 && (
                <div className="pt-1 space-y-1">
                  <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)] font-bold">
                    Yanına Alınacaklar Özeti
                  </div>
                  {briefing.gearChecklist.map((g, i) => (
                    <div key={i} className="text-[11px] text-[var(--text-primary)]">
                      ✓ {g}
                    </div>
                  ))}
                </div>
              )}

              <button
                onClick={handleShareTripPlan}
                className="w-full mt-1 py-2.5 px-3 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/45 text-emerald-200 font-extrabold text-xs flex items-center justify-center gap-1.5 active:scale-[0.98] transition-transform"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Bu Av Planını Arkadaşına Gönder (WhatsApp)</span>
              </button>
              {shareToast && (
                <p className="text-[11px] text-center text-emerald-300 font-semibold">{shareToast}</p>
              )}
            </div>
          )}
        </div>

        {/* Collapsible Technical Details (Factors + Solunar) */}
        <div className="mp-card overflow-hidden">
          <button
            onClick={() => {
              triggerHaptic('light');
              setDetailsOpen((v) => !v);
            }}
            className="w-full p-3.5 flex items-center justify-between text-left"
          >
            <div className="flex items-center gap-2">
              <Moon className="w-4 h-4 text-amber-300" />
              <span className="text-xs font-extrabold text-[var(--text-primary)]">
                Skor Nedenleri & Solunar Takvimi ({activeDay.shortLabel})
              </span>
            </div>
            {detailsOpen ? (
              <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
            )}
          </button>

          {detailsOpen && (
            <div className="px-3.5 pb-3.5 space-y-3 animate-tab-in border-t border-white/8 pt-3">
              <div className="flex flex-wrap gap-1.5">
                {hour.factors.map((f, idx) => {
                  const badgeCls =
                    f.impact === 'positive'
                      ? 'bg-emerald-500/18 text-emerald-200 border-emerald-400/35'
                      : f.impact === 'negative'
                      ? 'bg-rose-500/18 text-rose-200 border-rose-400/35'
                      : 'bg-white/8 text-[var(--text-secondary)] border-white/15';
                  return (
                    <div key={idx} className={`text-[11px] px-2.5 py-1 rounded-xl border ${badgeCls}`}>
                      <span className="font-bold">{f.label}</span>
                      <span className="opacity-85"> • {f.detail}</span>
                    </div>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="mp-card-soft px-3 py-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Sunrise className="w-3.5 h-3.5 text-orange-400" /> Gün Doğumu
                  </span>
                  <span className="font-extrabold">{formatHHMM(activeDay.solunar.sunrise)}</span>
                </div>
                <div className="mp-card-soft px-3 py-2 flex items-center justify-between">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                    <Sunset className="w-3.5 h-3.5 text-rose-400" /> Gün Batımı
                  </span>
                  <span className="font-extrabold">{formatHHMM(activeDay.solunar.sunset)}</span>
                </div>
              </div>

              <div className="space-y-1.5">
                {activeDay.solunar.periods.map((p, idx) => (
                  <div
                    key={idx}
                    className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs border ${
                      p.type === 'major'
                        ? 'bg-amber-400/15 border-amber-400/35 text-amber-200'
                        : 'bg-white/6 border-white/12 text-[var(--text-primary)]'
                    }`}
                  >
                    <span className="font-semibold">{p.label}</span>
                    <span className="font-extrabold">
                      {formatHHMM(p.start)} – {formatHHMM(p.end)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }
);
