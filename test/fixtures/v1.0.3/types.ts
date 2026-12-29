export interface Avatar { shape: number; color: number; eyes: number; mouth: number; extra: number }
export const AVATAR_LIMITS: Avatar = { shape: 8, color: 10, eyes: 8, mouth: 8, extra: 9 };

export type WordMode = 'normal' | 'hidden' | 'combo';
export type Lang = 'en' | 'es' | 'fr' | 'de' | 'pt' | 'it';

export interface Settings {
  maxPlayers: number;
  lang: Lang;
  drawTime: number;
  rounds: number;
  wordMode: WordMode;
  wordCount: number;
  hints: number;
  customOnly: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  maxPlayers: 8, lang: 'en', drawTime: 80, rounds: 3, wordMode: 'normal', wordCount: 3, hints: 2, customOnly: false,
};

export const LIMITS = {
  maxPlayers: [2, 20], drawTime: [15, 240], rounds: [2, 10], wordCount: [1, 5], hints: [0, 5],
} as const;

export const BOARD_W = 800;
export const BOARD_H = 600;
export const MIN_BRUSH = 2;
export const MAX_BRUSH = 60;
export const MIN_CUSTOM_ONLY = 10;

/** Drawing colours. Index 0 is paper white, which the eraser uses. */
export const PALETTE: { name: string; hex: string }[] = [
  { name: 'White', hex: '#ffffff' }, { name: 'Black', hex: '#10181a' },
  { name: 'Silver', hex: '#c3c9cc' }, { name: 'Slate', hex: '#5d686e' },
  { name: 'Red', hex: '#e5322d' }, { name: 'Maroon', hex: '#7d1420' },
  { name: 'Orange', hex: '#ff7d1a' }, { name: 'Rust', hex: '#b3470b' },
  { name: 'Yellow', hex: '#ffd91f' }, { name: 'Mustard', hex: '#c99700' },
  { name: 'Lime', hex: '#8ddb2f' }, { name: 'Green', hex: '#1f8f3a' },
  { name: 'Mint', hex: '#4fe0b0' }, { name: 'Teal', hex: '#0b7a75' },
  { name: 'Sky', hex: '#45bdf5' }, { name: 'Blue', hex: '#1c5fd6' },
  { name: 'Navy', hex: '#142a6b' }, { name: 'Lilac', hex: '#b79bff' },
  { name: 'Violet', hex: '#7a35c9' }, { name: 'Pink', hex: '#ff8fc0' },
  { name: 'Magenta', hex: '#cf1f7f' }, { name: 'Peach', hex: '#ffc9a3' },
  { name: 'Tan', hex: '#c98a55' }, { name: 'Brown', hex: '#6b3e1f' },
];

/** s = stroke segment, f = fill, c = clear. Ops sharing an id are undone together. */
export type DrawOp =
  | { t: 's'; id: number; c: number; w: number; p: number[] }
  | { t: 'f'; id: number; c: number; x: number; y: number }
  | { t: 'c'; id: number };

export type Phase = 'lobby' | 'choosing' | 'drawing' | 'reveal' | 'gameover';

export interface PlayerView {
  id: string; name: string; avatar: Avatar; score: number; gained: number; guessed: boolean; owner: boolean; host: boolean; bot: boolean;
}

export interface StateView {
  you: string;
  code: string;
  isPublic: boolean;
  phase: Phase;
  players: PlayerView[];
  settings: Settings;
  customCount: number;
  round: number;
  turn: number;
  drawerId: string | null;
  msLeft: number | null;
  msTotal: number;
  /** What this player may see of the word: letters, or "_" for hidden ones. Null means nothing at all. */
  word: string | null;
  knowsWord: boolean;
  choices: string[] | null;
  endReason: 'time' | 'all' | 'left' | null;
  likes: number;
  dislikes: number;
  myVote: 0 | 1 | -1;
}

export type ChatKind = 'chat' | 'inner' | 'correct' | 'close' | 'info' | 'warn';
export interface ChatMsg { kind: ChatKind; text: string; from?: string; name?: string }

export type ClientMsg =
  | { t: 'hello'; name: string; avatar: Avatar; clientId: string }
  | { t: 'chat'; text: string }
  | { t: 'ops'; ops: DrawOp[] }
  | { t: 'undo' }
  | { t: 'pick'; i: number }
  | { t: 'settings'; settings: Partial<Settings>; customWords?: string }
  | { t: 'start' }
  | { t: 'rate'; v: 1 | -1 }
  | { t: 'votekick'; id: string }
  | { t: 'kick'; id: string; ban: boolean }
  | { t: 'ping' };

export type ServerMsg =
  | { t: 'state'; s: StateView }
  | { t: 'chat'; m: ChatMsg }
  | { t: 'ops'; ops: DrawOp[] }
  | { t: 'undo' }
  | { t: 'wipe' }
  | { t: 'bye'; reason: string }
  | { t: 'info'; players: number; max: number }
  | { t: 'ping' };
