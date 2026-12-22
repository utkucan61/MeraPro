export type BasinId =
  | 'black_sea'
  | 'marmara_bosphorus'
  | 'aegean'
  | 'mediterranean'
  | 'freshwater';

export type WaterMode = 'auto' | 'marine' | 'freshwater';

export type FishingStyle = 'shore_bait' | 'spin' | 'lrf' | 'boat_jig';

export type SubstrateType = 'rocky' | 'sandy' | 'mixed' | 'weedy' | 'deep_drop' | 'muddy';

export type LightPreference =
  | 'dawn_dusk'
  | 'night'
  | 'day'
  | 'dawn_dusk_night'
  | 'all_day';

export type PressurePreference =
  | 'falling_strong'
  | 'falling_or_stable'
  | 'stable_high'
  | 'tolerant';

export type WindWavePreference =
  | 'choppy_preferred'
  | 'light_moderate'
  | 'calm_preferred'
  | 'current_lover';

export type AppTheme = 'ocean' | 'aegean' | 'dawn' | 'night';

export interface Spot {
  id: string;
  name: string;
  regionLabel: string;
  lat: number;
  lon: number;
  basin?: BasinId;
  waterMode?: WaterMode;
  knownDepthM?: number | null;
  /** User-measured real spot depth (overrides coarse 450m satellite grid) */
  userDepthM?: number | null;
  substrate?: SubstrateType;
  /** Optional compressed JPEG thumbnail taken by the user at the beach/pier */
  photoDataUrl?: string;
  notes?: string;
  isFavorite?: boolean;
  createdAt?: string;
}

export interface WeatherHour {
  time: string; // ISO local time string e.g. "2026-12-22T14:00"
  timestamp: number;
  airTempC: number;
  pressureHpa: number;
  windSpeedKmh: number;
  windGustKmh: number;
  windDirDeg: number;
  cloudCoverPct: number;
  precipMm: number;
  weatherCode: number;
}

export interface MarineHour {
  time: string;
  sstC: number | null;
  waveHeightM: number | null;
  waveDirDeg: number | null;
  wavePeriodS: number | null;
  currentSpeedMs: number | null;
  currentDirDeg: number | null;
  seaLevelM: number | null;
}

export interface SolunarPeriod {
  type: 'major' | 'minor';
  label: string;
  start: Date;
  peak: Date;
  end: Date;
}

export interface SolunarDay {
  dateStr: string;
  sunrise: Date | null;
  sunset: Date | null;
  civilDawn: Date | null;
  civilDusk: Date | null;
  moonrise: Date | null;
  moonset: Date | null;
  moonTransit: Date | null;
  moonNadir: Date | null;
  moonIllumination: number;
  moonAgeDays: number;
  moonPhaseName: string;
  moonPhaseEmoji: string;
  periods: SolunarPeriod[];
  dayRating: number;
}

export interface ScoreFactor {
  label: string;
  detail: string;
  impact: 'positive' | 'neutral' | 'negative';
  points: number;
}

export interface CoastalWindEffect {
  relation: 'onshore' | 'offshore' | 'cross';
  label: string;
  castingNote: string;
}

export interface HourlyCondition {
  time: string;
  dateStr: string; // YYYY-MM-DD
  timestamp: number;
  hourOfDay: number;
  // Weather
  airTempC: number;
  pressureHpa: number;
  pressureDelta3h: number;
  pressureDelta6h: number;
  pressureTrendLabel: string;
  windSpeedKmh: number;
  windGustKmh: number;
  windDirDeg: number;
  windRoseTr: string;
  coastalWind: CoastalWindEffect;
  cloudCoverPct: number;
  precipMm: number;
  // Water / Marine
  isFreshwater: boolean;
  waterTempC: number;
  waterTempEstimated: boolean;
  waterTempDelta24h: number;
  waveHeightM: number | null;
  wavePeriodS: number | null;
  waveDirDeg: number | null;
  currentSpeedMs: number | null;
  currentDirDeg: number | null;
  seaLevelM: number | null;
  seaLevelDelta3h: number | null;
  seaLevelTrendLabel: string;
  // Astronomy
  sunAltitudeDeg: number;
  isDaylight: boolean;
  isGoldenHour: boolean;
  isTwilight: boolean;
  solunarWindow: 'major' | 'minor' | 'none';
  solunarForce: number; // continuous 0..1 gravitational pull
  moonIllumination: number;
  moonPhaseName: string;
  // Scores
  overallScore: number; // 0..100
  ratingLabel: string;
  factors: ScoreFactor[];
  safetyWarnings: string[];
}

export interface LegalRule {
  minSizeCm: number | null;
  vicdaniMinCm?: number;
  dailyLimitText: string;
  closedSeason?: {
    startMonth: number;
    startDay: number;
    endMonth: number;
    endDay: number;
    note: string;
  }[];
  prohibited?: boolean;
  sourceNote: string;
}

export interface RigSpec {
  style: FishingStyle;
  rodLength: string;
  rodCastingGr: string;
  reelSize: string;
  mainLine: string;
  leaderLine: string;
  hookSpec: string;
  baseWeightGr: [number, number];
  rigType: string;
  lureSizeCm?: string;
  tip: string;
}

export interface SpeciesProfile {
  id: string;
  nameTr: string;
  latinName: string;
  category: 'marine' | 'freshwater';
  /** True if species is primarily caught by boat/offshore and hidden in default Shore Mode */
  boatPrimary?: boolean;
  /** Basin presence for shore fishing (0..1) */
  basins: Partial<Record<BasinId, number>>;
  /** 12-month seasonal availability/migration multiplier (0=Jan..11=Dec) */
  monthlyWeight: [
    number, number, number, number, number, number,
    number, number, number, number, number, number
  ];
  /** Optimal water temperature (°C): [minActive, optLow, optHigh, maxActive] */
  tempRangeC: [number, number, number, number];
  /** Preferred water depth in meters: [minM, optLowM, optHighM, maxM] */
  depthRangeM: [number, number, number, number];
  substrates: SubstrateType[];
  lightPref: LightPreference;
  pressurePref: PressurePreference;
  windWavePref: WindWavePreference;
  moonPref: 'new_full' | 'bright_night' | 'dark_night' | 'neutral';
  naturalBaits: {
    name: string;
    effectiveness: 'Çok Yüksek' | 'Yüksek' | 'Orta';
    tip: string;
  }[];
  lureColors: {
    clearDay: string[];
    overcastOrMurky: string[];
    nightOrDawn: string[];
  };
  styles: RigSpec[];
  legal: LegalRule;
  shortBehaviorNote: string;
  cautionNote?: string;
}

export interface ActiveTimeWindow {
  startHour: string; // e.g. "06:00"
  endHour: string; // e.g. "08:00"
  peakScore: number;
}

export interface SpeciesPrediction {
  species: SpeciesProfile;
  score: number; // 0..100 for selected hour
  dayPeakScore: number; // max score on selected day
  presencePct: number; // 0..100 seasonal+basin+temp+depth presence
  activeWindows: ActiveTimeWindow[];
  hourlyScores: { hourOfDay: number; time: string; score: number }[];
  reasons: ScoreFactor[];
  isClosedToday: boolean;
  closedReason?: string;
  personalAdjustment: number;
}

export interface DynamicRigAdvice {
  species: SpeciesProfile;
  spec: RigSpec;
  recommendedWeightText: string;
  weightReason: string;
  recommendedLureColors: string[];
  colorReason: string;
  waterClarityGuess: string;
  naturalBaits: SpeciesProfile['naturalBaits'];
  tacticalNote: string;
  isClosedToday: boolean;
  closedReason?: string;
}

export interface DayPlanBriefing {
  dateStr: string;
  dayLabel: string;
  verdict: 'excellent' | 'good' | 'fair' | 'risky';
  verdictTitle: string;
  avgScore: number;
  peakScore: number;
  bestWindowsText: string;
  avoidText: string | null;
  summaryParagraph: string;
  windAndSeaNote: string;
  gearChecklist: string[];
  topTargets: string[];
}

export interface CatchEntry {
  id: string;
  timestamp: number;
  dateStr: string;
  spotId: string;
  spotName: string;
  lat: number;
  lon: number;
  basin: BasinId;
  speciesId: string;
  speciesName: string;
  count: number;
  maxLengthCm?: number;
  style: FishingStyle;
  baitOrLure: string;
  notes?: string;
  env: {
    pressureHpa: number;
    pressureDelta3h: number;
    windSpeedKmh: number;
    windRoseTr: string;
    waterTempC: number;
    waveHeightM: number | null;
    solunarWindow: 'major' | 'minor' | 'none';
    moonIllumination: number;
    hourOfDay: number;
  };
}

export interface DayGroup {
  dateStr: string;
  shortLabel: string; // Bugün, Yarın, Çar, Per
  fullLabel: string; // 23 Ara Salı
  hours: HourlyCondition[];
  solunar: SolunarDay;
  bestWindow: {
    startTime: string;
    endTime: string;
    peakScore: number;
    summary: string;
  };
}

export interface ForecastBundle {
  spot: Spot;
  basin: BasinId;
  isFreshwater: boolean;
  depthM: number | null;
  fetchedAt: number;
  fromCache: boolean;
  hours: HourlyCondition[];
  days: DayGroup[];
  solunarByDate: Record<string, SolunarDay>;
}
