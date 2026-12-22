import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  CheckCircle2,
  Compass,
  Fish,
  Link2,
  Palette,
  Scale,
  ShieldCheck,
  Sparkles,
  Utensils,
  Wrench,
} from 'lucide-react';
import { FISHING_KNOTS } from '../data/knots.ts';
import { SPECIES_DATABASE } from '../data/species.ts';
import {
  matchSpeciesToUserGear,
  SUBSTRATE_LABELS,
  USER_BAIT_OPTIONS,
} from '../engine/baitMatcher.ts';
import { buildDynamicRigAdvice, STYLE_LABELS } from '../engine/rigAdvisor.ts';
import { triggerHaptic } from '../utils/haptics.ts';
import type {
  CatchEntry,
  DayGroup,
  FishingStyle,
  ForecastBundle,
  SpeciesPrediction,
  SubstrateType,
} from '../types/index.ts';

export type AdviceSubTab = 'rig' | 'my_bait' | 'knots';

interface AdviceTabProps {
  bundle: ForecastBundle;
  activeDay: DayGroup;
  selectedHourIdx: number;
  daySpeciesRanking: SpeciesPrediction[];
  catches: CatchEntry[];
  showBoatSpecies: boolean;
  selectedSpeciesId: string;
  subTab: AdviceSubTab;
  onChangeSubTab: (t: AdviceSubTab) => void;
  onSelectSpeciesId: (id: string) => void;
}

/** Crisp offline inline SVG schematic for each of the 5 essential shore-fishing knots */
const KnotDiagram: React.FC<{ knotId: string }> = ({ knotId }) => {
  if (knotId === 'fg') {
    return (
      <svg viewBox="0 0 260 66" className="w-full h-16">
        {/* Thick Fluorocarbon Leader */}
        <line x1="16" y1="33" x2="224" y2="33" stroke="#fbbf24" strokeWidth="5" strokeLinecap="round" />
        {/* Thin Braid Crisscross Wraps */}
        <path
          d="M16 20 L62 20 Q72 20 78 33 Q84 46 92 33 Q100 20 108 33 Q116 46 124 33 Q132 20 140 33 Q148 46 156 33 Q164 20 172 33 L244 33"
          fill="none"
          stroke="#22d3ee"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        {/* Half-hitch lock rings */}
        <circle cx="184" cy="33" r="4.5" fill="none" stroke="#34d399" strokeWidth="2.2" />
        <circle cx="195" cy="33" r="4.5" fill="none" stroke="#34d399" strokeWidth="2.2" />
        <text x="16" y="13" fill="#22d3ee" fontSize="9" fontWeight="bold">İp (Örgü)</text>
        <text x="16" y="54" fill="#fbbf24" fontSize="9" fontWeight="bold">FC Lider</text>
        <text x="172" y="15" fill="#34d399" fontSize="8">Kilit (Half-Hitch)</text>
      </svg>
    );
  }
  if (knotId === 'palomar') {
    return (
      <svg viewBox="0 0 260 66" className="w-full h-16">
        {/* Swivel / Clip Ring */}
        <circle cx="48" cy="33" r="14" fill="none" stroke="#94a3b8" strokeWidth="4" />
        {/* Doubled line passing through eye & loop */}
        <path
          d="M240 27 L125 27 C95 27 88 12 65 20 C48 26 48 40 65 46 C88 54 95 39 125 39 L240 39"
          fill="none"
          stroke="#22d3ee"
          strokeWidth="2.8"
        />
        {/* Overhand knot loop */}
        <ellipse cx="115" cy="33" rx="14" ry="11" fill="none" stroke="#34d399" strokeWidth="2.4" strokeDasharray="4 2" />
        <text x="20" y="61" fill="#94a3b8" fontSize="8">Klips/İğne Gözü</text>
        <text x="148" y="18" fill="#22d3ee" fontSize="9" fontWeight="bold">İkiye Katla → Adi Düğüm</text>
      </svg>
    );
  }
  if (knotId === 'rapala') {
    return (
      <svg viewBox="0 0 260 66" className="w-full h-16">
        {/* Lure nose eye */}
        <circle cx="42" cy="33" r="8" fill="none" stroke="#fbbf24" strokeWidth="3.5" />
        {/* Free movement loop */}
        <ellipse cx="64" cy="33" rx="22" ry="12" fill="none" stroke="#22d3ee" strokeWidth="2.6" />
        {/* Coils along leader */}
        <path
          d="M86 33 Q94 22 102 33 T118 33 T134 33 L244 33"
          fill="none"
          stroke="#34d399"
          strokeWidth="2.8"
          strokeLinecap="round"
        />
        <text x="16" y="59" fill="#fbbf24" fontSize="8">Sahte Halkası</text>
        <text x="48" y="14" fill="#22d3ee" fontSize="8.5" fontWeight="bold">Serbest Yüzüş Halkası</text>
        <text x="150" y="22" fill="#34d399" fontSize="8.5">4 Tur Sar → Geri Geçir</text>
      </svg>
    );
  }
  if (knotId === 'albright') {
    return (
      <svg viewBox="0 0 260 66" className="w-full h-16">
        {/* U-bent thick leader */}
        <path
          d="M16 24 L140 24 C156 24 156 42 140 42 L68 42"
          fill="none"
          stroke="#fbbf24"
          strokeWidth="4.2"
          strokeLinecap="round"
        />
        {/* Braid wraps around both legs */}
        <path
          d="M244 33 L150 33 M138 19 L138 47 M128 19 L128 47 M118 19 L118 47 M108 19 L108 47 M98 19 L98 47 M88 19 L88 47"
          fill="none"
          stroke="#22d3ee"
          strokeWidth="2.6"
          strokeLinecap="round"
        />
        <text x="16" y="15" fill="#fbbf24" fontSize="8.5" fontWeight="bold">U Bükümlü Lider</text>
        <text x="165" y="23" fill="#22d3ee" fontSize="8.5" fontWeight="bold">10–12 Tur İp Sarımı</text>
      </svg>
    );
  }
  // Snell / Pala knot
  return (
    <svg viewBox="0 0 260 66" className="w-full h-16">
      {/* Hook shank & bend */}
      <path
        d="M180 28 L72 28 C44 28 42 54 68 54 C84 54 90 44 82 38"
        fill="none"
        stroke="#cbd5e1"
        strokeWidth="3.8"
        strokeLinecap="round"
      />
      <line x1="180" y1="22" x2="180" y2="34" stroke="#cbd5e1" strokeWidth="4" strokeLinecap="round" />
      {/* Coils around hook shank */}
      <path
        d="M244 25 L168 25 M160 22 L160 34 M150 22 L150 34 M140 22 L140 34 M130 22 L130 34 M120 22 L120 34 M110 22 L110 34"
        fill="none"
        stroke="#22d3ee"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <text x="108" y="14" fill="#22d3ee" fontSize="8.5" fontWeight="bold">6–7 Tur Pala Sarımı</text>
      <text x="184" y="50" fill="#34d399" fontSize="8">İp Ön Yüzden Çıksın</text>
    </svg>
  );
};

export const AdviceTab: React.FC<AdviceTabProps> = ({
  bundle,
  activeDay,
  selectedHourIdx,
  daySpeciesRanking,
  catches,
  showBoatSpecies,
  selectedSpeciesId,
  subTab,
  onChangeSubTab,
  onSelectSpeciesId,
}) => {
  const [showAllSpecies, setShowAllSpecies] = useState(false);
  const [selectedStyle, setSelectedStyle] = useState<FishingStyle>('shore_bait');

  // Reverse "Elimdeki Yeme Göre" state — stays synced when user switches spots!
  const [pickedBaitId, setPickedBaitId] = useState<string>('chicken_heart_liver');
  const [pickedSubstrate, setPickedSubstrate] = useState<SubstrateType>(
    bundle.spot.substrate ?? 'sandy'
  );
  const [pickedGearStyle, setPickedGearStyle] = useState<FishingStyle>('shore_bait');

  useEffect(() => {
    if (bundle.spot.substrate) {
      setPickedSubstrate(bundle.spot.substrate);
    }
  }, [bundle.spot.id, bundle.spot.substrate]);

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

  const baitMatch = useMemo(() => {
    if (!hour) return null;
    return matchSpeciesToUserGear(
      pickedBaitId,
      pickedSubstrate,
      pickedGearStyle,
      hour,
      bundle.basin,
      bundle.depthM,
      catches,
      showBoatSpecies
    );
  }, [
    pickedBaitId,
    pickedSubstrate,
    pickedGearStyle,
    hour,
    bundle.basin,
    bundle.depthM,
    catches,
    showBoatSpecies,
  ]);

  return (
    <div className="space-y-3.5 pb-6">
      {/* Clean 3-Mode Top Switch: Takım & Yem | Elimdeki Yeme Göre | Düğüm Rehberi */}
      <div className="grid grid-cols-3 gap-1.5 mp-card p-1.5">
        <button
          onClick={() => {
            triggerHaptic('light');
            onChangeSubTab('rig');
          }}
          className={`py-2.5 px-1 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition-all active:scale-95 ${
            subTab === 'rig' ? 'mp-accent-btn' : 'text-[var(--text-secondary)]'
          }`}
        >
          <Wrench className="w-3.5 h-3.5 shrink-0" /> Takım
        </button>
        <button
          onClick={() => {
            triggerHaptic('light');
            onChangeSubTab('my_bait');
          }}
          className={`relative py-2.5 px-1 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition-all active:scale-95 ${
            subTab === 'my_bait'
              ? 'mp-accent-btn'
              : 'bg-emerald-500/12 text-emerald-200 border border-emerald-400/30'
          }`}
        >
          <Utensils className="w-3.5 h-3.5 shrink-0" /> Yemime Göre
        </button>
        <button
          onClick={() => {
            triggerHaptic('light');
            onChangeSubTab('knots');
          }}
          className={`py-2.5 px-1 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 transition-all active:scale-95 ${
            subTab === 'knots' ? 'mp-accent-btn' : 'text-[var(--text-secondary)]'
          }`}
        >
          <Link2 className="w-3.5 h-3.5 shrink-0" /> Düğüm (5)
        </button>
      </div>

      {/* REVERSE "ELİMDEKİ YEME GÖRE" ADVISOR SUB-TAB */}
      {subTab === 'my_bait' && baitMatch && hour && (
        <div className="space-y-3.5 animate-tab-in">
          <div className="mp-card p-3.5 space-y-3">
            <div>
              <h2 className="text-sm font-extrabold">Elimdeki Yeme & Zemine Göre Tahmin</h2>
              <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                Yanında olan yemi ve kıyı zeminini seç; canlı havayla eşleştirip çıkabilecek balıkları bulalım.
              </p>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <label className="text-[11px] text-[var(--text-secondary)] font-semibold block mb-1">
                  1. Elindeki Yem / Sahte
                </label>
                <select
                  value={pickedBaitId}
                  onChange={(e) => {
                    triggerHaptic('light');
                    const nextId = e.target.value;
                    setPickedBaitId(nextId);
                    const opt = USER_BAIT_OPTIONS.find((b) => b.id === nextId);
                    if (opt) setPickedGearStyle(opt.preferredStyle);
                  }}
                  className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2.5 text-white font-semibold"
                >
                  {USER_BAIT_OPTIONS.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="text-[11px] text-[var(--text-secondary)] font-semibold block mb-1">
                    2. Dip Zemini
                  </label>
                  <select
                    value={pickedSubstrate}
                    onChange={(e) => {
                      triggerHaptic('light');
                      setPickedSubstrate(e.target.value as SubstrateType);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-white"
                  >
                    {Object.entries(SUBSTRATE_LABELS).map(([k, lbl]) => (
                      <option key={k} value={k}>
                        {lbl}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-[11px] text-[var(--text-secondary)] font-semibold block mb-1">
                    3. Olta Stili
                  </label>
                  <select
                    value={pickedGearStyle}
                    onChange={(e) => {
                      triggerHaptic('light');
                      setPickedGearStyle(e.target.value as FishingStyle);
                    }}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-2 text-white"
                  >
                    <option value="shore_bait">Kıyı Yemli / 3’lü Dip</option>
                    <option value="spin">Spin / At-Çek</option>
                    <option value="lrf">LRF (Hafif)</option>
                  </select>
                </div>
              </div>
            </div>
          </div>

          {/* Dynamic Bait & Substrate Strategy Box */}
          <div className="mp-card p-3.5 border-[var(--border-accent)] space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-bold text-[var(--accent)]">Önerilen Ağırlık</span>
              <span className="font-extrabold text-sm">{baitMatch.generalWeightText}</span>
            </div>
            <p className="text-slate-200 leading-relaxed">{baitMatch.tacticalSummary}</p>
          </div>

          {/* Ranked Species Matching This Exact Bait */}
          <div className="space-y-2">
            <div className="text-[11px] uppercase tracking-wider text-[var(--text-secondary)] font-bold px-1">
              Bu Yem & Zeminde En Yüksek Şanslı Türler ({activeDay.shortLabel} {hour.time.slice(11, 16)})
            </div>

            {baitMatch.matches.length === 0 ? (
              <div className="mp-card p-4 text-xs text-[var(--text-secondary)] text-center">
                Bu yem seçili deniz havzasındaki kıyı türleriyle düşük eşleşiyor; başka bir yem veya stil dene.
              </div>
            ) : (
              baitMatch.matches.map((m, idx) => (
                <button
                  key={m.species.id}
                  onClick={() => {
                    triggerHaptic('light');
                    onSelectSpeciesId(m.species.id);
                    onChangeSubTab('rig');
                  }}
                  className={`w-full mp-card p-3 text-left flex items-center justify-between gap-2 active:scale-[0.99] transition-transform ${
                    m.isClosedToday ? 'border-rose-500/40 bg-rose-950/20' : ''
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-[var(--accent)]">#{idx + 1}</span>
                      <span className="font-bold text-sm truncate">{m.species.nameTr}</span>
                      {m.substrateMatch && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 flex items-center gap-0.5">
                          <CheckCircle2 className="w-2.5 h-2.5" /> Zemin uyumlu
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      Yem uyumu %{m.baitFitPct} • {m.recommendedWeight}
                      {m.isClosedToday ? ' • AV YASAĞI!' : ''}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-lg font-black text-emerald-400">%{m.matchScore}</div>
                    <div className="text-[10px] text-[var(--accent)]">Takım →</div>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* OFFLINE KNOT GUIDE SUB-TAB */}
      {subTab === 'knots' && (
        <div className="space-y-3 animate-tab-in">
          <div className="mp-card-soft px-3.5 py-2.5 text-xs text-[var(--text-secondary)]">
            Kıyıda internet çekmese bile açık kalır. Gece karanlığında 4 adımda en sağlam düğümler:
          </div>

          {FISHING_KNOTS.map((knot) => (
            <div key={knot.id} className="mp-card p-3.5 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold">{knot.name}</h3>
                  <p className="text-[11px] text-[var(--text-secondary)]">{knot.subtitle}</p>
                </div>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/18 text-emerald-300 shrink-0">
                  Güç {knot.strengthPct}
                </span>
              </div>

              {/* Inline Vector Diagram */}
              <div className="mp-card-soft px-2 py-1.5">
                <KnotDiagram knotId={knot.id} />
              </div>

              <div className="text-[11px] text-[var(--accent)] font-semibold">
                Kullanım: {knot.bestFor}
              </div>

              <ol className="space-y-1.5 text-xs text-slate-200 list-decimal list-inside">
                {knot.steps.map((st, idx) => (
                  <li key={idx} className="leading-relaxed">
                    {st}
                  </li>
                ))}
              </ol>

              <div className="text-[11px] text-amber-300/90 bg-amber-950/35 border border-amber-500/25 rounded-xl px-2.5 py-1.5">
                💡 {knot.tip}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* RIG & BAIT ADVISOR SUB-TAB */}
      {subTab === 'rig' && advice && hour && (
        <div className="space-y-3.5 animate-tab-in">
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
                    onClick={() => {
                      triggerHaptic('light');
                      onSelectSpeciesId(sp.id);
                    }}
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
                  onClick={() => {
                    triggerHaptic('light');
                    setSelectedStyle(st);
                  }}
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

          {activeSpecies.cautionNote && (
            <div className="rounded-2xl bg-amber-950/45 border border-amber-500/45 p-3 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <span>{activeSpecies.cautionNote}</span>
            </div>
          )}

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

          <div className="mp-card p-3.5">
            <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--accent)] mb-1.5">
              <Compass className="w-4 h-4" />
              <span>Saha İpucu</span>
            </div>
            <p className="text-xs leading-relaxed opacity-95">{advice.tacticalNote}</p>
          </div>
        </div>
      )}
    </div>
  );
};
