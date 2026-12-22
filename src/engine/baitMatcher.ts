import { SPECIES_DATABASE, isSpeciesClosedOnDate } from '../data/species.ts';
import type {
  BasinId,
  CatchEntry,
  FishingStyle,
  HourlyCondition,
  SpeciesProfile,
  SubstrateType,
} from '../types/index.ts';
import { buildDynamicRigAdvice } from './rigAdvisor.ts';
import { scoreSpeciesAtHour } from './scoring.ts';

export interface UserBaitOption {
  id: string;
  label: string;
  shortDesc: string;
  preferredStyle: FishingStyle;
  /** Species compatibility weights (0..1) based on real Turkish shore fishing effectiveness */
  speciesAffinities: Record<string, number>;
  prepTip: string;
}

export const SUBSTRATE_LABELS: Record<SubstrateType, string> = {
  sandy: 'Kumluk / Kumsal',
  rocky: 'Taşlık / Kayalık',
  mixed: 'Karışık (Kum + Taş)',
  weedy: 'Yosunlu / Erişte',
  muddy: 'Çamurlu / Dere Ağzı',
  deep_drop: 'Derin Burun / Mendirek',
};

export const USER_BAIT_OPTIONS: UserBaitOption[] = [
  {
    id: 'chicken_heart_liver',
    label: 'Tuzlu Tavuk Ciğeri / Yüreği',
    shortDesc: 'Küp kesilmiş, tuzlanmış tavuk yüreği ve ciğeri',
    preferredStyle: 'shore_bait',
    speciesAffinities: {
      istavrit: 0.9,
      iskorpit: 0.95,
      barbun: 0.85,
      minekop: 0.82,
      mirmir: 0.78,
      karagoz: 0.8,
      kefal: 0.72,
      ispari: 0.88,
      levrek: 0.55,
      cipura: 0.65,
      yayin: 0.95,
      sazan: 0.45,
      perch: 0.6,
    },
    prepTip:
      'Sert olan tavuk yüreğini en alt iğneye tak (iğneden kolay düşmez). Yumuşak ciğeri ince yem lastiği/ipiyle 2–3 tur sar ki atışta fırlamasın; kumlukta her 5–10 dk’da kurşunu 1–2 m çekip kum kaldır.',
  },
  {
    id: 'chicken_breast',
    label: 'Tuzlu Tavuk Göğsü',
    shortDesc: 'İnce şerit veya küp tavuk göğsü',
    preferredStyle: 'shore_bait',
    speciesAffinities: {
      istavrit: 0.92,
      iskorpit: 0.92,
      ispari: 0.88,
      karagoz: 0.78,
      barbun: 0.75,
      mirmir: 0.72,
      cipura: 0.65,
      kefal: 0.65,
      mezgit: 0.95,
    },
    prepTip:
      'Tuzlanıp suyu çekilmiş şerit tavuk göğsü iğneye 2 kez saplanınca dalgada dağılmaz. Küçük vuruşları kesmek için şeridi ince ama uzun kes.',
  },
  {
    id: 'boru_kurdu',
    label: 'Boru Kurdu / Kum Kurdu',
    shortDesc: 'Kıyı yemli avının en yüksek kokulu yemi',
    preferredStyle: 'shore_bait',
    speciesAffinities: {
      mirmir: 1.0,
      minekop: 1.0,
      barbun: 0.98,
      cipura: 0.92,
      eskina: 0.92,
      karagoz: 0.88,
      levrek: 0.84,
      kefal: 0.82,
      ispari: 0.85,
      iskorpit: 0.75,
    },
    prepTip:
      'Kurt iğnesiyle (borudan) tek parça geçirip fosforlu baş kısmını iğne ucunda bırak; suyun içinde koku izi 30 saniyede yayılır.',
  },
  {
    id: 'teke_karides',
    label: 'Canlı Teke / Karides',
    shortDesc: 'Kayalık ve köpüklü kıyıların vazgeçilmezi',
    preferredStyle: 'shore_bait',
    speciesAffinities: {
      eskina: 1.0,
      levrek: 1.0,
      karagoz: 0.98,
      minekop: 0.9,
      cipura: 0.88,
      mirmir: 0.85,
      ispari: 0.92,
      iskorpit: 0.9,
      barbun: 0.86,
      istavrit: 0.78,
      mercan: 0.95,
    },
    prepTip:
      'Canlı tekeyi kuyruğunun 2. boğumundan (koyu damara değmeden) geçir; şamandıralı takımla gece ve şafakta harikalar yaratır.',
  },
  {
    id: 'sulunez_midye',
    label: 'Sülünez / Midye / Mamun',
    shortDesc: 'Kabuklu yemler (Çipura, Mırmır, Karagöz)',
    preferredStyle: 'shore_bait',
    speciesAffinities: {
      cipura: 1.0,
      mirmir: 0.94,
      karagoz: 0.92,
      minekop: 0.88,
      levrek: 0.8,
      ispari: 0.9,
      kefal: 0.75,
      barbun: 0.78,
    },
    prepTip:
      'Sülünez ve midyeyi ince yem ipiyle sararak sabitle; iri çipura ve karagöz için kabuklu veya yarı kabuklu sunum küçük balıkları eler.',
  },
  {
    id: 'hamsi_istavrit_fileto',
    label: 'Taze Hamsi / İstavrit Fileto',
    shortDesc: 'Avcı balık yemli avı (Lüfer, İskorpit, Zargana)',
    preferredStyle: 'shore_bait',
    speciesAffinities: {
      lufer: 1.0,
      zargana: 0.95,
      iskorpit: 0.95,
      levrek: 0.78,
      kalkan: 0.98,
      mezgit: 0.92,
      barakuda: 0.75,
    },
    prepTip:
      'Parlak gümüş derisi dışta kalacak şekilde hırsızlı takıma tak. Hamsi yumuşaktır, mutlaka yem ipiyle sararak at.',
  },
  {
    id: 'spin_lure',
    label: 'Spin Maket / Metal Kaşık / Jig',
    shortDesc: 'At-çek suni yemler (9–16 cm maket, kaşık, jig)',
    preferredStyle: 'spin',
    speciesAffinities: {
      levrek: 1.0,
      lufer: 0.98,
      barakuda: 0.98,
      kalamar: 0.9,
      turna: 1.0,
      sudak: 0.95,
      perch: 0.9,
      palamut: 0.95,
    },
    prepTip:
      'Hava kapalı veya geceyse beyaz/limon/pembe; güneşli berrak suda doğal gümüş/sardalya desenlerini seç.',
  },
  {
    id: 'lrf_silikon',
    label: 'LRF Kokulu Silikon / Mikro Jig',
    shortDesc: '1–8 gr hafif kıyı avı (İsome, Aji silikon, 3–7 gr jig)',
    preferredStyle: 'lrf',
    speciesAffinities: {
      istavrit: 1.0,
      ispari: 0.98,
      iskorpit: 0.98,
      eskina: 0.9,
      karagoz: 0.88,
      mirmir: 0.88,
      levrek: 0.84,
      zargana: 0.85,
      perch: 0.98,
      kasna: 0.95,
      alabalik: 0.92,
    },
    prepTip:
      '2–3 kısa kamış tıkı + 2 saniye serbest süzülüş ver; vuruşların çoğu silikon dibe süzülürken gelir.',
  },
  {
    id: 'capari',
    label: 'Çapari (Yeşil / Beyaz / Mor)',
    shortDesc: 'Sürü balıkları (İstavrit, Tirsi)',
    preferredStyle: 'shore_bait',
    speciesAffinities: {
      istavrit: 1.0,
      palamut: 0.85,
    },
    prepTip:
      '6/2 Tebliğ gereği amatör takımda en fazla 6 iğne bulundur; kurşunu farklı saniyeler sayarak indirip sürünün derinliğini bul.',
  },
  {
    id: 'bread_corn',
    label: 'Ekmek / Hamur / Haşlanmış Mısır',
    shortDesc: 'Kefal, Sazan ve sakin kıyı avları',
    preferredStyle: 'shore_bait',
    speciesAffinities: {
      kefal: 1.0,
      sazan: 1.0,
      ispari: 0.78,
      kasna: 0.72,
    },
    prepTip:
      'Kefalde şeffaf ince beden + ekmek kırıntısı yemlemesi; sazanda haşlanmış mısır + hafif nokta yemleme verimi ikiye katlar.',
  },
];

export interface BaitMatchResult {
  species: SpeciesProfile;
  matchScore: number; // 0..98 combined live weather + bait + substrate score
  baitFitPct: number;
  substrateMatch: boolean;
  recommendedWeight: string;
  isClosedToday: boolean;
  closedReason?: string;
}

/**
 * Reverse-engineers the best target fish RIGHT NOW for what the angler physically has
 * in their bucket (bait + bottom substrate + fishing style) combined with live weather!
 */
export function matchSpeciesToUserGear(
  baitId: string,
  substrate: SubstrateType,
  style: FishingStyle,
  hour: HourlyCondition,
  basin: BasinId,
  depthM: number | null,
  catchLog: CatchEntry[],
  includeBoatSpecies = false
): {
  bait: UserBaitOption;
  matches: BaitMatchResult[];
  generalWeightText: string;
  tacticalSummary: string;
} {
  const bait =
    USER_BAIT_OPTIONS.find((b) => b.id === baitId) ?? USER_BAIT_OPTIONS[0];
  const targetDate = new Date(hour.timestamp);

  const candidates = SPECIES_DATABASE.filter((sp) => {
    if (!includeBoatSpecies && sp.boatPrimary) return false;
    return (sp.basins[basin] ?? 0) >= 0.15;
  });

  const matches: BaitMatchResult[] = candidates
    .map((species) => {
      const baitAff = bait.speciesAffinities[species.id] ?? 0.18;
      const envScore = scoreSpeciesAtHour(
        species,
        hour,
        basin,
        depthM,
        catchLog,
        substrate
      );
      const substrateMatch = species.substrates.includes(substrate);
      const subBonus = substrateMatch ? 8 : -8;
      const raw = envScore.score * 0.52 + baitAff * 46 + subBonus;
      const matchScore = Math.max(5, Math.min(96, Math.round(raw)));

      const adv = buildDynamicRigAdvice(species, style, hour, depthM);
      const legal = isSpeciesClosedOnDate(species, targetDate);

      return {
        species,
        matchScore,
        baitFitPct: Math.round(baitAff * 100),
        substrateMatch,
        recommendedWeight: adv.recommendedWeightText,
        isClosedToday: legal.closed,
        closedReason: legal.note,
      };
    })
    .filter((m) => m.baitFitPct >= 40)
    .sort((a, b) => {
      if (a.isClosedToday !== b.isClosedToday) return a.isClosedToday ? 1 : -1;
      return b.matchScore - a.matchScore;
    });

  const top = matches.find((m) => !m.isClosedToday);
  const generalWeightText = top ? top.recommendedWeight : '50 – 85 gr kurşun';

  const substrateTip =
    substrate === 'sandy'
      ? 'Kumluk zeminde takılma riski azdır; takımı 5–10 dk’da bir hafifçe sürükleyip kum kaldırmak balığı çağırır.'
      : substrate === 'rocky'
      ? 'Taşlık zeminde kurşun takılmasını azaltmak için şamandıralı takım veya tek iğneli hafif/zayıf köstekli kurşun bağla.'
      : substrate === 'weedy'
      ? 'Yosunlu zeminde yemin otların içine gömülmemesi için kösteğe ufak mantar veya şamandıra ekle.'
      : 'Karışık zeminde kum ile taşın birleştiği sınır çizgisi en verimli av hattıdır.';

  const tacticalSummary = `${bait.prepTip} ${substrateTip}`;

  return {
    bait,
    matches: matches.slice(0, 6),
    generalWeightText,
    tacticalSummary,
  };
}
