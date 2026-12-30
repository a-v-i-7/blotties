let ctx: AudioContext | null = null;
let volume = 0.6;
export const setVolume = (v: number) => { volume = v; };

// Each sound is a short run of [frequency, start, length] notes.
const SOUNDS = {
  join: [[420, 0, 0.08], [560, 0.07, 0.1]],
  leave: [[420, 0, 0.08], [300, 0.07, 0.12]],
  correct: [[523, 0, 0.09], [659, 0.08, 0.09], [880, 0.16, 0.18]],
  turn: [[392, 0, 0.1], [587, 0.1, 0.16]],
  end: [[494, 0, 0.12], [370, 0.12, 0.2]],
  tick: [[900, 0, 0.03]],
  number: [[587, 0, 0.07], [784, 0.07, 0.1]],
  win: [[523, 0, 0.12], [659, 0.12, 0.12], [784, 0.24, 0.12], [1047, 0.36, 0.35]],
} as const;

/** Safari only lets a tap switch sound on, and switches it off again when the phone locks. Most sounds here don't start with a tap. */
function wake() {
  if (!volume || ctx?.state === 'running') return;
  try { ctx ??= new AudioContext(); ctx.resume().catch(() => {}); } catch { /* no audio device */ }
}
for (const e of ['pointerup', 'keydown'] as const) addEventListener(e, wake, { passive: true });

export function play(name: keyof typeof SOUNDS) {
  if (!volume) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'running') return notes(ctx, name);
    // Time stands still while sound is off, so notes added now would all play at once later.
    const asked = Date.now(), c = ctx;
    c.resume().then(() => { if (Date.now() - asked < 500) notes(c, name); }).catch(() => {});
  } catch { /* no audio device */ }
}

function notes(c: AudioContext, name: keyof typeof SOUNDS) {
  const now = c.currentTime;
  for (const [f, at, len] of SOUNDS[name]) {
    const o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    g.gain.setValueAtTime(0, now + at);
    g.gain.linearRampToValueAtTime(volume * 0.22, now + at + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + at + len + 0.05);
    o.connect(g).connect(c.destination);
    o.start(now + at);
    o.stop(now + at + len + 0.08);
  }
}
