import assert from 'node:assert/strict';
import { TURKISH_DISTRICTS } from '../src/data/districts.ts';
import { FISHING_KNOTS } from '../src/data/knots.ts';
import { SPECIES_DATABASE, isSpeciesClosedOnDate } from '../src/data/species.ts';
import { matchSpeciesToUserGear } from '../src/engine/baitMatcher.ts';
import { detectBasin, getCoastalWindEffect, getTurkishWindRose } from '../src/engine/basin.ts';
import { buildDayPlanBriefing } from '../src/engine/planner.ts';
import { buildDynamicRigAdvice, buildHourlyFishTip } from '../src/engine/rigAdvisor.ts';
import {
  buildHourlyConditions,
  rankSpeciesForDay,
} from '../src/engine/scoring.ts';
import { computeSolunarDay, formatHHMM, getSunAltitudeDeg } from '../src/engine/solunar.ts';
import type { CatchEntry, MarineHour, WeatherHour } from '../src/types/index.ts';

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed++;
  console.log(`  [PASS] ${name}`);
}

console.log('=== MeraPro v2.0 Core Engine Verification ===');

// 1. Basin & Coastal Wind Effect
test('Basin detection and coastal onshore/offshore wind logic work for Turkey', () => {
  assert.equal(detectBasin(41.028, 39.585, 'auto', true), 'black_sea'); // Akçaabat
  assert.equal(detectBasin(41.067, 29.045, 'auto', true), 'marmara_bosphorus'); // Arnavutköy
  assert.equal(detectBasin(38.368, 26.764, 'auto', true), 'aegean'); // Urla
  assert.equal(detectBasin(36.197, 29.637, 'auto', true), 'mediterranean'); // Kaş
  assert.equal(detectBasin(40.715, 30.265, 'auto', false), 'freshwater'); // Sapanca

  // Karadeniz: Poyraz (45°) blows onshore from sea; Kıble (180°) blows offshore from land!
  assert.equal(getCoastalWindEffect(45, 18, 'black_sea').relation, 'onshore');
  assert.equal(getCoastalWindEffect(180, 18, 'black_sea').relation, 'offshore');
  // Akdeniz: South (180°) is onshore, North (0°) is offshore!
  assert.equal(getCoastalWindEffect(180, 18, 'mediterranean').relation, 'onshore');
  assert.equal(getCoastalWindEffect(0, 18, 'mediterranean').relation, 'offshore');

  assert.equal(getTurkishWindRose(45).name, 'Poyraz');
  assert.equal(getTurkishWindRose(225).name, 'Lodos');
  assert.ok(TURKISH_DISTRICTS.length >= 90, 'Districts catalog should cover major Turkish districts');
});

// 2. Solunar astronomical sanity check
test('Solunar sunrise/sunset & continuous pull for Istanbul (Dec 22, 2026)', () => {
  const sol = computeSolunarDay(new Date(2026, 11, 22, 12, 0), 41.01, 28.97);
  assert.ok(sol.sunrise !== null && sol.sunset !== null);
  const dayLengthHrs = (sol.sunset!.getTime() - sol.sunrise!.getTime()) / 3600000;
  assert.ok(
    dayLengthHrs > 8.8 && dayLengthHrs < 9.5,
    `Expected ~9.2h winter day length, got ${dayLengthHrs.toFixed(2)}h (${formatHHMM(sol.sunrise)} - ${formatHHMM(sol.sunset)})`
  );
  const noonAlt = getSunAltitudeDeg(new Date('2026-12-22T10:03:00Z'), 41.01, 28.97);
  assert.ok(noonAlt > 24 && noonAlt < 27.5);
});

// 3. 6/2 Tebliğ Legal checks (including Alabalık & Turna)
test('6/2 Tebliğ closed seasons flag Turna, Alabalık, Palamut, Kalkan accurately', () => {
  const turna = SPECIES_DATABASE.find((s) => s.id === 'turna')!;
  const alabalik = SPECIES_DATABASE.find((s) => s.id === 'alabalik')!;
  const palamut = SPECIES_DATABASE.find((s) => s.id === 'palamut')!;
  const levrek = SPECIES_DATABASE.find((s) => s.id === 'levrek')!;

  assert.equal(isSpeciesClosedOnDate(turna, new Date(2026, 11, 22)).closed, true);
  assert.equal(isSpeciesClosedOnDate(alabalik, new Date(2026, 11, 22)).closed, true); // Oct 1 - Feb 28
  assert.equal(isSpeciesClosedOnDate(alabalik, new Date(2026, 4, 15)).closed, false);
  assert.equal(isSpeciesClosedOnDate(palamut, new Date(2026, 5, 1)).closed, true);
  assert.equal(isSpeciesClosedOnDate(levrek, new Date(2026, 6, 15)).closed, false);
});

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
      airTempC: 15,
      pressureHpa: opts.basePressure + i * opts.pressureSlopePerHr,
      windSpeedKmh: opts.windKmh,
      windGustKmh: opts.windKmh * 1.35,
      windDirDeg: 45,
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

// 4. Continuous Gaussian scoring: NO sudden cliff at 54% vs 56% cloud cover & falling >> spiking pressure
test('Continuous Gaussian scoring removes cloud cliffs and rewards falling pressure', () => {
  const nowMs = new Date('2026-10-15T12:00:00+03:00').getTime();
  const c50 = makeSeries({
    startIso: '2026-10-13T00:00:00+03:00',
    hours: 120,
    basePressure: 1018,
    pressureSlopePerHr: -0.35,
    windKmh: 14,
    sstC: 17.5,
    waveM: 0.5,
    currentMs: 0.35,
    cloudPct: 50,
  });
  const c58 = makeSeries({
    startIso: '2026-10-13T00:00:00+03:00',
    hours: 120,
    basePressure: 1018,
    pressureSlopePerHr: -0.35,
    windKmh: 14,
    sstC: 17.5,
    waveM: 0.5,
    currentMs: 0.35,
    cloudPct: 58,
  });
  const spiking = makeSeries({
    startIso: '2026-10-13T00:00:00+03:00',
    hours: 120,
    basePressure: 1002,
    pressureSlopePerHr: 0.9,
    windKmh: 14,
    sstC: 17.5,
    waveM: 0.5,
    currentMs: 0.35,
    cloudPct: 50,
  });

  const r50 = buildHourlyConditions(41.03, 39.58, 'black_sea', c50.weather, c50.marine, false, nowMs);
  const r58 = buildHourlyConditions(41.03, 39.58, 'black_sea', c58.weather, c58.marine, false, nowMs);
  const rSpike = buildHourlyConditions(41.03, 39.58, 'black_sea', spiking.weather, spiking.marine, false, nowMs);

  // Smooth cloud transition: 50% vs 58% cloud should differ by at most 3 points (no 9-point cliff!)
  const cloudJump = Math.abs(r58.hours[0].overallScore - r50.hours[0].overallScore);
  assert.ok(cloudJump <= 3, `Cloud jump 50%->58% should be smooth (<=3), got ${cloudJump}`);

  // Falling pressure beats rapid post-frontal rise cleanly
  assert.ok(
    r50.hours[0].overallScore >= rSpike.hours[0].overallScore + 14,
    `Expected falling (${r50.hours[0].overallScore}) >> spiking (${rSpike.hours[0].overallScore})`
  );

  // 4-day DayGroup tabs generated properly
  assert.ok(r50.days.length >= 3, `Expected >=3 day tabs, got ${r50.days.length}`);
  assert.equal(r50.days[0].shortLabel, 'Bugün');
  assert.equal(r50.days[1].shortLabel, 'Yarın');
});

// 5. Shore-First Mode excludes boat-only species (Kalkan, Mezgit, Palamut) in Black Sea
test('Shore-First Black Sea ranking excludes boat species and builds 24h windows & AI briefing', () => {
  const nowMs = new Date('2026-10-18T18:00:00+03:00').getTime();
  const series = makeSeries({
    startIso: '2026-10-16T00:00:00+03:00',
    hours: 120,
    basePressure: 1018,
    pressureSlopePerHr: -0.3,
    windKmh: 16,
    sstC: 17.2,
    waveM: 0.55,
    currentMs: 0.35,
    cloudPct: 45,
  });
  const built = buildHourlyConditions(41.028, 39.585, 'black_sea', series.weather, series.marine, false, nowMs);
  const tomorrow = built.days[1];
  const shoreRanked = rankSpeciesForDay(tomorrow.hours, 6, 'black_sea', 8, [], false);
  const ids = shoreRanked.map((r) => r.species.id);

  assert.ok(!ids.includes('kalkan'), 'Kalkan must be excluded in default Shore Mode');
  assert.ok(!ids.includes('mezgit'), 'Mezgit must be excluded in default Shore Mode');
  assert.ok(!ids.includes('palamut'), 'Palamut must be excluded in default Shore Mode');
  assert.ok(ids.includes('levrek') && ids.includes('istavrit') && ids.includes('lufer'));

  // Per-species 24h hourly curve & active windows populated
  const levrek = shoreRanked.find((r) => r.species.id === 'levrek')!;
  assert.equal(levrek.hourlyScores.length, tomorrow.hours.length);
  assert.ok(levrek.activeWindows.length >= 1);

  // AI Trip Planner builds valid Turkish briefing
  const plan = buildDayPlanBriefing('Akçaabat, Trabzon', tomorrow, shoreRanked, 8);
  assert.ok(plan.summaryParagraph.includes('Akçaabat'));
  assert.ok(plan.gearChecklist.length >= 1);

  // Personal catch log calibration boosts Levrek
  const h6 = tomorrow.hours[6];
  const logs: CatchEntry[] = [1, 2, 3].map((k) => ({
    id: `c-${k}`,
    timestamp: nowMs - k * 86400000,
    dateStr: '2026-10-10',
    spotId: 'tr-trabzon-akcaabat',
    spotName: 'Akçaabat',
    lat: 41.028,
    lon: 39.585,
    basin: 'black_sea',
    speciesId: 'levrek',
    speciesName: 'Levrek',
    count: 2,
    style: 'spin',
    baitOrLure: 'Beyaz Maket',
    env: {
      pressureHpa: h6.pressureHpa,
      pressureDelta3h: h6.pressureDelta3h,
      windSpeedKmh: h6.windSpeedKmh,
      windRoseTr: h6.windRoseTr,
      waterTempC: h6.waterTempC,
      waveHeightM: h6.waveHeightM,
      solunarWindow: h6.solunarWindow,
      moonIllumination: h6.moonIllumination,
      hourOfDay: h6.hourOfDay,
    },
  }));
  const calRanked = rankSpeciesForDay(tomorrow.hours, 6, 'black_sea', 8, logs, false);
  const calLevrek = calRanked.find((r) => r.species.id === 'levrek')!;
  assert.ok(calLevrek.personalAdjustment > 0);
});

// 6. Dynamic Rig Advisor reacts to current/wind & light
test('Dynamic Rig Advisor adjusts weight and lure color dynamically', () => {
  const lufer = SPECIES_DATABASE.find((s) => s.id === 'lufer')!;
  const calmDay = makeSeries({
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
  const roughNight = makeSeries({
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
  const hCalm = buildHourlyConditions(41.07, 29.05, 'marmara_bosphorus', calmDay.weather, calmDay.marine, false, new Date('2026-10-18T12:00:00+03:00').getTime()).hours[0];
  const hRough = buildHourlyConditions(41.07, 29.05, 'marmara_bosphorus', roughNight.weather, roughNight.marine, false, new Date('2026-10-18T22:00:00+03:00').getTime()).hours[0];
  const a1 = buildDynamicRigAdvice(lufer, 'shore_bait', hCalm, 14);
  const a2 = buildDynamicRigAdvice(lufer, 'shore_bait', hRough, 20);
  assert.notEqual(a1.recommendedWeightText, a2.recommendedWeightText);
  assert.notDeepEqual(a1.recommendedLureColors, a2.recommendedLureColors);

  const tip = buildHourlyFishTip(lufer, hRough, 82, 18);
  assert.ok(tip.headline.includes('Lüfer'));
  assert.ok(tip.quickPick.length > 5);
  assert.equal(FISHING_KNOTS.length, 5);

  // 7. Reverse Bait Matcher ("Elimdeki Yeme Göre": Tuzlu Tavuk Ciğeri/Yüreği + Kumluk in Black Sea)
  const bm = matchSpeciesToUserGear(
    'chicken_heart_liver',
    'sandy',
    'shore_bait',
    hCalm,
    'black_sea',
    4,
    [],
    false
  );
  assert.ok(bm.matches.length >= 4, 'Expected multiple Black Sea matches for chicken heart/liver');
  assert.ok(
    bm.matches.some((m) => m.species.id === 'barbun' || m.species.id === 'minekop' || m.species.id === 'istavrit'),
    'Expected authentic Black Sea sandy targets'
  );
});

console.log(`\nALL ${passed} V2.0 TESTS PASSED!`);
