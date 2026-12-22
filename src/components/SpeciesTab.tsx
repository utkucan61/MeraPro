import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  ChevronRight,
  Clock,
  Lightbulb,
  ShieldAlert,
  X,
} from 'lucide-react';
import { BASIN_LABELS } from '../engine/basin.ts';
import { buildHourlyFishTip } from '../engine/rigAdvisor.ts';
import { triggerHaptic } from '../utils/haptics.ts';
import type { DayGroup, ForecastBundle, SpeciesPrediction } from '../types/index.ts';

interface SpeciesTabProps {
  bundle: ForecastBundle;
  activeDay: DayGroup;
  selectedDayIdx: number;
  selectedHourIdx: number;
  speciesRanking: SpeciesPrediction[];
  showBoatSpecies: boolean;
  closeModalSignal?: number;
  onDetailModalChange?: (open: boolean) => void;
  onToggleBoatSpecies: () => void;
  onSelectDay: (dayIdx: number) => void;
  onSelectHour: (hourIdx: number) => void;
  onSelectSpeciesForAdvice: (speciesId: string) => void;
}

type FilterMode = 'all' | 'open_only' | 'high_only';

function scoreBadgeStyle(score: number): string {
  if (score >= 76) return 'bg-emerald-500/22 text-emerald-200 border-emerald-400/45';
  if (score >= 58) return 'bg-cyan-500/22 text-cyan-200 border-cyan-400/45';
  if (score >= 42) return 'bg-amber-500/22 text-amber-200 border-amber-400/45';
  return 'bg-white/8 text-[var(--text-secondary)] border-white/15';
}

function barHex(score: number): string {
  if (score >= 76) return '#10f0a0';
  if (score >= 58) return '#00e5ff';
  if (score >= 42) return '#ffc83d';
  return '#ff5c77';
}

export const SpeciesTab: React.FC<SpeciesTabProps> = React.memo(({
  bundle,
  activeDay,
  selectedDayIdx,
  selectedHourIdx,
  speciesRanking,
  showBoatSpecies,
  closeModalSignal,
  onDetailModalChange,
  onToggleBoatSpecies,
  onSelectDay,
  onSelectHour,
  onSelectSpeciesForAdvice,
}) => {
  const [filter, setFilter] = useState<FilterMode>('all');
  const [detailSpecies, setDetailSpecies] = useState<SpeciesPrediction | null>(null);
  const [modalHourIdx, setModalHourIdx] = useState<number>(0);

  useEffect(() => {
    onDetailModalChange?.(Boolean(detailSpecies));
  }, [detailSpecies, onDetailModalChange]);

  useEffect(() => {
    if (closeModalSignal) setDetailSpecies(null);
  }, [closeModalSignal]);

  const hour = activeDay.hours[selectedHourIdx] ?? activeDay.hours[0];

  const list = speciesRanking.filter((item) => {
    if (filter === 'open_only' && item.isClosedToday) return false;
    if (filter === 'high_only' && (item.isClosedToday || item.dayPeakScore < 60)) return false;
    return true;
  });

  const handleOpenDetail = (item: SpeciesPrediction) => {
    triggerHaptic('light');
    // Default modal cursor to this fish's highest-scoring hour of the day!
    let bestIdx = 0;
    for (let i = 1; i < item.hourlyScores.length; i++) {
      if (item.hourlyScores[i].score > item.hourlyScores[bestIdx].score) {
        bestIdx = i;
      }
    }
    setModalHourIdx(bestIdx);
    setDetailSpecies(item);
  };

  // Live hour-specific fish tip for the tapped bar inside the 24h modal
  const modalTip = useMemo(() => {
    if (!detailSpecies) return null;
    const safeIdx = Math.min(modalHourIdx, activeDay.hours.length - 1);
    const hObj = activeDay.hours[safeIdx];
    const scoreEntry = detailSpecies.hourlyScores[safeIdx];
    if (!hObj || !scoreEntry) return null;
    return {
      hourObj: hObj,
      score: scoreEntry.score,
      tip: buildHourlyFishTip(detailSpecies.species, hObj, scoreEntry.score, bundle.depthM),
    };
  }, [detailSpecies, modalHourIdx, activeDay.hours, bundle.depthM]);

  return (
    <div className="space-y-3.5 pb-6">
      {/* Compact Day Switcher */}
      <div className="grid grid-cols-4 gap-1.5">
        {bundle.days.map((d, idx) => (
          <button
            key={d.dateStr}
            onClick={() => {
              triggerHaptic('light');
              onSelectDay(idx);
            }}
            className={`py-2 rounded-2xl text-xs font-bold transition-all ${
              idx === selectedDayIdx
                ? 'mp-accent-btn'
                : 'mp-card-soft text-[var(--text-secondary)]'
            }`}
          >
            {d.shortLabel}
          </button>
        ))}
      </div>

      {/* Header & Shore Mode Bar */}
      <div className="mp-card p-3.5 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold">
              {showBoatSpecies ? 'Kıyı & Tekne Türleri' : 'Kıyıdan Aktif Balıklar'}
            </h2>
            <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
              {BASIN_LABELS[bundle.basin]} • {activeDay.shortLabel} {hour?.time.slice(11, 16)} • Su{' '}
              {hour?.waterTempC.toFixed(1)}°C
            </p>
          </div>
          {!bundle.isFreshwater && (
            <button
              onClick={() => {
                triggerHaptic('light');
                onToggleBoatSpecies();
              }}
              className={`text-[10px] px-2.5 py-1 rounded-xl border font-semibold shrink-0 ${
                showBoatSpecies
                  ? 'mp-accent-pill'
                  : 'bg-slate-800/70 text-slate-300 border-slate-700'
              }`}
            >
              {showBoatSpecies ? 'Tekne: Açık' : 'Sadece Kıyı'}
            </button>
          )}
        </div>

        <div className="flex gap-1.5">
          {(
            [
              ['all', `Tümü (${speciesRanking.length})`],
              ['open_only', 'Avı Serbest'],
              ['high_only', 'Yüksek (%60+)'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              onClick={() => {
                triggerHaptic('light');
                setFilter(id);
              }}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                filter === id
                  ? 'mp-accent-btn'
                  : 'mp-card-soft text-[var(--text-secondary)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Ranked Fish Cards */}
      {list.length === 0 ? (
        <div className="mp-card p-6 text-center text-sm text-[var(--text-secondary)]">
          Bu filtrede tür bulunamadı. “Tümü” sekmesine dokunabilirsin.
        </div>
      ) : (
        <div className="space-y-2.5">
          {list.map((item, idx) => {
            const windowsStr =
              item.activeWindows.length > 0
                ? item.activeWindows.map((w) => `${w.startHour}–${w.endHour}`).join(' • ')
                : 'Gün boyu düşük/dağınık';
            return (
              <div
                key={item.species.id}
                onClick={() => handleOpenDetail(item)}
                className={`mp-card p-3.5 space-y-2.5 cursor-pointer active:scale-[0.99] transition-transform ${
                  item.isClosedToday ? 'border-rose-500/45 bg-rose-950/20' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-[var(--accent)]">#{idx + 1}</span>
                      <h3 className="text-base font-bold">{item.species.nameTr}</h3>
                      {item.species.boatPrimary && (
                        <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-700/70 text-slate-300">
                          Tekne/Açık
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] italic">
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
                    <div className="text-[9px] opacity-80 mt-0.5">Şu Saat</div>
                  </div>
                </div>

                <div className="mp-card-soft px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 text-[var(--text-secondary)] shrink-0">
                    <Clock className="w-3.5 h-3.5 text-amber-400" />
                    <span>Aktif Saatler</span>
                  </span>
                  <span className="font-bold text-amber-300 truncate">{windowsStr}</span>
                </div>

                {item.species.cautionNote && (
                  <div className="flex items-center gap-1.5 text-[11px] text-amber-300 bg-amber-950/40 border border-amber-500/30 rounded-xl px-2.5 py-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                    <span>Zehirli diken uyarısı — çıplak elle tutma!</span>
                  </div>
                )}

                {item.isClosedToday ? (
                  <div className="flex items-start gap-2 rounded-xl bg-rose-500/15 border border-rose-500/35 px-3 py-2 text-xs text-rose-200">
                    <Ban className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                    <div>
                      <span className="font-bold text-rose-300">AV YASAĞI: </span>
                      <span>{item.closedReason}</span>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between text-[11px] text-[var(--text-secondary)] px-1">
                    <span className="flex items-center gap-1 text-emerald-300/90">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      {item.species.legal.minSizeCm
                        ? `Min ${item.species.legal.minSizeCm} cm`
                        : item.species.legal.vicdaniMinCm
                        ? `Önerilen ${item.species.legal.vicdaniMinCm} cm`
                        : 'Özel boy yok'}
                    </span>
                    <span className="text-[var(--accent)] font-semibold flex items-center gap-0.5">
                      24s Grafik & İpucu <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <div className="flex items-start gap-2 text-[11px] text-[var(--text-secondary)] px-1">
        <ShieldAlert className="w-4 h-4 shrink-0 opacity-60 mt-0.5" />
        <p>
          Yasal boy ve dönem yasakları Tarım ve Orman Bakanlığı 6/2 Numaralı Amatör Balıkçılık
          Tebliği'ne göre düzenlenmiştir.
        </p>
      </div>

      {/* Interactive 24-Hour Per-Fish Activity & Hour-Specific Tip Modal (Portaled to document.body) */}
      {detailSpecies &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[100] bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-2.5 safe-bottom"
            onClick={() => setDetailSpecies(null)}
          >
            <div
              className="w-full max-w-xl mp-card p-4 space-y-3.5 animate-modal-up max-h-[86vh] overflow-y-auto"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-lg font-extrabold">{detailSpecies.species.nameTr}</h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {activeDay.fullLabel} • İpucu için grafiğin saatine dokun
                  </p>
                </div>
                <button
                  onClick={() => setDetailSpecies(null)}
                  className="p-2 rounded-xl mp-card-soft text-[var(--text-secondary)]"
                  aria-label="Kapat"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Active Ranges Summary */}
              <div className="mp-card-soft p-2.5 px-3 flex items-center justify-between text-xs">
                <span className="text-[var(--text-secondary)]">En Verimli Saat Aralığı</span>
                <span className="font-bold text-amber-300">
                  {detailSpecies.activeWindows.length > 0
                    ? detailSpecies.activeWindows
                        .map((w) => `${w.startHour}–${w.endHour}`)
                        .join(' • ')
                    : 'Düşük aktivite'}
                </span>
              </div>

              {/* Tappable 24h Bar Chart */}
              <div className="overflow-x-auto pb-1">
                <div className="flex items-end gap-1 min-w-max h-32 pt-2">
                  {detailSpecies.hourlyScores.map((hs, idx) => {
                    const isPicked = idx === modalHourIdx;
                    const barH = Math.max(12, Math.round((hs.score / 100) * 78));
                    const c = barHex(hs.score);
                    return (
                      <button
                        key={hs.time}
                        onClick={() => {
                          triggerHaptic('light');
                          setModalHourIdx(idx);
                        }}
                        className={`flex flex-col items-center justify-end w-8 rounded-xl py-1 transition-all duration-200 ${
                          isPicked
                            ? 'bg-white/12 ring-1 ring-[var(--accent)] scale-[1.05]'
                            : 'hover:bg-white/5'
                        }`}
                      >
                        <span
                          className={`text-[9px] font-bold mb-1 ${
                            isPicked ? 'text-white' : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          {hs.score}
                        </span>
                        <div
                          className="w-4 rounded-t-md animate-bar-rise"
                          style={{
                            height: `${barH}px`,
                            animationDelay: `${Math.min(idx, 12) * 16}ms`,
                            background: `linear-gradient(180deg, ${c} 0%, ${c}66 100%)`,
                            boxShadow: isPicked ? `0 0 12px ${c}88` : 'none',
                            opacity: isPicked ? 1 : 0.8,
                          }}
                        />
                        <span className="text-[9px] text-[var(--text-secondary)] mt-1">
                          {String(hs.hourOfDay).padStart(2, '0')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Live Dynamic Fish Tip Card for Selected Hour */}
              {modalTip && (
                <div className="rounded-2xl border border-[var(--border-accent)] bg-[var(--accent-soft)] p-3 space-y-1.5 text-xs">
                  <div className="flex items-center gap-1.5 font-extrabold text-[var(--accent)]">
                    <Lightbulb className="w-4 h-4 shrink-0" />
                    <span>{modalTip.tip.headline}</span>
                  </div>
                  <p className="text-[var(--text-primary)] leading-relaxed">
                    {modalTip.tip.tactic}
                  </p>
                  <div className="pt-1 text-[11px] font-semibold text-amber-200 border-t border-white/10">
                    🎯 {modalTip.tip.quickPick}
                  </div>
                </div>
              )}

              {detailSpecies.species.cautionNote && (
                <div className="rounded-xl bg-amber-950/50 border border-amber-500/40 p-2.5 text-xs text-amber-200">
                  {detailSpecies.species.cautionNote}
                </div>
              )}

              <p className="text-[11px] text-[var(--text-secondary)] leading-relaxed">
                {detailSpecies.species.legal.sourceNote}
              </p>

              <button
                onClick={() => {
                  triggerHaptic('medium');
                  const id = detailSpecies.species.id;
                  const pickedHour = modalHourIdx;
                  setDetailSpecies(null);
                  onSelectHour(pickedHour);
                  onSelectSpeciesForAdvice(id);
                }}
                className="w-full py-3 rounded-2xl mp-accent-btn text-sm flex items-center justify-center gap-1.5"
              >
                <span>Bu Saatin Takım & Yem Önerisini Aç</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
});
