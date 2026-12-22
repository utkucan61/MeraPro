import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Download,
  Fish,
  Plus,
  Share2,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import { SPECIES_DATABASE } from '../data/species.ts';
import { STYLE_LABELS } from '../engine/rigAdvisor.ts';
import {
  buildBackupJson,
  mergeBackupJson,
  summarizeCatchInsights,
} from '../storage/store.ts';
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
      // User cancelled or share unsupported, fall through to clipboard/download
    }

    try {
      await navigator.clipboard.writeText(json);
      setShareMsg('Yedek JSON panoya kopyalandı! WhatsApp’tan arkadaşına yapıştırıp gönderebilirsin.');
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
      setShareMsg(
        `İçe aktarıldı: +${res.addedSpots} yeni mera, +${res.addedCatches} yeni av kaydı eklendi.`
      );
      setImportText('');
      setImportOpen(false);
    } catch (err) {
      setShareMsg(err instanceof Error ? err.message : 'Geçersiz JSON formatı.');
    }
  };

  return (
    <div className="space-y-3.5 pb-6">
      {/* Header + Quick Log CTA */}
      <div className="mp-card p-3.5 flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-slate-100">Özel Av Günlüğü & Kalibrasyon</h2>
          <p className="text-[11px] text-slate-400">
            Kayıtların sadece cihazında durur; tahmin motorunu kendi merana göre eğitir.
          </p>
        </div>
        <button
          onClick={() => setFormOpen((v) => !v)}
          className="px-3.5 py-2 rounded-xl bg-cyan-500 text-slate-950 font-bold text-xs flex items-center gap-1 shrink-0"
        >
          <Plus className="w-4 h-4" /> Av Ekle
        </button>
      </div>

      {/* Quick Catch Form */}
      {formOpen && (
        <form onSubmit={handleSaveCatch} className="mp-card p-3.5 space-y-3 border-cyan-500/40">
          <div className="text-xs font-bold text-cyan-300">
            Hızlı Kayıt — {bundle?.spot.name ?? 'Aktif Mera'} (Hava/Su otomatik kaydedilir)
          </div>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="col-span-2">
              <label className="text-slate-400 block mb-1">Balık Türü / Sonuç</label>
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
                  <label className="text-slate-400 block mb-1">Adet</label>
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
                  <label className="text-slate-400 block mb-1">En Büyük Boy (cm)</label>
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
              <label className="text-slate-400 block mb-1">Av Stili</label>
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
              <label className="text-slate-400 block mb-1">Yem / Sahte</label>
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
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-cyan-300">
          <TrendingUp className="w-4 h-4" />
          <span>Kişisel Verilerinden Öğrenilenler</span>
        </div>
        {insights.totalTrips === 0 ? (
          <p className="text-xs text-slate-400">
            Henüz kayıt yok. Balık tuttuğun veya boş döndüğün avları kaydettikçe uygulama kendi meralarında en verimli rüzgâr, basınç ve saati otomatik öğrenecek.
          </p>
        ) : (
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="mp-card-soft p-2.5">
              <div className="text-slate-400 text-[11px]">Toplam Kayıt / Balık</div>
              <div className="text-base font-bold mt-0.5">
                {insights.totalTrips} av • {insights.totalFish} balık
              </div>
            </div>
            <div className="mp-card-soft p-2.5">
              <div className="text-slate-400 text-[11px]">En Verimli Rüzgâr</div>
              <div className="text-base font-bold mt-0.5 text-cyan-300">
                {insights.bestWindRose ?? '—'}
              </div>
            </div>
            <div className="mp-card-soft p-2.5">
              <div className="text-slate-400 text-[11px]">En Çok Yakalanan</div>
              <div className="text-sm font-bold mt-0.5 truncate">
                {insights.topSpeciesName ?? '—'}
              </div>
            </div>
            <div className="mp-card-soft p-2.5">
              <div className="text-slate-400 text-[11px]">En Verimli Saat</div>
              <div className="text-sm font-bold mt-0.5 truncate text-emerald-300">
                {insights.bestHourBucket ?? '—'}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Friend Sync (Serverless WhatsApp JSON Share/Import) */}
      <div className="mp-card p-3.5 space-y-2.5">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <Share2 className="w-4 h-4 text-emerald-400" />
          <span>Arkadaşınla Mera & Günlük Paylaş (Sunucusuz)</span>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <button
            onClick={handleExportShare}
            className="py-2 px-3 rounded-xl bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-100 flex items-center justify-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5 text-cyan-400" /> Yedekle / Paylaş
          </button>
          <button
            onClick={() => setImportOpen((v) => !v)}
            className="py-2 px-3 rounded-xl bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-100 flex items-center justify-center gap-1.5"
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
              placeholder='Arkadaşının gönderdiği MeraPro JSON metnini buraya yapıştır...'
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

      {/* Saved Favorite Spots */}
      <div className="mp-card p-3.5 space-y-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
          <Bookmark className="w-4 h-4 text-amber-400" />
          <span>Kayıtlı Özel Meralarım ({favorites.length})</span>
        </div>
        {favorites.length === 0 ? (
          <p className="text-xs text-slate-400">
            Harita sekmesinde herhangi bir noktaya dokunup “Mera Kaydet” diyerek gizli meralarını ekleyebilirsin.
          </p>
        ) : (
          <div className="space-y-1.5">
            {favorites.map((fav) => (
              <div
                key={fav.id}
                className="mp-card-soft px-3 py-2 flex items-center justify-between gap-2"
              >
                <button
                  onClick={() => onSelectSpot(fav)}
                  className="text-left min-w-0 flex-1"
                >
                  <div className="text-xs font-bold text-slate-100 truncate">{fav.name}</div>
                  <div className="text-[10px] text-slate-400">
                    {fav.regionLabel}
                    {fav.knownDepthM ? ` • ~${fav.knownDepthM} m` : ''}
                  </div>
                </button>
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
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-300">
            <Fish className="w-4 h-4 text-cyan-400" />
            <span>Son Av Kayıtları</span>
          </div>
          <div className="space-y-2">
            {catches.slice(0, 30).map((c) => (
              <div key={c.id} className="mp-card-soft p-2.5 text-xs space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-100">
                      {c.speciesName} {c.count > 0 ? `(${c.count} adet)` : ''}
                    </span>
                    {c.maxLengthCm && (
                      <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300">
                        {c.maxLengthCm} cm
                      </span>
                    )}
                    <div className="text-[11px] text-slate-400">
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
                <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-400">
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
                {c.notes && <p className="text-[11px] text-slate-300 italic">“{c.notes}”</p>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
