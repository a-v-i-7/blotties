import type { PlayerView } from './types.ts';

/** Places by score. Tied players share a place, and the next place is skipped: 1, 2, 2, 4. */
export function ranks(players: PlayerView[], score: (p: PlayerView) => number = (p) => p.score): Map<string, number> {
  return new Map(players.map((p) => [p.id, 1 + players.filter((q) => score(q) > score(p)).length]));
}

/** How many places each player moved because of the turn that just ended. Positive is up. The first points of a game move nobody. */
export function moves(players: PlayerView[]): Map<string, number> {
  const had = (p: PlayerView) => p.score - p.gained;
  if (!players.some((p) => had(p) !== 0)) return new Map(players.map((p) => [p.id, 0]));
  const now = ranks(players), before = ranks(players, had);
  return new Map(players.map((p) => [p.id, before.get(p.id)! - now.get(p.id)!]));
}

/** Nobody has a place until someone has scored. */
export const started = (players: PlayerView[]) => players.some((p) => p.score !== 0);

export function ordinal(n: number): string {
  const t = n % 100;
  return `${n}${t > 10 && t < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;
}
