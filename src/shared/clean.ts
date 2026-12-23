// Nothing that arrives from another device is trusted. These turn it into known shapes, or drop it.
import { AVATAR_LIMITS, BOARD_H, BOARD_W, LIMITS, MAX_BRUSH, MIN_BRUSH, PALETTE } from './types.ts';
import type { Avatar, ChatKind, ChatMsg, DrawOp, Lang, PlayerView, ServerMsg, Settings, StateView } from './types.ts';

export const MAX_POINTS = 150000;
export const MAX_OPS = 40000;
/** Per turn, and never given back by undoing. Fills and undos are the slow parts of showing a drawing. */
export const MAX_FILLS = 150;
export const MAX_UNDOS = 500;

const LANGS: Lang[] = ['en', 'es', 'fr', 'de', 'pt', 'it'];
const KINDS: ChatKind[] = ['chat', 'inner', 'correct', 'close', 'info', 'warn'];
const PHASES: StateView['phase'][] = ['lobby', 'choosing', 'drawing', 'reveal', 'gameover'];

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
  };
}

function cleanState(s: any): StateView | null {
  if (!s || typeof s !== 'object' || !PHASES.includes(s.phase) || !Array.isArray(s.players) || typeof s.you !== 'string') return null;
  if (typeof s.code !== 'string' || !/^([A-Z0-9]{4,12})$/.test(s.code)) return null;
  const seen = new Set<string>();
  const players: PlayerView[] = [];
  for (const p of s.players.slice(0, LIMITS.maxPlayers[1])) {
    if (!p || typeof p.id !== 'string' || !p.id || p.id.length > 64 || seen.has(p.id)) return null;
    seen.add(p.id);
    players.push({
      id: p.id, name: line(p.name, 24) || '?', avatar: cleanAvatar(p.avatar), score: clampInt(p.score, 0, 1e6, 0), gained: clampInt(p.gained, 0, 1e4, 0),
      guessed: p.guessed === true, owner: p.owner === true, host: p.host === true, bot: p.bot === true,
    });
  }
  if (!seen.has(s.you)) return null;
  return {
    you: s.you, code: s.code, isPublic: s.isPublic === true, phase: s.phase, players, settings: cleanSettings(s.settings),
    customCount: clampInt(s.customCount, 0, 1e5, 0), round: clampInt(s.round, 0, 99, 0), turn: clampInt(s.turn, 0, 1e4, 0),
    drawerId: typeof s.drawerId === 'string' ? s.drawerId.slice(0, 64) : null,
    msLeft: s.msLeft === null || !Number.isFinite(s.msLeft) ? null : clampInt(s.msLeft, 0, 6e5, 0), msTotal: clampInt(s.msTotal, 0, 6e5, 0),
    word: typeof s.word === 'string' ? line(s.word, 80) : null, knowsWord: s.knowsWord === true,
    choices: Array.isArray(s.choices) ? s.choices.slice(0, LIMITS.wordCount[1]).map((w: unknown) => line(w, 80)) : null,
    endReason: ['time', 'all', 'left'].includes(s.endReason) ? s.endReason : null,
    likes: clampInt(s.likes, 0, 99, 0), dislikes: clampInt(s.dislikes, 0, 99, 0), myVote: s.myVote === 1 || s.myVote === -1 ? s.myVote : 0,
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
