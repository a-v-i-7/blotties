import type { Act, ChitKind, StateView } from '../types.ts';
import { PLACES } from '../content/places.ts';
import { shuffle } from '../random.ts';
import { filmsIn } from '../words/films.ts';
import { SeatGame } from './api.ts';
import type { Ctx, Player, Seat } from './api.ts';

export const CHIT_NAMES: Record<ChitKind, string> = { raja: 'Raja Mantri', thirudan: 'Thirudan Police', charades: 'Dumb Charades', spy: 'Find the Spy', own: 'Your own chits' };
export const CHIT_LIMITS: Record<ChitKind, [min: number, max: number]> = { raja: [3, 10], thirudan: [3, 10], charades: [4, 20], spy: [3, 12], own: [2, 20] };
export const TEAMS = ['Team Mango', 'Team Lime'];
export const VOTE_MS = 30000;
export const REDEAL_MS = 10000;
const FILM_PTS = 10, SPY_CAUGHT = 10, SPY_AWAY = 30;

interface Accuse {
  roles: { name: string; note: string }[];
  /** The chits for each number of players, as places in roles. The last list repeats its extra for anyone more. */
  deal: Record<number, number[]>;
  extra: number;
  seeker: number;
  target: number;
  /** Everyone is told who has these. */
  open: number[];
}
export const ACCUSE: Record<'raja' | 'thirudan', Accuse> = {
  raja: {
    roles: [
      { name: 'Raja', note: 'You are the king. Everyone will be told.' }, { name: 'Rani', note: 'Keep a straight face.' }, { name: 'Mantri', note: 'Find the Chor.' },
      { name: 'Senapati', note: 'Keep a straight face.' }, { name: 'Sipahi', note: 'Keep a straight face.' }, { name: 'Praja', note: 'Keep a straight face.' }, { name: 'Chor', note: 'Do not get caught.' },
    ],
    deal: { 3: [2, 4, 6], 4: [0, 2, 4, 6], 5: [0, 1, 2, 4, 6], 6: [0, 1, 2, 3, 4, 6] }, extra: 5, seeker: 2, target: 6, open: [0, 2],
  },
  thirudan: {
    roles: [
      { name: 'Raja', note: 'Keep a straight face.' }, { name: 'Rani', note: 'Keep a straight face.' }, { name: 'Mantri', note: 'Keep a straight face.' },
      { name: 'Police', note: 'Find the Thirudan.' }, { name: 'Makkal', note: 'Keep a straight face.' }, { name: 'Thirudan', note: 'Do not get caught.' },
    ],
    deal: { 3: [0, 3, 5], 4: [0, 1, 3, 5], 5: [0, 1, 2, 3, 5] }, extra: 4, seeker: 3, target: 5, open: [3],
  },
};
export function rolesFor(kind: 'raja' | 'thirudan', n: number): number[] {
  const { deal, extra } = ACCUSE[kind], most = Math.max(...Object.keys(deal).map(Number));
  return deal[n] ?? [...deal[most], ...Array<number>(Math.max(0, n - most)).fill(extra)];
}

interface Chit { role: number; label: string; title: string; note: string; pts: number | null }
interface ChitSeat extends Seat {
  in: boolean; seen: boolean; team: 0 | 1 | 2; chit: Chit | null; gained: number; vote: number;
  /** When they last asked for a new deal. */
  asked: number;
}

/** Secret chits are dealt by the app, and the game itself is played out loud. */
export class ChitGame extends SeatGame<ChitSeat> {
  private step: 'teams' | 'peek' | 'play' | 'vote' | 'result' | 'over' = 'peek';
  private kind: ChitKind;
  private deal = 0;
  private dealId = 0;
  private turn = -1;
  private picked = -1;
  private caught: boolean | null = null;
  private hidden = '';
  private swaps = 0;
  private teamPts: [number, number] = [0, 0];
  /** Who acted last in each team. */
  private last: [number, number] = [-1, -1];

  constructor(ctx: Ctx) { super(ctx); this.kind = ctx.setup.chit.kind; }

  get over() { return this.step === 'over'; }
  private get deals() { const { deals } = this.ctx.setup.chit; return this.kind === 'own' ? 0 : this.kind === 'charades' ? deals * 2 : deals; }

  protected newSeat(p: Player): ChitSeat { return { cid: p.clientId, name: p.name, total: 0, in: false, seen: false, team: 0, chit: null, gained: 0, vote: -1, asked: -Infinity }; }
  protected shown(s: ChitSeat) { return { gained: s.gained, guessed: s.seen && this.step === 'peek', team: s.team, score: s.team ? this.teamPts[s.team - 1] : s.total }; }

  start() {
    if (this.kind !== 'charades') return this.next();
    this.seatAll(CHIT_LIMITS.charades[1]);
    this.seats.forEach((s, i) => { s.team = i % 2 ? 2 : 1; });
    this.step = 'teams';
    this.publish();
  }

  join(p: Player) {
    if (this.kind === 'charades' && !this.over && this.seatOf(p) < 0) {
      this.seatAll(CHIT_LIMITS.charades[1]);
      for (const s of this.seats) if (!s.team) s.team = this.team(1).length > this.team(2).length ? 2 : 1;
    }
    super.join(p);
  }

  left(p: Player) {
    // Without the actor there is nothing to guess, so their turn is over.
    if (this.kind === 'charades' && (this.step === 'peek' || this.step === 'play') && this.turn >= 0 && !this.online(this.seats[this.turn]) && this.team(1).length && this.team(2).length) { this.endFilm(false); return true; }
    return super.left(p);
  }

  private team(n: number) { return this.seats.filter((s) => s.team === n && this.online(s)); }

  // ---- dealing ----

  private next() {
    if (this.deals && this.deal >= this.deals) return this.finish();
    this.deal++;
    if (this.kind === 'charades') return this.nextActor();
    this.seatAll();
    this.dealOut();
  }

  /** Every deal is a fresh shuffle that knows nothing about the last one. */
  private dealOut() {
    const { chit } = this.ctx.setup, [min, max] = CHIT_LIMITS[this.kind];
    const here = this.seats.filter((s) => this.online(s)).slice(0, max);
    if (here.length < min) return this.ctx.tooFew();
    this.clear();
    let chits: Chit[];
    if (this.kind === 'raja' || this.kind === 'thirudan') {
      const { roles } = ACCUSE[this.kind], pts = this.points;
      chits = rolesFor(this.kind, here.length).map((r) => ({ role: r, label: roles[r].name, title: roles[r].name, note: roles[r].note, pts: pts[r] }));
    } else if (this.kind === 'spy') {
      this.hidden = this.fresh(PLACES);
      chits = here.map((_, i) => (i ? { role: 0, label: 'Knew the place', title: this.hidden, note: 'Do not say it out loud.', pts: null } : { role: 1, label: 'Spy', title: 'Spy', note: 'Listen, and work out the place.', pts: null }));
    } else {
      const lines = shuffle(chit.lines, this.ctx.random).slice(0, here.length);
      chits = here.map((_, i) => ({ role: 0, label: lines[i] ?? 'Plain chit', title: lines[i] ?? 'Plain chit', note: chit.title, pts: null }));
    }
    shuffle(chits, this.ctx.random).forEach((c, i) => { here[i].in = true; here[i].chit = c; });
    this.step = 'peek';
    this.ctx.noTimer();
    this.publish();
  }

  private get points() { return this.kind === 'raja' ? this.ctx.setup.chit.rajaPts : this.ctx.setup.chit.thiruPts; }

  private clear() {
    this.dealId++;
    this.turn = this.picked = -1;
    this.caught = null;
    this.hidden = '';
    for (const s of this.seats) { s.in = s.seen = false; s.chit = null; s.gained = 0; s.vote = -1; }
  }

  /** Something this room hasn't had yet, until they have all come up. */
  private fresh(list: readonly string[]): string {
    const { used, random } = this.ctx;
    if (list.every((x) => used.has(x))) for (const x of list) if (x !== this.hidden || list.length === 1) used.delete(x);
    const left = list.filter((x) => !used.has(x)), x = left[Math.floor(random() * left.length)];
    used.add(x);
    return x;
  }

  // ---- charades ----

  private nextActor() {
    this.clear();
    const t = this.deal % 2 ? 0 : 1, n = this.seats.length;
    for (let i = 1; i <= n && this.turn < 0; i++) {
      const at = (this.last[t] + i + n) % n, s = this.seats[at];
      if (s.team === t + 1 && this.online(s)) this.turn = at;
    }
    if (this.turn < 0) return this.ctx.tooFew();
    this.last[t] = this.turn;
    this.swaps = 1;
    this.step = 'peek';
    this.giveFilm();
    this.ctx.noTimer();
    this.publish();
  }

  private giveFilm() {
    const { films } = this.ctx.setup.chit, s = this.seats[this.turn];
    this.hidden = this.fresh(films === '' && this.ctx.custom.length ? this.ctx.custom : filmsIn(films));
    s.in = true;
    s.seen = false;
    s.chit = { role: 0, label: 'Actor', title: this.hidden, note: 'Act it out. No words, no sounds.', pts: null };
  }

  private endFilm(ok: boolean) {
    this.caught = ok;
    if (ok) this.teamPts[this.seats[this.turn].team - 1] += FILM_PTS;
    this.step = 'result';
    this.ctx.noTimer();
    this.publish();
  }

  // ---- finding out ----

  private play() {
    this.step = 'play';
    if (this.kind === 'raja' || this.kind === 'thirudan') {
      const { seeker } = ACCUSE[this.kind];
      this.turn = this.seats.findIndex((s) => s.in && s.chit?.role === seeker);
    }
    if (this.kind === 'spy') this.ctx.after(this.ctx.setup.chit.talkTime * 1000, () => { if (this.ctx.onePhone) this.publish(); else this.vote(); });
    this.publish();
  }

  private vote() {
    this.step = 'vote';
    this.ctx.after(VOTE_MS, () => this.tally());
    this.publish();
  }

  private tally() {
    const votes = this.votes(), most = Math.max(...votes), top = votes.flatMap((n, i) => (n === most ? [i] : []));
    this.spyResult(most > 0 && top.length === 1 ? top[0] : -1);
  }
  private votes() { return this.seats.map((_, i) => this.seats.filter((s) => s.in && s.vote === i).length); }

  private spyResult(picked: number) {
    this.picked = picked;
    this.caught = picked >= 0 && this.seats[picked].chit?.role === 1;
    for (const s of this.seats) if (s.in) s.gained = s.chit!.role === 1 ? (this.caught ? 0 : SPY_AWAY) : this.caught ? SPY_CAUGHT : 0;
    this.result();
  }

  private accuse(picked: number) {
    const { seeker, target } = ACCUSE[this.kind as 'raja' | 'thirudan'], pts = this.points;
    this.picked = picked;
    this.caught = this.seats[picked].chit!.role === target;
    // A wrong guess hands the seeker's points to the one who got away.
    for (const s of this.seats) if (s.in) { const r = s.chit!.role; s.gained = pts[this.caught ? r : r === seeker ? target : r === target ? seeker : r]; }
    this.result();
  }

  private result() {
    for (const s of this.seats) s.total += s.gained;
    this.step = 'result';
    this.ctx.noTimer();
    this.publish();
  }

  private finish() {
    this.step = 'over';
    this.ctx.noTimer();
    if (this.kind === 'charades') {
      const best = Math.max(...this.teamPts);
      this.ctx.record(best ? this.seats.filter((s) => s.team && this.teamPts[s.team - 1] === best).map((s) => s.cid) : [], this.seats.map((s) => s.cid));
    } else this.settle();
    this.publish();
  }

  // ---- what players do ----

  act(p: Player, a: Act) {
    const me = this.seatOf(p), s = this.seats[me], owner = this.ctx.isOwner(p), dealt = !!s?.in;
    switch (a.k) {
      case 'next': return this.onNext(owner, me);
      case 'done':
        if (!dealt || s.seen || (this.step !== 'peek' && !(this.step === 'play' && this.kind === 'charades'))) return;
        s.seen = true;
        if (this.step === 'peek' && this.kind !== 'charades' && this.seats.every((x) => !x.in || x.seen)) return this.play();
        return this.publish();
      case 'pick': return this.onPick(me, a.seat, owner);
      case 'redeal':
        if (!dealt || this.kind === 'charades' || !['peek', 'play', 'vote'].includes(this.step)) return;
        // Once the vote is open, a new deal would let a spy who is about to be caught get away.
        if (this.step === 'vote' && !owner) return;
        if (!this.ctx.onePhone && this.ctx.clock.now() - s.asked < REDEAL_MS) return this.ctx.chat({ kind: 'warn', text: 'You just asked for a new deal. Wait a few seconds.' }, p.id);
        s.asked = this.ctx.clock.now();
        this.ctx.chat({ kind: 'info', text: `${p.name} asked for a new deal` });
        return this.dealOut();
      case 'start':
        if (this.kind !== 'charades' || this.step !== 'peek' || me !== this.turn || !s.seen) return;
        this.step = 'play';
        this.ctx.after(this.ctx.setup.chit.actTime * 1000, () => this.publish());
        return this.publish();
      case 'result':
        // The owner can skip an actor who never gets going.
        if (this.kind === 'charades' && this.step === 'peek' && owner && !a.ok && !this.ctx.onePhone) return this.endFilm(false);
        if (this.kind === 'charades' && this.step === 'play' && (me === this.turn || owner)) this.endFilm(a.ok); return;
      case 'swap':
        if (this.kind !== 'charades' || me !== this.turn || !this.swaps || (this.step !== 'peek' && this.step !== 'play')) return;
        this.swaps--;
        this.giveFilm();
        return this.publish();
      case 'show':
        if (this.kind !== 'own' || !owner || (this.step !== 'play' && this.step !== 'peek')) return;
        return this.result();
    }
  }

  private onNext(owner: boolean, me: number) {
    if (this.step === 'result' && (owner || (this.kind === 'charades' && me === this.turn))) return this.next();
    if (!owner) return;
    if (this.step === 'over') return this.ctx.toLobby();
    if (this.step === 'teams' && this.team(1).length > 1 && this.team(2).length > 1) return this.next();
    // On one phone every chit has to be looked at in turn, so there is nobody to skip.
    if (this.step === 'peek' && this.kind !== 'charades' && !this.ctx.onePhone) return this.play();
    if (this.step === 'play' && this.kind === 'spy' && !this.ctx.onePhone) return this.vote();
  }

  private onPick(me: number, target: number, owner: boolean) {
    const t = this.seats[target];
    if (!t || me < 0) return;
    if (this.step === 'teams') {
      if (me !== target && !owner) return;
      t.team = t.team === 1 ? 2 : 1;
      return this.publish();
    }
    if (!t.in) return;
    if (this.step === 'play' && (this.kind === 'raja' || this.kind === 'thirudan')) {
      if (me === this.turn && !ACCUSE[this.kind].open.includes(t.chit!.role)) this.accuse(target);
    } else if (this.kind === 'spy' && this.step === 'play' && this.ctx.onePhone) {
      if (owner) this.spyResult(target);
    } else if (this.step === 'vote' && this.seats[me].in && me !== target) {
      this.seats[me].vote = target;
      if (this.seats.every((s) => !s.in || !this.online(s) || s.vote >= 0)) this.tally(); else this.publish();
    }
  }

  view(p: Player | undefined): Partial<StateView> {
    const me = this.seatOf(p), mine = this.seats[me], shown = this.step === 'result';
    const open = this.step === 'play' && (this.kind === 'raja' || this.kind === 'thirudan') ? ACCUSE[this.kind].open : [];
    const votes = this.votes();
    // On one phone a chit opens once. Letting go of it locks it until the result, so no screen can bring it back.
    const locked = shown || this.step === 'over' || (this.ctx.onePhone && !!mine?.seen);
    return {
      play: {
        game: 'chit', kind: this.kind, step: this.step, deal: this.deal, deals: this.deals, dealId: this.dealId,
        title: this.kind === 'own' && this.ctx.setup.chit.title ? this.ctx.setup.chit.title : CHIT_NAMES[this.kind],
        seats: this.seats.map((s) => ({
          ...this.seatView(s), in: s.in, seen: s.seen, team: s.team, gained: s.gained, votes: shown ? votes[this.seats.indexOf(s)] : 0,
          role: s.in && s.chit && (shown || open.includes(s.chit.role)) ? s.chit.label : null,
        })),
        me: mine?.in || mine?.team ? me : -1,
        chit: mine?.in && mine.chit && !locked ? { title: mine.chit.title, note: mine.chit.note, pts: mine.chit.pts } : null,
        turn: this.turn, picked: this.step === 'vote' ? mine?.vote ?? -1 : shown ? this.picked : -1, caught: shown ? this.caught : null,
        secret: shown && this.hidden ? this.hidden : null, swaps: this.swaps, teamPts: [...this.teamPts],
      },
    };
  }
}
