import React from 'react';
import {
  AlertTriangle,
  Compass,
  Droplets,
  Gauge,
  Moon,
  Sparkles,
  Sunrise,
  Sunset,
  Thermometer,
  Waves,
  Wind,
  ChevronRight,
} from 'lucide-react';
import { formatCompassArrow } from '../engine/basin.ts';
import { formatHHMM } from '../engine/solunar.ts';
import type { ForecastBundle, SpeciesPrediction } from '../types/index.ts';

interface ForecastTabProps {
  bundle: ForecastBundle;
  selectedHourIdx: number;
  onSelectHour: (idx: number) => void;
  onSelectSpeciesForAdvice: (speciesId: string) => void;
  onOpenSpeciesTab: () => void;
}

function scoreColorClass(score: number): string {
  if (score >= 76) return 'text-emerald-400';
  if (score >= 58) return 'text-cyan-400';
  if (score >= 42) return 'text-amber-400';
  return 'text-rose-400';
}

function barColorHex(score: number): string {
  if (score >= 76) return '#34d399';
  if (score >= 58) return '#22d3ee';
  if (score >= 42) return '#fbbf24';
  return '#f87171';
}

function formatDayShort(iso: string, baseIso: string): string {
  const d1 = iso.slice(0, 10);
  const d0 = baseIso.slice(0, 10);
  if (d1 === d0) return 'Bugün';
  const dt = new Date(iso);
  const base = new Date(baseIso);
  const diffDays = Math.round(
    (new Date(dt.getFullYear(), dt.getMonth(), dt.getDate()).getTime() -
      new Date(base.getFullYear(), base.getMonth(), base.getDate()).getTime()) /
      86400000
  );
  if (diffDays === 1) return 'Yarın';
  const days = ['Paz', 'Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt'];
  return `${dt.getDate()}.${dt.getMonth() + 1} ${days[dt.getDay()]}`;
}

export const ForecastTab: React.FC<ForecastTabProps> = ({
  bundle,
  selectedHourIdx,
  onSelectHour,
  onSelectSpeciesForAdvice,
  onOpenSpeciesTab,
}) => {
  const hour = bundle.hours[selectedHourIdx] ?? bundle.hours[0];
  if (!hour) return null;

  const baseIso = bundle.hours[0].time;
  const displayHours = bundle.hours.slice(0, 72);
  const top3: SpeciesPrediction[] = bundle.speciesRanking
    .filter((s) => !s.isClosedToday)
    .slice(0, 3);

  // Circular gauge math
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - hour.overallScore / 100);

  return (
    <div className="space-y-3.5 pb-6">
      {/* Safety Warnings if severe weather */}
      {hour.safetyWarnings.length > 0 && (
        <div className="rounded-2xl border border-amber-500/40 bg-amber-950/40 p-3 text-xs text-amber-200 space-y-1">
          <div className="flex items-center gap-2 font-semibold text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Hava & Deniz Güvenlik Uyarısı</span>
          </div>
          {hour.safetyWarnings.map((w, idx) => (
            <p key={idx} className="leading-snug opacity-90">
              • {w}
            </p>
          ))}
        </div>
      )}

      {/* Hero Activity Score + Best Window */}
      <div className="mp-card p-4">
        <div className="flex items-center justify-between gap-3">
          {/* Gauge */}
          <div className="relative flex items-center justify-center shrink-0">
            <svg className="w-28 h-28 -rotate-90" viewBox="0 0 104 104">
              <circle
                cx="52"
                cy="52"
                r={radius}
                fill="none"
                stroke="rgba(148,163,184,0.16)"
                strokeWidth="9"
              />
              <circle
                cx="52"
                cy="52"
                r={radius}
                fill="none"
                stroke={barColorHex(hour.overallScore)}
                strokeWidth="9"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={dashOffset}
                className="transition-all duration-300"
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className={`text-3xl font-bold leading-none ${scoreColorClass(hour.overallScore)}`}>
                {hour.overallScore}
              </span>
              <span className="text-[11px] font-medium text-slate-400 mt-1">
                {hour.ratingLabel}
              </span>
            </div>
          </div>

          {/* Right Summary */}
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/25">
                {selectedHourIdx === 0
                  ? `Şimdi (${hour.time.slice(11, 16)})`
                  : `${formatDayShort(hour.time, baseIso)} ${hour.time.slice(11, 16)}`}
              </span>
              {selectedHourIdx !== 0 && (
                <button
                  onClick={() => onSelectHour(0)}
                  className="text-[11px] text-cyan-400 underline"
                >
                  Şimdiye dön
                </button>
              )}
            </div>

            <div className="mp-card-soft p-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                <span>Bugünün En Verimli Penceresi</span>
              </div>
              <div className="flex items-baseline justify-between mt-1">
                <span className="text-base font-bold text-slate-100">
                  {bundle.bestWindowToday.startTime} – {bundle.bestWindowToday.endTime}
                </span>
                <span className="text-xs font-semibold text-emerald-400">
                  Zirve %{bundle.bestWindowToday.peakScore}
                </span>
              </div>
              <p className="text-[11px] text-slate-400 truncate mt-0.5">
                {bundle.bestWindowToday.summary}
              </p>
            </div>
          </div>
        </div>

        {/* Transparent "Neden bu skor?" Factor Chips */}
        <div className="mt-3.5 pt-3 border-t border-slate-700/40">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold mb-2">
            Skor Nedenleri
          </div>
          <div className="flex flex-wrap gap-1.5">
            {hour.factors.map((f, idx) => {
              const badgeCls =
                f.impact === 'positive'
                  ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/25'
                  : f.impact === 'negative'
                  ? 'bg-rose-500/12 text-rose-300 border-rose-500/25'
                  : 'bg-slate-700/35 text-slate-300 border-slate-600/35';
              return (
                <div
                  key={idx}
                  className={`text-[11px] px-2.5 py-1 rounded-xl border ${badgeCls}`}
                >
                  <span className="font-semibold">{f.label}</span>
                  <span className="opacity-75"> • {f.detail}</span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive 72-Hour Timeline */}
      <div className="mp-card p-3.5">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Saatlik Aktivite Grafiği (72 Saat)
          </h2>
          <span className="text-[11px] text-slate-400">İncelemek için saate dokun</span>
        </div>

        <div className="overflow-x-auto pb-1 -mx-1 px-1">
          <div className="flex items-end gap-1.5 min-w-max h-32 pt-5">
            {displayHours.map((h, idx) => {
              const isSelected = idx === selectedHourIdx;
              const isNewDay = idx === 0 || h.hourOfDay === 0;
              const barH = Math.max(14, Math.round((h.overallScore / 100) * 74));
              return (
                <button
                  key={h.time}
                  onClick={() => onSelectHour(idx)}
                  className={`relative flex flex-col items-center justify-end w-8 rounded-lg py-1 transition-all ${
                    isSelected
                      ? 'bg-cyan-500/20 ring-1 ring-cyan-400'
                      : 'hover:bg-slate-800/50'
                  }`}
                >
                  {isNewDay && (
                    <span className="absolute -top-4 left-0 text-[9px] font-bold text-cyan-300 whitespace-nowrap">
                      {formatDayShort(h.time, baseIso)}
                    </span>
                  )}
                  <span
                    className={`text-[10px] font-semibold mb-1 ${
                      isSelected ? 'text-white' : 'text-slate-400'
                    }`}
                  >
                    {h.overallScore}
                  </span>
                  <div
                    className="w-4 rounded-t-md transition-all"
                    style={{
                      height: `${barH}px`,
                      backgroundColor: barColorHex(h.overallScore),
                      opacity: isSelected ? 1 : 0.78,
                    }}
                  />
                  {/* Golden hour / Solunar major dot */}
                  <div className="h-2 flex items-center justify-center gap-0.5 mt-0.5">
                    {h.solunarWindow === 'major' && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400" title="Solunar Majör" />
                    )}
                    {h.isGoldenHour && (
                      <span className="w-1.5 h-1.5 rounded-full bg-orange-400" title="Altın Saat" />
                    )}
                  </div>
                  <span className="text-[10px] text-slate-400 mt-0.5">
                    {String(h.hourOfDay).padStart(2, '0')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
        <div className="flex items-center gap-4 text-[10px] text-slate-400 mt-1.5">
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-amber-400 inline-block" /> Solunar Majör
          </span>
          <span className="flex items-center gap-1">
            <span className="w-2 h-2 rounded-full bg-orange-400 inline-block" /> Altın Saat (Şafak/Akşam)
          </span>
        </div>
      </div>

      {/* 6-Tile Live Marine & Weather Dashboard */}
      <div className="grid grid-cols-2 gap-2.5">
        {/* Water Temp */}
        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Thermometer className="w-3.5 h-3.5 text-cyan-400" />
            <span>Su Sıcaklığı {hour.waterTempEstimated ? '(Tahm.)' : '(SST)'}</span>
          </div>
          <div className="text-xl font-bold mt-1">{hour.waterTempC.toFixed(1)} °C</div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Hava: {hour.airTempC}°C • 24s: {hour.waterTempDelta24h >= 0 ? '+' : ''}
            {hour.waterTempDelta24h}°
          </div>
        </div>

        {/* Barometric Pressure */}
        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Gauge className="w-3.5 h-3.5 text-emerald-400" />
            <span>Barometrik Basınç</span>
          </div>
          <div className="text-xl font-bold mt-1">{Math.round(hour.pressureHpa)} hPa</div>
          <div className="text-[11px] text-slate-400 mt-0.5 truncate">
            3s: {hour.pressureDelta3h >= 0 ? '+' : ''}
            {hour.pressureDelta3h} • {hour.pressureTrendLabel.split(' ')[0]}
          </div>
        </div>

        {/* Wind & Turkish Wind Rose */}
        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Wind className="w-3.5 h-3.5 text-sky-400" />
            <span>Rüzgâr ({hour.windRoseTr})</span>
          </div>
          <div className="text-xl font-bold mt-1 flex items-center gap-1.5">
            <span>{Math.round(hour.windSpeedKmh)} km/s</span>
            <span className="text-base text-cyan-400">{formatCompassArrow(hour.windDirDeg)}</span>
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            Hamle: {Math.round(hour.windGustKmh)} km/s • Bulut %{hour.cloudCoverPct}
          </div>
        </div>

        {/* Wave or Freshwater */}
        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Waves className="w-3.5 h-3.5 text-blue-400" />
            <span>{hour.isFreshwater ? 'Yağış & Bulut' : 'Dalga & Periyot'}</span>
          </div>
          {hour.isFreshwater ? (
            <>
              <div className="text-xl font-bold mt-1">{hour.precipMm} mm/s</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Bulutluluk %{hour.cloudCoverPct}
              </div>
            </>
          ) : (
            <>
              <div className="text-xl font-bold mt-1">
                {hour.waveHeightM !== null ? `${hour.waveHeightM.toFixed(1)} m` : '--'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                Periyot: {hour.wavePeriodS !== null ? `${hour.wavePeriodS} sn` : '--'}
              </div>
            </>
          )}
        </div>

        {/* Current & Sea Level */}
        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Compass className="w-3.5 h-3.5 text-teal-400" />
            <span>{hour.isFreshwater ? 'Su Durumu' : 'Akıntı & Seviye'}</span>
          </div>
          {hour.isFreshwater ? (
            <>
              <div className="text-lg font-bold mt-1">İç Su</div>
              <div className="text-[11px] text-slate-400 mt-0.5">Göl / Baraj / Akarsu</div>
            </>
          ) : (
            <>
              <div className="text-xl font-bold mt-1">
                {hour.currentSpeedMs !== null ? `${hour.currentSpeedMs.toFixed(2)} m/s` : '--'}
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5 truncate">
                {hour.seaLevelTrendLabel}
              </div>
            </>
          )}
        </div>

        {/* Depth */}
        <div className="mp-card p-3">
          <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
            <Droplets className="w-3.5 h-3.5 text-indigo-400" />
            <span>Nokta Derinliği</span>
          </div>
          <div className="text-xl font-bold mt-1">
            {bundle.depthM !== null ? `~${bundle.depthM} m` : 'Belirsiz'}
          </div>
          <div className="text-[11px] text-slate-400 mt-0.5">
            {bundle.depthM !== null ? 'EMODnet / Mera verisi' : 'Haritadan ölçebilirsin'}
          </div>
        </div>
      </div>

      {/* Top 3 Target Fish Right Now */}
      {top3.length > 0 && (
        <div className="mp-card p-3.5">
          <div className="flex items-center justify-between mb-2.5">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Bu Saatte Öne Çıkan Türler
            </h2>
            <button
              onClick={onOpenSpeciesTab}
              className="text-xs text-cyan-400 font-medium flex items-center gap-0.5"
            >
              Tümünü Gör <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="space-y-2">
            {top3.map((item, i) => (
              <button
                key={item.species.id}
                onClick={() => onSelectSpeciesForAdvice(item.species.id)}
                className="w-full mp-card-soft p-2.5 flex items-center justify-between text-left active:scale-[0.99] transition-transform"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-cyan-400">#{i + 1}</span>
                    <span className="font-semibold text-sm text-slate-100 truncate">
                      {item.species.nameTr}
                    </span>
                    {item.species.legal.minSizeCm && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-700/70 text-slate-300">
                        ≥{item.species.legal.minSizeCm} cm
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                    Bölge ihtimali %{item.presencePct} • Zirve saat: {item.bestHourToday.time.slice(11, 16)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0 pl-2">
                  <div className="text-right">
                    <div className={`text-base font-bold ${scoreColorClass(item.score)}`}>
                      %{item.score}
                    </div>
                    <div className="text-[10px] text-cyan-400">Takım →</div>
                  </div>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Solunar & Astronomy Card */}
      <div className="mp-card p-3.5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Moon className="w-4 h-4 text-amber-300" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Solunar & Ay Takvimi (Bugün)
            </h2>
          </div>
          <span className="text-xs text-amber-300 font-medium">
            {bundle.solunarToday.moonPhaseEmoji} {bundle.solunarToday.moonPhaseName} (%
            {bundle.solunarToday.moonIllumination})
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 text-xs">
          <div className="mp-card-soft px-3 py-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Sunrise className="w-3.5 h-3.5 text-orange-400" /> Gün Doğumu
            </span>
            <span className="font-semibold">{formatHHMM(bundle.solunarToday.sunrise)}</span>
          </div>
          <div className="mp-card-soft px-3 py-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-slate-400">
              <Sunset className="w-3.5 h-3.5 text-rose-400" /> Gün Batımı
            </span>
            <span className="font-semibold">{formatHHMM(bundle.solunarToday.sunset)}</span>
          </div>
        </div>

        <div className="space-y-1.5">
          {bundle.solunarToday.periods.map((p, idx) => (
            <div
              key={idx}
              className={`flex items-center justify-between px-3 py-2 rounded-xl text-xs border ${
                p.type === 'major'
                  ? 'bg-amber-500/10 border-amber-500/25 text-amber-200'
                  : 'bg-slate-800/50 border-slate-700/50 text-slate-300'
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
    </div>
  );
};
