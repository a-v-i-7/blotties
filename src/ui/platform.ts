import { Capacitor, registerPlugin } from '@capacitor/core';

export const isNative = Capacitor.isNativePlatform();
/** Newer iPads call themselves Macs, but no Mac has a touch screen. */
export const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);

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

const ROOM = /^#[A-Z2-9]{6}$/;
/** The room in the link this page was opened with. It only fills in the box: joining still takes a tap. */
export function takeLinkedRoom(): string {
  if (!ROOM.test(location.hash)) return '';
  const code = location.hash.slice(1);
  history.replaceState(null, '', location.pathname + location.search);
  return code;
}

/** Returns what happened, so the button can say so. A web page shares a link, unless the room is on a server that friends would have to type in. */
export async function shareCode(code: string, linked: boolean): Promise<'shared' | 'copied' | 'failed'> {
  if (!/^[A-Z2-9]{6}$/.test(code)) return 'failed'; // the code comes from whoever runs the room
  if (isNative) {
    try {
      const { Share } = await import('@capacitor/share');
      await Share.share({ title: 'Blotties', text: `Join my Blotties room with the code ${code}` });
      return 'shared';
    } catch { return 'failed'; }
  }
  const text = linked && location.protocol.startsWith('http') ? `${location.origin}${location.pathname}#${code}` : code;
  if (isIOS && navigator.share) {
    try { await navigator.share(text === code ? { text: `Join my Blotties room with the code ${code}` } : { title: 'Join my Blotties room', url: text }); return 'shared'; } catch (e) {
      if ((e as Error).name === 'AbortError') return 'shared'; // they closed the sheet
    }
  }
  try { await navigator.clipboard.writeText(text); return 'copied'; } catch { return 'failed'; }
}

export async function saveImage(dataUrl: string, name: string) {
  const file = `blotties-${name.normalize('NFD').replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.png`;
  if (isNative) {
    const [{ Filesystem, Directory }, { Share }] = await Promise.all([import('@capacitor/filesystem'), import('@capacitor/share')]);
    const { uri } = await Filesystem.writeFile({ path: file, data: dataUrl.split(',')[1], directory: Directory.Cache });
    await Share.share({ files: [uri] }).catch(() => {});
    return;
  }
  if (isIOS && navigator.canShare) {
    // The share sheet can put the picture in Photos. A download would end up in Files, and does nothing in a Home Screen app.
    const png = new File([Uint8Array.from(atob(dataUrl.split(',')[1]), (c) => c.charCodeAt(0))], file, { type: 'image/png' });
    if (navigator.canShare({ files: [png] })) { await navigator.share({ files: [png] }).catch(() => { /* they closed the sheet */ }); return; }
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
