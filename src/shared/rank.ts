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

/** The line at the top of the final results. */
export function verdict(players: PlayerView[]): string {
  const best = Math.max(...players.map((p) => p.score));
  if (best <= 0) return 'Nobody scored this time';
  const top = players.filter((p) => p.score === best).map((p) => p.name);
  // Two players always earn the same, so it is a team game.
  if (players.length === 2 && top.length === 2) return `You scored ${best} each as a team!`;
  const names = top.length > 1 ? `${top.slice(0, -1).join(', ')} and ${top.at(-1)}` : top[0];
  return `${names} ${top.length > 1 ? 'win' : 'wins'}!`;
}
