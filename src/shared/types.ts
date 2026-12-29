export interface Avatar { shape: number; color: number; eyes: number; mouth: number; extra: number }
export const AVATAR_LIMITS: Avatar = { shape: 8, color: 10, eyes: 8, mouth: 8, extra: 9 };

/** Goes up when messages change in a way older apps can't follow. Apps that send none are 1.0.x. */
export const PROTO = 2;

export type GameId = 'draw' | 'dash' | 'housie' | 'chit';
export const GAME_IDS: GameId[] = ['draw', 'dash', 'housie', 'chit'];
export type ChitKind = 'raja' | 'thirudan' | 'charades' | 'spy' | 'own';
export const CHIT_KINDS: ChitKind[] = ['raja', 'thirudan', 'charades', 'spy', 'own'];
export type FilmPack = '' | 'all' | 'Hindi' | 'Tamil' | 'Telugu' | 'Malayalam' | 'Kannada' | 'Bengali and Marathi';
export const FILM_PACKS: FilmPack[] = ['', 'all', 'Hindi', 'Tamil', 'Telugu', 'Malayalam', 'Kannada', 'Bengali and Marathi'];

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
  /** Draw film titles instead of the word list. Empty means normal words. */
  films: FilmPack;
}

export const DEFAULT_SETTINGS: Settings = {
  maxPlayers: 8, lang: 'en', drawTime: 80, rounds: 3, wordMode: 'normal', wordCount: 3, hints: 2, customOnly: false, films: '',
};

export const LIMITS = {
  maxPlayers: [2, 20], drawTime: [15, 240], rounds: [2, 10], wordCount: [1, 5], hints: [0, 5],
} as const;

/** Options for the games other than drawing. */
export interface Setup {
  dash: { rounds: number; time: number; rush: boolean };
  /** Seconds between numbers. 0 means the owner taps for each one. */
  housie: { pace: number };
  chit: {
    kind: ChitKind;
    /** Deals, or turns per team in charades. */
    deals: number;
    rajaPts: number[];
    thiruPts: number[];
    actTime: number;
    talkTime: number;
    /** Charades films. Empty means the owner's own word list. */
    films: FilmPack;
    title: string;
    lines: string[];
  };
}
export const DEFAULT_SETUP: Setup = {
  dash: { rounds: 5, time: 60, rush: false },
  housie: { pace: 6 },
  chit: {
    kind: 'raja', deals: 5, rajaPts: [1000, 900, 800, 700, 500, 300, 0], thiruPts: [1000, 800, 600, 500, 300, 0],
    actTime: 90, talkTime: 300, films: 'all', title: '', lines: [],
  },
};
export const SETUP_LIMITS = {
  rounds: [3, 10], time: [30, 120], pace: [0, 4, 6, 8, 10], deals: [1, 20], points: [0, 9999],
  actTime: [30, 180], talkTime: [120, 600], title: 24, lines: 20, line: 40,
} as const;
export type SetupChange = { [K in keyof Setup]?: Partial<Setup[K]> };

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

/** 'play' means a game other than drawing is running. Apps from 1.0.x don't know it, so it is never sent to them. */
export type Phase = 'lobby' | 'choosing' | 'drawing' | 'reveal' | 'gameover' | 'play';

export interface PlayerView {
  id: string; name: string; avatar: Avatar; score: number; gained: number; guessed: boolean; owner: boolean; host: boolean; bot: boolean;
  /** Their app is too old for anything but the drawing game. */
  old: boolean;
  ask: GameId | null;
  team: 0 | 1 | 2;
}

export interface SeatView { id: string; name: string; total: number }

export interface DashView {
  game: 'dash';
  step: 'ready' | 'write' | 'lock' | 'review' | 'scores' | 'over';
  round: number;
  rounds: number;
  letter: string;
  cats: string[];
  /** An empty id means they are away. */
  seats: (SeatView & { done: boolean; gained: number })[];
  /** Which seat is yours. -1 means you are watching. */
  me: number;
  mine: string[];
  page: number;
  rows: { seat: number; text: string; pts: number; no: number; myNo: boolean; ok: boolean }[] | null;
}

export interface HousieView {
  game: 'housie';
  step: 'ready' | 'play' | 'over';
  called: number[];
  /** 27 cells, row by row. 0 is an empty cell. */
  ticket: number[] | null;
  /** by lists seats. While open, others can still join the claim. */
  prizes: { pts: number; by: number[]; open: boolean }[];
  seats: SeatView[];
  me: number;
  locked: boolean;
  pace: number;
}

export interface ChitView {
  game: 'chit';
  kind: ChitKind;
  step: 'teams' | 'peek' | 'play' | 'vote' | 'result' | 'over';
  deal: number;
  /** 0 means as many as you like. */
  deals: number;
  dealId: number;
  title: string;
  /** role is null unless everyone may know it. */
  seats: (SeatView & { in: boolean; seen: boolean; team: 0 | 1 | 2; role: string | null; gained: number; votes: number })[];
  me: number;
  chit: { title: string; note: string; pts: number | null } | null;
  /** The seat that has to act, or -1. */
  turn: number;
  picked: number;
  caught: boolean | null;
  secret: string | null;
  swaps: number;
  teamPts: [number, number];
}
export type PlayView = DashView | HousieView | ChitView;

export interface TableRow { id: string | null; name: string; wins: number; played: number }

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
  /** The protocol of whoever runs the room. */
  v: number;
  /** In the lobby, the game that is picked. Otherwise, the one that is running. */
  game: GameId;
  setup: Setup;
  play: PlayView | null;
  table: TableRow[];
  log: { game: string; won: string }[];
}

export type ChatKind = 'chat' | 'inner' | 'correct' | 'close' | 'info' | 'warn';
export interface ChatMsg { kind: ChatKind; text: string; from?: string; name?: string }

export type ClientMsg =
  | { t: 'hello'; name: string; avatar: Avatar; clientId: string; v?: number }
  | { t: 'chat'; text: string }
  | { t: 'ops'; ops: DrawOp[] }
  | { t: 'undo' }
  | { t: 'pick'; i: number }
  | { t: 'settings'; settings: Partial<Settings>; customWords?: string }
  | { t: 'start' }
  | { t: 'rate'; v: 1 | -1 }
  | { t: 'votekick'; id: string }
  | { t: 'kick'; id: string; ban: boolean }
  /** The owner picks a game. Anyone else asks for one, and takes it back by asking again. */
  | { t: 'game'; id: GameId }
  | { t: 'setup'; s: SetupChange }
  | { t: 'stop' }
  | { t: 'cleartable' }
  | { t: 'act'; a: Act }
  | { t: 'ping' };

/** Something done inside a game other than drawing. */
export type Act =
  | { k: 'fill'; i: number; text: string }
  | { k: 'done' }
  | { k: 'no'; seat: number }
  | { k: 'next' }
  | { k: 'claim'; prize: number }
  | { k: 'pick'; seat: number }
  | { k: 'start' }
  | { k: 'result'; ok: boolean }
  | { k: 'swap' }
  | { k: 'redeal' }
  | { k: 'show' };

export type ServerMsg =
  | { t: 'state'; s: StateView }
  | { t: 'chat'; m: ChatMsg }
  | { t: 'ops'; ops: DrawOp[] }
  | { t: 'undo' }
  | { t: 'wipe' }
  | { t: 'bye'; reason: string }
  | { t: 'info'; players: number; max: number }
  | { t: 'ping' };
