// Flat pictures in the app's own colours, drawn for Blotties.
import type { ChitKind, GameId } from '../shared/types.ts';

const INK = '#10241f';

const TILES: Record<GameId, React.ReactNode> = {
  draw: <><rect width="96" height="48" fill="#ffd91f"/><path d="M8 34c8-14 14 8 22-4s10-16 18-6 8 12 16 4" fill="none" stroke={INK} strokeWidth="4" strokeLinecap="round"/><g transform="rotate(38 74 22)"><rect x="68" y="2" width="11" height="30" rx="2" fill="#ff6a4d"/><rect x="68" y="2" width="11" height="6" rx="2" fill="#ff8fbf"/><path d="M68 32h11l-5.500 10Z" fill="#f6e3c0"/><path d="m71.500 38.500 2 3.500 2-3.500Z" fill={INK}/></g></>,
  dash: <><rect width="96" height="48" fill="#bfe6fb"/><path d="M6 14h16M4 24h14M8 34h12" stroke="#1b8fc9" strokeWidth="4" strokeLinecap="round"/><g transform="rotate(-6 50 24)"><rect x="30" y="6" width="36" height="36" rx="7" fill="#fff"/><rect x="30" y="37" width="36" height="5" rx="2.500" fill="#cbd6d0"/><path d="M40 34 48 13l8 21M43 27h10" fill="none" stroke={INK} strokeWidth="4.500" strokeLinecap="round" strokeLinejoin="round"/></g><circle cx="80" cy="26" r="10" fill="#fff" stroke={INK} strokeWidth="3"/><path d="M80 12v4M80 26l4-5" stroke={INK} strokeWidth="3" strokeLinecap="round"/></>,
  housie: <><rect width="96" height="48" fill="#ffd3e5"/><g transform="rotate(-4 48 24)"><rect x="10" y="9" width="76" height="30" rx="5" fill="#fff"/><path d="M10 19h76M10 29h76M29 9v30M48 9v30M67 9v30" stroke="#cbd6d0" strokeWidth="1.500"/><circle cx="19.500" cy="14" r="3.500" fill={INK}/><circle cx="57.500" cy="24" r="3.500" fill={INK}/><circle cx="38.500" cy="34" r="3.500" fill={INK}/><path d="M70 11c4-2 9 0 10 4s-1 8-5 8-8-1-8-6 1-5 3-6Z" fill="#ff6a4d"/><path d="M26 21c3-1 6 1 6 4s-2 5-5 5-5-2-5-5 2-3 4-4Z" fill="#ff6a4d"/></g></>,
  chit: <><rect width="96" height="48" fill="#c9f2d9"/><path d="M30 6 46 3l3 17-16 3Z" fill="#fff" stroke={INK} strokeWidth="2"/><path d="m52 4 15 5-5 15-15-5Z" fill="#fff1a3" stroke={INK} strokeWidth="2"/><path d="M22 22h52l-5 22H27Z" fill="#c98a55"/><path d="M22 22h52l-1.500 6h-49Z" fill="#9c4e21"/><path d="M40 33h16" stroke="#6b3e1f" strokeWidth="3" strokeLinecap="round"/></>,
};

const KINDS: Record<ChitKind, React.ReactNode> = {
  raja: <><rect width="44" height="44" rx="10" fill="#ffd91f"/><path d="M9 31 7 15l8 7 7-11 7 11 8-7-2 16Z" fill="#fff" stroke={INK} strokeWidth="2.500" strokeLinejoin="round"/><path d="M9 35h26" stroke={INK} strokeWidth="2.500" strokeLinecap="round"/></>,
  thirudan: <><rect width="44" height="44" rx="10" fill="#bfe6fb"/><path d="M8 20h28v6a6 6 0 0 1-6 6h-3l-5-4-5 4h-3a6 6 0 0 1-6-6Z" fill={INK}/><circle cx="16" cy="25" r="2.500" fill="#fff"/><circle cx="28" cy="25" r="2.500" fill="#fff"/><path d="M14 20q8-12 16 0" fill="none" stroke={INK} strokeWidth="2.500"/></>,
  charades: <><rect width="44" height="44" rx="10" fill="#ffd3e5"/><path d="M8 16h28v20H8Z" fill="#fff" stroke={INK} strokeWidth="2.500" strokeLinejoin="round"/><path d="m7 15 28-7 1.500 5-28 7Z" fill={INK}/><path d="m19 22 8 4.500-8 4.500Z" fill="#ff6a4d"/></>,
  spy: <><rect width="44" height="44" rx="10" fill="#d9ccff"/><path d="M6 23h32" stroke={INK} strokeWidth="3" strokeLinecap="round"/><path d="M13 23q1-13 9-13t9 13Z" fill={INK}/><circle cx="16" cy="31" r="4.500" fill="#fff" stroke={INK} strokeWidth="2.500"/><circle cx="28" cy="31" r="4.500" fill="#fff" stroke={INK} strokeWidth="2.500"/><path d="M20.500 31h3" stroke={INK} strokeWidth="2.500"/></>,
  own: <><rect width="44" height="44" rx="10" fill="#c9f2d9"/><path d="M11 8h17l6 6v22H11Z" fill="#fff" stroke={INK} strokeWidth="2.500" strokeLinejoin="round"/><path d="M16 19h12M16 25h12M16 31h7" stroke={INK} strokeWidth="2.500" strokeLinecap="round"/></>,
};
const BACK: Record<GameId | ChitKind, string> = { draw: '#ffd91f', dash: '#bfe6fb', housie: '#ffd3e5', chit: '#c9f2d9', raja: '#ffd91f', thirudan: '#bfe6fb', charades: '#ffd3e5', spy: '#d9ccff', own: '#c9f2d9' };
/** A wide picture of the game being played next. */
export const Banner = ({ game, kind }: { game: GameId; kind: ChitKind }) => {
  const n = game === 'chit' ? kind : game;
  return <div className="banner" style={{ background: BACK[n] }}>{game === 'chit' ? <svg viewBox="0 0 44 44" aria-hidden="true">{KINDS[kind]}</svg> : <svg viewBox="0 0 96 48" aria-hidden="true">{TILES[game]}</svg>}</div>;
};
/** The same as a small square, for lists. */
const CROP: Record<GameId, string> = { draw: '46 -1 48 48', dash: '27 3 42 42', housie: '45 3 42 42', chit: '24 0 48 48' };
export const GameIcon = ({ n }: { n: GameId }) => <svg viewBox={CROP[n]} style={{ background: BACK[n] }} aria-hidden="true">{TILES[n]}</svg>;
export const KindArt = ({ n }: { n: ChitKind }) => <svg viewBox="0 0 44 44" aria-hidden="true">{KINDS[n]}</svg>;

export const Seal = ({ open }: { open: boolean }) => <svg viewBox="0 0 38 30" aria-hidden="true">{open
  ? <><path d="M3 11h32v16H3Z" fill="#fff" stroke={INK} strokeWidth="2.500" strokeLinejoin="round"/><path d="m3 11 16-9 16 9" fill="#fff" stroke={INK} strokeWidth="2.500" strokeLinejoin="round"/><path d="m13 19 4 4 8-8" fill="none" stroke="#0d7a45" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/></>
  : <><path d="M3 5h32v22H3Z" fill="#f6f1dc" stroke={INK} strokeWidth="2.500" strokeLinejoin="round"/><path d="m3 5 16 12L35 5" fill="none" stroke={INK} strokeWidth="2.500" strokeLinejoin="round"/></>}</svg>;

export const Lock = () => <svg className="thumb" viewBox="0 0 54 54" aria-hidden="true"><rect x="12" y="24" width="30" height="24" rx="5" fill="#55665f"/><path d="M19 24v-7a8 8 0 0 1 16 0v7" fill="none" stroke="#55665f" strokeWidth="5"/><circle cx="27" cy="36" r="3.500" fill="#fff"/></svg>;
export const Thumb = () => <svg className="thumb" viewBox="0 0 54 54" aria-hidden="true"><path d="M27 8a6 6 0 0 1 6 6v14l9 3a5 5 0 0 1 3 6l-3 10H22L12 33a4 4 0 0 1 6-5l3 3V14a6 6 0 0 1 6-6Z" fill="#fff" stroke={INK} strokeWidth="3" strokeLinejoin="round"/></svg>;
export const Star = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m12 2.500 2.900 6 6.600.9-4.800 4.600 1.200 6.500L12 17.400 6.100 20.500l1.200-6.500L2.500 9.400l6.600-.9Z" fill="#ffd91f" stroke="#10241f" strokeWidth="1.800" strokeLinejoin="round"/></svg>;

const DABS = ['M20 3c8-2 16 3 17 11s-2 17-10 20-19 1-23-7 0-15 5-20 7-3 11-4Z', 'M18 2c7-1 15 2 18 9s2 16-5 21-17 5-24-1-6-15-2-21 7-7 13-8Z', 'M21 4c9 0 15 6 15 14s-5 16-14 17S5 31 3 22 9 4 21 4Z'];
export const Dab = ({ n }: { n: number }) => <svg viewBox="0 0 40 38" preserveAspectRatio="none" aria-hidden="true"><path d={DABS[n % DABS.length]} fill="#d9442b" /></svg>;
