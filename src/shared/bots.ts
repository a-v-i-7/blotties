import { Room, realClock } from './engine.ts';
import type { Clock } from './engine.ts';
import { doodleOps, doodleWords } from './doodles.ts';
import { isLetter, normalize } from './text.ts';
import { WORDS } from './words/index.ts';
import type { Avatar, Lang, ServerMsg, Settings, StateView } from './types.ts';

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
  const clock = o.clock ?? realClock, random = o.random ?? Math.random;
  const bots = new Map<string, Bot>();
  const room = new Room({
    code: 'BOTS', isPublic: false, settings: { lang: o.lang, ...o.settings }, clock, random,
    isBot: (id) => id !== ME,
    // Bots only choose from words they can draw.
    wordsFor: (id, lang) => (id === ME ? null : doodleWords(lang)),
    send: (to, m) => { if (to === ME) o.onMessage(m); else bots.get(to)?.receive(m); },
    onDrop: (id) => { bots.get(id)?.stop(); bots.delete(id); },
  });
  room.join(ME, o.profile);
  CREW.forEach((c, i) => {
    const id = `bot${i}`;
    bots.set(id, new Bot(id, c.skill, room, clock, random));
    room.join(id, { name: c.name, avatar: c.avatar, clientId: id });
  });
  return { room, send: (m) => room.handle(ME, m), close: () => { for (const b of bots.values()) b.stop(); room.dispose(); } };
}
