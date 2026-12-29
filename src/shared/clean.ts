// Nothing that arrives from another device is trusted. These turn it into known shapes, or drop it.
import { AVATAR_LIMITS, BOARD_H, BOARD_W, CHIT_KINDS, DEFAULT_SETUP, FILM_PACKS, GAME_IDS, LIMITS, MAX_BRUSH, MIN_BRUSH, PALETTE, SETUP_LIMITS } from './types.ts';
import type { Act, Avatar, ChatKind, ChatMsg, ChitView, DashView, DrawOp, HousieView, Lang, PlayView, PlayerView, SeatView, ServerMsg, Settings, Setup, StateView } from './types.ts';

export const MAX_POINTS = 150000;
export const MAX_OPS = 40000;
/** Per turn, and never given back by undoing. Fills and undos are the slow parts of showing a drawing. */
export const MAX_FILLS = 150;
export const MAX_UNDOS = 500;

export const MAX_TABLE = 40;
export const MAX_LOG = 8;

const LANGS: Lang[] = ['en', 'es', 'fr', 'de', 'pt', 'it'];
const KINDS: ChatKind[] = ['chat', 'inner', 'correct', 'close', 'info', 'warn'];
const PHASES: StateView['phase'][] = ['lobby', 'choosing', 'drawing', 'reveal', 'gameover', 'play'];

export const clampInt = (v: unknown, lo: number, hi: number, dflt: number) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};
const line = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[\p{C}]/gu, '').slice(0, max) : '');

export function cleanAvatar(a: Partial<Avatar> | undefined): Avatar {
  const g = (k: keyof Avatar) => clampInt(a?.[k], 0, AVATAR_LIMITS[k] - 1, 0);
  return { shape: g('shape'), color: g('color'), eyes: g('eyes'), mouth: g('mouth'), extra: g('extra') };
}

export function cleanOp(o: any): DrawOp | null {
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

function cleanSettings(s: any): Settings {
  const n = (k: keyof typeof LIMITS) => clampInt(s?.[k], LIMITS[k][0], LIMITS[k][1], LIMITS[k][0]);
  return {
    maxPlayers: n('maxPlayers'), drawTime: n('drawTime'), rounds: n('rounds'), wordCount: n('wordCount'), hints: n('hints'),
    lang: LANGS.includes(s?.lang) ? s.lang : 'en', wordMode: ['hidden', 'combo'].includes(s?.wordMode) ? s.wordMode : 'normal', customOnly: s?.customOnly === true,
    films: FILM_PACKS.includes(s?.films) ? s.films : '',
  };
}

const flag = (v: unknown, dflt: boolean) => (typeof v === 'boolean' ? v : dflt);
const oneOf = <T>(v: unknown, list: readonly T[], dflt: T) => (list.includes(v as T) ? (v as T) : dflt);
const points = (v: unknown, dflt: number[]) => (Array.isArray(v) && v.length === dflt.length && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? v.map((n) => clampInt(n, SETUP_LIMITS.points[0], SETUP_LIMITS.points[1], 0)) : [...dflt]);

/** Applies a change from another device. Anything missing or wrong keeps what was there. */
export function cleanSetup(s: any, was: Setup = DEFAULT_SETUP): Setup {
  const L = SETUP_LIMITS, d = s?.dash, c = s?.chit, w = was.chit;
  const num = (v: unknown, [lo, hi]: readonly [number, number], dflt: number) => (v === undefined ? dflt : clampInt(v, lo, hi, dflt));
  return {
    dash: { rounds: num(d?.rounds, L.rounds, was.dash.rounds), time: Math.round(num(d?.time, L.time, was.dash.time) / 15) * 15, rush: flag(d?.rush, was.dash.rush) },
    housie: { pace: oneOf(s?.housie?.pace, L.pace, was.housie.pace) },
    chit: {
      kind: oneOf(c?.kind, CHIT_KINDS, w.kind), deals: num(c?.deals, L.deals, w.deals),
      rajaPts: points(c?.rajaPts, w.rajaPts), thiruPts: points(c?.thiruPts, w.thiruPts),
      actTime: num(c?.actTime, L.actTime, w.actTime), talkTime: num(c?.talkTime, L.talkTime, w.talkTime),
      films: oneOf(c?.films, FILM_PACKS, w.films),
      title: typeof c?.title === 'string' ? line(c.title, L.title).trim() : w.title,
      lines: Array.isArray(c?.lines) ? c.lines.slice(0, L.lines).map((x: unknown) => line(x, L.line).trim()).filter(Boolean) : [...w.lines],
    },
  };
}

export const MAX_ANSWER = 24;
export function cleanAct(a: any): Act | null {
  const int = (v: unknown, hi: number) => Number.isInteger(v) && (v as number) >= 0 && (v as number) <= hi;
  switch (a?.k) {
    case 'fill': return int(a.i, 3) && typeof a.text === 'string' ? { k: 'fill', i: a.i, text: line(a.text, MAX_ANSWER) } : null;
    case 'no': case 'pick': return int(a.seat, MAX_SEATS - 1) ? { k: a.k, seat: a.seat } : null;
    case 'claim': return int(a.prize, 4) ? { k: 'claim', prize: a.prize } : null;
    case 'result': return typeof a.ok === 'boolean' ? { k: 'result', ok: a.ok } : null;
    case 'done': case 'next': case 'start': case 'swap': case 'redeal': case 'show': return { k: a.k };
    default: return null;
  }
}

/** People who left keep their seat, so there can be more seats than players. */
export const MAX_SEATS = 40;
const list = <T>(v: unknown, max: number, f: (x: any) => T): T[] => (Array.isArray(v) ? v.slice(0, max).map(f) : []);
const seatNo = (v: unknown) => clampInt(v, -1, MAX_SEATS - 1, -1);
const seat = (s: any): SeatView => ({ id: line(s?.id, 64), name: line(s?.name, 24) || '?', total: clampInt(s?.total, 0, 1e6, 0) });

/** The screens look seats up by number, so a number without a seat would break them. */
const within = (v: unknown, seats: unknown[]) => { const n = seatNo(v); return n < seats.length ? n : -1; };

function cleanPlay(p: any): PlayView | null {
  if (p?.game === 'dash') {
    if (!['ready', 'write', 'lock', 'review', 'scores', 'over'].includes(p.step) || !Array.isArray(p.cats) || p.cats.length !== 4) return null;
    const seats = list(p.seats, MAX_SEATS, (s) => ({ ...seat(s), done: s?.done === true, gained: clampInt(s?.gained, 0, 1e4, 0) }));
    return {
      game: 'dash', step: p.step, round: clampInt(p.round, 0, 99, 0), rounds: clampInt(p.rounds, 0, 99, 0), letter: line(p.letter, 1),
      cats: list(p.cats, 4, (c) => line(c, 20)), me: within(p.me, seats), page: clampInt(p.page, 0, 3, 0),
      seats,
      mine: list(p.mine, 4, (m) => line(m, MAX_ANSWER)),
      rows: Array.isArray(p.rows) ? list(p.rows, MAX_SEATS, (r) => ({ seat: within(r?.seat, seats), text: line(r?.text, MAX_ANSWER), pts: clampInt(r?.pts, 0, 99, 0), no: clampInt(r?.no, 0, 99, 0), myNo: r?.myNo === true, ok: r?.ok === true })).filter((r) => r.seat >= 0) : null,
    } satisfies DashView;
  }
  if (p?.game === 'housie') {
    if (!['ready', 'play', 'over'].includes(p.step)) return null;
    const seats = list(p.seats, MAX_SEATS, seat);
    return {
      game: 'housie', step: p.step, called: list(p.called, 90, (n) => clampInt(n, 1, 90, 1)),
      ticket: Array.isArray(p.ticket) && p.ticket.length === 27 ? p.ticket.map((n: unknown) => clampInt(n, 0, 90, 0)) : null,
      prizes: list(p.prizes, 5, (z) => ({ pts: clampInt(z?.pts, 0, 9999, 0), by: list(z?.by, MAX_SEATS, (n) => within(n, seats)).filter((n) => n >= 0), open: z?.open === true })),
      seats, me: within(p.me, seats), locked: p.locked === true, pace: clampInt(p.pace, 0, 60, 0),
    } satisfies HousieView;
  }
  if (p?.game === 'chit') {
    if (!['teams', 'peek', 'play', 'vote', 'result', 'over'].includes(p.step) || !CHIT_KINDS.includes(p.kind)) return null;
    const c = p.chit;
    const seats = list(p.seats, MAX_SEATS, (s) => ({
      ...seat(s), in: s?.in === true, seen: s?.seen === true, team: oneOf(s?.team, [0, 1, 2] as const, 0), role: typeof s?.role === 'string' ? line(s.role, 40) : null,
      gained: clampInt(s?.gained, 0, 1e4, 0), votes: clampInt(s?.votes, 0, 99, 0),
    }));
    // In charades there is always someone whose turn it is.
    if (p.kind === 'charades' && ['peek', 'play', 'result'].includes(p.step) && within(p.turn, seats) < 0) return null;
    return {
      game: 'chit', kind: p.kind, step: p.step, deal: clampInt(p.deal, 0, 1e4, 0), deals: clampInt(p.deals, 0, 99, 0), dealId: clampInt(p.dealId, 0, 1e6, 0),
      title: line(p.title, 40),
      seats, me: within(p.me, seats),
      chit: c && typeof c === 'object' ? { title: line(c.title, 80), note: line(c.note, 80), pts: Number.isFinite(c.pts) ? clampInt(c.pts, 0, 9999, 0) : null } : null,
      turn: within(p.turn, seats), picked: within(p.picked, seats), caught: typeof p.caught === 'boolean' ? p.caught : null,
      secret: typeof p.secret === 'string' ? line(p.secret, 80) : null, swaps: clampInt(p.swaps, 0, 9, 0),
      teamPts: [clampInt(p.teamPts?.[0], 0, 9999, 0), clampInt(p.teamPts?.[1], 0, 9999, 0)],
    } satisfies ChitView;
  }
  return null;
}

function cleanState(s: any): StateView | null {
  if (!s || typeof s !== 'object' || typeof s.phase !== 'string' || !Array.isArray(s.players) || typeof s.you !== 'string') return null;
  if (typeof s.code !== 'string' || !/^([A-Z0-9]{4,12})$/.test(s.code)) return null;
  const seen = new Set<string>();
  const players: PlayerView[] = [];
  for (const p of s.players.slice(0, LIMITS.maxPlayers[1])) {
    if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 64 || seen.has(p.id)) return null;
    seen.add(p.id);
    players.push({
      id: p.id, name: line(p.name, 24) || '?', avatar: cleanAvatar(p.avatar), score: clampInt(p.score, 0, 1e6, 0), gained: clampInt(p.gained, 0, 1e4, 0),
      guessed: p.guessed === true, owner: p.owner === true, host: p.host === true, bot: p.bot === true,
      old: p.old === true, ask: GAME_IDS.includes(p.ask) ? p.ask : null, team: oneOf(p.team, [0, 1, 2] as const, 0),
    });
  }
  if (!seen.has(s.you)) return null;
  return {
    you: s.you, code: s.code, isPublic: s.isPublic === true, players,
    // A phase from a newer app is some game this one can't show. The screen says so.
    phase: PHASES.includes(s.phase) ? s.phase : 'play', settings: cleanSettings(s.settings),
    customCount: clampInt(s.customCount, 0, 1e5, 0), round: clampInt(s.round, 0, 99, 0), turn: clampInt(s.turn, 0, 1e4, 0),
    drawerId: typeof s.drawerId === 'string' ? s.drawerId.slice(0, 64) : null,
    msLeft: s.msLeft === null || !Number.isFinite(s.msLeft) ? null : clampInt(s.msLeft, 0, 6e5, 0), msTotal: clampInt(s.msTotal, 0, 6e5, 0),
    word: typeof s.word === 'string' ? line(s.word, 80) : null, knowsWord: s.knowsWord === true,
    choices: Array.isArray(s.choices) ? s.choices.slice(0, LIMITS.wordCount[1]).map((w: unknown) => line(w, 80)) : null,
    endReason: ['time', 'all', 'left'].includes(s.endReason) ? s.endReason : null,
    likes: clampInt(s.likes, 0, 99, 0), dislikes: clampInt(s.dislikes, 0, 99, 0), myVote: s.myVote === 1 || s.myVote === -1 ? s.myVote : 0,
    v: clampInt(s.v, 1, 99, 1), game: oneOf(s.game, GAME_IDS, 'draw'), setup: cleanSetup(s.setup), play: s.phase === 'play' ? cleanPlay(s.play) : null,
    table: list(s.table, MAX_TABLE, (r) => ({ id: typeof r?.id === 'string' ? r.id.slice(0, 64) : null, name: line(r?.name, 24) || '?', wins: clampInt(r?.wins, 0, 999, 0), played: clampInt(r?.played, 0, 999, 0) })),
    log: list(s.log, MAX_LOG, (r) => ({ game: line(r?.game, 24), won: line(r?.won, 80) })),
  };
}

function cleanChat(m: any): ChatMsg | null {
  if (!m || !KINDS.includes(m.kind)) return null;
  const text = line(m.text, 240);
  if (!text) return null;
  return { kind: m.kind, text, ...(typeof m.from === 'string' ? { from: m.from.slice(0, 64) } : {}), ...(typeof m.name === 'string' ? { name: line(m.name, 24) } : {}) };
}

/** A message from whoever runs the room, who may be a stranger. */
export function cleanServerMsg(m: any): ServerMsg | null {
  switch (m?.t) {
    case 'state': { const s = cleanState(m.s); return s && { t: 'state', s }; }
    case 'chat': { const c = cleanChat(m.m); return c && { t: 'chat', m: c }; }
    case 'ops': return Array.isArray(m.ops) ? { t: 'ops', ops: m.ops.slice(0, 2000).map(cleanOp).filter((o: DrawOp | null): o is DrawOp => !!o) } : null;
    case 'undo': case 'wipe': case 'ping': return { t: m.t };
    case 'bye': return { t: 'bye', reason: line(m.reason, 160) || 'The room closed.' };
    case 'info': return { t: 'info', players: clampInt(m.players, 0, LIMITS.maxPlayers[1], 0), max: clampInt(m.max, 0, LIMITS.maxPlayers[1], 0) };
    default: return null;
  }
}
