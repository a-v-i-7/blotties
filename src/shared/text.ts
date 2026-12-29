export function normalize(s: string): string {
  return s
    .replace(/ß/g, 'ss').replace(/œ/g, 'oe').replace(/æ/g, 'ae')
    .normalize('NFD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/['’.]/g, '')
    .replace(/[-+_,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Spaces and hyphens don't matter: "yoyo" is "yo-yo" and "ice cream" is "icecream". */
const squash = (s: string) => normalize(s).replace(/ /g, '');

/** Combination words look like "cat+piano" and may be guessed in either order. */
export function isCorrect(guess: string, word: string): boolean {
  const g = squash(guess);
  if (!g) return false;
  if (g === squash(word)) return true;
  const parts = word.split('+');
  return parts.length === 2 && g === squash(`${parts[1]}+${parts[0]}`);
}

/** True when a and b differ by exactly one typed letter (including one swapped pair). */
export function isClose(guess: string, word: string): boolean {
  const a = squash(guess), b = squash(word);
  if (a === b || a.length < 3 || Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length === b.length) {
    if (a.slice(i + 1) === b.slice(i + 1)) return true;
    return a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
  }
  return a.length > b.length ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
}

export const isLetter = (ch: string) => /[\p{L}\p{N}]/u.test(ch);

export function maskWord(word: string, revealed: Set<number>): string {
  return [...word].map((ch, i) => (isLetter(ch) && !revealed.has(i) ? '_' : ch)).join('');
}

export function parseCustomWords(raw: string): string[] {
  const seen = new Set<string>(), out: string[] = [];
  for (const part of raw.slice(0, 20000).split(/[,\n]/)) {
    const w = part.replace(/[+_]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 32);
    const k = normalize(w);
    if (k && !seen.has(k)) { seen.add(k); out.push(w); }
  }
  return out;
}

export function cleanName(raw: unknown): string {
  return (typeof raw === 'string' ? raw : '').replace(/[\p{C}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 20);
}
