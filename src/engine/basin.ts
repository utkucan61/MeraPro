import type { BasinId, CoastalWindEffect, WaterMode } from '../types/index.ts';

export const BASIN_LABELS: Record<BasinId, string> = {
  black_sea: 'Karadeniz',
  marmara_bosphorus: 'Marmara & Boğazlar',
  aegean: 'Ege Denizi',
  mediterranean: 'Akdeniz',
  freshwater: 'Tatlı Su / İç Su',
};

export function detectBasin(
  lat: number,
  lon: number,
  waterMode: WaterMode = 'auto',
  hasMarineData: boolean = true
): BasinId {
  if (waterMode === 'freshwater') return 'freshwater';
  if (waterMode === 'auto' && !hasMarineData) return 'freshwater';

  // Sea of Marmara, Istanbul Bosphorus & Dardanelles
  if (lat >= 39.95 && lat <= 41.24 && lon >= 26.25 && lon <= 30.05) {
    if (lat > 41.18 && (lon < 29.0 || lon > 29.18)) {
      return 'black_sea';
    }
    if (lon < 26.75 && lat > 40.42) {
      return 'aegean';
    }
    return 'marmara_bosphorus';
  }

  // Black Sea
  if (lat >= 40.85 && lon >= 27.5) {
    return 'black_sea';
  }

  // Mediterranean
  if (lat < 36.88) {
    return 'mediterranean';
  }
  if (lat < 37.35 && lon >= 28.55) {
    return 'mediterranean';
  }

  // Aegean Sea
  if (lon < 28.65 && lat >= 36.6 && lat <= 40.85) {
    return 'aegean';
  }

  if (lat >= 40.3) return 'black_sea';
  if (lon < 29.5) return 'aegean';
  return 'mediterranean';
}

export function getTurkishWindRose(deg: number): {
  name: string;
  short: string;
  bearingNote: string;
} {
  const norm = ((deg % 360) + 360) % 360;
  if (norm >= 337.5 || norm < 22.5) {
    return { name: 'Yıldız', short: 'K', bearingNote: 'Kuzeyden' };
  }
  if (norm < 67.5) {
    return { name: 'Poyraz', short: 'KD', bearingNote: 'Kuzeydoğudan' };
  }
  if (norm < 112.5) {
    return { name: 'Gündoğusu', short: 'D', bearingNote: 'Doğudan' };
  }
  if (norm < 157.5) {
    return { name: 'Keşişleme', short: 'GD', bearingNote: 'Güneydoğudan' };
  }
  if (norm < 202.5) {
    return { name: 'Kıble', short: 'G', bearingNote: 'Güneyden' };
  }
  if (norm < 247.5) {
    return { name: 'Lodos', short: 'GB', bearingNote: 'Güneybatıdan' };
  }
  if (norm < 292.5) {
    return { name: 'Günbatısı', short: 'B', bearingNote: 'Batıdan' };
  }
  return { name: 'Karayel', short: 'KB', bearingNote: 'Kuzeybatıdan' };
}

/**
 * Computes how wind direction interacts with the dominant Turkish coastline orientation
 * for shore casting & wave buildup (onshore vs offshore vs crosswind).
 */
export function getCoastalWindEffect(
  windDirDeg: number,
  windSpeedKmh: number,
  basin: BasinId
): CoastalWindEffect {
  if (basin === 'freshwater') {
    return {
      relation: 'cross',
      label: windSpeedKmh <= 12 ? 'Sakin Göl Yüzeyi' : 'Oksijenli Çırpıntı',
      castingNote:
        windSpeedKmh <= 15
          ? 'Atış konforlu; rüzgârın vurduğu kıyı şeridinde yem balığı toplanır.'
          : 'Rüzgârı sırtına alan koyları seçmek atışı kolaylaştırır.',
    };
  }

  // Dominant sea-facing normal (direction FROM which wind blows onshore from sea to shore)
  // Karadeniz: North (0°), Akdeniz: South (180°), Ege: West (270°), Marmara: South-West (210°)
  const seaNormalDeg: Record<Exclude<BasinId, 'freshwater'>, number> = {
    black_sea: 0,
    mediterranean: 180,
    aegean: 270,
    marmara_bosphorus: 210,
  };

  const norm = ((windDirDeg % 360) + 360) % 360;
  const target = seaNormalDeg[basin];
  let diff = Math.abs(norm - target);
  if (diff > 180) diff = 360 - diff;

  if (diff <= 55) {
    return {
      relation: 'onshore',
      label: 'Denizden Kıyıya',
      castingNote:
        windSpeedKmh >= 24
          ? 'Rüzgâr yüzüne esiyor; dalga ve köpük artar, ağır kurşun gerekir.'
          : 'Hafif-orta deniz rüzgârı kıyıyı köpürtüp avcı balığı (levrek/karagöz) sokar.',
    };
  }
  if (diff >= 125) {
    return {
      relation: 'offshore',
      label: 'Karadan Denize',
      castingNote:
        windSpeedKmh >= 24
          ? 'Rüzgâr arkandan esiyor; atış mesafesi uzar ama su çekilebilir.'
          : 'Denizi yatıran rüzgâr; atış mesafesi ve kıyı konforu çok rahat.',
    };
  }
  return {
    relation: 'cross',
    label: 'Kıyıya Yan (Çapraz)',
    castingNote:
      windSpeedKmh >= 22
        ? 'Yan rüzgâr misinada karın yapabilir; kamış ucunu suya yakın tut.'
        : 'Hafif yan rüzgâr; atış ve aksiyon için dengeli koşul.',
  };
}

export function formatCompassArrow(deg: number): string {
  const arrows = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return arrows[idx];
}
