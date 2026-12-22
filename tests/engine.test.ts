import assert from 'node:assert/strict';
import { SPECIES_DATABASE, isSpeciesClosedOnDate } from '../src/data/species.ts';
import { detectBasin, getTurkishWindRose } from '../src/engine/basin.ts';
import { buildDynamicRigAdvice } from '../src/engine/rigAdvisor.ts';
import {
  buildHourlyConditions,
  findBestWindowToday,
  rankSpeciesForLocation,
} from '../src/engine/scoring.ts';
import { computeSolunarDay, formatHHMM, getSunAltitudeDeg } from '../src/engine/solunar.ts';
import type { CatchEntry, MarineHour, WeatherHour } from '../src/types/index.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

console.log('=== MeraPro Core Engine Verification ===');

// 1. Basin classification tests
test('Basin detection covers all 4 Turkish seas + freshwater accurately', () => {
  assert.equal(detectBasin(41.067, 29.045, 'auto', true), 'marmara_bosphorus'); // Arnavutköy
  assert.equal(detectBasin(40.181, 26.362, 'auto', true), 'marmara_bosphorus'); // Çanakkale
  assert.equal(detectBasin(41.183, 29.615, 'auto', true), 'black_sea'); // Şile
  assert.equal(detectBasin(41.028, 39.585, 'auto', true), 'black_sea'); // Trabzon
  assert.equal(detectBasin(38.368, 26.764, 'auto', true), 'aegean'); // Urla
  assert.equal(detectBasin(37.243, 27.589, 'auto', true), 'aegean'); // Bodrum
  assert.equal(detectBasin(36.197, 29.637, 'auto', true), 'mediterranean'); // Kaş
  assert.equal(detectBasin(36.306, 33.892, 'auto', true), 'mediterranean'); // Mersin
  assert.equal(detectBasin(40.715, 30.265, 'auto', false), 'freshwater'); // Sapanca (no marine data)
  assert.equal(detectBasin(41.067, 29.045, 'freshwater', true), 'freshwater'); // manual override
});

// 2. Turkish wind rose names
test('Turkish wind rose maps compass degrees properly', () => {
  assert.equal(getTurkishWindRose(0).name, 'Yıldız');
  assert.equal(getTurkishWindRose(45).name, 'Poyraz');
  assert.equal(getTurkishWindRose(90).name, 'Gündoğusu');
  assert.equal(getTurkishWindRose(135).name, 'Keşişleme');
  assert.equal(getTurkishWindRose(180).name, 'Kıble');
  assert.equal(getTurkishWindRose(225).name, 'Lodos');
  assert.equal(getTurkishWindRose(270).name, 'Günbatısı');
  assert.equal(getTurkishWindRose(315).name, 'Karayel');
});

// 3. Solunar astronomical sanity check (Istanbul Winter Solstice Dec 22, 2026)
test('Solunar sunrise/sunset & moon periods for Istanbul (Dec 22, 2026)', () => {
  const sol = computeSolunarDay(new Date(2026, 11, 22, 12, 0), 41.01, 28.97);
  assert.ok(sol.sunrise !== null, 'Sunrise must exist');
  assert.ok(sol.sunset !== null, 'Sunset must exist');
  // In Istanbul UTC+3 on Dec 22, sunrise ~08:27, sunset ~17:38 (day length ~9h10m)
  const dayLengthHrs = (sol.sunset!.getTime() - sol.sunrise!.getTime()) / 3600000;
  assert.ok(
    dayLengthHrs > 8.8 && dayLengthHrs < 9.5,
    `Expected ~9.2h winter day length, got ${dayLengthHrs.toFixed(2)}h (${formatHHMM(sol.sunrise)} - ${formatHHMM(sol.sunset)})`
  );
  assert.ok(sol.periods.length >= 2, `Expected >=2 solunar periods, got ${sol.periods.length}`);
  assert.ok(sol.moonIllumination >= 0 && sol.moonIllumination <= 100);
  // Noon sun altitude in Istanbul on winter solstice should be ~25.5 deg
  const noonAlt = getSunAltitudeDeg(new Date('2026-12-22T10:03:00Z'), 41.01, 28.97);
  assert.ok(noonAlt > 24 && noonAlt < 27.5, `Expected ~25.5° winter solstice noon alt, got ${noonAlt.toFixed(2)}°`);
});

// 4. Legal 6/2 Tebliğ closed season checks
test('6/2 Tebliğ closed season checks work including cross-year Turna ban', () => {
  const turna = SPECIES_DATABASE.find((s) => s.id === 'turna')!;
  const palamut = SPECIES_DATABASE.find((s) => s.id === 'palamut')!;
  const kalkan = SPECIES_DATABASE.find((s) => s.id === 'kalkan')!;
  const levrek = SPECIES_DATABASE.find((s) => s.id === 'levrek')!;

  assert.equal(isSpeciesClosedOnDate(turna, new Date(2026, 11, 22)).closed, true); // Dec 22 -> banned
  assert.equal(isSpeciesClosedOnDate(turna, new Date(2026, 1, 15)).closed, true); // Feb 15 -> banned
  assert.equal(isSpeciesClosedOnDate(turna, new Date(2026, 4, 10)).closed, false); // May 10 -> open

  assert.equal(isSpeciesClosedOnDate(palamut, new Date(2026, 5, 1)).closed, true); // Jun 1 -> banned
  assert.equal(isSpeciesClosedOnDate(palamut, new Date(2026, 8, 20)).closed, false); // Sep 20 -> open

  assert.equal(isSpeciesClosedOnDate(kalkan, new Date(2026, 4, 20)).closed, true); // May 20 -> banned
  assert.equal(isSpeciesClosedOnDate(kalkan, new Date(2026, 10, 10)).closed, false); // Nov 10 -> open

  assert.equal(isSpeciesClosedOnDate(levrek, new Date(2026, 6, 15)).closed, false);
});

// Helper to synthesize realistic hourly weather & marine timeline
function makeSeries(opts: {
  startIso: string;
  hours: number;
  basePressure: number;
  pressureSlopePerHr: number;
  windKmh: number;
  sstC: number | null;
  waveM: number | null;
  currentMs: number | null;
  cloudPct: number;
}): { weather: WeatherHour[]; marine: MarineHour[] } {
  const startMs = new Date(opts.startIso).getTime();
  const weather: WeatherHour[] = [];
  const marine: MarineHour[] = [];
  for (let i = 0; i < opts.hours; i++) {
    const t = new Date(startMs + i * 3600000);
    const y = t.getFullYear();
    const m = String(t.getMonth() + 1).padStart(2, '0');
    const d = String(t.getDate()).padStart(2, '0');
    const h = String(t.getHours()).padStart(2, '0');
    const iso = `${y}-${m}-${d}T${h}:00`;
    weather.push({
      time: iso,
      timestamp: t.getTime(),
      airTempC: 16,
      pressureHpa: opts.basePressure + i * opts.pressureSlopePerHr,
      windSpeedKmh: opts.windKmh,
      windGustKmh: opts.windKmh * 1.35,
      windDirDeg: 45, // Poyraz
      cloudCoverPct: opts.cloudPct,
      precipMm: 0,
      weatherCode: 2,
    });
    marine.push({
      time: iso,
      sstC: opts.sstC,
      waveHeightM: opts.waveM,
      waveDirDeg: 45,
      wavePeriodS: 4.5,
      currentSpeedMs: opts.currentMs,
      currentDirDeg: 180,
      seaLevelM: 0.1 + 0.08 * Math.sin(i / 4),
    });
  }
  return { weather, marine };
}

// 5. Pressure trend scoring: Falling pressure beats rapid post-frontal spike
test('Barometric falling pressure scores significantly higher than post-frontal spike', () => {
  const nowMs = new Date('2026-10-15T17:00:00+03:00').getTime();
  const falling = makeSeries({
    startIso: '2026-10-13T00:00:00+03:00',
    hours: 120,
    basePressure: 1020,
    pressureSlopePerHr: -0.35, // ~-1.05 hPa / 3h ideal drop
    windKmh: 16,
    sstC: 18.0,
    waveM: 0.5,
    currentMs: 0.45,
    cloudPct: 50,
  });
  const spiking = makeSeries({
    startIso: '2026-10-13T00:00:00+03:00',
    hours: 120,
    basePressure: 1002,
    pressureSlopePerHr: 0.9, // +2.7 hPa / 3h post-cold-front jump
    windKmh: 16,
    sstC: 18.0,
    waveM: 0.5,
    currentMs: 0.45,
    cloudPct: 50,
  });

  const fRes = buildHourlyConditions(41.07, 29.05, falling.weather, falling.marine, false, nowMs);
  const sRes = buildHourlyConditions(41.07, 29.05, spiking.weather, spiking.marine, false, nowMs);
  assert.ok(
    fRes.hours[0].overallScore >= sRes.hours[0].overallScore + 18,
    `Expected falling (${fRes.hours[0].overallScore}) >= spiking (${sRes.hours[0].overallScore}) + 18`
  );
});

// 6. October Bosphorus species ranking realism + Personal Catch Log Calibration
test('October Bosphorus ranks Lüfer/Palamut/İstavrit/Levrek top & personal log calibrates score', () => {
  const nowMs = new Date('2026-10-18T18:00:00+03:00').getTime();
  const series = makeSeries({
    startIso: '2026-10-16T00:00:00+03:00',
    hours: 120,
    basePressure: 1018,
    pressureSlopePerHr: -0.3,
    windKmh: 18,
    sstC: 17.8,
    waveM: 0.55,
    currentMs: 0.65,
    cloudPct: 45,
  });
  const built = buildHourlyConditions(41.067, 29.045, series.weather, series.marine, false, nowMs);
  const ranked = rankSpeciesForLocation(built.hours, 0, 'marmara_bosphorus', 14, []);
  const top5Ids = ranked.slice(0, 5).map((r) => r.species.id);
  assert.ok(top5Ids.includes('lufer'), `Expected lufer in top 5, got ${top5Ids.join(', ')}`);
  assert.ok(top5Ids.includes('palamut'), `Expected palamut in top 5, got ${top5Ids.join(', ')}`);
  assert.ok(top5Ids.includes('levrek'), `Expected levrek in top 5, got ${top5Ids.join(', ')}`);
  assert.ok(!top5Ids.includes('turna'), 'Freshwater Turna must not appear in Bosphorus');

  const bestWin = findBestWindowToday(built.hours);
  assert.ok(bestWin.peakScore >= 60);

  // Add 3 personal Levrek catch entries in similar weather -> should boost Levrek score
  const h0 = built.hours[0];
  const logs: CatchEntry[] = [1, 2, 3].map((k) => ({
    id: `c-${k}`,
    timestamp: nowMs - k * 86400000,
    dateStr: '2026-10-10',
    spotId: 'arnavutkoy-bogaz',
    spotName: 'Arnavutköy',
    lat: 41.067,
    lon: 29.045,
    basin: 'marmara_bosphorus',
    speciesId: 'levrek',
    speciesName: 'Levrek',
    count: 2,
    style: 'spin',
    baitOrLure: 'Beyaz Maket',
    env: {
      pressureHpa: h0.pressureHpa,
      pressureDelta3h: h0.pressureDelta3h,
      windSpeedKmh: h0.windSpeedKmh,
      windRoseTr: h0.windRoseTr,
      waterTempC: h0.waterTempC,
      waveHeightM: h0.waveHeightM,
      solunarWindow: h0.solunarWindow,
      moonIllumination: h0.moonIllumination,
      hourOfDay: h0.hourOfDay,
    },
  }));
  const rankedCal = rankSpeciesForLocation(built.hours, 0, 'marmara_bosphorus', 20, logs);
  const baseLevrek = ranked.find((r) => r.species.id === 'levrek')!;
  const calLevrek = rankedCal.find((r) => r.species.id === 'levrek')!;
  assert.ok(
    calLevrek.personalAdjustment > 0 && calLevrek.score >= baseLevrek.score,
    `Expected positive personal calibration, got adj=${calLevrek.personalAdjustment}`
  );
});

// 7. Dynamic Rig Advisor reacts to strong Bosphorus current & day/night light
test('Dynamic Rig Advisor increases sinker weight in strong current and switches colors at night', () => {
  const lufer = SPECIES_DATABASE.find((s) => s.id === 'lufer')!;
  const calmDaySeries = makeSeries({
    startIso: '2026-10-16T00:00:00+03:00',
    hours: 96,
    basePressure: 1016,
    pressureSlopePerHr: 0,
    windKmh: 6,
    sstC: 18,
    waveM: 0.2,
    currentMs: 0.08,
    cloudPct: 10,
  });
  const strongNightSeries = makeSeries({
    startIso: '2026-10-16T00:00:00+03:00',
    hours: 96,
    basePressure: 1016,
    pressureSlopePerHr: -0.4,
    windKmh: 34,
    sstC: 18,
    waveM: 1.3,
    currentMs: 0.95,
    cloudPct: 80,
  });

  const calmHour = buildHourlyConditions(
    41.07,
    29.05,
    calmDaySeries.weather,
    calmDaySeries.marine,
    false,
    new Date('2026-10-18T12:00:00+03:00').getTime()
  ).hours[0];

  const roughNightHour = buildHourlyConditions(
    41.07,
    29.05,
    strongNightSeries.weather,
    strongNightSeries.marine,
    false,
    new Date('2026-10-18T22:00:00+03:00').getTime()
  ).hours[0];

  const calmAdvice = buildDynamicRigAdvice(lufer, 'shore_bait', calmHour, 15);
  const roughAdvice = buildDynamicRigAdvice(lufer, 'shore_bait', roughNightHour, 22);

  assert.notEqual(calmAdvice.recommendedWeightText, roughAdvice.recommendedWeightText);
  assert.ok(
    roughAdvice.recommendedWeightText.includes('175') ||
      parseInt(roughAdvice.recommendedWeightText, 10) > parseInt(calmAdvice.recommendedWeightText, 10),
    `Rough weight (${roughAdvice.recommendedWeightText}) should exceed calm (${calmAdvice.recommendedWeightText})`
  );
  assert.notDeepEqual(calmAdvice.recommendedLureColors, roughAdvice.recommendedLureColors);
});

console.log(`\nALL ${passed} TESTS PASSED!`);
