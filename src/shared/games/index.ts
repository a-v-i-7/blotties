import type { GameId, Setup } from '../types.ts';
import type { Ctx, Game } from './api.ts';
import { CHIT_LIMITS, ChitGame } from './chit.ts';
import { DashGame } from './dash.ts';
import { DrawGame } from './draw.ts';
import { HousieGame } from './housie.ts';

export { CHIT_LIMITS, CHIT_NAMES } from './chit.ts';

export const GAMES: Record<GameId, {
  name: string;
  /** Computer players know how to play it. */
  solo: boolean;
  limits(setup: Setup): [min: number, max: number];
  make(ctx: Ctx): Game;
}> = {
  draw: { name: 'Draw and Guess', solo: true, limits: () => [2, 20], make: (c) => new DrawGame(c) },
  dash: { name: 'Letter Dash', solo: true, limits: () => [2, 20], make: (c) => new DashGame(c) },
  housie: { name: 'Blot Housie', solo: true, limits: () => [2, 20], make: (c) => new HousieGame(c) },
  chit: { name: 'Chit Box', solo: false, limits: (s) => CHIT_LIMITS[s.chit.kind], make: (c) => new ChitGame(c) },
};
