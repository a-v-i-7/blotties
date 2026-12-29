import { shuffle } from '../random.ts';

/** 27 cells, row by row: 3 rows of 9 columns. 0 is an empty cell. */
export type Ticket = number[];

const range = (col: number): [number, number] => [col === 0 ? 1 : col * 10, col === 8 ? 90 : col * 10 + 9];
export const row = (t: Ticket, r: number) => t.slice(r * 9, r * 9 + 9).filter(Boolean);

/** Five numbers in every row, one to three in every column, each column in its own tens and rising downwards. */
export function validTicket(t: Ticket): boolean {
  if (t.length !== 27 || [0, 1, 2].some((r) => row(t, r).length !== 5)) return false;
  for (let c = 0; c < 9; c++) {
    const col = [t[c], t[c + 9], t[c + 18]].filter(Boolean), [lo, hi] = range(c);
    if (!col.length || col.some((n, i) => n < lo || n > hi || (i > 0 && n <= col[i - 1]))) return false;
  }
  return true;
}

export function makeTicket(random: () => number): Ticket {
  const counts = Array(9).fill(1) as number[];
  for (let left = 6; left > 0; left--) {
    const room = counts.flatMap((n, c) => (n < 3 ? [c] : []));
    counts[room[Math.floor(random() * room.length)]]++;
  }
  // Filling the fullest columns first, each into the rows that still need the most, always ends with five in every row.
  const need = [5, 5, 5], t: Ticket = Array(27).fill(0);
  const cols = shuffle(counts.map((_, c) => c), random).sort((a, b) => counts[b] - counts[a]);
  for (const c of cols) {
    const rows = shuffle([0, 1, 2], random).sort((a, b) => need[b] - need[a]).slice(0, counts[c]).sort();
    const [lo, hi] = range(c);
    const nums = shuffle(Array.from({ length: hi - lo + 1 }, (_, i) => lo + i), random).slice(0, counts[c]).sort((a, b) => a - b);
    rows.forEach((r, i) => { t[r * 9 + c] = nums[i]; need[r]--; });
  }
  return t;
}
