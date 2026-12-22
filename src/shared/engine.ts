import {
  AVATAR_LIMITS, BOARD_H, BOARD_W, DEFAULT_SETTINGS, LIMITS, MAX_BRUSH, MIN_BRUSH, MIN_CUSTOM_ONLY, PALETTE,
} from './types.ts';
import type { Avatar, ChatMsg, ClientMsg, DrawOp, Lang, Phase, ServerMsg, Settings, StateView } from './types.ts';
import { cleanName, isClose, isCorrect, isLetter, maskWord, parseCustomWords } from './text.ts';
import { WORDS } from './words/index.ts';

export interface Clock {
  now(): number;
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

export const realClock: Clock = {
  now: () => Date.now(),
  set: (fn, ms) => setTimeout(fn, ms),
  clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
};

export interface RoomOptions {
  code: string;
  isPublic: boolean;
  settings?: Partial<Settings>;
  send: (to: string, msg: ServerMsg) => void;
  /** Called after the engine removes someone, so the transport can hang up. */
  onDrop?: (id: string) => void;
  /** The player whose device runs the room. They cannot be removed. */
  hostId?: string;
  isBot?: (id: string) => boolean;
  /** Limits a player's choices to a fixed list. Null leaves them as normal. */
  wordsFor?: (id: string, lang: Lang) => string[] | null;
  clock?: Clock;
  random?: () => number;
}

interface Player {
  id: string; clientId: string; name: string; avatar: Avatar;
  score: number; gained: number; guessed: boolean; vote: 0 | 1 | -1; chatTimes: number[]; joinedAt: number;
}

export const TIMING = { choose: 15000, reveal: 6000, gameover: 14000, publicStart: 5000 };
const MAX_POINTS = 150000;
const MAX_OPS = 40000;
const OPS_CHUNK = 6000;

const clampInt = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

function cleanAvatar(a: Partial<Avatar> | undefined): Avatar {
  const g = (k: keyof Avatar) => clampInt(a?.[k], 0, AVATAR_LIMITS[k] - 1, 0);
  return { shape: g('shape'), color: g('color'), eyes: g('eyes'), mouth: g('mouth'), extra: g('extra') };
}

function cleanOp(o: any): DrawOp | null {
  if (!o || !Number.isInteger(o.id)) return null;
  if (o.t === 'c') return { t: 'c', id: o.id };
  if (!Number.isInteger(o.c) || o.c < 0 || o.c >= PALETTE.length) return null;
  if (o.t === 'f') {
    if (!Number.isFinite(o.x) || !Number.isFinite(o.y)) return null;
    return { t: 'f', id: o.id, c: o.c, x: clampInt(o.x, 0, BOARD_W - 1, 0), y: clampInt(o.y, 0, BOARD_H - 1, 0) };
  }
  if (o.t === 's') {
    if (!Array.isArray(o.p) || o.p.length < 2 || o.p.length > 800 || o.p.length % 2) return null;
    if (!o.p.every((n: unknown) => typeof n === 'number' && Number.isFinite(n))) return null;
    const p = o.p.map((n: number) => Math.round(Math.min(1200, Math.max(-400, n)) * 10) / 10);
    return { t: 's', id: o.id, c: o.c, w: clampInt(o.w, MIN_BRUSH, MAX_BRUSH, 8), p };
  }
  return null;
}

/** Above 1, so drawing well beats the average guesser. Below 2, so guessing always helps the guesser more than the artist. */
const ARTIST_SHARE = 1.25;
const round5 = (n: number) => Math.round(n / 5) * 5;

/** What someone who dropped out of a running game gets back if they return. */
interface Saved { score: number; gained: number; guessed: boolean; counted: boolean; turn: number; drew: boolean; eligible: boolean }

/** One game room. It has no idea how messages travel, so the same rules run on a player's device or a server. */
export class Room {
  readonly code: string;
  readonly isPublic: boolean;
  settings: Settings;
  phase: Phase = 'lobby';
  private players: Player[] = [];
  private custom: string[] = [];
  private banned = new Set<string>();
  private kickVotes = new Map<string, Set<string>>();
  private used = new Set<string>();
  private drawn = new Set<string>();
  private away = new Map<string, Saved>();
  // This turn's tally. It is kept as guesses arrive, so people coming and going can't change it.
  private eligible = new Set<string>();
  private correct = 0;
  private rightCount = 0;
  private rightSum = 0;
  private round = 0;
  private turn = 0;
  private drawerId: string | null = null;
  private word = '';
  private revealed = new Set<number>();
  private choices: string[] = [];
  private ops: DrawOp[] = [];
  private pointCount = 0;
  private endReason: StateView['endReason'] = null;
  private timer: unknown = null;
  private hintTimers: unknown[] = [];
  private deadline: number | null = null;
  private total = 0;
  private opt: RoomOptions;
  private clock: Clock;
  private random: () => number;

  constructor(opt: RoomOptions) {
    this.opt = opt;
    this.code = opt.code;
    this.isPublic = opt.isPublic;
    this.clock = opt.clock ?? realClock;
    this.random = opt.random ?? Math.random;
    this.settings = { ...DEFAULT_SETTINGS };
    if (opt.settings) this.applySettings(opt.settings);
  }

  get size() { return this.players.length; }
  get full() { return this.players.length >= this.settings.maxPlayers; }

  /** For computer players on the same device only. Never sent to anyone. */
  secret() {
    const elapsed = this.deadline === null ? 1 : 1 - (this.deadline - this.clock.now()) / this.total;
    return { word: this.word, elapsed };
  }

  dispose() { this.stopTimers(); this.players = []; }

  join(id: string, hello: { name: string; avatar: Avatar; clientId: string }): string | null {
    if (this.find(id)) return null;
    if (this.banned.has(String(hello.clientId))) return 'You were banned from this room.';
    if (this.full) return 'That room is full.';
    let name = cleanName(hello.name) || `Blot ${100 + Math.floor(this.random() * 900)}`;
    const taken = new Set(this.players.map((p) => p.name));
    for (let n = 2, base = name.slice(0, 17); taken.has(name); n++) name = `${base} ${n}`;
    const player: Player = {
      id, clientId: String(hello.clientId).slice(0, 64), name, avatar: cleanAvatar(hello.avatar),
      score: 0, gained: 0, guessed: false, vote: 0, chatTimes: [], joinedAt: this.clock.now(),
    };
    const saved = this.away.get(player.clientId);
    if (saved) { this.away.delete(player.clientId); this.restore(player, saved); }
    this.players.push(player);
    this.chatAll({ kind: 'info', text: `${name} joined` });
    if (this.isPublic && this.phase === 'lobby' && this.players.length >= 2 && this.deadline === null) {
      this.schedule(TIMING.publicStart, () => this.startGame());
    }
    this.sync();
    this.sendOps(id);
    return null;
  }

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

  /** lastSeen is when this connection was last heard from, if it went silent rather than leaving. */
  leave(id: string, note = 'left', lastSeen = Infinity) {
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    const [gone] = this.players.splice(i, 1);
    this.kickVotes.delete(id);
    for (const v of this.kickVotes.values()) v.delete(id);
    if (!this.players.length) { this.stopTimers(); this.phase = 'lobby'; return; }
    if (this.phase !== 'lobby') {
      const saved: Saved = {
        score: gone.score, gained: gone.gained, guessed: gone.guessed, counted: this.phase !== 'drawing',
        turn: this.turn, drew: this.drawn.has(id), eligible: this.eligible.has(id),
      };
      // Someone whose connection died may be back already, before we noticed the old one was gone.
      const back = this.players.find((p) => p.clientId === gone.clientId && p.joinedAt > lastSeen);
      if (back) this.restore(back, saved); else this.away.set(gone.clientId, saved);
    }
    this.chatAll({ kind: 'warn', text: `${gone.name} ${note}` });
    if (this.phase === 'lobby') {
      if (this.isPublic && this.players.length < 2) this.stopTimers();
    } else if (this.phase !== 'gameover' && this.players.length < 2) {
      this.chatAll({ kind: 'warn', text: 'Not enough players to keep going' });
      return this.toLobby();
    } else if (id === this.drawerId && (this.phase === 'choosing' || this.phase === 'drawing')) {
      return this.endTurn('left');
    } else if (this.phase === 'drawing' && this.everyoneGuessed()) {
      return this.endTurn('all');
    }
    this.sync();
  }

  handle(id: string, m: ClientMsg) {
    const p = this.find(id);
    if (!p || !m || typeof m !== 'object') return;
    switch (m.t) {
      case 'chat': return this.onChat(p, m.text);
      case 'ops': return this.onOps(p, m.ops);
      case 'undo': return this.onUndo(p);
      case 'pick':
        if (this.phase === 'choosing' && id === this.drawerId && this.choices[m.i]) this.beginDrawing(this.choices[m.i]);
        return;
      case 'settings':
        if (!this.isOwner(id) || this.phase !== 'lobby' || this.isPublic) return;
        this.applySettings(m.settings ?? {});
        if (typeof m.customWords === 'string') this.custom = parseCustomWords(m.customWords);
        return this.sync();
      case 'start':
        if (!this.isOwner(id) || this.phase !== 'lobby' || this.isPublic) return;
        if (this.players.length < 2) return this.chatTo(id, { kind: 'warn', text: 'You need at least 2 players to start' });
        return this.startGame();
      case 'rate':
        if (this.phase !== 'drawing' || id === this.drawerId || (m.v !== 1 && m.v !== -1) || p.vote === m.v) return;
        p.vote = m.v;
        this.chatAll({ kind: 'info', text: `${p.name} ${m.v === 1 ? 'likes' : 'dislikes'} the drawing` });
        return this.sync();
      case 'votekick': return this.onVoteKick(p, m.id);
      case 'kick': {
        const target = this.find(m.id);
        if (!this.isOwner(id) || this.isPublic || !target || m.id === id) return;
        if (m.ban) this.banned.add(target.clientId);
        return this.remove(target, m.ban ? 'was banned' : 'was kicked', m.ban ? 'You were banned from this room.' : 'You were kicked from this room.');
      }
    }
  }

  // ---- people ----

  private find(id: string) { return this.players.find((p) => p.id === id); }
  private isOwner(id: string) { return this.players[0]?.id === id; }

  private remove(target: Player, note: string, reason: string) {
    this.opt.send(target.id, { t: 'bye', reason });
    this.leave(target.id, note);
    this.opt.onDrop?.(target.id);
  }

  private onVoteKick(p: Player, targetId: string) {
    const target = this.find(targetId);
    if (!target || target === p) return;
    if (target.id === this.opt.hostId) return this.chatTo(p.id, { kind: 'warn', text: `${target.name} is hosting this room and can't be removed` });
    if (this.players.length < 3) return this.chatTo(p.id, { kind: 'warn', text: 'A vote needs at least 3 players' });
    const votes = this.kickVotes.get(targetId) ?? new Set<string>();
    if (votes.has(p.id)) return;
    votes.add(p.id);
    this.kickVotes.set(targetId, votes);
    const need = Math.floor((this.players.length - 1) / 2) + 1;
    this.chatAll({ kind: 'warn', text: `${p.name} voted to kick ${target.name} (${votes.size}/${need})` });
    if (votes.size >= need) {
      this.banned.add(target.clientId);
      this.remove(target, 'was voted out', 'The other players voted you out.');
    }
  }

  private applySettings(s: Partial<Settings>) {
    const c = this.settings;
    const num = (k: keyof typeof LIMITS) => (s[k] === undefined ? c[k] : clampInt(s[k], LIMITS[k][0], LIMITS[k][1], c[k]));
    this.settings = {
      maxPlayers: Math.max(num('maxPlayers'), this.players.length),
      drawTime: num('drawTime'), rounds: num('rounds'), wordCount: num('wordCount'), hints: num('hints'),
      lang: s.lang && Object.hasOwn(WORDS, s.lang) ? s.lang : c.lang,
      wordMode: s.wordMode && ['normal', 'hidden', 'combo'].includes(s.wordMode) ? s.wordMode : c.wordMode,
      customOnly: typeof s.customOnly === 'boolean' ? s.customOnly : c.customOnly,
    };
  }

  // ---- game flow ----

  private startGame() {
    if (this.players.length < 2) return;
    for (const p of this.players) { p.score = 0; p.gained = 0; }
    this.round = 1;
    this.turn = 0;
    this.drawn.clear();
    this.away.clear();
    this.nextTurn();
  }

  private nextTurn() {
    let next = this.players.find((p) => !this.drawn.has(p.id));
    if (!next) {
      if (this.round >= this.settings.rounds) return this.gameOver();
      this.round++;
      this.drawn.clear();
      for (const s of this.away.values()) s.drew = false;
      next = this.players[0];
    }
    this.drawn.add(next.id);
    this.turn++;
    this.drawerId = next.id;
    this.phase = 'choosing';
    this.word = '';
    this.endReason = null;
    this.revealed.clear();
    this.wipe();
    for (const p of this.players) { p.gained = 0; p.guessed = false; p.vote = 0; }
    this.choices = this.pickWords(this.opt.wordsFor?.(next.id, this.settings.lang) ?? null);
    this.schedule(TIMING.choose, () => this.beginDrawing(this.choices[Math.floor(this.random() * this.choices.length)]));
    this.sync();
  }

  private pickWords(fixed: string[] | null): string[] {
    const { lang, wordCount, wordMode, customOnly } = this.settings;
    const onlyCustom = customOnly && this.custom.length >= MIN_CUSTOM_ONLY;
    const taken = new Set<string>();
    const draw = (): string => {
      // Mixed in with a language, each custom word comes up once. Alone, they repeat when they run out.
      const unused = this.custom.some((w) => !this.used.has(w) && !taken.has(w));
      const useCustom = !fixed && (onlyCustom || (unused && this.random() < 0.5));
      const pool = fixed ?? (useCustom ? this.custom : WORDS[lang]);
      let fresh = pool.filter((w) => !this.used.has(w) && !taken.has(w));
      if (!fresh.length) {
        // Every word has come up already, so let this list repeat.
        for (const w of pool) this.used.delete(w);
        fresh = pool.filter((w) => !taken.has(w));
      }
      if (!fresh.length) fresh = WORDS[lang].filter((w) => !taken.has(w));
      const w = fresh[Math.floor(this.random() * fresh.length)];
      taken.add(w);
      return w;
    };
    return Array.from({ length: wordCount }, () => (wordMode === 'combo' && !fixed ? `${draw()}+${draw()}` : draw()));
  }

  private beginDrawing(word: string) {
    this.word = word;
    for (const part of word.split('+')) this.used.add(part);
    this.phase = 'drawing';
    this.choices = [];
    this.eligible = new Set(this.players.filter((p) => p.id !== this.drawerId).map((p) => p.id));
    this.correct = this.rightCount = this.rightSum = 0;
    const ms = this.settings.drawTime * 1000;
    this.schedule(ms, () => this.endTurn('time'));
    if (this.settings.wordMode !== 'hidden') {
      const letters = [...word].filter(isLetter).length;
      const n = Math.min(this.settings.hints, Math.max(0, letters - 2));
      for (let i = 0; i < n; i++) {
        const at = ms * (0.4 + (0.5 * (i + 0.5)) / n);
        this.hintTimers.push(this.clock.set(() => this.giveHint(), at));
      }
    }
    this.sync();
  }

  private giveHint() {
    const hidden = [...this.word].map((ch, i) => (isLetter(ch) && !this.revealed.has(i) ? i : -1)).filter((i) => i >= 0);
    if (this.phase !== 'drawing' || hidden.length <= 1) return;
    this.revealed.add(hidden[Math.floor(this.random() * hidden.length)]);
    this.sync();
  }

  private everyoneGuessed() {
    const guessers = this.players.filter((p) => p.id !== this.drawerId);
    return guessers.length > 0 && guessers.every((p) => p.guessed);
  }

  private endTurn(reason: 'time' | 'all' | 'left') {
    const drawer = this.find(this.drawerId ?? '');
    if (drawer && this.rightCount) {
      // The average over everyone who had the whole turn to guess, with a miss counting as nothing.
      // Each extra correct guess therefore helps the artist. With a single guesser the two are a team and earn the same.
      const missed = this.players.filter((p) => p.id !== this.drawerId && this.eligible.has(p.id) && !p.guessed).length;
      const n = this.rightCount + missed;
      drawer.gained = round5(((n === 1 ? 1 : ARTIST_SHARE) * this.rightSum) / n);
    }
    for (const p of this.players) p.score += p.gained;
    this.endReason = reason;
    this.phase = 'reveal';
    this.choices = [];
    this.schedule(TIMING.reveal, () => this.nextTurn());
    if (this.word) this.chatAll({ kind: 'info', text: `The word was "${this.word}"` });
    this.sync();
  }

  private gameOver() {
    this.phase = 'gameover';
    for (const p of this.players) p.guessed = false;
    this.drawerId = null;
    this.word = '';
    this.schedule(TIMING.gameover, () => this.toLobby());
    this.sync();
  }

  private toLobby() {
    this.stopTimers();
    this.phase = 'lobby';
    this.round = 0;
    this.away.clear();
    this.drawerId = null;
    this.word = '';
    this.choices = [];
    this.endReason = null;
    this.wipe();
    for (const p of this.players) { p.score = 0; p.gained = 0; p.guessed = false; p.vote = 0; }
    if (this.isPublic && this.players.length >= 2) this.schedule(TIMING.publicStart, () => this.startGame());
    this.sync();
  }

  // ---- guessing ----

  private onChat(p: Player, raw: unknown) {
    const text = String(raw ?? '').replace(/[\p{C}]/gu, '').trim().slice(0, 100);
    if (!text) return;
    const now = this.clock.now();
    p.chatTimes = p.chatTimes.filter((t) => now - t < 5000);
    if (p.chatTimes.length >= 8) return this.chatTo(p.id, { kind: 'warn', text: 'Slow down a little' });
    p.chatTimes.push(now);

    if (this.phase === 'choosing' && p.id === this.drawerId) {
      return this.chatTo(p.id, { kind: 'warn', text: "You can't chat while choosing a word" });
    }
    if (this.phase === 'drawing') {
      const knows = p.guessed || p.id === this.drawerId;
      if (knows) {
        const m: ChatMsg = { kind: 'inner', text, from: p.id, name: p.name };
        for (const q of this.players) if (q.guessed || q.id === this.drawerId) this.chatTo(q.id, m);
        return;
      }
      if (isCorrect(text, this.word)) return this.onCorrect(p);
      if (isClose(text, this.word)) {
        this.chatAll({ kind: 'chat', text, from: p.id, name: p.name });
        return this.chatTo(p.id, { kind: 'close', text: `"${text}" is close!` });
      }
    }
    this.chatAll({ kind: 'chat', text, from: p.id, name: p.name });
  }

  private onCorrect(p: Player) {
    const before = this.correct++;
    const frac = Math.max(0, (this.deadline! - this.clock.now()) / this.total);
    p.guessed = true;
    p.gained = round5(60 + 240 * frac + ([50, 30, 15][before] ?? 0));
    if (this.eligible.has(p.id)) { this.rightCount++; this.rightSum += p.gained; }
    this.chatAll({ kind: 'correct', text: `${p.name} guessed the word!` });
    if (this.everyoneGuessed()) return this.endTurn('all');
    this.sync();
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
      this.pointCount += n;
      this.ops.push(op);
      ok.push(op);
    }
    if (ok.length) for (const q of this.players) if (q.id !== p.id) this.opt.send(q.id, { t: 'ops', ops: ok });
  }

  private onUndo(p: Player) {
    if (this.phase !== 'drawing' || p.id !== this.drawerId || !this.ops.length) return;
    const id = this.ops[this.ops.length - 1].id;
    while (this.ops.length && this.ops[this.ops.length - 1].id === id) {
      const op = this.ops.pop()!;
      this.pointCount -= op.t === 's' ? op.p.length : 2;
    }
    for (const q of this.players) if (q.id !== p.id) this.opt.send(q.id, { t: 'undo' });
  }

  private wipe() {
    this.ops = [];
    this.pointCount = 0;
    for (const p of this.players) this.opt.send(p.id, { t: 'wipe' });
  }

  /** Replays the drawing to someone who just arrived, in pieces small enough for a data channel. */
  private sendOps(id: string) {
    let batch: DrawOp[] = [], size = 0;
    const flush = () => { if (batch.length) this.opt.send(id, { t: 'ops', ops: batch }); batch = []; size = 0; };
    for (const op of this.ops) {
      const len = JSON.stringify(op).length;
      if (size + len > OPS_CHUNK) flush();
      batch.push(op);
      size += len;
    }
    flush();
  }

  // ---- output ----

  private chatTo(id: string, m: ChatMsg) { this.opt.send(id, { t: 'chat', m }); }
  private chatAll(m: ChatMsg) { for (const p of this.players) this.chatTo(p.id, m); }
  private sync() { for (const p of this.players) this.opt.send(p.id, { t: 'state', s: this.view(p.id) }); }

  view(id: string): StateView {
    const me = this.find(id);
    const isDrawer = id === this.drawerId;
    const knowsWord = !!this.word && (this.phase === 'reveal' || isDrawer || !!me?.guessed);
    let word: string | null = null;
    if (this.word) {
      if (knowsWord) word = this.word;
      else if (this.settings.wordMode !== 'hidden') word = maskWord(this.word, this.revealed);
    }
    return {
      you: id, code: this.code, isPublic: this.isPublic, phase: this.phase,
      players: this.players.map((p, i) => ({
        id: p.id, name: p.name, avatar: p.avatar, score: p.score, gained: p.gained, guessed: p.guessed,
        owner: i === 0 && !this.isPublic, host: p.id === this.opt.hostId, bot: !!this.opt.isBot?.(p.id),
      })),
      settings: this.settings, customCount: this.custom.length, round: this.round, turn: this.turn, drawerId: this.drawerId,
      msLeft: this.deadline === null ? null : Math.max(0, this.deadline - this.clock.now()), msTotal: this.total,
      word, knowsWord, choices: isDrawer && this.phase === 'choosing' ? this.choices : null,
      endReason: this.endReason,
      likes: this.players.filter((p) => p.vote === 1).length,
      dislikes: this.players.filter((p) => p.vote === -1).length,
      myVote: me?.vote ?? 0,
    };
  }

  // ---- timers ----

  private schedule(ms: number, fn: () => void) {
    this.stopTimers();
    this.deadline = this.clock.now() + ms;
    this.total = ms;
    this.timer = this.clock.set(() => { this.timer = null; this.deadline = null; fn(); }, ms);
  }

  private stopTimers() {
    if (this.timer !== null) this.clock.clear(this.timer);
    for (const t of this.hintTimers) this.clock.clear(t);
    this.timer = null;
    this.hintTimers = [];
    this.deadline = null;
  }
}
