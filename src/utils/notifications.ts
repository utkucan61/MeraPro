/**
 * Local Fishing Window Reminder Notification (Zero server required!).
 * Uses @capacitor/local-notifications natively on Android (with graceful Web fallback).
 */
export async function scheduleFishingReminder(opts: {
  spotName: string;
  dateStr: string; // YYYY-MM-DD
  windowStartHHMM: string; // e.g. "17:00"
  windowEndHHMM: string;
  peakScore: number;
  topFishName?: string;
}): Promise<{ ok: boolean; message: string }> {
  const [y, m, d] = opts.dateStr.split('-').map(Number);
  const [sh, sm] = opts.windowStartHHMM.split(':').map(Number);
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d) || !Number.isFinite(sh)) {
    return {
      ok: false,
      message: 'Bu gün için geçerli bir saat aralığı bulunamadı.',
    };
  }
  const windowStart = new Date(y, m - 1, d, sh, sm || 0, 0);
  // Remind 30 minutes before the best window starts
  const notifyAt = new Date(windowStart.getTime() - 30 * 60000);

  if (notifyAt.getTime() <= Date.now() + 30000) {
    return {
      ok: false,
      message: 'Bu av penceresi başlamış veya 30 dk’dan az kalmış — yarın veya sonraki gün için alarm kurabilirsin.',
    };
  }

  const title = `🎣 MeraPro — ${opts.spotName} Av Vakti Yaklaşıyor!`;
  const body = `30 dk sonra en verimli pencere başlıyor (${opts.windowStartHHMM}–${opts.windowEndHHMM}, Zirve %${opts.peakScore}${
    opts.topFishName ? ` • ${opts.topFishName}` : ''
  }).`;

  const timeLabel = `${String(notifyAt.getHours()).padStart(2, '0')}:${String(
    notifyAt.getMinutes()
  ).padStart(2, '0')}`;

  if (typeof window !== 'undefined') {
    try {
      const { Capacitor } = await import('@capacitor/core');
      if (Capacitor.isNativePlatform()) {
        const { LocalNotifications } = await import('@capacitor/local-notifications');
        const perm = await LocalNotifications.requestPermissions();
        if (perm.display !== 'granted') {
          return {
            ok: false,
            message: 'Bildirim izni verilmedi. Telefon ayarlarından MeraPro bildirimlerini açabilirsin.',
          };
        }
        const notifId = Math.abs(
          (y * 10000 + m * 100 + d) * 10 + sh
        ) % 2147483000;
        await LocalNotifications.schedule({
          notifications: [
            {
              id: notifId,
              title,
              body,
              schedule: { at: notifyAt },
            },
          ],
        });
        return {
          ok: true,
          message: `Alarm kuruldu! ${opts.dateStr.slice(8, 10)}.${opts.dateStr.slice(5, 7)} saat ${timeLabel}'de bildirim gelecek.`,
        };
      }
    } catch (err) {
      return {
        ok: false,
        message: `Bildirim kurulamadı (${err instanceof Error ? err.message : 'hata'}).`,
      };
    }
  }

  return {
    ok: true,
    message: `Hatırlatma hedefi: ${timeLabel} (Android APK’da yerel bildirim olarak çalar).`,
  };
}
