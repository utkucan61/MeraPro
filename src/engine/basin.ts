import type { BasinId, WaterMode } from '../types/index.ts';

export const BASIN_LABELS: Record<BasinId, string> = {
  black_sea: 'Karadeniz',
  marmara_bosphorus: 'Marmara & Boğazlar',
  aegean: 'Ege Denizi',
  mediterranean: 'Akdeniz',
  freshwater: 'Tatlı Su / İç Su',
};

/**
 * Classifies coordinates across Turkey & surrounding waters into the most accurate
 * marine basin or freshwater category.
 */
export function detectBasin(
  lat: number,
  lon: number,
  waterMode: WaterMode = 'auto',
  hasMarineData: boolean = true
): BasinId {
  if (waterMode === 'freshwater') return 'freshwater';
  if (waterMode === 'auto' && !hasMarineData) return 'freshwater';

  // Sea of Marmara, Istanbul Bosphorus & Dardanelles (Çanakkale Boğazı)
  if (lat >= 39.95 && lat <= 41.24 && lon >= 26.25 && lon <= 30.05) {
    // Northern Black Sea coast near Şile / Riva / Kilyos above Bosphorus exit
    if (lat > 41.18 && (lon < 29.0 || lon > 29.18)) {
      return 'black_sea';
    }
    // Saros Bay north-west edge belongs to Aegean
    if (lon < 26.75 && lat > 40.42) {
      return 'aegean';
    }
    return 'marmara_bosphorus';
  }

  // Black Sea (north of Marmara / Anatolia)
  if (lat >= 40.85 && lon >= 27.5) {
    return 'black_sea';
  }

  // Mediterranean (south coast from Marmaris/Fethiye eastwards to Hatay/İskenderun)
  if (lat < 36.88) {
    return 'mediterranean';
  }
  if (lat < 37.35 && lon >= 28.55) {
    return 'mediterranean';
  }

  // Aegean Sea (west coast from Saros / Gökçeada down to Datça / Bodrum)
  if (lon < 28.65 && lat >= 36.6 && lat <= 40.85) {
    return 'aegean';
  }

  // Fallback for far inland Anatolia when user forced marine mode
  if (lat >= 40.3) return 'black_sea';
  if (lon < 29.5) return 'aegean';
  return 'mediterranean';
}

/**
 * Converts meteorological wind direction (degrees FROM which wind blows: 0=N, 90=E)
 * into traditional Turkish sailor/angler wind rose names.
 */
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

export function formatCompassArrow(deg: number): string {
  const arrows = ['↓', '↙', '←', '↖', '↑', '↗', '→', '↘'];
  const idx = Math.round((((deg % 360) + 360) % 360) / 45) % 8;
  return arrows[idx];
}
