import { MAX_LOG, MAX_TABLE, clampInt, cleanAct, cleanAvatar, cleanSetup } from './clean.ts';
import { DEFAULT_SETTINGS, FILM_PACKS, GAME_IDS, LIMITS, PROTO } from './types.ts';
import type { Avatar, ChatMsg, ClientMsg, GameId, Lang, Phase, ServerMsg, Settings, Setup, StateView } from './types.ts';
import { cleanName, parseCustomWords } from './text.ts';
import { WORDS } from './words/index.ts';
import { secureRandom } from './random.ts';
import { CHIT_NAMES, GAMES } from './games/index.ts';
import { TIMING as DRAW_TIMING } from './games/draw.ts';
import type { Clock, Ctx, Game, Player } from './games/api.ts';

export type { Clock } from './games/api.ts';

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
  /** Everyone plays on this one device, passing it around. */
  onePhone?: boolean;
  clock?: Clock;
  random?: () => number;
}

export const TIMING = { ...DRAW_TIMING, publicStart: 5000 };
const ASK_MS = 1000;
/** Takes the place of the room code on apps too old for the game being played: the one big text they are sure to show. */
export const UPDATE_CODE = 'UPDATEAPP';
const names = (list: string[]) => (list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list.at(-1)}` : list[0]);

/** One room: who is here, what they are playing, and how it has gone. It has no idea how messages travel, so the same rules run on a player's device or a server. */
export class Room {
  readonly code: string;
  readonly isPublic: boolean;
  settings: Settings;
  private setup: Setup = cleanSetup(null);
  private pick: GameId = 'draw';
  private game: Game | null = null;
  private players: Player[] = [];
  /** Those whose app can play every game. Asked for constantly, so kept until someone comes or goes. */
  private current: Player[] | null = null;
  private owner = '';
  private custom: string[] = [];
  private banned = new Set<string>();
  private kickVotes = new Map<string, Set<string>>();
  private asks = new Map<string, GameId>();
  private table = new Map<string, { name: string; wins: number; played: number }>();
  private log: { game: string; won: string }[] = [];
  private used = new Set<string>();
  private timer: unknown = null;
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
    this.random = opt.random ?? secureRandom;
    this.settings = { ...DEFAULT_SETTINGS };
    if (opt.settings) this.applySettings(opt.settings);
  }

  get size() { return this.players.length; }
  get full() { return this.players.length >= this.settings.maxPlayers; }
  get phase(): Phase { return this.game?.phase ?? 'lobby'; }

  /** For computer players on the same device only. Never sent to anyone. */
  secret() { return this.game?.secret?.() ?? { word: '', elapsed: 1 }; }

  dispose() { this.stopTimer(); this.players = []; this.current = null; this.endGame(); }

  join(id: string, hello: { name: string; avatar: Avatar; clientId: string; v?: number }): string | null {
    if (this.find(id)) return 'You are already in this room.';
    const clientId = typeof hello.clientId === 'string' ? hello.clientId.slice(0, 64) : '';
    if (this.banned.has(clientId)) return 'You were banned from this room.';
    if (this.full) return 'That room is full.';
    let name = cleanName(hello.name) || `Blot ${100 + Math.floor(this.random() * 900)}`;
    const taken = new Set(this.players.map((p) => p.name));
    for (let n = 2, base = name.slice(0, 17); taken.has(name); n++) name = `${base} ${n}`;
    const player: Player = {
      id, clientId, name, avatar: cleanAvatar(hello.avatar), v: clampInt(hello.v, 1, 99, 1), score: 0, gained: 0, guessed: false, team: 0,
      vote: 0, votedAt: -Infinity, askedAt: -Infinity, joinedAt: this.clock.now(), chatTimes: [], actTimes: [],
    };
    this.players.push(player);
    this.current = null;
    if (this.players.length === 1) this.owner = id;
    this.chatAll({ kind: 'info', text: `${name} joined` });
    if (this.isPublic && !this.game && this.players.length >= 2 && this.deadline === null) this.schedule(TIMING.publicStart, () => this.startGame());
    const row = this.table.get(clientId);
    if (row) row.name = name;
    if (this.isOld(player) && !this.isPublic) this.chatTo(id, { kind: 'warn', text: 'This room has new games that your Blotties is too old for. You can draw, guess and chat. Get the new Blotties to play everything.' });
    if (this.game && !(this.isOld(player) && this.pick !== 'draw')) this.game.join(player); else this.sync();
    return null;
  }

  /** lastSeen is when this connection was last heard from, if it went silent rather than leaving. */
  leave(id: string, note = 'left', lastSeen = Infinity) {
    const i = this.players.findIndex((p) => p.id === id);
    if (i < 0) return;
    const [gone] = this.players.splice(i, 1);
    this.current = null;
    this.kickVotes.delete(id);
    for (const v of this.kickVotes.values()) v.delete(id);
    if (!this.players.length) { this.stopTimer(); this.endGame(); return; }
    if (this.isOwner(id)) this.newOwner();
    // Someone whose connection died may be back already, before we noticed the old one was gone.
    const back = this.players.find((p) => p.clientId === gone.clientId && p.joinedAt > lastSeen);
    if (back?.name.startsWith(`${gone.name} `)) back.name = gone.name;
    if (!this.players.some((p) => p.clientId === gone.clientId)) this.asks.delete(gone.clientId);
    this.game?.leave(gone, back);
    this.chatAll(back ? { kind: 'info', text: `${back.name} is back` } : { kind: 'warn', text: `${gone.name} ${note}` });
    if (!this.game) {
      if (this.isPublic && this.players.length < 2) this.stopTimer();
    } else if (!this.game.over && this.players.length < 2) return this.tooFew();
    else if (this.game.left(gone)) return;
    this.sync();
  }

  handle(id: string, m: ClientMsg) {
    const p = this.find(id);
    if (!p || !m || typeof m !== 'object') return;
    const owner = this.isOwner(id) && !this.isPublic, lobby = !this.game;
    switch (m.t) {
      case 'chat': return this.onChat(p, m.text);
      case 'ops': case 'undo': case 'pick': case 'rate': return this.game?.msg?.(p, m);
      case 'act': return this.onAct(p, m.a);
      case 'game': return this.onPick(p, m.id);
      case 'settings':
        if (!owner || !lobby) return;
        this.applySettings(m.settings ?? {});
        if (typeof m.customWords === 'string') this.custom = parseCustomWords(m.customWords);
        return this.sync();
      case 'setup':
        if (!owner || !lobby) return;
        this.setup = cleanSetup(m.s, this.setup);
        return this.sync();
      case 'start': if (owner && lobby) this.startGame(id); return;
      case 'stop':
        if (!owner || lobby) return;
        if (!this.game!.over) this.chatAll({ kind: 'info', text: `${p.name} ended the game` });
        return this.toLobby();
      case 'cleartable':
        if (!owner) return;
        this.table.clear();
        this.log = [];
        return this.sync();
      case 'votekick': return this.onVoteKick(p, m.id);
      case 'kick': {
        const target = this.find(m.id);
        if (!owner || !target || m.id === id) return;
        if (m.ban) this.ban(target.clientId);
        return this.remove(target, m.ban ? 'was banned' : 'was kicked', m.ban ? 'You were banned from this room.' : 'You were kicked from this room.');
      }
    }
  }

  // ---- people ----

  private find(id: string) { return this.players.find((p) => p.id === id); }
  private isOwner(id: string) { return this.owner === id; }
  /** Whoever has been here longest, but someone who can run every game if there is anyone. */
  private newOwner() {
    this.owner = (this.players.find((p) => !this.isOld(p)) ?? this.players[0]).id;
    if (!this.game) this.fitOwner();
  }
  /** An owner on an old app only has a button for the drawing game. */
  private fitOwner() { const o = this.find(this.owner); if (o && this.isOld(o)) this.pick = 'draw'; }
  private ban(clientId: string) { this.banned.add(clientId); if (this.banned.size > 500) this.banned.delete(this.banned.values().next().value!); }
  private isOld(p: Player) { return p.v < PROTO; }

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
      this.ban(target.clientId);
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
      films: s.films !== undefined && FILM_PACKS.includes(s.films) ? s.films : c.films,
      customOnly: typeof s.customOnly === 'boolean' ? s.customOnly : c.customOnly,
    };
  }

  // ---- choosing and running a game ----

  private onPick(p: Player, id: unknown) {
    if (this.isPublic || this.game || !GAME_IDS.includes(id as GameId)) return;
    if (this.isOwner(p.id)) this.pick = id as GameId;
    else {
      const now = this.clock.now();
      if (now - p.askedAt < ASK_MS) return;
      p.askedAt = now;
      if (this.asks.get(p.clientId) === id) this.asks.delete(p.clientId);
      else {
        this.asks.set(p.clientId, id as GameId);
        this.chatAll({ kind: 'info', text: `${p.name} asked for ${GAMES[id as GameId].name}` });
      }
    }
    this.sync();
  }

  private onAct(p: Player, raw: unknown) {
    const a = cleanAct(raw), now = this.clock.now();
    if (!a || !this.game?.act || this.isOld(p)) return;
    p.actTimes = p.actTimes.filter((t) => now - t < 5000);
    if (p.actTimes.length >= 40) return;
    p.actTimes.push(now);
    this.game.act(p, a);
  }

  private startGame(by?: string) {
    const kind = GAMES[this.pick], [min] = kind.limits(this.setup);
    const able = this.pick === 'draw' ? this.players : this.players.filter((p) => !this.isOld(p));
    if (able.length < min) {
      if (by) this.chatTo(by, { kind: 'warn', text: `You need at least ${min} players to start${able.length < this.players.length ? ', and some here need the new Blotties' : ''}` });
      return;
    }
    for (const p of this.players) { p.score = 0; p.gained = 0; p.guessed = false; p.team = 0; }
    this.asks.clear();
    if (this.pick !== 'draw') for (const p of this.players) if (this.isOld(p)) this.chatTo(p.id, { kind: 'warn', text: `${this.find(this.owner)?.name} started ${kind.name}. Your Blotties is too old for it. Get the new Blotties to join in. You can still chat here.` });
    this.game = kind.make(this.ctx());
    this.game.start();
  }

  private ctx(): Ctx {
    const room = this;
    return {
      get players() { return room.pick === 'draw' ? room.players : room.current ??= room.players.filter((p) => !room.isOld(p)); },
      settings: this.settings, setup: this.setup, custom: this.custom, used: this.used, clock: this.clock, random: this.random, onePhone: !!this.opt.onePhone,
      get timeLeft() { return room.deadline === null ? 0 : room.deadline - room.clock.now(); },
      get timeTotal() { return room.total; },
      wordsFor: (id, lang) => this.opt.wordsFor?.(id, lang) ?? null,
      isOwner: (p) => this.isOwner(p.id) && !this.isPublic,
      after: (ms, fn) => this.schedule(ms, fn),
      noTimer: () => this.stopTimer(),
      sync: () => this.sync(),
      send: (to, m) => this.opt.send(to, m),
      chat: (m, to) => (to ? this.chatTo(to, m) : this.chatAll(m)),
      record: (winners, played) => this.record(winners, played),
      toLobby: () => this.toLobby(),
      tooFew: () => this.tooFew(),
    };
  }

  private record(winners: string[], played: string[]) {
    if (this.isPublic) return;
    const nameOf = (cid: string) => this.players.findLast((p) => p.clientId === cid)?.name ?? this.table.get(cid)?.name;
    for (const cid of new Set(played)) {
      const name = nameOf(cid);
      if (!name) continue;
      const row = this.table.get(cid) ?? { name, wins: 0, played: 0 };
      row.name = name;
      row.played = Math.min(999, row.played + 1);
      if (winners.includes(cid)) row.wins = Math.min(999, row.wins + 1);
      this.table.set(cid, row);
      if (this.table.size > MAX_TABLE) this.table.delete([...this.table.keys()].find((k) => !this.players.some((p) => p.clientId === k)) ?? this.table.keys().next().value!);
    }
    const won = [...new Set(winners)].map(nameOf).filter((n): n is string => !!n);
    const title = this.pick === 'chit' ? CHIT_NAMES[this.setup.chit.kind] : GAMES[this.pick].name;
    this.log = [{ game: title, won: !won.length ? 'Nobody scored' : won.length > 3 ? `${won.length} players won` : `${names(won)} won` }, ...this.log].slice(0, MAX_LOG);
  }

  private tooFew() {
    this.chatAll({ kind: 'warn', text: 'Not enough players to keep going' });
    this.toLobby();
  }

  private endGame() { const g = this.game; this.game = null; g?.dispose(); }

  private toLobby() {
    this.stopTimer();
    this.endGame();
    this.fitOwner();
    for (const p of this.players) { p.score = 0; p.gained = 0; p.guessed = false; p.vote = 0; p.team = 0; }
    if (this.isPublic && this.players.length >= 2) this.schedule(TIMING.publicStart, () => this.startGame());
    this.sync();
  }

  // ---- chat ----

  private onChat(p: Player, raw: unknown) {
    const text = (typeof raw === 'string' ? raw : '').replace(/[\p{C}]/gu, '').trim().slice(0, 100);
    if (!text) return;
    const now = this.clock.now();
    p.chatTimes = p.chatTimes.filter((t) => now - t < 5000);
    if (p.chatTimes.length >= 8) return this.chatTo(p.id, { kind: 'warn', text: 'Slow down a little' });
    p.chatTimes.push(now);
    if (!this.game?.chat?.(p, text)) this.chatAll({ kind: 'chat', text, from: p.id, name: p.name });
  }

  // ---- output ----

  private chatTo(id: string, m: ChatMsg) { this.opt.send(id, { t: 'chat', m }); }
  private chatAll(m: ChatMsg) { for (const p of this.players) this.chatTo(p.id, m); }
  private sync() { for (const p of this.players) this.opt.send(p.id, { t: 'state', s: this.view(p.id) }); }

  view(id: string): StateView {
    const me = this.find(id);
    // An app from before the new games would freeze on a phase it doesn't know, so it waits in the lobby instead.
    const waits = !!me && this.isOld(me) && !!this.game && this.pick !== 'draw';
    return {
      you: id, code: waits ? UPDATE_CODE : this.code, isPublic: this.isPublic, phase: waits ? 'lobby' : this.phase,
      players: this.players.map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar, score: waits ? 0 : p.score, gained: waits ? 0 : p.gained, guessed: !waits && p.guessed,
        owner: this.isOwner(p.id) && !this.isPublic, host: p.id === this.opt.hostId, bot: !!this.opt.isBot?.(p.id),
        old: this.isOld(p), ask: this.asks.get(p.clientId) ?? null, team: waits ? 0 : p.team,
      })),
      settings: this.settings, customCount: this.custom.length,
      msLeft: waits || this.deadline === null ? null : Math.max(0, this.deadline - this.clock.now()), msTotal: this.total,
      round: 0, turn: 0, drawerId: null, word: null, knowsWord: false, choices: null, endReason: null, likes: 0, dislikes: 0, myVote: 0,
      v: PROTO, game: this.pick, setup: this.setup, play: null,
      table: [...this.table].map(([cid, r]) => ({ id: this.players.findLast((p) => p.clientId === cid)?.id ?? null, ...r })), log: this.log,
      ...(waits ? {} : this.game?.view(me)),
    };
  }

  // ---- the one timer ----

  private schedule(ms: number, fn: () => void) {
    this.stopTimer();
    this.deadline = this.clock.now() + ms;
    this.total = ms;
    this.timer = this.clock.set(() => { this.timer = null; this.deadline = null; fn(); }, ms);
  }

  private stopTimer() {
    if (this.timer !== null) this.clock.clear(this.timer);
    this.timer = null;
    this.deadline = null;
  }
}
