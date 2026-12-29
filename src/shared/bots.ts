import { Room, realClock } from './engine.ts';
import type { Clock } from './engine.ts';
import { doodleOps, doodleWords } from './doodles.ts';
import { isLetter, normalize } from './text.ts';
import { WORDS } from './words/index.ts';
import { DASH_ANSWERS } from './content/dash.ts';
import { complete } from './games/housie.ts';
import { PROTO } from './types.ts';
import { secureRandom } from './random.ts';
import type { Act, Avatar, DashView, HousieView, Lang, ServerMsg, Settings, StateView } from './types.ts';

const CREW: { name: string; avatar: Avatar; skill: number }[] = [
  { name: 'Smudge', avatar: { shape: 4, color: 2, eyes: 4, mouth: 3, extra: 3 }, skill: 1.2 },
  { name: 'Dribble', avatar: { shape: 6, color: 1, eyes: 5, mouth: 4, extra: 1 }, skill: 0.6 },
  { name: 'Splodge', avatar: { shape: 7, color: 4, eyes: 7, mouth: 6, extra: 8 }, skill: 0.9 },
];
const ME = 'me';

/** Words that fit the blanks and letters on show, such as "_a_". */
export function fits(word: string, mask: string): boolean {
  const w = [...word], m = [...mask];
  return w.length === m.length && w.every((ch, i) => (m[i] === '_' ? isLetter(ch) : m[i].toLowerCase() === ch.toLowerCase()));
}

/**
 * A computer player. It draws pictures it already knows. When guessing it tries words that fit the blanks and hints.
 * It cannot understand a drawing, so once there is something on the page it gets a rising chance of simply being right.
 */
class Bot {
  private view: StateView | null = null;
  private turnKey = '';
  private inked = false;
  private tried = new Set<string>();
  private timer: unknown = null;
  private id: string;
  private skill: number;
  private room: Room;
  private clock: Clock;
  private random: () => number;

  constructor(id: string, skill: number, room: Room, clock: Clock, random: () => number) {
    this.id = id; this.skill = skill; this.room = room; this.clock = clock; this.random = random;
  }

  stop() { if (this.timer !== null) this.clock.clear(this.timer); this.timer = null; }

  private after(lo: number, hi: number, fn: () => void) {
    this.stop();
    this.timer = this.clock.set(() => { this.timer = null; fn(); }, lo + this.random() * (hi - lo));
  }

  receive(m: ServerMsg) {
    if (m.t === 'ops') this.inked = true;
    if (m.t !== 'state') return;
    this.view = m.s;
    if (m.s.play?.game === 'dash') return this.dash(m.s.play);
    if (m.s.play?.game === 'housie') return this.housie(m.s.play);
    const key = `${m.s.turn}:${m.s.phase}`;
    if (m.s.knowsWord && m.s.drawerId !== this.id) this.stop();
    if (key === this.turnKey) return;
    this.turnKey = key;
    this.stop();
    const drawing = m.s.drawerId === this.id;
    if (m.s.phase === 'choosing') {
      this.inked = false;
      this.tried.clear();
      if (drawing) this.after(1500, 3500, () => this.room.handle(this.id, { t: 'pick', i: Math.floor(this.random() * m.s.choices!.length) }));
    } else if (m.s.phase === 'drawing') {
      if (drawing) this.draw(m.s); else this.after(7000, 15000, () => this.guess());
    }
  }

  private act(a: Act) { this.room.handle(this.id, { t: 'act', a }); }

  /** Writes answers it knows, one box at a time, and sometimes leaves one empty. */
  private dash(v: DashView) {
    const key = `dash:${v.round}:${v.step}`;
    if (key === this.turnKey) return;
    this.turnKey = key;
    this.stop();
    if (v.step !== 'write' || v.me < 0) return;
    let i = 0;
    const next = () => {
      if (i >= v.cats.length) return this.act({ k: 'done' });
      const known = DASH_ANSWERS[v.letter]?.[i] ?? [];
      // Everyone thinks of the obvious answer first, so bots often share one.
      const at = this.random() < 0.3 ? 0 : Math.floor(this.random() * known.length);
      if (known.length && this.random() < Math.min(0.97, 0.55 + 0.4 * this.skill)) this.act({ k: 'fill', i, text: known[at] });
      i++;
      this.after(3000 / this.skill, 9000 / this.skill, next);
    };
    this.after(3000, 7000, next);
  }

  /** Watches its ticket, and now and then is slow to notice. */
  private housie(v: HousieView) {
    const called = new Set(v.called), key = `housie:${v.called.length}:${v.step}`;
    if (key === this.turnKey) return;
    this.turnKey = key;
    this.stop();
    if (v.step !== 'play' || !v.ticket) return;
    const won = v.prizes.flatMap((p, i) => (complete(v.ticket!, i, called) && (p.open || !p.by.length) && !p.by.includes(v.me) ? [i] : []));
    if (!won.length || this.random() < 0.15) return;
    const claim = () => { const prize = won.shift(); if (prize === undefined) return; this.act({ k: 'claim', prize }); this.after(300, 700, claim); };
    this.after(1000, 3500, claim);
  }

  private draw(s: StateView) {
    const ops = doodleOps(s.word!, s.settings.lang, this.random);
    // Finish the picture about halfway through the turn, however long the turn is.
    const step = Math.min(110, (s.settings.drawTime * 1000 * 0.5) / Math.max(1, ops.length));
    let i = 0, last = -1;
    const next = () => {
      const op = ops[i++];
      if (!op) return;
      this.room.handle(this.id, { t: 'ops', ops: [op] });
      const pause = op.id !== last ? step * 2 : step * 0.7;
      last = op.id;
      this.after(pause, pause, next);
    };
    this.after(600, 1200, next);
  }

  private guess() {
    const s = this.view!;
    if (s.phase !== 'drawing' || s.knowsWord) return;
    const { word, elapsed } = this.room.secret();
    let text = '';
    if (this.inked && this.random() < (0.06 + 0.4 * elapsed) * this.skill) text = word.replace('+', ' ');
    else {
      const lists = [...WORDS[s.settings.lang], ...doodleWords(s.settings.lang)];
      const masks = s.word?.split('+') ?? [null];
      text = masks.map((mask) => {
        const pool = lists.filter((w) => !this.tried.has(w) && (mask === null || fits(w, mask)));
        const w = pool[Math.floor(this.random() * pool.length)] ?? '';
        if (masks.length === 1) this.tried.add(w);
        return w;
      }).join(' ').trim();
    }
    if (text) this.room.handle(this.id, { t: 'chat', text: normalize(text) });
    this.after(6000, 13000, () => this.guess());
  }
}

export interface Solo { room: Room; send: Room['handle'] extends (id: string, m: infer M) => void ? (m: M) => void : never; close(): void }

/** An offline room: one person and three bots, all on this device. */
export function openSolo(o: { lang: Lang; profile: { name: string; avatar: Avatar; clientId: string }; settings?: Partial<Settings>; onMessage(m: ServerMsg): void; clock?: Clock; random?: () => number }): Solo {
  const clock = o.clock ?? realClock, random = o.random ?? secureRandom;
  const bots = new Map<string, Bot>();
  const room = new Room({
    code: 'BOTS', isPublic: false, settings: { lang: o.lang, ...o.settings }, clock, random,
    isBot: (id) => id !== ME,
    // Bots only choose from words they can draw.
    wordsFor: (id, lang) => (id === ME ? null : doodleWords(lang)),
    send: (to, m) => { if (to === ME) o.onMessage(m); else bots.get(to)?.receive(m); },
    onDrop: (id) => { bots.get(id)?.stop(); bots.delete(id); },
  });
  room.join(ME, { ...o.profile, v: PROTO });
  CREW.forEach((c, i) => {
    const id = `bot${i}`;
    bots.set(id, new Bot(id, c.skill, room, clock, random));
    room.join(id, { name: c.name, avatar: c.avatar, clientId: id, v: PROTO });
  });
  return { room, send: (m) => room.handle(ME, m), close: () => { for (const b of bots.values()) b.stop(); room.dispose(); } };
}
