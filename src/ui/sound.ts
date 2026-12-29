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

export function play(name: keyof typeof SOUNDS) {
  if (!volume) return;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const now = ctx.currentTime;
    for (const [f, at, len] of SOUNDS[name]) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle';
      o.frequency.value = f;
      g.gain.setValueAtTime(0, now + at);
      g.gain.linearRampToValueAtTime(volume * 0.22, now + at + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, now + at + len + 0.05);
      o.connect(g).connect(ctx.destination);
      o.start(now + at);
      o.stop(now + at + len + 0.08);
    }
  } catch { /* no audio device */ }
}
