import { MAX_SEATS } from '../clean.ts';
import type { Act, Avatar, ChatMsg, ClientMsg, Lang, Phase, SeatView, ServerMsg, Settings, Setup, StateView } from '../types.ts';

export interface Clock {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export interface Player {
  id: string; clientId: string; name: string; avatar: Avatar; v: number;
  score: number; gained: number; guessed: boolean; team: 0 | 1 | 2;
  vote: 0 | 1 | -1; votedAt: number; joinedAt: number; chatTimes: number[]; actTimes: number[]; askedAt: number;
}

/** What a game may use of the room it runs in. */
export interface Ctx {
  /** Everyone connected, in the order they joined. */
  readonly players: readonly Player[];
  readonly settings: Settings;
  readonly setup: Setup;
  readonly custom: readonly string[];
  /** Words, films and places this room has already seen. */
  readonly used: Set<string>;
  readonly clock: Clock;
  readonly random: () => number;
  /** Everyone shares one device. */
  readonly onePhone: boolean;
  readonly timeLeft: number;
  readonly timeTotal: number;
  wordsFor(id: string, lang: Lang): string[] | null;
  isOwner(p: Player): boolean;
  /** Starts the one phase timer, replacing whatever it was doing. Everyone sees it count down. */
  after(ms: number, fn: () => void): void;
  noTimer(): void;
  sync(): void;
  send(to: string, m: ServerMsg): void;
  chat(m: ChatMsg, to?: string): void;
  /** Writes the result into the room's table. Call once, when the winner is known. */
  record(winners: string[], played: string[]): void;
  toLobby(): void;
  /** Back to the lobby because too few people are left. */
  tooFew(): void;
}

export interface Game {
  readonly phase: Phase;
  /** The final screen is showing, so the game no longer needs anyone. */
  readonly over: boolean;
  start(): void;
  /** Someone sat down while the game runs: either new, or coming back. */
  join(p: Player): void;
  /** Bookkeeping for someone who just left. back is their new connection, if they already have one. */
  leave(p: Player, back?: Player): void;
  /** Then, whatever their leaving causes. Returns true if it already told everyone. */
  left(p: Player): boolean;
  act?(p: Player, a: Act): void;
  msg?(p: Player, m: ClientMsg): void;
  /** Returns true if the text was handled, for example as a guess. */
  chat?(p: Player, text: string): boolean;
  view(p: Player | undefined): Partial<StateView>;
  /** For computer players on the same device only. Never sent to anyone. */
  secret?(): { word: string; elapsed: number };
  dispose(): void;
}

export interface Seat { cid: string; name: string; total: number }

/**
 * Games where people keep a seat. A seat belongs to a person, not a connection,
 * so someone who drops out finds their answers, ticket or chit waiting.
 */
export abstract class SeatGame<S extends Seat> implements Game {
  readonly phase = 'play' as const;
  protected seats: S[] = [];
  protected ctx: Ctx;
  constructor(ctx: Ctx) { this.ctx = ctx; }

  abstract readonly over: boolean;
  abstract start(): void;
  abstract view(p: Player | undefined): Partial<StateView>;
  protected abstract newSeat(p: Player): S;

  protected online(s: S): Player | undefined { return this.ctx.players.findLast((p) => p.clientId === s.cid); }
  protected seatOf(p: Player | undefined): number { return p ? this.seats.findIndex((s) => s.cid === p.clientId) : -1; }
  protected seatView(s: S): SeatView { const p = this.online(s); return { id: p?.id ?? '', name: p?.name ?? s.name, total: s.total }; }
  /** Gives everyone here who has no seat yet one, up to a limit. Coming and going under new ids must not fill the memory or the screens. */
  protected seatAll(max = MAX_SEATS) {
    for (const p of this.ctx.players) if (this.seats.length < max && this.seatOf(p) < 0) this.seats.push(this.newSeat(p));
  }

  protected shown(s: S): { gained: number; guessed: boolean; team: 0 | 1 | 2; score?: number } { void s; return { gained: 0, guessed: false, team: 0 }; }
  /** Copies seats onto the players list, which every screen shows, then tells everyone. */
  protected publish() {
    for (const p of this.ctx.players) {
      const s = this.seats[this.seatOf(p)];
      const { gained, guessed, team, score } = s ? this.shown(s) : { gained: 0, guessed: false, team: 0 as const };
      if (s) s.name = p.name;
      p.score = score ?? s?.total ?? 0; p.gained = gained; p.guessed = guessed; p.team = team;
    }
    this.ctx.sync();
  }

  join(p: Player) { void p; this.publish(); }
  leave(p: Player, back?: Player) { void p; void back; }
  left(p: Player): boolean {
    void p;
    // People watching count too: they get a seat in the next round.
    if (!this.over && (this.ctx.players.length < 2 || !this.seats.some((s) => this.online(s)))) { this.ctx.tooFew(); return true; }
    this.publish();
    return true;
  }
  dispose() {}

  /** Records the result: whoever has the most points wins, if anyone has any. */
  protected settle() {
    const best = Math.max(0, ...this.seats.map((s) => s.total));
    this.ctx.record(best ? this.seats.filter((s) => s.total === best).map((s) => s.cid) : [], this.seats.map((s) => s.cid));
  }
}
