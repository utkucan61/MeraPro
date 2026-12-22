import React, { useMemo, useState } from 'react';
import {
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
import type { FishingStyle, ForecastBundle } from '../types/index.ts';

interface AdviceTabProps {
  bundle: ForecastBundle;
  selectedHourIdx: number;
  selectedSpeciesId: string;
  onSelectSpeciesId: (id: string) => void;
}

export const AdviceTab: React.FC<AdviceTabProps> = ({
  bundle,
  selectedHourIdx,
  selectedSpeciesId,
  onSelectSpeciesId,
}) => {
  const [showAllSpecies, setShowAllSpecies] = useState(false);
  const [selectedStyle, setSelectedStyle] = useState<FishingStyle>('shore_bait');

  const hour = bundle.hours[selectedHourIdx] ?? bundle.hours[0];

  // Put location-relevant ranked species first; optionally reveal all 24
  const orderedSpecies = useMemo(() => {
    const rankedIds = new Set(bundle.speciesRanking.map((r) => r.species.id));
    const localList = bundle.speciesRanking.map((r) => r.species);
    if (!showAllSpecies && localList.length > 0) return localList;
    const rest = SPECIES_DATABASE.filter((s) => !rankedIds.has(s.id));
    return [...localList, ...rest];
  }, [bundle.speciesRanking, showAllSpecies]);

  const activeSpecies =
    SPECIES_DATABASE.find((s) => s.id === selectedSpeciesId) ??
    orderedSpecies[0] ??
    SPECIES_DATABASE[0];

  // Auto-align selected style if the active species doesn't support it
  const availableStyles = activeSpecies.styles.map((s) => s.style);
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
      {/* Species Selector Strip */}
      <div className="mp-card p-3.5 space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <Fish className="w-4 h-4 text-cyan-400" />
            <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
              Hedef Balık Seç
            </h2>
          </div>
          <button
            onClick={() => setShowAllSpecies((v) => !v)}
            className="text-[11px] text-cyan-400 underline"
          >
            {showAllSpecies ? 'Sadece bu bölge' : 'Tüm 24 türü göster'}
          </button>
        </div>

        <div className="flex gap-1.5 overflow-x-auto pb-1">
          {orderedSpecies.map((sp) => {
            const active = sp.id === activeSpecies.id;
            return (
              <button
                key={sp.id}
                onClick={() => onSelectSpeciesId(sp.id)}
                className={`px-3 py-1.5 rounded-xl text-xs whitespace-nowrap transition-colors shrink-0 ${
                  active
                    ? 'bg-cyan-500 text-slate-950 font-bold'
                    : 'bg-slate-800/75 text-slate-300 border border-slate-700/60'
                }`}
              >
                {sp.nameTr}
              </button>
            );
          })}
        </div>

        {/* Style Selector Pills */}
        <div className="flex flex-wrap gap-1.5 pt-1">
          {availableStyles.map((st) => (
            <button
              key={st}
              onClick={() => setSelectedStyle(st)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                effectiveStyle === st
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/50'
                  : 'bg-slate-800/50 text-slate-400 border border-slate-700/50'
              }`}
            >
              {STYLE_LABELS[st]}
            </button>
          ))}
        </div>
      </div>

      {/* Closed Season Alert OR Legal Pill */}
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
          <span className="flex items-center gap-1.5 text-emerald-300 font-medium">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            {activeSpecies.legal.minSizeCm
              ? `Yasal min boy: ${activeSpecies.legal.minSizeCm} cm`
              : activeSpecies.legal.vicdaniMinCm
              ? `Önerilen min boy: ${activeSpecies.legal.vicdaniMinCm} cm`
              : '6/2 Tebliğ: Avı Serbest'}
          </span>
          <span className="text-slate-400">{activeSpecies.legal.dailyLimitText}</span>
        </div>
      )}

      {/* Dynamic Live-Weather Weight & Color Highlights */}
      <div className="grid grid-cols-1 gap-2.5">
        <div className="mp-card p-3.5 border-cyan-500/30">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
              <Scale className="w-4 h-4" /> Anlık Ağırlık Önerisi
            </span>
            <span className="text-[11px] text-slate-400">
              {hour.windRoseTr} {Math.round(hour.windSpeedKmh)} km/s
              {hour.currentSpeedMs !== null ? ` • Akıntı ${hour.currentSpeedMs} m/s` : ''}
            </span>
          </div>
          <div className="text-xl font-extrabold text-white mt-1.5">
            {advice.recommendedWeightText}
          </div>
          <p className="text-xs text-slate-300 mt-1">{advice.weightReason}</p>
        </div>

        <div className="mp-card p-3.5">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-xs font-semibold text-amber-300">
              <Palette className="w-4 h-4" /> Sahte / Renk Seçimi
            </span>
            <span className="text-[11px] text-slate-400">{advice.waterClarityGuess}</span>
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
          <p className="text-xs text-slate-400 mt-2">{advice.colorReason}</p>
        </div>
      </div>

      {/* Uncluttered Tackle Specification Grid */}
      <div className="mp-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5">
          <Wrench className="w-4 h-4 text-cyan-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Takım Özellikleri ({STYLE_LABELS[effectiveStyle]})
          </h3>
        </div>

        <div className="divide-y divide-slate-700/40 text-xs">
          {[
            ['Takım / Sistem', advice.spec.rigType],
            ['Kamış', `${advice.spec.rodLength} • Atar: ${advice.spec.rodCastingGr}`],
            ['Makine Boyu', advice.spec.reelSize],
            ['Ana Misina / İp', advice.spec.mainLine],
            ['Lider / Köstek', advice.spec.leaderLine],
            ['İğne Özelliği', advice.spec.hookSpec],
            ...(advice.spec.lureSizeCm ? [['Sahte Boyu', advice.spec.lureSizeCm]] : []),
          ].map(([k, v]) => (
            <div key={k} className="py-2 flex items-start justify-between gap-3">
              <span className="text-slate-400 shrink-0">{k}</span>
              <span className="text-slate-100 font-medium text-right">{v}</span>
            </div>
          ))}
        </div>
      </div>

      {/* Natural Baits Card */}
      <div className="mp-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5">
          <Sparkles className="w-4 h-4 text-emerald-400" />
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-300">
            Önerilen Yemler
          </h3>
        </div>
        <div className="space-y-2">
          {advice.naturalBaits.map((b, idx) => (
            <div key={idx} className="mp-card-soft p-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-100">{b.name}</span>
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
              <p className="text-xs text-slate-400 mt-1 leading-relaxed">{b.tip}</p>
            </div>
          ))}
        </div>
      </div>

      {/* Field Tactic */}
      <div className="mp-card p-3.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-300 mb-1.5">
          <Compass className="w-4 h-4" />
          <span>Saha İpucu</span>
        </div>
        <p className="text-xs text-slate-200 leading-relaxed">{advice.tacticalNote}</p>
        <p className="text-[11px] text-slate-400 mt-2 pt-2 border-t border-slate-700/40">
          {activeSpecies.shortBehaviorNote}
        </p>
      </div>
    </div>
  );
};
