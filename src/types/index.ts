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
  | 'choppy_preferred' // örn. Levrek havası
  | 'light_moderate'
  | 'calm_preferred'
  | 'current_lover';

export interface Spot {
  id: string;
  name: string;
  regionLabel: string;
  lat: number;
  lon: number;
  basin?: BasinId;
  waterMode?: WaterMode;
  knownDepthM?: number | null;
  substrate?: SubstrateType;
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
  moonIllumination: number; // 0..100
  moonAgeDays: number; // 0..29.53
  moonPhaseName: string;
  moonPhaseEmoji: string;
  periods: SolunarPeriod[];
  dayRating: number; // 0..100 baseline solunar quality
}

export interface ScoreFactor {
  label: string;
  detail: string;
  impact: 'positive' | 'neutral' | 'negative';
  points: number; // contribution delta for transparency
}

export interface HourlyCondition {
  time: string;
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
  moonIllumination: number;
  moonPhaseName: string;
  // Scores
  overallScore: number; // 0..100
  ratingLabel: string;
  factors: ScoreFactor[];
  safetyWarnings: string[];
}

export interface LegalRule {
  minSizeCm: number | null; // null = Tebliğde özel boy sınırı yok
  vicdaniMinCm?: number; // Etik önerilen boy
  dailyLimitText: string; // örn. "Toplam 5 kg" veya "En fazla 3 adet"
  closedSeason?: {
    startMonth: number; // 1..12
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
  baseWeightGr: [number, number]; // min..max in calm water
  rigType: string;
  lureSizeCm?: string;
  tip: string;
}

export interface SpeciesProfile {
  id: string;
  nameTr: string;
  latinName: string;
  category: 'marine' | 'freshwater';
  basins: Partial<Record<BasinId, number>>; // 0..1 habitat presence weight per basin
  /** 12-month seasonal availability/migration multiplier (index 0=Jan..11=Dec), values 0..1 */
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
}

export interface SpeciesPrediction {
  species: SpeciesProfile;
  score: number; // 0..100 for selected hour
  presencePct: number; // 0..100 seasonal+basin+temp+depth presence probability
  bestHourToday: { time: string; score: number };
  reasons: ScoreFactor[];
  isClosedToday: boolean;
  closedReason?: string;
  personalAdjustment: number; // from user catch log calibration (-12..+12)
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

export interface CatchEntry {
  id: string;
  timestamp: number;
  dateStr: string;
  spotId: string;
  spotName: string;
  lat: number;
  lon: number;
  basin: BasinId;
  speciesId: string; // 'blank' for boş av (no catch)
  speciesName: string;
  count: number;
  maxLengthCm?: number;
  style: FishingStyle;
  baitOrLure: string;
  notes?: string;
  // Auto-captured environment snapshot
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

export interface ForecastBundle {
  spot: Spot;
  basin: BasinId;
  isFreshwater: boolean;
  depthM: number | null;
  fetchedAt: number;
  fromCache: boolean;
  hours: HourlyCondition[];
  solunarToday: SolunarDay;
  solunarTomorrow: SolunarDay;
  bestWindowToday: {
    startTime: string;
    endTime: string;
    peakScore: number;
    summary: string;
  };
  speciesRanking: SpeciesPrediction[];
}
