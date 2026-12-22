import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Download,
  ExternalLink,
  Fish,
  Minus,
  Play,
  Plus,
  Share2,
  Square,
  Timer,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { SPECIES_DATABASE } from '../data/species.ts';
import { SUBSTRATE_LABELS } from '../engine/baitMatcher.ts';
import { STYLE_LABELS } from '../engine/rigAdvisor.ts';
import {
  buildBackupJson,
  mergeBackupJson,
  summarizeCatchInsights,
} from '../storage/store.ts';
import { triggerHaptic } from '../utils/haptics.ts';
import type { CatchEntry, FishingStyle, ForecastBundle, Spot } from '../types/index.ts';

interface LogTabProps {
  bundle: ForecastBundle | null;
  catches: CatchEntry[];
  favorites: Spot[];
  onAddCatch: (entry: CatchEntry) => void;
  onDeleteCatch: (id: string) => void;
  onSelectSpot: (spot: Spot) => void;
  onDeleteFavorite: (id: string) => void;
  onBackupImported: (favorites: Spot[], catches: CatchEntry[]) => void;
}

interface ActiveSession {
  startedAt: number;
  counts: Record<string, number>;
}

const SESSION_KEY = 'merapro_live_session_v1';

/** Per-species daily piece caps under 6/2 Tebliğ (null = 5 kg general limit) */
const LEGAL_COUNT_CAPS: Record<string, number> = {
  eskina: 3,
  kalkan: 1,
  turna: 5,
  sazan: 5,
  sudak: 10,
  alabalik: 3,
  yayin: 1,
};

function formatElapsed(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const LogTab: React.FC<LogTabProps> = ({
  bundle,
  catches,
  favorites,
  onAddCatch,
  onDeleteCatch,
  onSelectSpot,
  onDeleteFavorite,
  onBackupImported,
}) => {
  // ---- Live Shore Fishing Session Counter ----
  const [session, setSession] = useState<ActiveSession | null>(() => {
    try {
      const raw = window.localStorage.getItem(SESSION_KEY);
      return raw ? (JSON.parse(raw) as ActiveSession) : null;
    } catch {
      return null;
    }
  });
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [sessionSpeciesPick, setSessionSpeciesPick] = useState('levrek');

  useEffect(() => {
    if (!session) {
      window.localStorage.removeItem(SESSION_KEY);
      return;
    }
    window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    const iv = setInterval(() => setNowTick(Date.now()), 1000);
    return () => clearInterval(iv);
  }, [session]);

  const quickCounterSpecies = useMemo(() => {
    const basin = bundle?.basin ?? 'black_sea';
    const local = SPECIES_DATABASE.filter(
      (s) => !s.boatPrimary && (s.basins[basin] ?? 0) >= 0.5
    ).slice(0, 5);
    return local.length > 0 ? local : SPECIES_DATABASE.slice(0, 5);
  }, [bundle?.basin]);

  // Always show local top-5 shore species PLUS any extra species the user added from the dropdown!
  const displayedCounterSpecies = useMemo(() => {
    const seen = new Set(quickCounterSpecies.map((s) => s.id));
    const extras = Object.keys(session?.counts ?? {})
      .filter((id) => !seen.has(id))
      .map((id) => SPECIES_DATABASE.find((s) => s.id === id))
      .filter((s): s is NonNullable<typeof s> => Boolean(s));
    return [...quickCounterSpecies, ...extras];
  }, [quickCounterSpecies, session?.counts]);
  const adjustSessionCount = (spId: string, delta: number) => {
    triggerHaptic(delta > 0 ? 'light' : 'medium');
    setSession((prev) => {
      if (!prev) return null;
      const nextVal = Math.max(0, (prev.counts[spId] ?? 0) + delta);
      const nextCounts = { ...prev.counts };
      if (nextVal === 0) delete nextCounts[spId];
      else nextCounts[spId] = nextVal;
      return { ...prev, counts: nextCounts };
    });
  };

  const finishAndSaveSession = () => {
    if (!session) return;
    triggerHaptic('success');
    const hour = bundle?.hours[0];
    const now = Date.now();
    const durationMin = Math.max(1, Math.round((now - session.startedAt) / 60000));
    const entries = Object.entries(session.counts).filter(([, c]) => c > 0);

    const env = {
      pressureHpa: hour?.pressureHpa ?? 1015,
      pressureDelta3h: hour?.pressureDelta3h ?? 0,
      windSpeedKmh: hour?.windSpeedKmh ?? 10,
      windRoseTr: hour?.windRoseTr ?? 'Poyraz',
      waterTempC: hour?.waterTempC ?? 15,
      waveHeightM: hour?.waveHeightM ?? null,
      solunarWindow: hour?.solunarWindow ?? 'none',
      moonIllumination: hour?.moonIllumination ?? 50,
      hourOfDay: hour?.hourOfDay ?? new Date(now).getHours(),
    };

    if (entries.length === 0) {
      onAddCatch({
        id: `catch-${now}`,
        timestamp: now,
        dateStr: new Date(now).toLocaleDateString('tr-TR'),
        spotId: bundle?.spot.id ?? 'manual',
        spotName: bundle?.spot.name ?? 'Aktif Mera',
        lat: bundle?.spot.lat ?? 41.0,
        lon: bundle?.spot.lon ?? 29.0,
        basin: bundle?.basin ?? 'black_sea',
        speciesId: 'blank',
        speciesName: 'Boş Av (Vuruş Yok)',
        count: 0,
        style: 'shore_bait',
        baitOrLure: '—',
        notes: `Canlı sayaç: ${durationMin} dk`,
        env,
      });
    } else {
      entries.forEach(([spId, cnt], idx) => {
        const sp = SPECIES_DATABASE.find((s) => s.id === spId);
        onAddCatch({
          id: `catch-${now}-${idx}`,
          timestamp: now + idx,
          dateStr: new Date(now).toLocaleDateString('tr-TR'),
          spotId: bundle?.spot.id ?? 'manual',
          spotName: bundle?.spot.name ?? 'Aktif Mera',
          lat: bundle?.spot.lat ?? 41.0,
          lon: bundle?.spot.lon ?? 29.0,
          basin: bundle?.basin ?? 'black_sea',
          speciesId: spId,
          speciesName: sp?.nameTr ?? spId,
          count: cnt,
          style: 'shore_bait',
          baitOrLure: 'Canlı Av Sayacı',
          notes: `Süre: ${durationMin} dk`,
          env,
        });
      });
    }
    setSession(null);
  };

  // ---- Manual Quick Catch Form ----
  const [formOpen, setFormOpen] = useState(false);
  const [speciesId, setSpeciesId] = useState<string>('levrek');
  const [count, setCount] = useState<number>(1);
  const [maxLengthCm, setMaxLengthCm] = useState<string>('');
  const [style, setStyle] = useState<FishingStyle>('shore_bait');
  const [baitOrLure, setBaitOrLure] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [shareMsg, setShareMsg] = useState<string | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [importText, setImportText] = useState('');

  const insights = useMemo(() => summarizeCatchInsights(catches), [catches]);

  const selectedSpeciesObj = SPECIES_DATABASE.find((s) => s.id === speciesId);
  const parsedLen = maxLengthCm ? Number(maxLengthCm) : undefined;
  const underLegalLimit =
    selectedSpeciesObj?.legal.minSizeCm &&
    parsedLen &&
    parsedLen > 0 &&
    parsedLen < selectedSpeciesObj.legal.minSizeCm;

  const handleSaveCatch = (e: React.FormEvent) => {
    e.preventDefault();
    triggerHaptic('success');
    const hour = bundle?.hours[0];
    const isBlank = speciesId === 'blank';
    const now = Date.now();
    const entry: CatchEntry = {
      id: `catch-${now}`,
      timestamp: now,
      dateStr: new Date(now).toLocaleDateString('tr-TR'),
      spotId: bundle?.spot.id ?? 'manual',
      spotName: bundle?.spot.name ?? 'Bilinmeyen Mera',
      lat: bundle?.spot.lat ?? 41.0,
      lon: bundle?.spot.lon ?? 29.0,
      basin: bundle?.basin ?? 'marmara_bosphorus',
      speciesId,
      speciesName: isBlank ? 'Boş Av (Vuruş Yok)' : selectedSpeciesObj?.nameTr ?? speciesId,
      count: isBlank ? 0 : Math.max(1, count),
      maxLengthCm: parsedLen,
      style,
      baitOrLure: baitOrLure.trim() || (isBlank ? '—' : 'Belirtilmedi'),
      notes: notes.trim() || undefined,
      env: {
        pressureHpa: hour?.pressureHpa ?? 1015,
        pressureDelta3h: hour?.pressureDelta3h ?? 0,
        windSpeedKmh: hour?.windSpeedKmh ?? 10,
        windRoseTr: hour?.windRoseTr ?? 'Poyraz',
        waterTempC: hour?.waterTempC ?? 16,
        waveHeightM: hour?.waveHeightM ?? null,
        solunarWindow: hour?.solunarWindow ?? 'none',
        moonIllumination: hour?.moonIllumination ?? 50,
        hourOfDay: hour?.hourOfDay ?? new Date(now).getHours(),
      },
    };
    onAddCatch(entry);
    setFormOpen(false);
    setBaitOrLure('');
    setNotes('');
    setMaxLengthCm('');
    setCount(1);
  };

  const handleExportShare = async () => {
    triggerHaptic('medium');
    const json = buildBackupJson();
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'MeraPro Yedek (Meralar & Av Günlüğü)',
          text: json,
        });
        setShareMsg('Paylaşım penceresi açıldı.');
        return;
      }
    } catch {
      // Fallback to clipboard
    }

    try {
      await navigator.clipboard.writeText(json);
      setShareMsg('Yedek JSON panoya kopyalandı! WhatsApp’tan arkadaşına gönderebilirsin.');
    } catch {
      const blob = new Blob([json], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `merapro-yedek-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setShareMsg('Yedek dosyası indirildi.');
    }
  };

  const handleImportSubmit = () => {
    try {
      const res = mergeBackupJson(importText);
      onBackupImported(res.favorites, res.catches);
      triggerHaptic('success');
      setShareMsg(
        `İçe aktarıldı: +${res.addedSpots} yeni mera, +${res.addedCatches} yeni av kaydı eklendi.`
      );
      setImportText('');
      setImportOpen(false);
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Geçersiz JSON formatı.');
    }
  };

  const totalSessionFish = session
    ? Object.values(session.counts).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <div className="space-y-3.5 pb-6">
      {/* LIVE SHORE FISHING SESSION COUNTER */}
      <div className="mp-card p-3.5 space-y-3 border-[var(--border-accent)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl mp-accent-pill flex items-center justify-center shrink-0">
              <Timer className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-extrabold">Canlı Kıyı Av Sayacı</h2>
              <p className="text-[11px] text-[var(--text-secondary)]">
                {session
                  ? `Aktif av • ${formatElapsed(nowTick - session.startedAt)} • Toplam ${totalSessionFish} balık`
                  : 'Avdayken +1 ile say, bitince tek tıkla günlüğe kaydet'}
              </p>
            </div>
          </div>

          {!session ? (
            <button
              onClick={() => {
                triggerHaptic('medium');
                setSession({ startedAt: Date.now(), counts: {} });
              }}
              className="px-3.5 py-2 rounded-xl mp-accent-btn text-xs flex items-center gap-1 shrink-0"
            >
              <Play className="w-3.5 h-3.5 fill-current" /> Başlat
            </button>
          ) : (
            <button
              onClick={finishAndSaveSession}
              className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center gap-1 shrink-0"
            >
              <Square className="w-3 h-3 fill-current" /> Bitir & Kaydet
            </button>
          )}
        </div>

        {session && (
          <div className="space-y-2 pt-1 animate-tab-in">
            {/* Quick +1 / -1 rows for local shore species + any extra added species */}
            <div className="space-y-1.5">
              {displayedCounterSpecies.map((sp) => {
                const cnt = session.counts[sp.id] ?? 0;
                const cap = LEGAL_COUNT_CAPS[sp.id];
                const atLimit = cap !== undefined && cnt >= cap;
                return (
                  <div
                    key={sp.id}
                    className={`mp-card-soft px-3 py-2 flex items-center justify-between gap-2 text-xs ${
                      atLimit ? 'border-amber-500/50 bg-amber-950/30' : ''
                    }`}
                  >
                    <div className="min-w-0">
                      <span className="font-bold">{sp.nameTr}</span>
                      {cap !== undefined && (
                        <span
                          className={`ml-1.5 text-[10px] ${
                            atLimit ? 'text-amber-300 font-bold' : 'text-[var(--text-secondary)]'
                          }`}
                        >
                          (Limit: {cnt}/{cap} adet)
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => adjustSessionCount(sp.id, -1)}
                        disabled={cnt === 0}
                        className="w-7 h-7 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center disabled:opacity-35 active:scale-90 transition-transform"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span
                        key={`${sp.id}-${cnt}`}
                        className="w-6 text-center font-black text-sm animate-pop"
                      >
                        {cnt}
                      </span>
                      <button
                        onClick={() => adjustSessionCount(sp.id, 1)}
                        className="w-7 h-7 rounded-lg mp-accent-btn flex items-center justify-center active:scale-90 transition-transform"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Extra species quick add */}
            <div className="flex gap-1.5 pt-1">
              <select
                value={sessionSpeciesPick}
                onChange={(e) => setSessionSpeciesPick(e.target.value)}
                className="flex-1 bg-slate-900 border border-slate-700 rounded-xl px-2.5 py-1.5 text-xs text-white"
              >
                {SPECIES_DATABASE.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    + Başka tür ekle: {sp.nameTr}
                  </option>
                ))}
              </select>
              <button
                onClick={() => adjustSessionCount(sessionSpeciesPick, 1)}
                className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-600 text-xs font-bold text-[var(--accent)]"
              >
                +1 Ekle
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Header + Manual Quick Catch CTA */}
      <div className="mp-card p-3.5 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold">Özel Av Günlüğü & Kalibrasyon</h2>
          <p className="text-[11px] text-[var(--text-secondary)]">
            Kayıtların sadece cihazında durur; tahmin motorunu merana göre eğitir.
          </p>
        </div>
        <button
          onClick={() => {
            triggerHaptic('light');
            setFormOpen((v) => !v);
          }}
          className="px-3.5 py-2 rounded-xl mp-accent-btn text-xs flex items-center gap-1 shrink-0"
        >
          <Plus className="w-4 h-4" /> Av Ekle
        </button>
      </div>

      {/* Manual Quick Catch Form */}
      {formOpen && (
        <form onSubmit={handleSaveCatch} className="mp-card p-3.5 space-y-3 border-[var(--border-accent)] animate-tab-in">
          <div className="text-xs font-bold text-[var(--accent)]">
            Hızlı Kayıt — {bundle?.spot.name ?? 'Aktif Mera'} (Hava/Su otomatik kaydedilir)
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="col-span-2">
              <label className="text-[var(--text-secondary)] block mb-1">Balık Türü / Sonuç</label>
              <select
                value={speciesId}
                onChange={(e) => setSpeciesId(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white"
              >
                <option value="blank">Boş Döndüm / Vuruş Yok (Kalibrasyon İçin)</option>
                {SPECIES_DATABASE.map((sp) => (
                  <option key={sp.id} value={sp.id}>
                    {sp.nameTr} ({sp.category === 'marine' ? 'Deniz' : 'Tatlı Su'})
                  </option>
                ))}
              </select>
            </div>

            {speciesId !== 'blank' && (
              <>
                <div>
                  <label className="text-[var(--text-secondary)] block mb-1">Adet</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={count}
                    onChange={(e) => setCount(Number(e.target.value))}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[var(--text-secondary)] block mb-1">En Büyük Boy (cm)</label>
                  <input
                    type="number"
                    min={1}
                    max={250}
                    placeholder="Opsiyonel"
                    value={maxLengthCm}
                    onChange={(e) => setMaxLengthCm(e.target.value)}
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white"
                  />
                </div>
              </>
            )}

            <div>
              <label className="text-[var(--text-secondary)] block mb-1">Av Stili</label>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value as FishingStyle)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white"
              >
                {Object.entries(STYLE_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="text-[var(--text-secondary)] block mb-1">Yem / Sahte</label>
              <input
                type="text"
                placeholder="Örn. Beyaz maket / Boru kurdu"
                value={baitOrLure}
                onChange={(e) => setBaitOrLure(e.target.value)}
                className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-white"
              />
            </div>
          </div>

          {underLegalLimit && (
            <div className="flex items-center gap-2 text-xs text-amber-300 bg-amber-950/50 border border-amber-500/40 rounded-xl p-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                6/2 Tebliğ min boy {selectedSpeciesObj?.legal.minSizeCm} cm! Küçük bireyleri suya iade edelim.
              </span>
            </div>
          )}

          <input
            type="text"
            placeholder="Kısa not (opsiyonel)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="w-full bg-slate-900 border border-slate-700 rounded-xl px-3 py-2 text-xs text-white"
          />

          <div className="flex gap-2">
            <button
              type="submit"
              className="flex-1 py-2.5 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs flex items-center justify-center gap-1"
            >
              <Check className="w-4 h-4" /> Kaydet
            </button>
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs"
            >
              Vazgeç
            </button>
          </div>
        </form>
      )}

      {/* Personal Insights Dashboard */}
      <div className="mp-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--accent)]">
          <TrendingUp className="w-4 h-4" />
          <span>Kişisel Verilerinden Öğrenilenler</span>
        </div>
        {insights.totalTrips === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">
            Henüz kayıt yok. Balık tuttuğun veya boş döndüğün avları kaydettikçe uygulama kendi meralarında en verimli rüzgâr, basınç ve saati otomatik öğrenecek.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="mp-card-soft p-2.5">
              <div className="text-[var(--text-secondary)] text-[11px]">Toplam Kayıt / Balık</div>
              <div className="text-base font-bold mt-0.5">
                {insights.totalTrips} av • {insights.totalFish} balık
              </div>
            </div>
            <div className="mp-card-soft p-2.5">
              <div className="text-[var(--text-secondary)] text-[11px]">En Verimli Rüzgâr</div>
              <div className="text-base font-bold mt-0.5 text-[var(--accent)]">
                {insights.bestWindRose ?? '—'}
              </div>
            </div>
            <div className="mp-card-soft p-2.5">
              <div className="text-[var(--text-secondary)] text-[11px]">En Çok Yakalanan</div>
              <div className="text-sm font-bold mt-0.5 truncate">
                {insights.topSpeciesName ?? '—'}
              </div>
            </div>
            <div className="mp-card-soft p-2.5">
              <div className="text-[var(--text-secondary)] text-[11px]">En Verimli Saat</div>
              <div className="text-sm font-bold mt-0.5 truncate text-emerald-300">
                {insights.bestHourBucket ?? '—'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Friend Sync (Serverless WhatsApp JSON Share/Import) */}
      <div className="mp-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
          <Share2 className="w-4 h-4 text-emerald-400" />
          <span>Arkadaşınla Mera & Günlük Paylaş (Sunucusuz)</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={handleExportShare}
            className="py-2 px-3 rounded-xl mp-card-soft text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-[var(--accent)]" /> Yedekle / Paylaş
          </button>
          <button
            onClick={() => setImportOpen((v) => !v)}
            className="py-2 px-3 rounded-xl mp-card-soft text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Upload className="w-3.5 h-3.5 text-emerald-400" /> İçe Aktar
          </button>
        </div>

        {shareMsg && (
          <p className="text-[11px] text-emerald-300 bg-emerald-950/40 border border-emerald-500/30 rounded-xl p-2">
            {shareMsg}
          </p>
        )}

        {importOpen && (
          <div className="space-y-2 pt-1">
            <textarea
              rows={4}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Arkadaşının gönderdiği MeraPro JSON metnini buraya yapıştır..."
              className="w-full bg-slate-900 border border-slate-700 rounded-xl p-2.5 text-xs text-white font-mono"
            />
            <button
              onClick={handleImportSubmit}
              className="w-full py-2 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs"
            >
              Birleştirerek İçe Aktar
            </button>
          </div>
        )}
      </div>

      {/* Saved Favorite Spots with 1-Tap Google Maps Directions */}
      <div className="mp-card p-3.5 space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
          <Bookmark className="w-4 h-4 text-amber-400" />
          <span>Kayıtlı Özel Meralarım ({favorites.length})</span>
        </div>
        {favorites.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">
            Harita sekmesinde herhangi bir noktaya dokunup “Kaydet” diyerek gizli meralarını ekleyebilirsin.
          </p>
        ) : (
          <div className="space-y-1.5">
            {favorites.map((fav) => (
              <div
                key={fav.id}
                className="mp-card-soft px-3 py-2 flex items-center justify-between gap-2.5"
              >
                {fav.photoDataUrl && (
                  <img
                    src={fav.photoDataUrl}
                    alt={fav.name}
                    className="w-11 h-11 rounded-xl object-cover shrink-0 border border-white/15"
                  />
                )}
                <button
                  onClick={() => {
                    triggerHaptic('light');
                    onSelectSpot(fav);
                  }}
                  className="text-left min-w-0 flex-1"
                >
                  <div className="text-xs font-bold truncate">{fav.name}</div>
                  <div className="text-[10px] text-[var(--text-secondary)] truncate">
                    {fav.regionLabel}
                    {fav.substrate ? ` • ${SUBSTRATE_LABELS[fav.substrate]}` : ''}
                    {fav.userDepthM
                      ? ` • ${fav.userDepthM} m (Senin)`
                      : fav.knownDepthM
                      ? ` • ~${fav.knownDepthM} m`
                      : ''}
                  </div>
                </button>
                <a
                  href={`https://www.google.com/maps/dir/?api=1&destination=${fav.lat.toFixed(
                    5
                  )},${fav.lon.toFixed(5)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="p-1.5 text-amber-300"
                  title="Yol Tarifi"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
                <button
                  onClick={() => onDeleteFavorite(fav.id)}
                  className="p-1.5 text-slate-500 hover:text-rose-400"
                  aria-label="Sil"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Past Catch History */}
      {catches.length > 0 && (
        <div className="mp-card p-3.5 space-y-2">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            <Fish className="w-4 h-4 text-[var(--accent)]" />
            <span>Son Av Kayıtları</span>
          </div>
          <div className="space-y-2">
            {catches.slice(0, 30).map((c) => (
              <div key={c.id} className="mp-card-soft p-2.5 text-xs space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-bold">
                      {c.speciesName} {c.count > 0 ? `(${c.count} adet)` : ''}
                    </span>
                    {c.maxLengthCm && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded mp-accent-pill">
                        {c.maxLengthCm} cm
                      </span>
                    )}
                    <div className="text-[11px] text-[var(--text-secondary)]">
                      {c.dateStr} • {c.spotName} • {c.baitOrLure}
                    </div>
                  </div>
                  <button
                    onClick={() => onDeleteCatch(c.id)}
                    className="p-1 text-slate-500 hover:text-rose-400"
                    aria-label="Kaydı sil"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px] text-[var(--text-secondary)]">
                  <span>Su {c.env.waterTempC}°C</span>
                  <span>•</span>
                  <span>
                    {Math.round(c.env.pressureHpa)} hPa ({c.env.pressureDelta3h >= 0 ? '+' : ''}
                    {c.env.pressureDelta3h})
                  </span>
                  <span>•</span>
                  <span>
                    {c.env.windRoseTr} {Math.round(c.env.windSpeedKmh)} km/s
                  </span>
                </div>
                {c.notes && <p className="text-[11px] opacity-85 italic">“{c.notes}”</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
