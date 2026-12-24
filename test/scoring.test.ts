import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, TIMING } from '../src/shared/engine.ts';
import type { Clock } from '../src/shared/engine.ts';
import type { StateView } from '../src/shared/types.ts';
import { WORDS } from '../src/shared/words/index.ts';
import { isClose, isCorrect } from '../src/shared/text.ts';

class FakeClock implements Clock {
  t = 0; n = 0; q = new Map<number, { at: number; fn: () => void }>();
  now() { return this.t; }
  set(fn: () => void, ms: number) { const id = ++this.n; this.q.set(id, { at: this.t + ms, fn }); return id; }
  clear(h: unknown) { this.q.delete(h as number); }
  tick(ms: number) {
    const end = this.t + ms;
    for (;;) {
      const next = [...this.q].filter(([, v]) => v.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) break;
      this.q.delete(next[0]); this.t = next[1].at; next[1].fn();
    }
    this.t = end;
  }
}
const avatar = { shape: 0, color: 0, eyes: 0, mouth: 0, extra: 0 };

/** p0 always draws first. An 80 second turn. */
function table(n: number, rounds = 2) {
  const clock = new FakeClock(), last: Record<string, StateView> = {};
  const room = new Room({ code: 'T', isPublic: false, settings: { drawTime: 80, rounds, maxPlayers: 20, hints: 0 }, clock, send: (to, m) => { if (m.t === 'state') last[to] = structuredClone(m.s); } });
  const join = (id: string, clientId = `c-${id}`) => assert.equal(room.join(id, { name: id, avatar, clientId }), null);
  for (let i = 0; i < n; i++) join(`p${i}`);
  room.handle('p0', { t: 'start' });
  let started = 0;
  const view = (id: string) => room.view(id);
  const of = (id: string) => view(id).players.find((p) => p.id === id)!;
  return {
    room, clock, join, view, of,
    draw() { room.handle(view('p0').drawerId ?? '', { t: 'pick', i: 0 }); started = clock.t; },
    /** Guesses at this many seconds into the turn. */
    guess(id: string, at: number) { clock.tick(started + at * 1000 - clock.t); room.handle(id, { t: 'chat', text: room.secret().word }); },
    timeUp() { clock.tick(started + 80000 - clock.t); assert.equal(room.phase, 'reveal'); },
    next() { clock.tick(TIMING.reveal); },
  };
}

test('exact points for guessers and the artist', () => {
  const g = table(4);
  g.draw(); g.guess('p1', 10); g.guess('p2', 20); g.guess('p3', 40);
  assert.deepEqual(['p1', 'p2', 'p3', 'p0'].map((p) => g.of(p).gained), [320, 270, 195, 375]);
  const miss = table(4);
  miss.draw(); miss.guess('p1', 10); miss.guess('p2', 20); miss.timeUp();
  assert.equal(miss.of('p0').gained, 245, 'no bonus when someone misses');
  const h = table(8);
  h.draw(); h.guess('p1', 10); h.timeUp();
  assert.equal(h.of('p0').gained, 55, 'one friend being told the word is not worth much');
});

test('another correct guess never lowers the artist, at any size or time', () => {
  for (const n of [3, 4, 8, 20]) for (const first of [0, 5, 40]) {
    let before = 0;
    for (let k = 1; k < n; k++) {
      const g = table(n);
      g.draw();
      for (let i = 1; i <= k; i++) g.guess(`p${i}`, i === 1 ? first : 79);
      if (g.room.phase === 'drawing') g.timeUp();
      const now = g.of('p0').gained;
      assert.ok(now >= before, `${n} players, ${k} right: ${now} after ${before}`);
      before = now;
    }
  }
});

test('two players always earn the same', () => {
  const g = table(2);
  g.draw(); g.guess('p1', 20);
  assert.deepEqual([g.of('p0').gained, g.of('p1').gained], [290, 290]);
});

test('people coming and going mid-turn do not change the artist score', () => {
  const g = table(3);
  g.draw(); g.guess('p1', 5); g.join('late'); g.guess('p2', 10); g.timeUp();
  const plain = table(3);
  plain.draw(); plain.guess('p1', 5); plain.guess('p2', 10);
  assert.equal(g.of('p0').gained, plain.of('p0').gained, 'a late joiner who misses');
  const h = table(4);
  h.draw(); h.guess('p1', 2); h.room.leave('p1'); h.guess('p2', 10); h.timeUp();
  assert.equal(h.of('p2').gained, 300, 'the first-guess bonus is paid once');
  assert.equal(h.of('p0').gained, Math.round((1.25 * (345 + 300)) / 3 / 5) * 5, 'a correct guesser who left still counts');
});

test('reconnecting keeps the score, without guessing or drawing twice', () => {
  const g = table(3);
  g.draw(); g.guess('p1', 10); g.guess('p2', 20); g.next();
  const p0 = g.of('p0').score, p1 = g.of('p1').score;
  assert.ok(p0 > 0 && p1 > 0);
  g.room.leave('p0'); g.join('p0b', 'c-p0');
  assert.equal(g.of('p0b').score, p0);
  // Leaves after guessing, comes back in the same turn, and says the word again.
  g.room.handle(g.view('p2').drawerId!, { t: 'pick', i: 0 });
  assert.equal(g.view('p2').drawerId, 'p1');
  g.room.handle('p2', { t: 'chat', text: g.room.secret().word });
  const gained = g.of('p2').gained, had = g.of('p2').score;
  g.room.leave('p2'); g.join('p2b', 'c-p2');
  g.room.handle('p2b', { t: 'chat', text: g.room.secret().word });
  assert.deepEqual([g.of('p2b').gained, g.of('p2b').score], [gained, had]);
  g.clock.tick(80000);
  assert.equal(g.of('p2b').score, had + gained, 'paid exactly once');
  // p0 already drew this round, so only p2 is left.
  g.next();
  assert.equal(g.view('p1').drawerId, 'p2b');
  g.clock.tick(TIMING.choose + 80000 + TIMING.reveal);
  assert.equal(g.view('p1').round, 2);
});

test('returning after the turn ended still pays for the guess', () => {
  const g = table(4);
  g.draw(); g.guess('p1', 10); g.room.leave('p1'); g.timeUp(); g.next();
  g.join('p1b', 'c-p1');
  assert.equal(g.of('p1b').score, 320);
});

test('returning before the dead connection is noticed moves the score across', () => {
  const g = table(4);
  g.draw(); g.guess('p1', 10); g.guess('p2', 20); g.guess('p3', 30); g.next();
  const score = g.of('p1').score, silentSince = g.clock.t;
  g.clock.tick(5000);
  assert.equal(g.room.join('p1b', { name: 'p1', avatar, clientId: 'c-p1' }), null);
  assert.equal(g.of('p1b').name, 'p1 2');
  assert.equal(g.of('p1b').score, 0);
  g.clock.tick(3000);
  g.room.leave('p1', 'left', silentSince);
  assert.equal(g.of('p1b').score, score);
  assert.equal(g.of('p1b').name, 'p1', 'and the name');
  // Two windows on one computer are two players: closing one gives the other nothing.
  g.join('p2b', 'c-p2');
  g.clock.tick(1000);
  g.room.leave('p2', 'left', g.clock.t);
  assert.equal(g.of('p2b').score, 0);
});

test('a new game starts everyone at zero, even people who come back', () => {
  const g = table(3, 2);
  g.draw(); g.guess('p1', 10); g.guess('p2', 20);
  g.room.leave('p2');
  for (let i = 0; i < 40 && g.room.phase !== 'lobby'; i++) g.clock.tick(20000);
  assert.equal(g.room.phase, 'lobby');
  g.join('p2b', 'c-p2');
  assert.equal(g.of('p2b').score, 0);
});

test('spaces and hyphens do not matter, and no two words become the same', () => {
  for (const [a, b] of [['yoyo', 'yo-yo'], ['ice cream', 'icecream'], ['hot dog', 'hotdog'], ['tshirt', 't-shirt'], ['pianocat', 'cat+piano']]) assert.ok(isCorrect(a, b), a);
  assert.ok(isClose('icecrem', 'ice cream') && !isClose('yoyo', 'yo-yo'));
  for (const [lang, list] of Object.entries(WORDS)) for (const w of list) assert.equal(list.filter((x) => isCorrect(w, x)).length, 1, `${lang}: ${w}`);
});
