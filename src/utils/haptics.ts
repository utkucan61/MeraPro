/**
 * Subtle tactile haptic feedback for Android & supporting mobile browsers.
 * Zero native plugin dependency; fails silently on desktop/unsupported devices.
 */
export function triggerHaptic(kind: 'light' | 'medium' | 'success' = 'light'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') return;
  try {
    if (kind === 'light') navigator.vibrate(10);
    else if (kind === 'medium') navigator.vibrate(22);
    else navigator.vibrate([14, 40, 18]);
  } catch {
    // Ignore vibration permission restrictions
  }
}
