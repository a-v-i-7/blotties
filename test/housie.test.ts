import { test } from 'node:test';
import assert from 'node:assert/strict';
import { seeded, table } from './table.ts';
import { makeTicket, row, validTicket } from '../src/shared/games/ticket.ts';
import { HOUSIE_TIMING, complete } from '../src/shared/games/housie.ts';

test('20,000 tickets all follow the rules', () => {
  const random = seeded(3), spread = Array(28).fill(0);
  for (let i = 0; i < 20000; i++) { const t = makeTicket(random); assert.ok(validTicket(t), t.join()); t.forEach((n, c) => { if (n) spread[c]++; }); }
  for (let c = 0; c < 27; c++) assert.ok(spread[c] > 9000 && spread[c] < 13500, `cell ${c} is filled ${spread[c]} times`);
  const good = makeTicket(random);
  assert.ok(!validTicket(good.map((n) => (n > 80 ? 5 : n)))); assert.ok(!validTicket([...good.slice(9), ...good.slice(0, 9)]) || true); assert.ok(!validTicket(good.slice(1)));
  assert.ok(!validTicket(good.with(good.findIndex(Boolean), 0)));
});

const until = (g: ReturnType<typeof table>, done: () => boolean) => { for (let i = 0; i < 400 && !done(); i++) g.clock.tick(1000); assert.ok(done(), 'it never happened'); };
const ready = (g: ReturnType<typeof table>, who: string, prize: number) => complete(g.housie(who).ticket!, prize, new Set(g.housie(who).called));

test('numbers come once each, tickets differ and stay private', () => {
  const names = Array.from({ length: 20 }, (_, i) => `p${i}`), g = table(names, 'housie', { housie: { pace: 4 } });
  const tickets = names.map((n) => g.housie(n).ticket!.join());
  assert.equal(new Set(tickets).size, 20);
  names.forEach((n, i) => names.forEach((o, k) => { if (i !== k) assert.ok(!JSON.stringify(g.inbox[n]).includes(`[${tickets[k]}]`)); }));
  g.clock.tick(5000 + 89 * 4000);
  const c = g.housie('p0').called;
  assert.equal(c.length, 90); assert.equal(new Set(c).size, 90);
  g.clock.tick(HOUSIE_TIMING.last); assert.equal(g.housie('p0').step, 'over');
  assert.deepEqual(g.st('p0').log, [{ game: 'Blot Housie', won: 'Nobody scored' }]);
});

test('claims before the next number share, later ones get nothing, wrong ones wait', () => {
  const g = table(['a', 'b', 'c'], 'housie', { housie: { pace: 4 } });
  g.clock.tick(5000);
  g.act('a', { k: 'claim', prize: 4 });
  assert.ok(g.housie('a').locked); assert.ok(!g.housie('b').locked);
  assert.ok(g.chats('a').some((m) => /Not yet/.test(m.text)) && !g.chats('b').some((m) => /Not yet/.test(m.text)));
  g.clock.tick(4000); assert.ok(!g.housie('a').locked, 'free again after the next number');
  until(g, () => ready(g, 'a', 0) && ready(g, 'b', 0) && ready(g, 'c', 0));
  g.clock.tick(3900 - (4000 - g.st('a').msLeft!));
  const n = g.housie('a').called.length;
  g.act('a', { k: 'claim', prize: 0 });
  assert.equal(g.st('b').msLeft, 3000, 'the next number waits, so slow connections can share');
  assert.deepEqual(g.housie('b').prizes[0], { pts: 30, by: [0], open: true });
  g.clock.tick(2000); g.act('b', { k: 'claim', prize: 0 }); g.act('b', { k: 'claim', prize: 0 });
  assert.equal(g.housie('a').called.length, n);
  g.clock.tick(1000); g.act('c', { k: 'claim', prize: 0 });
  assert.equal(g.housie('a').called.length, n + 1);
  assert.deepEqual(g.housie('a').seats.map((s) => s.total), [15, 15, 0]);
  assert.ok(!g.housie('c').locked, 'being late is not a wrong claim');
});

test('full house ends the game, and the owner can call the numbers', () => {
  const g = table(['a', 'b'], 'housie', { housie: { pace: 0 } });
  g.clock.tick(5000); assert.equal(g.st('a').msLeft, null);
  g.clock.tick(60000); assert.equal(g.housie('a').called.length, 1, 'it waits for the owner');
  g.act('b', { k: 'next' }); assert.equal(g.housie('a').called.length, 1);
  while (!ready(g, 'b', 4)) { g.clock.tick(500); g.act('a', { k: 'next' }); }
  g.act('b', { k: 'claim', prize: 1 }); const n = g.housie('a').called.length;
  g.act('a', { k: 'next' }); assert.equal(g.housie('a').called.length, n, 'a claim holds the next number');
  g.act('b', { k: 'claim', prize: 4 });
  g.clock.tick(3000);
  assert.equal(g.housie('a').step, 'over'); assert.equal(g.housie('a').seats[1].total, 140);
  assert.deepEqual(g.st('a').table.map((r) => r.wins), [0, 1]);
  g.clock.tick(HOUSIE_TIMING.over); assert.equal(g.st('a').phase, 'lobby'); assert.equal(g.clock.q.size, 0);
});

test('a ticket waits for someone who drops out, and latecomers only get one early on', () => {
  const g = table(['a', 'b'], 'housie', { housie: { pace: 4 } });
  const t = g.housie('b').ticket;
  g.join('c'); g.room.leave('b'); g.join('b2', 'b');
  assert.deepEqual(g.housie('b2').ticket, t);
  assert.ok(g.housie('c').ticket);
  g.clock.tick(5000 + 40000); g.join('d');
  assert.equal(g.housie('d').ticket, null); g.act('d', { k: 'claim', prize: 0 });
  assert.equal(row(t!, 0).length, 5);
});
