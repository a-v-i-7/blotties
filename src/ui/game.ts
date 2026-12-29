import { useSyncExternalStore } from 'react';
import type { Act, ChatMsg, ClientMsg, DrawOp, PlayView, ServerMsg, StateView } from '../shared/types.ts';
import type { Handlers, Intent, Session } from '../net/session.ts';
import { loadPrefs, savePrefs } from './prefs.ts';
import type { Prefs } from './prefs.ts';
import { play, setVolume } from './sound.ts';
import { renderToImage } from './paint.ts';
import { openSolo } from '../shared/bots.ts';
import { MAX_FILLS, MAX_OPS, MAX_POINTS, MAX_UNDOS } from '../shared/clean.ts';

export interface GalleryItem { key: number; word: string; by: string; img: string; ops: DrawOp[] }
export type ChatLine = ChatMsg & { key: number };
type BoardListener = { op(op: DrawOp): void; redraw(ops: DrawOp[]): void };

const MAX_CHAT = 200;

class Game {
  prefs: Prefs = loadPrefs();
  screen: 'home' | 'connecting' | 'room' = 'home';
  connecting = '';
  error = '';
  state: StateView | null = null;
  deadline: number | null = null;
  chat: ChatLine[] = [];
  gallery: GalleryItem[] = [];
  muted = new Set<string>();
  ops: DrawOp[] = [];
  hosting = false;
  route: Session['route'] | null = null;
  board: BoardListener | null = null;

  private session: Session | null = null;
  private intent: Intent | null = null;
  private attempt = 0;
  private seq = 0;
  /** When the current connection began, and how often in a row it had to be made again. */
  private since = 0;
  private returns = 0;
  private points = 0;
  private fills = 0;
  private undos = 0;
  private version = 0;
  private listeners = new Set<() => void>();

  constructor() { setVolume(this.prefs.volume); savePrefs(this.prefs); }

  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  snapshot = () => this.version;
  private changed() { this.version++; for (const l of this.listeners) l(); }

  setPrefs(p: Partial<Prefs>) {
    this.prefs = { ...this.prefs, ...p };
    setVolume(this.prefs.volume);
    savePrefs(this.prefs);
    this.changed();
  }

  async enter(intent: Intent, note = '') {
    const mine = ++this.attempt;
    this.reset();
    this.intent = intent;
    this.error = '';
    this.screen = 'connecting';
    this.connecting = note || (intent.mode === 'create' ? 'Setting up your room' : intent.mode === 'join' ? `Looking for room ${intent.code}` : 'Looking for players');
    this.changed();
    const current = () => mine === this.attempt;
    const handlers: Handlers = {
      onMessage: (m) => { if (current()) this.receive(m); },
      onLost: (reason) => { if (current()) this.lost(reason); },
      onStatus: (text) => { if (current() && this.screen === 'connecting') { this.connecting = text; this.changed(); } },
      onRoute: (route) => { if (current()) { this.route = route; this.changed(); } },
    };
    const { name, avatar, clientId, server } = this.prefs;
    const profile = { name, avatar, clientId };
    try {
      const s = server
        ? await (await import('../net/ws.ts')).connectWS(server, intent, profile, handlers)
        : await (await import('../net/p2p.ts')).connectP2P(intent, profile, handlers);
      if (!current()) return s.close();
      this.session = s;
      this.hosting = s.hosting;
      this.route = s.route;
      this.since = Date.now();
      this.changed();
    } catch (e) {
      if (current()) this.home(e instanceof Error ? e.message : 'Something went wrong while connecting.');
    }
  }

  /** A practice room with bots. It runs entirely on this device, so it works offline. */
  practice() {
    this.attempt++;
    this.reset();
    this.intent = null;
    this.error = '';
    const { name, avatar, clientId, lang } = this.prefs;
    const solo = openSolo({ lang, profile: { name: name || 'You', avatar, clientId }, onMessage: (m) => this.receive(m) });
    this.session = { hosting: false, route: 'offline', send: solo.send, close: solo.close };
    this.route = 'offline';
  }

  leave() { this.attempt++; this.returns = 0; this.session?.close(); this.home(''); }

  private home(error: string) {
    this.reset();
    this.screen = 'home';
    this.error = error;
    this.changed();
  }

  private lost(reason: string) {
    const again = this.intent?.mode === 'quick' && /^(Lost|The host)/.test(reason);
    // The room is most likely still there, and it remembers the score of anyone who comes back.
    const back = this.intent?.mode === 'join' && !this.prefs.server && /^Lost/.test(reason);
    if (Date.now() - this.since > 60000) this.returns = 0;
    this.session = null;
    if (again) void this.enter(this.intent!, 'The host left. Finding another room');
    else if (back && this.returns++ < 4) void this.enter(this.intent!, 'Connection dropped. Getting you back in');
    else this.home(reason);
  }

  private reset() {
    this.session = null;
    this.state = null;
    this.deadline = null;
    this.chat = [];
    this.gallery = [];
    this.clearOps();
    this.hosting = false;
    this.route = null;
    this.muted = new Set();
  }

  private clearOps() { this.ops = []; this.points = this.fills = this.undos = 0; }

  send(m: ClientMsg) { this.session?.send(m); }
  act(a: Act) { this.send({ t: 'act', a }); }

  clearError() { this.error = ''; this.changed(); }

  toggleMute(id: string) {
    this.muted = new Set(this.muted);
    if (!this.muted.delete(id)) this.muted.add(id);
    this.changed();
  }

  // ---- drawing by this player ----

  nextOpId() { return ++this.seq; }

  /** Draws immediately on this screen. Sending is batched by the board. */
  localOp(op: DrawOp) { if (this.addOp(op)) this.board?.op(op); }

  undo() {
    if (!this.ops.length || ++this.undos > MAX_UNDOS) return;
    this.popOps();
    this.board?.redraw(this.ops);
    this.send({ t: 'undo' });
  }

  /** Keeps to the same limits as the room, so every screen shows the same drawing. */
  private addOp(op: DrawOp): boolean {
    const n = op.t === 's' ? op.p.length : 2;
    if (this.points + n > MAX_POINTS || this.ops.length >= MAX_OPS || (op.t === 'f' && ++this.fills > MAX_FILLS)) return false;
    this.points += n;
    const last = this.ops[this.ops.length - 1];
    if (op.t === 's' && last?.t === 's' && last.id === op.id && last.w === op.w && last.p.length < 2000) last.p.push(...op.p);
    else this.ops.push(op.t === 's' ? { ...op, p: [...op.p] } : op);
    return true;
  }

  private popOps() {
    const id = this.ops[this.ops.length - 1]?.id;
    while (this.ops.length && this.ops[this.ops.length - 1].id === id) { const o = this.ops.pop()!; this.points -= o.t === 's' ? o.p.length : 2; }
  }

  // ---- messages from the room ----

  private receive(m: ServerMsg) {
    switch (m.t) {
      case 'state': return this.onState(m.s);
      case 'chat':
        if (m.m.from && this.muted.has(m.m.from)) return;
        if (m.m.kind === 'correct') play('correct');
        this.chat = [...this.chat.slice(-MAX_CHAT), { ...m.m, key: ++this.seq }];
        return this.changed();
      case 'ops':
        for (const op of m.ops) if (this.addOp(op)) this.board?.op(op);
        return;
      case 'undo': this.popOps(); this.board?.redraw(this.ops); return;
      case 'wipe': this.clearOps(); this.board?.redraw([]); return;
    }
  }

  private onState(s: StateView) {
    const prev = this.state;
    if (prev?.phase !== s.phase || prev.turn !== s.turn) {
      if (s.phase === 'choosing') {
        if (s.turn === 1) this.gallery = [];
        play('turn');
      }
      if (s.phase === 'reveal' && prev) {
        play('end');
        const by = s.players.find((p) => p.id === s.drawerId)?.name ?? 'Someone who left';
        if (s.word && this.ops.some((o) => o.t !== 'c')) {
          const ops = [...this.ops];
          this.gallery = [...this.gallery, { key: s.turn, word: s.word.replace('+', ' + '), by, img: renderToImage(ops, 0.5), ops }].slice(-40);
        }
      }
      if (s.phase === 'gameover') play('win');
    }
    if (s.play) this.onPlay(s.play, prev?.play ?? null);
    if (prev && s.players.length !== prev.players.length) play(s.players.length > prev.players.length ? 'join' : 'leave');
    this.state = s;
    this.deadline = s.msLeft === null ? null : performance.now() + s.msLeft;
    this.screen = 'room';
    this.changed();
  }

  /** A sound when the game moves on, so people can look away from the screen. */
  private onPlay(v: PlayView, was: PlayView | null) {
    if (v.game === 'housie' && was?.game === 'housie' && v.called.length > was.called.length) play('number');
    if (was?.game === v.game && was.step === v.step) return;
    if (v.step === 'over') play('win');
    else if (v.step === 'write' || v.step === 'peek' || v.step === 'vote') play('turn');
    else if (v.step === 'lock' || v.step === 'result') play('end');
  }
}

export const game = new Game();
export function useGame() { useSyncExternalStore(game.subscribe, game.snapshot); return game; }
if (import.meta.env.DEV) (window as any).game = game;
