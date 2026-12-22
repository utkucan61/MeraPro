import React, { useMemo, useState } from 'react';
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
  Moon,
  Share2,
  Sparkles,
  Sunrise,
  Sunset,
  Thermometer,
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
}

function scoreColorHex(score: number): string {
  if (score >= 76) return '#34d399';
  if (score >= 58) return '#22d3ee';
  if (score >= 42) return '#fbbf24';
  return '#f87171';
}

function scoreTextClass(score: number): string {
  if (score >= 76) return 'text-emerald-400';
  if (score >= 58) return 'text-cyan-400';
  if (score >= 42) return 'text-amber-400';
  return 'text-rose-400';
}

/** Computes friendly live countdown to today's best fishing window */
function getBestWindowCountdown(day: DayGroup, isToday: boolean): string | null {
  if (!isToday || day.hours.length === 0) return null;
  const startStr = day.bestWindow.startTime; // HH:MM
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
    return 'Şu an en verimli penceredesin!';
  }
  const diffMin = Math.round((startDt.getTime() - nowMs) / 60000);
  if (diffMin > 0 && diffMin < 1440) {
    const hrs = Math.floor(diffMin / 60);
    const mins = diffMin % 60;
    return hrs > 0 ? `En iyi saate ${hrs} sa ${mins} dk kaldı` : `En iyi saate ${mins} dk kaldı`;
  }
  return null;
}

export const ForecastTab: React.FC<ForecastTabProps> = ({
  bundle,
  selectedDayIdx,
  selectedHourIdx,
  daySpeciesRanking,
  onSelectDay,
  onSelectHour,
  onSelectSpeciesForAdvice,
  onOpenSpeciesTab,
}) => {
  const [plannerOpen, setPlannerOpen] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [shareToast, setShareToast] = useState<string | null>(null);
  const [alarmToast, setAlarmToast] = useState<string | null>(null);

  const activeDay: DayGroup | undefined =
    bundle.days[selectedDayIdx] ?? bundle.days[0];
  const hour = activeDay?.hours[selectedHourIdx] ?? activeDay?.hours[0];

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
  const liquidTopPct = Math.max(8, Math.min(92, 100 - hour.overallScore));
  const orbColor = scoreColorHex(hour.overallScore);
  const countdownText = getBestWindowCountdown(activeDay, selectedDayIdx === 0);

  // Best day across the 4-day strip gets a subtle star highlight
  const bestDayPeak = Math.max(...bundle.days.map((d) => d.bestWindow.peakScore));

  const verdictStyle =
    briefing.verdict === 'excellent'
      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
      : briefing.verdict === 'good'
      ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
      : briefing.verdict === 'risky'
      ? 'bg-rose-500/15 text-rose-300 border-rose-500/35'
      : 'bg-amber-500/15 text-amber-300 border-amber-500/35';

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
      // User dismissed or unsupported -> fall back to clipboard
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

  // Dynamic wave amplitude for mini live wave visual
  const waveAmp =
    hour.waveHeightM !== null ? Math.min(8, Math.max(2, hour.waveHeightM * 5)) : 2;

  return (
    <div className="space-y-4 pb-6">
      {/* 4-Day Selector Tabs */}
      <div className="grid grid-cols-4 gap-1.5">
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
              className={`relative rounded-2xl py-2 px-1.5 text-center transition-all duration-200 ${
                active
                  ? 'mp-accent-btn shadow-md scale-[1.02]'
                  : 'mp-card-soft text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {isTopDay && (
                <span
                  className={`absolute -top-1.5 right-1.5 text-[9px] px-1 rounded-full font-bold ${
                    active ? 'bg-black/30 text-white' : 'bg-amber-400/20 text-amber-300'
                  }`}
                >
                  ★
                </span>
              )}
              <div className="text-xs font-bold truncate">{d.shortLabel}</div>
              <div
                className={`text-[10px] mt-0.5 font-semibold ${
                  active ? 'opacity-85' : scoreTextClass(d.bestWindow.peakScore)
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
        <div className="rounded-2xl border border-amber-500/40 bg-amber-950/35 p-3 text-xs text-amber-200 space-y-1">
          <div className="flex items-center gap-2 font-bold text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Kıyı & Deniz Güvenlik Uyarısı</span>
          </div>
          {hour.safetyWarnings.map((w, idx) => (
            <p key={idx} className="leading-snug opacity-90">
              • {w}
            </p>
          ))}
        </div>
      )}

      {/* Hero Animated Liquid-Wave Score Orb with Swimming Fish & Bubbles */}
      <div className="mp-card p-4 overflow-hidden relative">
        <div className="flex items-center gap-4">
          {/* Animated Liquid Ocean Wave + Swimming Fish Orb */}
          <div
            className="relative w-28 h-28 rounded-full overflow-hidden shrink-0 border-2 flex items-center justify-center"
            style={{
              borderColor: `${orbColor}55`,
              boxShadow: `0 0 28px -4px var(--orb-glow)`,
              backgroundColor: 'rgba(6, 16, 29, 0.76)',
            }}
          >
            {/* Wave Fill + Underwater Fish & Bubbles */}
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
                  fillOpacity="0.34"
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
                  fillOpacity="0.22"
                />
              </svg>

              {/* Underwater body */}
              <div
                className="w-full h-full relative overflow-hidden"
                style={{
                  background: `linear-gradient(180deg, ${orbColor}45 0%, ${orbColor}14 100%)`,
                }}
              >
                {/* Gently Swimming Stylized Fish Silhouette */}
                <svg
                  viewBox="0 0 36 18"
                  className={`w-7 h-3.5 absolute top-3 left-0 ${
                    hour.overallScore >= 65 ? 'fish-swim-active' : 'fish-swim-calm'
                  }`}
                >
                  <path
                    d="M32 9 C26 3, 14 2, 7 8 L2 4 C3 7, 3 11, 2 14 L7 10 C14 16, 26 15, 32 9 Z"
                    fill={orbColor}
                    fillOpacity="0.55"
                  />
                  <circle cx="26" cy="8" r="1.2" fill="#08111e" />
                </svg>

                {/* Rising Micro Bubbles */}
                <span
                  className="w-1.5 h-1.5 rounded-full absolute bottom-1 left-7 bubble-rise-1"
                  style={{ backgroundColor: `${orbColor}99` }}
                />
                <span
                  className="w-1 h-1 rounded-full absolute bottom-1 right-8 bubble-rise-2"
                  style={{ backgroundColor: `${orbColor}88` }}
                />
              </div>
            </div>

            {/* Score Foreground */}
            <div className="relative z-10 text-center">
              <div className={`text-3xl font-black leading-none ${scoreTextClass(hour.overallScore)}`}>
                {hour.overallScore}
              </div>
              <div className="text-[11px] font-semibold text-slate-200 mt-1">
                {hour.ratingLabel}
              </div>
            </div>
          </div>

          {/* Right: Selected Time + Best Window + Countdown */}
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="mp-accent-pill text-[11px] font-bold px-2.5 py-0.5 rounded-full">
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
                  className="text-[11px] font-medium text-[var(--accent)] underline"
                >
                  Şimdi
                </button>
              )}
            </div>

            <div className="mp-card-soft p-2.5">
              <div className="flex items-center justify-between gap-1">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)] font-semibold">
                  {activeDay.shortLabel} En Verimli Pencere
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
                  className="text-[10px] px-2 py-0.5 rounded-lg mp-accent-pill font-bold flex items-center gap-1 shrink-0"
                  title="30 dk önce hatırlat"
                >
                  <Bell className="w-2.5 h-2.5" /> Hatırlat
                </button>
              </div>
              <div className="flex items-baseline justify-between mt-0.5">
                <span className="text-base font-extrabold text-[var(--text-primary)]">
                  {activeDay.bestWindow.startTime} – {activeDay.bestWindow.endTime}
                </span>
                <span className="text-xs font-bold text-emerald-400">
                  %{activeDay.bestWindow.peakScore}
                </span>
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] truncate mt-0.5">
                {activeDay.bestWindow.summary}
              </div>
            </div>

            {alarmToast && (
              <div className="text-[10px] text-emerald-300 bg-emerald-950/50 border border-emerald-500/30 rounded-xl px-2.5 py-1.5 leading-snug">
                🔔 {alarmToast}
              </div>
            )}

            {countdownText && (
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-amber-300 px-1">
                <Clock className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{countdownText}</span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive 24-Hour Bar Chart for the Selected Day */}
      <div className="mp-card p-3.5">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            {activeDay.fullLabel} — Saatlik Grafik
          </h2>
          <span className="text-[11px] text-[var(--text-secondary)]">Saate dokun</span>
        </div>

        <div className="overflow-x-auto pb-1 -mx-1 px-1">
          <div className="flex items-end gap-1.5 min-w-max h-32 pt-2">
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
                      ? 'bg-white/10 ring-1 ring-[var(--accent)] scale-[1.04]'
                      : 'hover:bg-white/5'
                  }`}
                >
                  <span
                    className={`text-[10px] font-bold mb-1 ${
                      isSelected ? 'text-white' : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    {h.overallScore}
                  </span>
                  <div
                    className="w-4 rounded-t-md transition-all duration-500 ease-out"
                    style={{
                      height: `${barH}px`,
                      background: `linear-gradient(180deg, ${cHex} 0%, ${cHex}66 100%)`,
                      opacity: isSelected ? 1 : 0.78,
                    }}
                  />
                  <div className="h-2 flex items-center justify-center gap-0.5 mt-0.5">
                    {h.solunarWindow === 'major' && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                    )}
                    {h.isGoldenHour && (
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-400" />
                    )}
                  </div>
                  <span className="text-[10px] text-[var(--text-secondary)] mt-0.5">
                    {String(h.hourOfDay).padStart(2, '0')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between text-[10px] text-[var(--text-secondary)] mt-1.5 pt-1.5 border-t border-white/5">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" /> Solunar Majör
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-orange-400 inline-block" /> Altın Saat
            </span>
          </div>
          <span>
            {activeDay.solunar.moonPhaseEmoji} {activeDay.solunar.moonPhaseName} (%
            {activeDay.solunar.moonIllumination})
          </span>
        </div>
      </div>

      {/* Smart "Av Planlayıcı" Card + 1-Tap WhatsApp Share */}
      <div className="mp-card overflow-hidden">
        <button
          onClick={() => {
            triggerHaptic('light');
            setPlannerOpen((v) => !v);
          }}
          className="w-full p-3.5 flex items-center justify-between text-left"
        >
          <div className="flex items-center gap-2">
            <div className="w-7 h-7 rounded-xl mp-accent-pill flex items-center justify-center">
              <Sparkles className="w-3.5 h-3.5" />
            </div>
            <div>
              <div className="text-xs font-bold text-[var(--text-primary)]">
                Akıllı Av Planlayıcı ({activeDay.shortLabel})
              </div>
              <div className="text-[11px] text-[var(--text-secondary)]">
                {briefing.verdictTitle}
              </div>
            </div>
          </div>
          {plannerOpen ? (
            <ChevronUp className="w-4 h-4 text-[var(--text-secondary)]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[var(--text-secondary)]" />
          )}
        </button>

        {plannerOpen && (
          <div className="px-3.5 pb-3.5 space-y-2.5 text-xs animate-tab-in">
            <div
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold ${verdictStyle}`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>
                {briefing.verdictTitle} • En İyi: {briefing.bestWindowsText}
              </span>
            </div>

            <p className="text-slate-200 leading-relaxed">{briefing.summaryParagraph}</p>

            <div className="mp-card-soft p-2.5 text-[11px] text-slate-300 leading-relaxed">
              <span className="font-bold text-[var(--accent)]">Kıyı & Rüzgâr: </span>
              {briefing.windAndSeaNote}
            </div>

            {briefing.avoidText && (
              <p className="text-[11px] text-amber-300/90">• {briefing.avoidText}</p>
            )}

            {briefing.gearChecklist.length > 0 && (
              <div className="pt-1 space-y-1">
                <div className="text-[10px] uppercase tracking-wider text-[var(--text-secondary)] font-bold">
                  Yanına Alınacaklar Özeti
                </div>
                {briefing.gearChecklist.map((g, i) => (
                  <div key={i} className="text-[11px] text-slate-200">
                    ✓ {g}
                  </div>
                ))}
              </div>
            )}

            {/* 1-Tap WhatsApp Friend Share Button */}
            <button
              onClick={handleShareTripPlan}
              className="w-full mt-1 py-2.5 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-300 font-bold text-xs flex items-center justify-center gap-1.5 active:scale-[0.99] transition-transform"
            >
              <Share2 className="w-3.5 h-3.5" />
              <span>Bu Av Planını Arkadaşına Gönder (WhatsApp)</span>
            </button>
            {shareToast && (
              <p className="text-[11px] text-center text-emerald-300">{shareToast}</p>
            )}
          </div>
        )}
      </div>

      {/* 6-Tile Crisp Pro Marine Telemetry Grid */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <Gauge className="w-3.5 h-3.5 text-emerald-400" />
            <span>Barometrik Basınç</span>
          </div>
          <div className="text-xl font-extrabold mt-1">{Math.round(hour.pressureHpa)} hPa</div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
            Δ3s: {hour.pressureDelta3h >= 0 ? '+' : ''}
            {hour.pressureDelta3h} • {hour.pressureTrendLabel.split(' ')[0]}
          </div>
        </div>

        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <Thermometer className="w-3.5 h-3.5 text-cyan-400" />
            <span>Su Sıcaklığı {hour.waterTempEstimated ? '(Tahm.)' : '(SST)'}</span>
          </div>
          <div className="text-xl font-extrabold mt-1">{hour.waterTempC.toFixed(1)} °C</div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
            Hava {hour.airTempC}°C • 24s: {hour.waterTempDelta24h >= 0 ? '+' : ''}
            {hour.waterTempDelta24h}°
          </div>
        </div>

        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <Wind className="w-3.5 h-3.5 text-sky-400" />
            <span>Rüzgâr ({hour.windRoseTr})</span>
          </div>
          <div className="text-xl font-extrabold mt-1 flex items-center gap-2">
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
        </div>

        {/* Live Animated Wave Card */}
        <div className="mp-card p-3 overflow-hidden relative">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <Waves className="w-3.5 h-3.5 text-blue-400" />
            <span>{hour.isFreshwater ? 'Yağış & Gökyüzü' : 'Dalga & Periyot'}</span>
          </div>
          {hour.isFreshwater ? (
            <>
              <div className="text-xl font-extrabold mt-1">{hour.precipMm} mm/s</div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Bulutluluk %{hour.cloudCoverPct}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center justify-between mt-1">
                <span className="text-xl font-extrabold">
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
                      stroke="#38bdf8"
                      strokeWidth="2.5"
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
        </div>

        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <Compass className="w-3.5 h-3.5 text-teal-400" />
            <span>{hour.isFreshwater ? 'Su Tipi' : 'Akıntı & Seviye'}</span>
          </div>
          {hour.isFreshwater ? (
            <>
              <div className="text-lg font-extrabold mt-1">İç Su</div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5">Göl / Baraj / Dere</div>
            </>
          ) : (
            <>
              <div className="text-xl font-extrabold mt-1">
                {hour.currentSpeedMs !== null ? `${hour.currentSpeedMs.toFixed(2)} m/s` : '--'}
              </div>
              <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                {hour.seaLevelTrendLabel}
              </div>
            </>
          )}
        </div>

        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-[var(--text-secondary)]">
            <Droplets className="w-3.5 h-3.5 text-indigo-400" />
            <span>Nokta Derinliği</span>
          </div>
          <div className="text-xl font-extrabold mt-1">
            {bundle.depthM !== null ? `~${bundle.depthM} m` : 'Kıyı'}
          </div>
          <div className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
            {bundle.depthM !== null ? 'EMODnet Batimetri' : 'Haritadan ölçebilirsin'}
          </div>
        </div>
      </div>

      {/* Top 3 Shore Fish Preview */}
      {top3.length > 0 && (
        <div className="mp-card p-3.5">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              {activeDay.shortLabel} Kıyıdan Öne Çıkanlar
            </h2>
            <button
              onClick={onOpenSpeciesTab}
              className="text-xs text-[var(--accent)] font-semibold flex items-center gap-0.5"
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
                  className="w-full mp-card-soft p-2.5 flex items-center justify-between text-left active:scale-[0.99] transition-transform"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--accent)]">#{i + 1}</span>
                      <span className="font-bold text-sm truncate">{item.species.nameTr}</span>
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5 truncate">
                      Aktif aralık: {rangeText}
                    </p>
                  </div>
                  <div className="text-right shrink-0 pl-2">
                    <div className={`text-base font-extrabold ${scoreTextClass(item.score)}`}>
                      %{item.score}
                    </div>
                    <div className="text-[10px] text-[var(--accent)]">Öneri →</div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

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
            <span className="text-xs font-bold text-[var(--text-primary)]">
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
          <div className="px-3.5 pb-3.5 space-y-3 animate-tab-in">
            <div className="flex flex-wrap gap-1.5">
              {hour.factors.map((f, idx) => {
                const badgeCls =
                  f.impact === 'positive'
                    ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25'
                    : f.impact === 'negative'
                    ? 'bg-rose-500/12 text-rose-300 border-rose-500/25'
                    : 'bg-slate-700/30 text-slate-300 border-slate-600/35';
                return (
                  <div key={idx} className={`text-[11px] px-2.5 py-1 rounded-xl border ${badgeCls}`}>
                    <span className="font-semibold">{f.label}</span>
                    <span className="opacity-75"> • {f.detail}</span>
                  </div>
                );
              })}
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs">
              <div className="mp-card-soft px-3 py-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <Sunrise className="w-3.5 h-3.5 text-orange-400" /> Gün Doğumu
                </span>
                <span className="font-bold">{formatHHMM(activeDay.solunar.sunrise)}</span>
              </div>
              <div className="mp-card-soft px-3 py-2 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-[var(--text-secondary)]">
                  <Sunset className="w-3.5 h-3.5 text-rose-400" /> Gün Batımı
                </span>
                <span className="font-bold">{formatHHMM(activeDay.solunar.sunset)}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              {activeDay.solunar.periods.map((p, idx) => (
                <div
                  key={idx}
                  className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs border ${
                    p.type === 'major'
                      ? 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                      : 'bg-slate-800/45 border-slate-700/45 text-slate-300'
                  }`}
                >
                  <span className="font-medium">{p.label}</span>
                  <span className="font-bold">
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
};
