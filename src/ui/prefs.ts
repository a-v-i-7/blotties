import { AVATAR_LIMITS } from '../shared/types.ts';
import type { Avatar, Lang, Setup } from '../shared/types.ts';

export const ACTIONS = { brush: 'Brush', erase: 'Eraser', fill: 'Fill', undo: 'Undo', clear: 'Clear', swap: 'Swap colours', smaller: 'Smaller brush', bigger: 'Bigger brush' } as const;
export type Action = keyof typeof ACTIONS;
export type Keys = Record<Action, string>;
export const DEFAULT_KEYS: Keys = { brush: 'b', erase: 'e', fill: 'f', undo: 'z', clear: 'x', swap: 's', smaller: '[', bigger: ']' };

export interface Prefs {
  name: string; avatar: Avatar; clientId: string; lang: Lang; volume: number; keys: Keys; server: string; customWords: string;
  /** For Chit Box on one phone. */
  localNames: string[]; localChit: Partial<Setup['chit']>;
}

const rnd = (n: number) => Math.floor(Math.random() * n);
export const randomAvatar = (): Avatar => ({
  shape: rnd(AVATAR_LIMITS.shape), color: rnd(AVATAR_LIMITS.color), eyes: rnd(AVATAR_LIMITS.eyes),
  mouth: rnd(AVATAR_LIMITS.mouth), extra: rnd(AVATAR_LIMITS.extra),
});

const KEY = 'blotties';

export function loadPrefs(): Prefs {
  const base: Prefs = {
    name: '', avatar: randomAvatar(), clientId: Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''),
    lang: 'en', volume: 0.6, keys: DEFAULT_KEYS, server: '', customWords: '', localNames: [], localChit: {},
  };
  try {
    const p = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return { ...base, ...p, keys: { ...DEFAULT_KEYS, ...p.keys }, localNames: Array.isArray(p.localNames) ? p.localNames.map(String).slice(0, 20) : [] };
  } catch { return base; }
}

export function savePrefs(p: Prefs) { try { localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* storage may be off */ } }
