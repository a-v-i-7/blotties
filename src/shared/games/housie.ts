import type { Act, StateView } from '../types.ts';
import { shuffle } from '../random.ts';
import { SeatGame } from './api.ts';
import type { Player, Seat } from './api.ts';
import { makeTicket, row } from './ticket.ts';
import type { Ticket } from './ticket.ts';

export const PRIZES = [
  { name: 'Early five', pts: 30 }, { name: 'Top line', pts: 40 }, { name: 'Middle line', pts: 40 }, { name: 'Bottom line', pts: 40 }, { name: 'Full house', pts: 100 },
];
const FULL = 4;
/** hold keeps a claim open long enough for someone on a slow connection to share it. */
export const HOUSIE_TIMING = { ready: 5000, hold: 3000, last: 20000, over: 12000 };
/** After this many numbers a fresh ticket could win on arrival, so latecomers watch. */
const LATE = 10;

interface HousieSeat extends Seat { ticket: Ticket | null; locked: boolean; /** Handed out after the start. */ late: boolean }

export function complete(t: Ticket, prize: number, called: ReadonlySet<number>): boolean {
  const hit = (list: number[]) => list.filter((n) => called.has(n)).length;
  if (prize === 0) return hit(t.filter(Boolean)) >= 5;
  if (prize === FULL) return hit(t.filter(Boolean)) === 15;
  return hit(row(t, prize - 1)) === 5;
}

/** Tambola: numbers are called, and players claim lines on their tickets. */
export class HousieGame extends SeatGame<HousieSeat> {
  private step: 'ready' | 'play' | 'over' = 'ready';
  private order: number[] = [];
  private count = 0;
  private dealt = false;
  private prizes = PRIZES.map((p) => ({ pts: p.pts, by: [] as number[], open: false, settled: false }));

  get over() { return this.step === 'over'; }
  private get called() { return this.order.slice(0, this.count); }

  protected newSeat(p: Player): HousieSeat {
    return { cid: p.clientId, name: p.name, total: 0, ticket: this.newTicket(), locked: false, late: this.dealt };
  }

  /** None of the numbers already called are on it, so coming in again and again can't fish for a lucky one. */
  private newTicket(): Ticket {
    const called = new Set(this.called);
    for (;;) {
      const t = makeTicket(this.ctx.random);
      if (!t.some((n) => called.has(n)) && !this.seats.some((s) => s.ticket?.every((n, i) => n === t[i]))) return t;
    }
  }

  start() {
    this.order = shuffle(Array.from({ length: 90 }, (_, i) => i + 1), this.ctx.random);
    this.seatAll();
    this.dealt = true;
    this.ctx.after(HOUSIE_TIMING.ready, () => { this.step = 'play'; this.call(); });
    this.publish();
  }

  join(p: Player) {
    if (this.count <= LATE && !this.over) {
      this.seatAll();
      const s = this.seats[this.seatOf(p)];
      if (s) s.ticket ??= this.newTicket();
    }
    super.join(p);
  }

  /** A late ticket is only good while its player stays. Otherwise one person could collect many and come back as whoever is winning. */
  leave(p: Player, back?: Player) {
    const s = this.seats[this.seatOf(p)];
    if (s?.late && !back && !this.online(s)) s.ticket = null;
  }

  private call() {
    this.settlePrizes();
    if (this.prizes[FULL].settled || this.count >= 90) return this.finish();
    this.count++;
    for (const s of this.seats) s.locked = false;
    this.wait();
    this.publish();
  }

  /** Waits for the next number. With no pace, the owner asks for it. */
  private wait(least = 0) {
    const { pace } = this.ctx.setup.housie;
    if (this.count >= 90) this.ctx.after(HOUSIE_TIMING.last, () => this.call());
    else if (pace) this.ctx.after(Math.max(pace * 1000, least), () => this.call());
    else this.ctx.noTimer();
  }

  private settlePrizes() {
    this.prizes.forEach((p, i) => {
      if (!p.open) return;
      p.open = false;
      p.settled = true;
      const each = Math.floor(p.pts / p.by.length);
      for (const s of p.by) this.seats[s].total += each;
      const names = p.by.map((s) => this.seats[s].name);
      this.ctx.chat({ kind: 'correct', text: `${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]} won ${PRIZES[i].name}${names.length > 1 ? `, ${each} each` : ''}!`.slice(0, 240) });
    });
  }

  private finish() {
    this.step = 'over';
    this.settle();
    this.ctx.after(HOUSIE_TIMING.over, () => this.ctx.toLobby());
    this.publish();
  }

  act(p: Player, a: Act) {
    if (this.step !== 'play') return;
    if (a.k === 'next') {
      // While a claim is open the timer runs, and the next number has to wait for it.
      if (this.ctx.isOwner(p) && !this.ctx.setup.housie.pace && this.count < 90 && !this.ctx.timeLeft) this.call();
      return;
    }
    const me = this.seatOf(p), s = this.seats[me];
    if (a.k !== 'claim' || !s?.ticket || s.locked) return;
    const prize = this.prizes[a.prize];
    if (prize.settled || prize.by.includes(me)) return;
    if (!complete(s.ticket, a.prize, new Set(this.called))) {
      s.locked = true;
      this.ctx.chat({ kind: 'warn', text: `Not yet! ${PRIZES[a.prize].name} isn't complete. You can claim again after the next number.` }, p.id);
      return this.publish();
    }
    prize.by.push(me);
    if (!prize.open) {
      prize.open = true;
      this.ctx.chat({ kind: 'info', text: `${p.name} claims ${PRIZES[a.prize].name}` });
      if (this.ctx.timeLeft < HOUSIE_TIMING.hold) {
        const auto = this.ctx.setup.housie.pace || this.count >= 90;
        this.ctx.after(HOUSIE_TIMING.hold, () => {
          if (auto || this.prizes[FULL].open) return this.call();
          this.ctx.noTimer();
          this.publish();
        });
      }
    }
    this.publish();
  }

  view(p: Player | undefined): Partial<StateView> {
    const me = this.seatOf(p), s = this.seats[me];
    return {
      play: {
        game: 'housie', step: this.step, called: this.called, ticket: s?.ticket ?? null,
        prizes: this.prizes.map(({ pts, by, open }) => ({ pts, by: [...by], open })),
        seats: this.seats.map((x) => this.seatView(x)), me, locked: !!s?.locked, pace: this.ctx.setup.housie.pace,
      },
    };
  }
}
