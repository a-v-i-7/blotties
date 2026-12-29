// What the security review of 1.1.0 found, so none of it comes back.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { complete } from '../src/shared/games/housie.ts';
import { cleanServerMsg, MAX_SEATS } from '../src/shared/clean.ts';
import { table } from './table.ts';

test('coming back again and again under new names gets no pile of housie tickets', () => {
  const g = table(['a', 'b'], 'housie', { housie: { pace: 5 } });
  g.clock.tick(5000 + 5 * 5000);
  const called = () => new Set(g.housie('a').called);
  const mine: Record<string, number[]> = {};
  for (let i = 0; i < 60; i++) {
    const n = `eve${i}`;
    g.join(n);
    const t = g.housie(n).ticket;
    if (t) { mine[n] = t; assert.ok(!t.some((x) => called().has(x)), 'a late ticket starts with nothing called'); }
    g.room.leave(n);
  }
  assert.ok(Object.keys(mine).length > 5);
  assert.ok(g.housie('a').seats.length <= MAX_SEATS);
  g.clock.tick(5000 * 30);
  const won = Object.keys(mine).find((n) => complete(mine[n], 0, called()))!;
  assert.ok(won, 'one of the many would have won');
  g.join(`${won}x`, won);
  assert.equal(g.housie(`${won}x`).ticket, null);
  const before = g.housie('a').prizes[0].by.length;
  g.act(`${won}x`, { k: 'claim', prize: 0 });
  assert.equal(g.housie('a').prizes[0].by.length, before);
});

test('people who were there from the start keep their ticket, and an early latecomer gets a new one', () => {
  const g = table(['a', 'b', 'c'], 'housie', { housie: { pace: 5 } });
  g.clock.tick(5000 + 5000 * 3);
  const b = g.housie('b').ticket;
  g.room.leave('b'); g.join('b2', 'b');
  assert.deepEqual(g.housie('b2').ticket, b);
  g.join('d'); const d = g.housie('d').ticket; assert.ok(d);
  // Their connection died and they are back before anyone noticed.
  const seen = g.clock.t; g.clock.tick(10); g.join('d2', 'd'); g.room.leave('d', 'left', seen);
  assert.deepEqual(g.housie('d2').ticket, d);
  g.room.leave('d2'); g.join('d3', 'd');
  assert.ok(g.housie('d3').ticket); assert.notDeepEqual(g.housie('d3').ticket, d);
});

test('twenty people tapping No does not stall the room', () => {
  const names = Array.from({ length: 20 }, (_, i) => `p${i}`), g = table(names, 'dash', { dash: { rounds: 1, time: 60 } });
  g.clock.tick(3000);
  for (const n of names) for (let i = 0; i < 4; i++) g.act(n, { k: 'fill', i, text: `${g.dash(n).letter}${n}` });
  g.clock.tick(61500);
  assert.equal(g.dash('p0').step, 'review');
  // Only the room itself: the harness checks every message, which takes far longer.
  const room = g.room as any; room.opt.send = () => {};
  const t = performance.now();
  for (let k = 0; k < 200; k++) room.game.act(room.players[k % 19 + 1], { k: 'no', seat: 0 });
  const each = (performance.now() - t) / 200;
  assert.ok(each < 6, `${each.toFixed(1)} ms for each tap`);
});

test('when the owner leaves, someone who can run the game takes over', () => {
  const g = table(['a', 'old!', 'c', 'd', 'e'], 'chit', { chit: { kind: 'raja' } });
  g.room.leave('a');
  assert.deepEqual(g.st('c').players.filter((p) => p.owner).map((p) => p.name), ['c']);
  g.act('c', { k: 'next' });
  assert.equal(g.chit('d').step, 'play');
  g.room.handle('old!', { t: 'stop' }); assert.equal(g.st('d').phase, 'play');
  g.room.handle('c', { t: 'stop' }); assert.equal(g.st('d').phase, 'lobby');
  // With only old apps left, they get the one game they can start.
  g.join('old2!'); for (const n of ['c', 'd', 'e']) g.room.leave(n);
  assert.equal(g.st('old!').players.find((p) => p.owner)?.name, 'old!');
  g.room.handle('old!', { t: 'start' });
  assert.equal(g.st('old2!').phase, 'choosing');
});

test('someone on an old app who opened the room stays its owner when a new app joins', () => {
  const g = table(['old!', 'b'], 'draw', {}, { start: false });
  assert.equal(g.st('b').players.find((p) => p.owner)?.name, 'old!');
});

test('a new deal cannot be asked for over and over, or to escape the vote', () => {
  const g = table(['a', 'b', 'c', 'd'], 'chit', { chit: { kind: 'spy' } });
  for (let i = 0; i < 30; i++) g.act('b', { k: 'redeal' });
  assert.equal(g.chats('c').filter((m) => m.text.includes('new deal')).length, 1);
  g.clock.tick(10000); g.act('b', { k: 'redeal' });
  assert.equal(g.chats('c').filter((m) => m.text.includes('new deal')).length, 2);
  g.act('a', { k: 'next' }); g.act('a', { k: 'next' });
  assert.equal(g.chit('b').step, 'vote');
  g.clock.tick(11000); g.act('b', { k: 'redeal' }); assert.equal(g.chit('b').step, 'vote');
  g.act('a', { k: 'redeal' }); assert.equal(g.chit('b').step, 'peek');
});

test('the owner can skip an actor who never looks', () => {
  const g = table(['a', 'b', 'c', 'd'], 'chit', { chit: { kind: 'charades' } });
  g.act('a', { k: 'next' }); g.act('b', { k: 'result', ok: false }); assert.equal(g.chit('b').step, 'peek');
  g.act('a', { k: 'result', ok: true }); assert.equal(g.chit('b').step, 'peek', 'skipping never scores');
  g.act('a', { k: 'result', ok: false }); assert.equal(g.chit('b').step, 'result'); assert.deepEqual(g.chit('b').teamPts, [0, 0]);
});

test('Letter Dash goes on with whoever is watching', () => {
  const g = table(['a', 'b', 'c'], 'dash'); g.clock.tick(3000);
  g.join('d'); g.join('e'); g.room.leave('b'); g.room.leave('c');
  assert.equal(g.st('a').phase, 'play');
  for (let i = 0; i < 40 && g.dash('d').me < 0; i++) g.clock.tick(5000);
  assert.ok(g.dash('d').me >= 0, 'they are in the next round');
});

test('a dishonest host cannot point at seats that are not there', () => {
  const g = table(['a', 'b', 'c', 'd'], 'dash'), bad = (play: unknown) => (cleanServerMsg({ t: 'state', s: { ...g.st('a'), play } }) as any).s.play;
  const dash = g.dash('a');
  assert.equal(bad({ ...dash, cats: [] }), null);
  assert.deepEqual(bad({ ...dash, me: 30, rows: [{ seat: 39, text: 'x' }, { seat: 1, text: 'y' }] }).rows.map((r: any) => r.seat), [1]);
  const h = table(['a', 'b'], 'housie').housie('a'), z = bad({ ...h, me: 9, prizes: [{ pts: 1, by: [5, -1, 1] }] });
  assert.deepEqual([z.me, z.prizes[0].by], [-1, [1]]);
  const c = table(['a', 'b', 'c', 'd'], 'chit', { chit: { kind: 'charades' } }).chit('a');
  assert.equal(bad({ ...c, step: 'play', turn: 7 }), null);
});

test('junk in place of text is ignored', () => {
  const g = table(['a', 'b'], 'draw', {}, { start: false }), junk = JSON.parse('{"toString":1}');
  g.room.handle('a', { t: 'chat', text: junk });
  assert.equal(g.room.join('x', { name: junk, avatar: junk, clientId: junk }), null);
});
