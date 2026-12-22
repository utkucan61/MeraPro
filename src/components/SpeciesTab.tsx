import React, { useState } from 'react';
import { Ban, CheckCircle2, ChevronRight, Clock, ShieldAlert } from 'lucide-react';
import { BASIN_LABELS } from '../engine/basin.ts';
import type { ForecastBundle } from '../types/index.ts';

interface SpeciesTabProps {
  bundle: ForecastBundle;
  selectedHourIdx: number;
  onSelectSpeciesForAdvice: (speciesId: string) => void;
}

type FilterMode = 'all' | 'open_only' | 'high_only';

function scoreBadgeStyle(score: number): string {
  if (score >= 76) return 'bg-emerald-500/18 text-emerald-300 border-emerald-500/35';
  if (score >= 58) return 'bg-cyan-500/18 text-cyan-300 border-cyan-500/35';
  if (score >= 42) return 'bg-amber-500/18 text-amber-300 border-amber-500/35';
  return 'bg-slate-700/40 text-slate-300 border-slate-600/40';
}

export const SpeciesTab: React.FC<SpeciesTabProps> = ({
  bundle,
  selectedHourIdx,
  onSelectSpeciesForAdvice,
}) => {
  const [filter, setFilter] = useState<FilterMode>('all');
  const hour = bundle.hours[selectedHourIdx] ?? bundle.hours[0];

  const list = bundle.speciesRanking.filter((item) => {
    if (filter === 'open_only' && item.isClosedToday) return false;
    if (filter === 'high_only' && (item.isClosedToday || item.score < 58)) return false;
    return true;
  });

  return (
    <div className="space-y-3 pb-6">
      {/* Context Summary Header */}
      <div className="mp-card p-3.5">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-100">
              Bu Bölgede Hangi Balık Daha Aktif?
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              {BASIN_LABELS[bundle.basin]} • Su {hour?.waterTempC.toFixed(1)}°C
              {bundle.depthM !== null ? ` • ~${bundle.depthM} m` : ''} • Saat{' '}
              {hour?.time.slice(11, 16)}
            </p>
          </div>
          <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-cyan-500/15 text-cyan-300">
            {list.length} Tür
          </span>
        </div>

        {/* Filter Chips */}
        <div className="flex gap-2 mt-3">
          {(
            [
              ['all', 'Tümü'],
              ['open_only', 'Avı Serbest'],
              ['high_only', 'Yüksek (%58+)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setFilter(id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                filter === id
                  ? 'bg-cyan-500 text-slate-950 font-semibold'
                  : 'bg-slate-800/70 text-slate-300 border border-slate-700/60'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Ranked Species Cards */}
      {list.length === 0 ? (
        <div className="mp-card p-6 text-center text-sm text-slate-400">
          Bu filtrede tür bulunamadı. “Tümü” seçeneğini açarak tüm bölgesel türleri görebilirsin.
        </div>
      ) : (
        <div className="space-y-2.5">
          {list.map((item, idx) => (
            <div
              key={item.species.id}
              className={`mp-card p-3.5 space-y-2.5 ${
                item.isClosedToday ? 'border-rose-500/45 bg-rose-950/20' : ''
              }`}
            >
              {/* Title + Score Row */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold text-slate-400">#{idx + 1}</span>
                    <h3 className="text-base font-bold text-slate-100">
                      {item.species.nameTr}
                    </h3>
                    {item.personalAdjustment !== 0 && (
                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300 border border-violet-500/30">
                        Günlük {item.personalAdjustment > 0 ? '+' : ''}
                        {item.personalAdjustment}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 italic">
                    {item.species.latinName} • İdeal su: {item.species.tempRangeC[1]}–
                    {item.species.tempRangeC[2]}°C
                  </p>
                </div>

                <div
                  className={`px-3 py-1.5 rounded-xl border text-center shrink-0 ${scoreBadgeStyle(
                    item.score
                  )}`}
                >
                  <div className="text-lg font-extrabold leading-none">%{item.score}</div>
                  <div className="text-[9px] opacity-80 mt-0.5">Aktivite</div>
                </div>
              </div>

              {/* Presence Probability Bar + Best Hour */}
              <div className="grid grid-cols-2 gap-2 text-xs">
                <div className="mp-card-soft px-2.5 py-1.5">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Bölge/Mevsim İhtimali</span>
                    <span className="font-semibold text-slate-200">%{item.presencePct}</span>
                  </div>
                  <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden mt-1">
                    <div
                      className="h-full bg-cyan-400 rounded-full"
                      style={{ width: `${item.presencePct}%` }}
                    />
                  </div>
                </div>
                <div className="mp-card-soft px-2.5 py-1.5 flex items-center justify-between">
                  <span className="text-[11px] text-slate-400 flex items-center gap-1">
                    <Clock className="w-3 h-3 text-amber-400" /> En İyi Saat
                  </span>
                  <span className="font-semibold text-amber-300">
                    {item.bestHourToday.time.slice(11, 16)} (%{item.bestHourToday.score})
                  </span>
                </div>
              </div>

              {/* Legal 6/2 Badge */}
              {item.isClosedToday ? (
                <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs text-rose-200">
                  <Ban className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-bold text-rose-300">6/2 TEBLİĞ AV YASAĞI: </span>
                    <span>{item.closedReason}</span>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between text-[11px] px-2.5 py-1.5 rounded-xl bg-slate-800/60 text-slate-300">
                  <span className="flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <span>
                      {item.species.legal.minSizeCm
                        ? `Yasal min: ${item.species.legal.minSizeCm} cm`
                        : item.species.legal.vicdaniMinCm
                        ? `Vicdani min: ${item.species.legal.vicdaniMinCm} cm`
                        : 'Özel boy sınırı yok'}
                    </span>
                  </span>
                  <span className="text-slate-400">{item.species.legal.dailyLimitText}</span>
                </div>
              )}

              {/* Short Reasons */}
              {item.reasons.length > 0 && (
                <div className="flex flex-wrap gap-1">
                  {item.reasons.slice(0, 3).map((r, rIdx) => (
                    <span
                      key={rIdx}
                      className={`text-[10px] px-2 py-0.5 rounded-lg border ${
                        r.impact === 'positive'
                          ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/20'
                          : r.impact === 'negative'
                          ? 'bg-rose-500/10 text-rose-300 border-rose-500/20'
                          : 'bg-slate-700/30 text-slate-300 border-slate-600/30'
                      }`}
                    >
                      {r.label}
                    </span>
                  ))}
                </div>
              )}

              {/* CTA to Dynamic Rig & Bait Advisor */}
              <button
                onClick={() => onSelectSpeciesForAdvice(item.species.id)}
                className="w-full py-2 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-xs font-semibold flex items-center justify-between"
              >
                <span>Takım Özellikleri & Yem Önerisini Aç</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Legal Disclaimer Footer */}
      <div className="flex items-start gap-2 text-[11px] text-slate-400 px-1 pt-1">
        <ShieldAlert className="w-4 h-4 shrink-0 text-slate-500 mt-0.5" />
        <p>
          Yasal sınırlar Tarım ve Orman Bakanlığı 6/2 Numaralı Amatör Balıkçılık Tebliği
          esas alınarak hazırlanmıştır. İl bazlı iç su yasaklarını av öncesi doğrulayınız.
        </p>
      </div>
    </div>
  );
};
