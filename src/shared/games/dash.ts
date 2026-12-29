import type { Act, StateView } from '../types.ts';
import { normalize } from '../text.ts';
import { shuffle } from '../random.ts';
import { SeatGame } from './api.ts';
import type { Player, Seat } from './api.ts';

export const CATS = ['Name', 'Place', 'Animal', 'Thing'];
/** Q, X and Z start too few names, places and animals. */
export const LETTERS = [...'ABCDEFGHIJKLMNOPRSTUVWY'];
/** lock gives the last words typed time to arrive over a slow connection. */
export const DASH_TIMING = { ready: 3000, lock: 1500, review: 15000, empty: 4000, scores: 6000, over: 12000, rush: 10000 };
const UNIQUE = 10, SHARED = 5;

interface DashSeat extends Seat {
  /** Here since this round began, so they write and vote in it. */
  in: boolean;
  done: boolean;
  gained: number;
  answers: string[];
  /** For each box, the seats that say this answer is wrong. */
  no: Set<string>[];
}

const same = (s: string) => normalize(s).replace(/ /g, '');

/** Name, Place, Animal, Thing. */
export class DashGame extends SeatGame<DashSeat> {
  private step: 'ready' | 'write' | 'lock' | 'review' | 'scores' | 'over' = 'ready';
  private round = 0;
  private letters: string[] = [];
  private page = 0;
  private rushed = false;

  get over() { return this.step === 'over'; }
  private get letter() { return this.letters[this.round - 1]; }

  start() { this.letters = shuffle(LETTERS, this.ctx.random); this.nextRound(); }

  protected newSeat(p: Player): DashSeat { return { cid: p.clientId, name: p.name, total: 0, in: false, done: false, gained: 0, answers: [], no: [] }; }
  protected shown(s: DashSeat) { return { gained: s.gained, guessed: s.done && this.step === 'write', team: 0 as const }; }

  private nextRound() {
    if (this.round >= this.ctx.setup.dash.rounds) {
      this.step = 'over';
      this.settle();
      this.ctx.after(DASH_TIMING.over, () => this.ctx.toLobby());
      return this.publish();
    }
    this.round++;
    this.rushed = false;
    this.page = 0;
    this.seatAll();
    for (const s of this.seats) { s.in = !!this.online(s); s.done = false; s.gained = 0; s.answers = CATS.map(() => ''); s.no = CATS.map(() => new Set()); }
    this.step = 'ready';
    this.ctx.after(DASH_TIMING.ready, () => {
      this.step = 'write';
      this.ctx.after(this.ctx.setup.dash.time * 1000, () => this.lock());
      this.publish();
    });
    this.publish();
  }

  private lock() {
    this.step = 'lock';
    this.ctx.after(DASH_TIMING.lock, () => this.review(0));
    this.publish();
  }

  private review(page: number) {
    this.step = 'review';
    this.page = page;
    const any = this.seats.some((s) => s.in && this.fits(s.answers[page]));
    this.ctx.after(any ? DASH_TIMING.review : DASH_TIMING.empty, () => this.turnPage());
    this.publish();
  }

  private turnPage() {
    this.mark().forEach((m, i) => { this.seats[i].gained += m.pts; });
    if (this.page < CATS.length - 1) return this.review(this.page + 1);
    for (const s of this.seats) s.total += s.gained;
    this.step = 'scores';
    this.ctx.after(DASH_TIMING.scores, () => this.nextRound());
    this.publish();
  }

  // ---- scoring ----

  private fits(text: string) { const w = same(text); return w.length > 1 && w[0].toUpperCase() === this.letter; }

  private voters() { return this.seats.filter((s) => s.in && this.online(s)); }

  private marks: { pts: number; no: number }[] | null = null;
  protected publish() { this.marks = null; super.publish(); }
  /** The points for every seat's answer in the open box. An answer is out when more than half of the other players say so. */
  private mark() {
    const voters = this.voters(), here = new Set(voters.map((s) => s.cid)), found = new Map<string, number>();
    const rows = this.seats.map((s) => {
      const text = s.in ? s.answers[this.page] : '', no = s.in ? [...s.no[this.page]].filter((c) => here.has(c)).length : 0;
      const others = voters.length - (here.has(s.cid) ? 1 : 0), key = s.in && this.fits(text) && no * 2 <= others ? same(text) : '';
      if (key) found.set(key, (found.get(key) ?? 0) + 1);
      return { key, no };
    });
    return rows.map(({ key, no }) => ({ no, pts: !key ? 0 : found.get(key)! > 1 ? SHARED : UNIQUE }));
  }

  // ---- what players do ----

  act(p: Player, a: Act) {
    const s = this.seats[this.seatOf(p)];
    if (a.k === 'next' && this.ctx.isOwner(p)) {
      if (this.step === 'review') this.turnPage();
      return;
    }
    if (!s?.in) return;
    if (a.k === 'fill' && (this.step === 'write' || this.step === 'lock')) {
      s.answers[a.i] = a.text.trim();
      if (s.done) { s.done = false; this.publish(); }
    } else if (a.k === 'done' && this.step === 'write' && !s.done) {
      s.done = true;
      const full = s.answers.every((t) => this.fits(t));
      if (this.voters().every((o) => o.done)) return this.review(0);
      if (this.ctx.setup.dash.rush && !this.rushed && full && this.ctx.timeLeft > DASH_TIMING.rush) {
        this.rushed = true;
        this.ctx.chat({ kind: 'info', text: `${p.name} is done. 10 seconds left!` });
        this.ctx.after(DASH_TIMING.rush, () => this.lock());
      }
      this.publish();
    } else if (a.k === 'no' && this.step === 'review') {
      const target = this.seats[a.seat];
      if (!target || target === s || !target.in || !this.fits(target.answers[this.page])) return;
      const no = target.no[this.page];
      if (!no.delete(s.cid)) no.add(s.cid);
      this.publish();
    }
  }

  left(p: Player) {
    if (this.step === 'write' && this.voters().length > 1 && this.voters().every((o) => o.done)) { this.review(0); return true; }
    return super.left(p);
  }

  view(p: Player | undefined): Partial<StateView> {
    const me = this.seatOf(p), mine = this.seats[me], open = this.step === 'review';
    // The same for everyone, so work it out once and not once for each player.
    const marks = open ? this.marks ??= this.mark() : [];
    return {
      play: {
        game: 'dash', step: this.step, round: this.round, rounds: this.ctx.setup.dash.rounds, letter: this.step === 'ready' ? '' : this.letter, cats: CATS,
        seats: this.seats.map((s) => ({ ...this.seatView(s), done: s.done, gained: s.gained })),
        me: mine?.in ? me : -1, mine: mine?.in ? [...mine.answers] : [], page: this.page,
        // Nobody sees anyone else's answers until they are being checked, and then one box at a time.
        rows: open ? this.seats.flatMap((s, i) => (s.in ? [{
          seat: i, text: s.answers[this.page], ...marks[i],
          myNo: !!mine && s.no[this.page].has(mine.cid), ok: this.fits(s.answers[this.page]),
        }] : [])) : null,
      },
    };
  }
}
