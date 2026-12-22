/**
 * MeraPro In-App Live OTA Updater (Self-Hosted via GitHub Releases — Zero Paid Cloud!)
 * Uses @capgo/capacitor-updater in manual mode:
 * - notifyAppReady() arms automatic rollback protection on every boot
 * - checkForAppUpdate() compares current embedded __APP_BUILD__ against latest GitHub Release
 * - applyLiveOtaUpdate() downloads ~300KB merapro-web-bundle.zip & hot-reloads in ~2s without APK reinstall!
 */

const GITHUB_OWNER = 'utkucan61';
const GITHUB_REPO = 'MeraPro';
const UPDATE_MANIFEST_URL = `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest/download/merapro-update.json`;
const GITHUB_RELEASES_API = `https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`;

/** Increment ONLY when adding a brand-new native Android plugin/permission that requires a new APK */
export const NATIVE_SCHEMA_VERSION = 1;

export const CURRENT_APP_BUILD: number =
  typeof __APP_BUILD__ === 'number' ? __APP_BUILD__ : 0;
export const CURRENT_APP_VERSION: string =
  typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.0.0';

export interface UpdateManifest {
  version: string;
  buildNumber: number;
  minNativeSchema: number;
  bundleUrl: string;
  apkUrl: string;
  notes: string;
  releasedAt: string;
}

export interface UpdateCheckResult {
  status: 'up_to_date' | 'update_available' | 'native_apk_required' | 'error';
  manifest?: UpdateManifest;
  message: string;
}

/**
 * MUST be called immediately at app startup so @capgo/capacitor-updater marks
 * the running OTA bundle as healthy (if a bundle ever crashes on boot, it auto-rolls back!).
 */
export async function notifyUpdateReady(): Promise<void> {
  if (typeof window === 'undefined') return;
  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) return;
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    await CapacitorUpdater.notifyAppReady();
  } catch {
    // Graceful no-op on web or if plugin unavailable
  }
}

async function fetchJsonDirect<T>(url: string, timeoutMs = 12000): Promise<T> {
  if (typeof window !== 'undefined') {
    try {
      const { Capacitor, CapacitorHttp } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const res = await CapacitorHttp.get({
          url,
          headers: {
            Accept: 'application/json',
            'User-Agent': 'MeraProApp-Updater/1.0',
          },
          connectTimeout: timeoutMs,
          readTimeout: timeoutMs,
        });
        if (res.status < 200 || res.status >= 300) {
          throw new Error(`HTTP ${res.status}`);
        }
        return (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as T;
      }
    } catch (nativeErr) {
      if (nativeErr instanceof Error && nativeErr.message.includes('HTTP 404')) {
        throw nativeErr;
      }
      // Fall through to standard fetch
    }
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function fetchLatestManifest(): Promise<UpdateManifest> {
  const bust = `?t=${Date.now()}`;
  // Primary: direct merapro-update.json attached to latest GitHub Release
  try {
    const data = await fetchJsonDirect<UpdateManifest>(`${UPDATE_MANIFEST_URL}${bust}`, 12000);
    if (data && typeof data.buildNumber === 'number' && data.bundleUrl) {
      return data;
    }
  } catch {
    // Fall back to GitHub Releases REST API (handles any redirect quirk cleanly)
  }

  const rel = await fetchJsonDirect<{
    tag_name?: string;
    body?: string;
    published_at?: string;
    assets?: { name: string; browser_download_url: string }[];
  }>(`${GITHUB_RELEASES_API}${bust}`, 12000);

  const tag = rel.tag_name ?? 'v1.0.0';
  const match = tag.match(/(\d+)$/);
  const buildNumber = match ? Number(match[1]) : 0;
  const assets = rel.assets ?? [];
  const zipAsset = assets.find((a) => a.name === 'merapro-web-bundle.zip');
  const apkAsset =
    assets.find((a) => a.name === 'MeraPro-latest.apk') ??
    assets.find((a) => a.name.endsWith('.apk'));

  return {
    version: tag.replace(/^v/, ''),
    buildNumber,
    minNativeSchema: 1,
    bundleUrl: zipAsset?.browser_download_url ?? '',
    apkUrl:
      apkAsset?.browser_download_url ??
      `https://github.com/${GITHUB_OWNER}/${GITHUB_REPO}/releases/latest`,
    notes: (rel.body ?? 'Yeni MeraPro iyileştirmeleri ve düzeltmeleri.').slice(0, 220),
    releasedAt: rel.published_at ?? new Date().toISOString(),
  };
}

export async function checkForAppUpdate(): Promise<UpdateCheckResult> {
  try {
    const manifest = await fetchLatestManifest();
    if (!manifest.buildNumber || manifest.buildNumber <= CURRENT_APP_BUILD) {
      return {
        status: 'up_to_date',
        manifest,
        message: `Uygulama güncel (v${CURRENT_APP_VERSION}).`,
      };
    }

    if (manifest.minNativeSchema > NATIVE_SCHEMA_VERSION || !manifest.bundleUrl) {
      return {
        status: 'native_apk_required',
        manifest,
        message: `Yeni sürüm (v${manifest.version}) yeni Android özelliği içeriyor — tek tıkla APK'yı indirip üstüne kurabilirsin.`,
      };
    }

    return {
      status: 'update_available',
      manifest,
      message: `Yeni güncelleme hazır: v${manifest.version}`,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('404')) {
      return {
        status: 'error',
        message:
          'Güncelleme sunucusuna ulaşılamadı (404). GitHub deposunun "Public" olduğundan ve son sürümün yayınlandığından emin ol.',
      };
    }
    return {
      status: 'error',
      message: `Güncelleme kontrol edilemedi (${msg}). İnternet bağlantını kontrol et.`,
    };
  }
}

export async function applyLiveOtaUpdate(
  manifest: UpdateManifest,
  onProgress?: (percent: number) => void
): Promise<{ ok: boolean; message: string }> {
  if (typeof window === 'undefined') {
    return { ok: false, message: 'Sadece Android uygulamasında çalışır.' };
  }

  try {
    const { Capacitor } = await import('@capacitor/core');
    if (!Capacitor.isNativePlatform()) {
      return {
        ok: false,
        message: 'Canlı OTA güncelleme sadece Android APK içinde çalışır.',
      };
    }

    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    try {
      listenerHandle = await CapacitorUpdater.addListener('download', (ev) => {
        if (onProgress && typeof ev.percent === 'number') {
          onProgress(Math.max(0, Math.min(100, Math.round(ev.percent))));
        }
      });
    } catch {
      // Progress listener optional
    }

    onProgress?.(8);
    const downloaded = await CapacitorUpdater.download({
      url: manifest.bundleUrl,
      version: manifest.version,
    });
    onProgress?.(96);

    if (listenerHandle) {
      await listenerHandle.remove().catch(() => {});
    }

    // Apply immediately — reloads WebView seamlessly into the brand-new version!
    await CapacitorUpdater.set({ id: downloaded.id });
    onProgress?.(100);
    return {
      ok: true,
      message: `v${manifest.version} yüklendi, uygulama yenileniyor...`,
    };
  } catch (err) {
    return {
      ok: false,
      message: `Canlı güncelleme indirilemedi (${err instanceof Error ? err.message : 'hata'}). Aşağıdan direkt APK indirebilirsin.`,
    };
  }
}
