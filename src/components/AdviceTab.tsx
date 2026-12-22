import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Compass,
  Fish,
  Palette,
  Scale,
  ShieldCheck,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { SPECIES_DATABASE } from '../data/species.ts';
import { buildDynamicRigAdvice, STYLE_LABELS } from '../engine/rigAdvisor.ts';
import type {
  DayGroup,
  FishingStyle,
  ForecastBundle,
  SpeciesPrediction,
} from '../types/index.ts';

interface AdviceTabProps {
  bundle: ForecastBundle;
  activeDay: DayGroup;
  selectedHourIdx: number;
  daySpeciesRanking: SpeciesPrediction[];
  showBoatSpecies: boolean;
  selectedSpeciesId: string;
  onSelectSpeciesId: (id: string) => void;
}

export const AdviceTab: React.FC<AdviceTabProps> = ({
  bundle,
  activeDay,
  selectedHourIdx,
  daySpeciesRanking,
  showBoatSpecies,
  selectedSpeciesId,
  onSelectSpeciesId,
}) => {
  const [showAllSpecies, setShowAllSpecies] = useState(false);
  const [selectedStyle, setSelectedStyle] = useState<FishingStyle>('shore_bait');

  const hour = activeDay.hours[selectedHourIdx] ?? activeDay.hours[0];

  const orderedSpecies = useMemo(() => {
    const localList = daySpeciesRanking.map((r) => r.species);
    if (!showAllSpecies && localList.length > 0) return localList;
    const rankedIds = new Set(localList.map((s) => s.id));
    const rest = SPECIES_DATABASE.filter(
      (s) => !rankedIds.has(s.id) && (showBoatSpecies || !s.boatPrimary)
    );
    return [...localList, ...rest];
  }, [daySpeciesRanking, showAllSpecies, showBoatSpecies]);

  const activeSpecies =
    SPECIES_DATABASE.find((s) => s.id === selectedSpeciesId) ??
    orderedSpecies[0] ??
    SPECIES_DATABASE[0];

  // Filter out boat_jig unless boat mode enabled or species has no shore style
  const rawStyles = activeSpecies.styles.map((s) => s.style);
  const shoreFiltered = showBoatSpecies
    ? rawStyles
    : rawStyles.filter((st) => st !== 'boat_jig');
  const availableStyles = shoreFiltered.length > 0 ? shoreFiltered : rawStyles;

  const effectiveStyle: FishingStyle = availableStyles.includes(selectedStyle)
    ? selectedStyle
    : availableStyles[0];

  const advice = useMemo(() => {
    if (!hour) return null;
    return buildDynamicRigAdvice(activeSpecies, effectiveStyle, hour, bundle.depthM);
  }, [activeSpecies, effectiveStyle, hour, bundle.depthM]);

  if (!advice || !hour) return null;

  return (
    <div className="space-y-3.5 pb-6">
      {/* Species & Style Picker */}
      <div className="mp-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Fish className="w-4 h-4 text-[var(--accent)]" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
              Hedef Balık & Kıyı Stili
            </h2>
          </div>
          <button
            onClick={() => setShowAllSpecies((v) => !v)}
            className="text-[11px] text-[var(--accent)] underline"
          >
            {showAllSpecies ? 'Sadece bu bölge' : 'Tüm kıyı türleri'}
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {orderedSpecies.map((sp) => {
            const active = sp.id === activeSpecies.id;
            return (
              <button
                key={sp.id}
                onClick={() => onSelectSpeciesId(sp.id)}
                className={`px-3 py-1.5 rounded-xl text-xs whitespace-nowrap transition-all shrink-0 ${
                  active
                    ? 'mp-accent-btn'
                    : 'mp-card-soft text-[var(--text-secondary)]'
                }`}
              >
                {sp.nameTr}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-1.5 pt-0.5">
          {availableStyles.map((st) => (
            <button
              key={st}
              onClick={() => setSelectedStyle(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                effectiveStyle === st
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                  : 'mp-card-soft text-[var(--text-secondary)]'
              }`}
            >
              {STYLE_LABELS[st]}
            </button>
          ))}
        </div>
      </div>

      {/* Poisonous / Safety Caution if present */}
      {activeSpecies.cautionNote && (
        <div className="rounded-2xl bg-amber-950/45 border border-amber-500/45 p-3 text-xs text-amber-200 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <span>{activeSpecies.cautionNote}</span>
        </div>
      )}

      {/* Legal 6/2 Card */}
      {advice.isClosedToday ? (
        <div className="rounded-2xl bg-rose-500/15 border border-rose-500/45 p-3.5 text-xs text-rose-200 flex items-start gap-2.5">
          <Ban className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
          <div>
            <div className="font-bold text-rose-300 text-sm">DİKKAT — AV YASAĞI DÖNEMİ!</div>
            <p className="mt-0.5">{advice.closedReason}</p>
          </div>
        </div>
      ) : (
        <div className="mp-card-soft px-3.5 py-2.5 flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 text-emerald-300 font-semibold">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            {activeSpecies.legal.minSizeCm
              ? `Yasal min boy: ${activeSpecies.legal.minSizeCm} cm`
              : activeSpecies.legal.vicdaniMinCm
              ? `Önerilen min boy: ${activeSpecies.legal.vicdaniMinCm} cm`
              : '6/2 Tebliğ: Avı Serbest'}
          </span>
          <span className="text-[var(--text-secondary)]">{activeSpecies.legal.dailyLimitText}</span>
        </div>
      )}

      {/* Live-Weather Dynamic Weight & Color Cards */}
      <div className="grid grid-cols-1 gap-2.5">
        <div className="mp-card p-3.5 border-[var(--border-accent)]">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--accent)]">
              <Scale className="w-4 h-4" /> Dinamik Ağırlık ({activeDay.shortLabel} {hour.time.slice(11, 16)})
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">
              {hour.windRoseTr} {Math.round(hour.windSpeedKmh)} km/s
            </span>
          </div>
          <div className="text-xl font-black mt-1.5">{advice.recommendedWeightText}</div>
          <p className="text-xs text-[var(--text-secondary)] mt-1">{advice.weightReason}</p>
        </div>

        <div className="mp-card p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-bold text-amber-300">
              <Palette className="w-4 h-4" /> Sahte / Renk Kuralı
            </span>
            <span className="text-[11px] text-[var(--text-secondary)]">{advice.waterClarityGuess}</span>
          </div>
          <div className="flex flex-wrap gap-1.5 mt-2">
            {advice.recommendedLureColors.map((color, idx) => (
              <span
                key={idx}
                className="px-2.5 py-1 rounded-xl text-xs font-semibold bg-amber-500/15 text-amber-200 border border-amber-500/30"
              >
                {color}
              </span>
            ))}
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-2">{advice.colorReason}</p>
        </div>
      </div>

      {/* Uncluttered Tackle Spec Sheet */}
      <div className="mp-card p-3.5 space-y-2">
        <div className="flex items-center gap-1.5">
          <Wrench className="w-4 h-4 text-[var(--accent)]" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Takım Özellikleri ({STYLE_LABELS[effectiveStyle]})
          </h3>
        </div>
        <div className="divide-y divide-white/8 text-xs">
          {[
            ['Takım / Sistem', advice.spec.rigType],
            ['Kamış', `${advice.spec.rodLength} • Atar: ${advice.spec.rodCastingGr}`],
            ['Makine Boyu', advice.spec.reelSize],
            ['Ana Hat', advice.spec.mainLine],
            ['Lider / Köstek', advice.spec.leaderLine],
            ['İğne', advice.spec.hookSpec],
            ...(advice.spec.lureSizeCm ? [['Sahte Boyu', advice.spec.lureSizeCm]] : []),
          ].map(([k, v]) => (
            <div key={k} className="py-2 flex items-start justify-between gap-3">
              <span className="text-[var(--text-secondary)] shrink-0">{k}</span>
              <span className="font-semibold text-right">{v}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Natural Baits */}
      <div className="mp-card p-3.5 space-y-2">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            Önerilen Yemler
          </h3>
        </div>
        <div className="space-y-2">
          {advice.naturalBaits.map((b, idx) => (
            <div key={idx} className="mp-card-soft p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold">{b.name}</span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    b.effectiveness === 'Çok Yüksek'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : b.effectiveness === 'Yüksek'
                      ? 'bg-cyan-500/20 text-cyan-300'
                      : 'bg-slate-700 text-slate-300'
                  }`}
                >
                  {b.effectiveness}
                </span>
              </div>
              <p className="text-xs text-[var(--text-secondary)] mt-1 leading-relaxed">{b.tip}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Field Tactic */}
      <div className="mp-card p-3.5">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--accent)] mb-1.5">
          <Compass className="w-4 h-4" />
          <span>Saha İpucu</span>
        </div>
        <p className="text-xs leading-relaxed opacity-95">{advice.tacticalNote}</p>
      </div>
    </div>
  );
};
