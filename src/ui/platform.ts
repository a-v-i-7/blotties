import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();

/** Keeps the layout inside the visible area when a phone keyboard opens. */
export function watchViewport() {
  const vv = window.visualViewport;
  const set = () => {
    document.documentElement.style.setProperty('--app-h', `${Math.round(vv?.height ?? innerHeight)}px`);
    if (vv && vv.offsetTop > 0) scrollTo(0, 0);
  };
  set();
  vv?.addEventListener('resize', set);
  vv?.addEventListener('scroll', set);
  addEventListener('resize', set);
}

/** Returns what happened, so the button can say so. */
export async function shareCode(code: string): Promise<'shared' | 'copied' | 'failed'> {
  if (!/^[A-Z2-9]{6}$/.test(code)) return 'failed'; // the code comes from whoever runs the room
  if (isNative) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: 'Blotties', text: `Join my Blotties room with the code ${code}` });
      return 'shared';
    } catch { return 'failed'; }
  }
  try { await navigator.clipboard.writeText(code); return 'copied'; } catch { return 'failed'; }
}

export async function saveImage(dataUrl: string, name: string) {
  const file = `blotties-${name.normalize('NFD').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;
  if (isNative) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const { uri } = await Filesystem.writeFile({ path: file, data: dataUrl.split(',')[1], directory: Directory.Cache });
    await Share.share({ files: [uri] }).catch(() => {});
    return;
  }
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = file;
  a.click();
}

let lock: WakeLockSentinel | null = null;
let wantAwake = false;
/** A dark screen pauses the game on phones, and may close the room if this phone is hosting it. */
export async function keepAwake(on: boolean) {
  wantAwake = on;
  try {
    if (!on) { const l = lock; lock = null; await l?.release(); } else if (!lock || lock.released) lock = await navigator.wakeLock?.request('screen') ?? null;
  } catch { /* not supported, or refused to save battery */ }
}
document.addEventListener('visibilitychange', () => { if (wantAwake && document.visibilityState === 'visible') void keepAwake(true); });

const Nearby = registerPlugin<{ listen(o: { on: boolean }): Promise<void> }>('Nearby');
/** Lets phones on the same Wi-Fi find each other. It uses some battery, so it is only on while needed. */
export async function listenNearby(on: boolean) {
  if (Capacitor.getPlatform() !== 'android') return;
  await Nearby.listen({ on }).catch(() => { /* the relay still works without it */ });
}

export async function onBackButton(fn: () => boolean) {
  if (!isNative) return () => {};
  const { App } = await import('@capacitor/app');
  const sub = await App.addListener('backButton', () => { if (!fn()) App.exitApp(); });
  return () => { sub.remove(); };
}
