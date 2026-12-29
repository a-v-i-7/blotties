import { MAX_FILLS, MAX_OPS, MAX_POINTS, MAX_UNDOS, cleanOp } from '../clean.ts';
import { MIN_CUSTOM_ONLY } from '../types.ts';
import type { ClientMsg, DrawOp, Phase, StateView, WordMode } from '../types.ts';
import { isClose, isCorrect, isLetter, maskWord } from '../text.ts';
import { filmsIn } from '../words/films.ts';
import { WORDS } from '../words/index.ts';
import type { Ctx, Game, Player } from './api.ts';

export const TIMING = { choose: 15000, reveal: 6000, gameover: 14000 };
const MAX_AWAY = 100;
const VOTE_MS = 1500;
const OPS_CHUNK = 6000;

/** Above 1, so drawing well beats the average guesser. Below 2, so guessing always helps the guesser more than the artist. */
const ARTIST_SHARE = 1.25;
/** For a drawing that everyone got. */
const FULL_HOUSE = 50;
const round5 = (n: number) => Math.round(n / 5) * 5;

/** What someone who dropped out of a running game gets back if they return. */
interface Saved { score: number; gained: number; guessed: boolean; counted: boolean; turn: number; drew: boolean; eligible: boolean }

/** Draw and Guess: one draws, the rest guess. */
export class DrawGame implements Game {
  phase: Phase = 'choosing';
  private ctx: Ctx;
  private drawn = new Set<string>();
  private away = new Map<string, Saved>();
  // This turn's tally. It is kept as guesses arrive, so people coming and going can't change it.
  private eligible = new Set<string>();
  private correct = 0;
  private rightCount = 0;
  private rightSum = 0;
  private round = 1;
  private turn = 0;
  private drawerId: string | null = null;
  private word = '';
  private revealed = new Set<number>();
  private choices: string[] = [];
  private ops: DrawOp[] = [];
  private pointCount = 0;
  private fills = 0;
  private undos = 0;
  private endReason: StateView['endReason'] = null;
  private hintTimers: unknown[] = [];

  constructor(ctx: Ctx) { this.ctx = ctx; }

  get over() { return this.phase === 'gameover'; }
  /** Two film titles at once would be no fun to draw. */
  private get mode(): WordMode { const { wordMode, films } = this.ctx.settings; return wordMode === 'combo' && films ? 'normal' : wordMode; }

  start() { this.nextTurn(); }

  secret() { return { word: this.word, elapsed: this.ctx.timeTotal ? 1 - this.ctx.timeLeft / this.ctx.timeTotal : 1 }; }

  join(p: Player) {
    const saved = this.away.get(p.clientId);
    if (saved) { this.away.delete(p.clientId); this.restore(p, saved); }
    this.ctx.sync();
    this.sendOps(p.id);
  }

  leave(gone: Player, back?: Player) {
    const saved: Saved = {
      score: gone.score, gained: gone.gained, guessed: gone.guessed, counted: this.phase !== 'drawing',
      turn: this.turn, drew: this.drawn.has(gone.id), eligible: this.eligible.has(gone.id),
    };
    if (back) return this.restore(back, saved);
    this.away.set(gone.clientId, saved);
    if (this.away.size > MAX_AWAY) this.away.delete(this.away.keys().next().value!);
  }

  left(gone: Player): boolean {
    if (gone.id === this.drawerId && (this.phase === 'choosing' || this.phase === 'drawing')) this.endTurn('left');
    else if (this.phase === 'drawing' && this.everyoneGuessed()) this.endTurn('all');
    else return false;
    return true;
  }

  msg(p: Player, m: ClientMsg) {
    switch (m.t) {
      case 'ops': return this.onOps(p, m.ops);
      case 'undo': return this.onUndo(p);
      case 'pick':
        if (this.phase === 'choosing' && p.id === this.drawerId && Number.isInteger(m.i) && m.i >= 0 && m.i < this.choices.length) this.beginDrawing(this.choices[m.i]);
        return;
      case 'rate': {
        const now = this.ctx.clock.now();
        if (this.phase !== 'drawing' || p.id === this.drawerId || (m.v !== 1 && m.v !== -1) || p.vote === m.v || now - p.votedAt < VOTE_MS) return;
        p.vote = m.v;
        p.votedAt = now;
        this.ctx.chat({ kind: 'info', text: `${p.name} ${m.v === 1 ? 'likes' : 'dislikes'} the drawing` });
        return this.ctx.sync();
      }
    }
  }

  dispose() { this.clearHints(); for (const p of this.ctx.players) this.ctx.send(p.id, { t: 'wipe' }); }

  /** Gives a returning player their score back, without letting them draw or guess twice. */
  private restore(p: Player, s: Saved) {
    p.score += s.score;
    if (s.drew) this.drawn.add(p.id);
    if (s.turn === this.turn) {
      if (s.eligible) this.eligible.add(p.id);
      if (p.guessed) { if (s.counted) p.score -= s.gained; return; } // one word pays once
      p.gained = s.gained;
      p.guessed = s.guessed;
      if (this.phase === 'drawing') return; // added when the turn ends
    }
    if (!s.counted) p.score += s.gained;
  }

  private find(id: string) { return this.ctx.players.find((p) => p.id === id); }

  // ---- game flow ----

  private nextTurn() {
    let next = this.ctx.players.find((p) => !this.drawn.has(p.id));
    if (!next) {
      if (this.round >= this.ctx.settings.rounds) return this.gameOver();
      this.round++;
      this.drawn.clear();
      for (const s of this.away.values()) s.drew = false;
      next = this.ctx.players[0];
    }
    this.drawn.add(next.id);
    this.turn++;
    this.drawerId = next.id;
    this.phase = 'choosing';
    this.word = '';
    this.endReason = null;
    this.revealed.clear();
    this.wipe();
    for (const p of this.ctx.players) { p.gained = 0; p.guessed = false; p.vote = 0; }
    this.choices = this.pickWords(this.ctx.wordsFor(next.id, this.ctx.settings.lang));
    this.schedule(TIMING.choose, () => this.beginDrawing(this.choices[Math.floor(this.ctx.random() * this.choices.length)]));
    this.ctx.sync();
  }

  private pickWords(fixed: string[] | null): string[] {
    const { lang, wordCount, customOnly, films } = this.ctx.settings;
    const normal = films ? filmsIn(films) : WORDS[lang];
    const onlyCustom = customOnly && this.ctx.custom.length >= MIN_CUSTOM_ONLY;
    const taken = new Set<string>();
    const draw = (): string => {
      // Mixed in with a language, each custom word comes up once. Alone, they repeat when they run out.
      const unused = this.ctx.custom.some((w) => !this.ctx.used.has(w) && !taken.has(w));
      const useCustom = !fixed && (onlyCustom || (unused && this.ctx.random() < 0.5));
      const pool = fixed ?? (useCustom ? this.ctx.custom : normal);
      let fresh = pool.filter((w) => !this.ctx.used.has(w) && !taken.has(w));
      if (!fresh.length) {
        // Every word has come up already, so let this list repeat.
        for (const w of pool) this.ctx.used.delete(w);
        fresh = pool.filter((w) => !taken.has(w));
      }
      if (!fresh.length) fresh = normal.filter((w) => !taken.has(w));
      const w = fresh[Math.floor(this.ctx.random() * fresh.length)];
      taken.add(w);
      return w;
    };
    return Array.from({ length: wordCount }, () => (this.mode === 'combo' && !fixed ? `${draw()}+${draw()}` : draw()));
  }

  private beginDrawing(word: string) {
    this.word = word;
    for (const part of word.split('+')) this.ctx.used.add(part);
    this.phase = 'drawing';
    this.choices = [];
    this.eligible = new Set(this.ctx.players.filter((p) => p.id !== this.drawerId).map((p) => p.id));
    this.correct = this.rightCount = this.rightSum = 0;
    const ms = this.ctx.settings.drawTime * 1000;
    this.schedule(ms, () => this.endTurn('time'));
    if (this.mode !== 'hidden') {
      const letters = [...word].filter(isLetter).length;
      const n = Math.min(this.ctx.settings.hints, Math.max(0, letters - 2));
      for (let i = 0; i < n; i++) {
        const at = ms * (0.4 + (0.5 * (i + 0.5)) / n);
        this.hintTimers.push(this.ctx.clock.set(() => this.giveHint(), at));
      }
    }
    this.ctx.sync();
  }

  private giveHint() {
    const hidden = [...this.word].map((ch, i) => (isLetter(ch) && !this.revealed.has(i) ? i : -1)).filter((i) => i >= 0);
    if (this.phase !== 'drawing' || hidden.length <= 1) return;
    this.revealed.add(hidden[Math.floor(this.ctx.random() * hidden.length)]);
    this.ctx.sync();
  }

  private everyoneGuessed() {
    const guessers = this.ctx.players.filter((p) => p.id !== this.drawerId);
    return guessers.length > 0 && guessers.every((p) => p.guessed);
  }

  private endTurn(reason: 'time' | 'all' | 'left') {
    const drawer = this.find(this.drawerId ?? '');
    if (drawer && this.rightCount) {
      // The average over everyone who had the whole turn to guess, with a miss counting as nothing.
      // Each extra correct guess therefore helps the artist. With a single guesser the two are a team and earn the same.
      const missed = this.ctx.players.filter((p) => p.id !== this.drawerId && this.eligible.has(p.id) && !p.guessed).length;
      const n = this.rightCount + missed;
      drawer.gained = n === 1 ? this.rightSum : round5((ARTIST_SHARE * this.rightSum) / n) + (missed ? 0 : FULL_HOUSE);
    }
    for (const p of this.ctx.players) p.score += p.gained;
    this.endReason = reason;
    this.phase = 'reveal';
    this.choices = [];
    this.schedule(TIMING.reveal, () => this.nextTurn());
    if (this.word) this.ctx.chat({ kind: 'info', text: `The word was "${this.word}"` });
    this.ctx.sync();
  }

  private gameOver() {
    this.phase = 'gameover';
    const best = Math.max(0, ...this.ctx.players.map((p) => p.score));
    this.ctx.record(best ? this.ctx.players.filter((p) => p.score === best).map((p) => p.clientId) : [], this.ctx.players.map((p) => p.clientId));
    for (const p of this.ctx.players) p.guessed = false;
    this.drawerId = null;
    this.word = '';
    this.schedule(TIMING.gameover, () => this.ctx.toLobby());
    this.ctx.sync();
  }

  // ---- guessing ----

  chat(p: Player, text: string): boolean {
    if (this.phase === 'choosing' && p.id === this.drawerId) {
      this.ctx.chat({ kind: 'warn', text: "You can't chat while choosing a word" }, p.id);
      return true;
    }
    if (this.phase !== 'drawing') return false;
    if (p.guessed || p.id === this.drawerId) {
      for (const q of this.ctx.players) if (q.guessed || q.id === this.drawerId) this.ctx.chat({ kind: 'inner', text, from: p.id, name: p.name }, q.id);
      return true;
    }
    if (isCorrect(text, this.word)) { this.onCorrect(p); return true; }
    if (!isClose(text, this.word)) return false;
    this.ctx.chat({ kind: 'chat', text, from: p.id, name: p.name });
    this.ctx.chat({ kind: 'close', text: `"${text}" is close!` }, p.id);
    return true;
  }

  private onCorrect(p: Player) {
    const before = this.correct++;
    const frac = Math.max(0, this.ctx.timeLeft / this.ctx.timeTotal);
    p.guessed = true;
    p.gained = round5(60 + 240 * frac + ([50, 30, 15][before] ?? 0));
    if (this.eligible.has(p.id)) { this.rightCount++; this.rightSum += p.gained; }
    this.ctx.chat({ kind: 'correct', text: `${p.name} guessed the word!` });
    if (this.everyoneGuessed()) return this.endTurn('all');
    this.ctx.sync();
  }

  // ---- drawing ----

  private onOps(p: Player, list: unknown) {
    if (this.phase !== 'drawing' || p.id !== this.drawerId || !Array.isArray(list)) return;
    const ok: DrawOp[] = [];
    for (const raw of list.slice(0, 50)) {
      const op = cleanOp(raw);
      if (!op) continue;
      const n = op.t === 's' ? op.p.length : 2;
      if (this.pointCount + n > MAX_POINTS || this.ops.length >= MAX_OPS) break;
      if (op.t === 'f' && ++this.fills > MAX_FILLS) continue;
      this.pointCount += n;
      this.ops.push(op);
      ok.push(op);
    }
    if (ok.length) for (const q of this.ctx.players) if (q.id !== p.id) this.ctx.send(q.id, { t: 'ops', ops: ok });
  }

  private onUndo(p: Player) {
    if (this.phase !== 'drawing' || p.id !== this.drawerId || !this.ops.length || ++this.undos > MAX_UNDOS) return;
    const id = this.ops[this.ops.length - 1].id;
    while (this.ops.length && this.ops[this.ops.length - 1].id === id) {
      const op = this.ops.pop()!;
      this.pointCount -= op.t === 's' ? op.p.length : 2;
    }
    for (const q of this.ctx.players) if (q.id !== p.id) this.ctx.send(q.id, { t: 'undo' });
  }

  private wipe() {
    this.ops = [];
    this.pointCount = this.fills = this.undos = 0;
    for (const p of this.ctx.players) this.ctx.send(p.id, { t: 'wipe' });
  }

  /** Replays the drawing to someone who just arrived, in pieces small enough for a data channel. */
  private sendOps(id: string) {
    let batch: DrawOp[] = [], size = 0;
    const flush = () => { if (batch.length) this.ctx.send(id, { t: 'ops', ops: batch }); batch = []; size = 0; };
    for (const op of this.ops) {
      const len = JSON.stringify(op).length;
      if (size + len > OPS_CHUNK) flush();
      batch.push(op);
      size += len;
    }
    flush();
  }

  view(me: Player | undefined): Partial<StateView> {
    const isDrawer = !!me && me.id === this.drawerId;
    const knowsWord = !!this.word && (this.phase === 'reveal' || isDrawer || !!me?.guessed);
    let word: string | null = null;
    if (this.word) {
      if (knowsWord) word = this.word;
      else if (this.mode !== 'hidden') word = maskWord(this.word, this.revealed);
    }
    return {
      round: this.round, turn: this.turn, drawerId: this.drawerId, word, knowsWord,
      choices: isDrawer && this.phase === 'choosing' ? this.choices : null, endReason: this.endReason,
      likes: this.ctx.players.filter((p) => p.vote === 1).length,
      dislikes: this.ctx.players.filter((p) => p.vote === -1).length,
      myVote: me?.vote ?? 0,
    };
  }

  private schedule(ms: number, fn: () => void) { this.clearHints(); this.ctx.after(ms, fn); }
  private clearHints() { for (const t of this.hintTimers) this.ctx.clock.clear(t); this.hintTimers = []; }
}
