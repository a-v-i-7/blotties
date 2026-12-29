import { test } from 'node:test';
import assert from 'node:assert/strict';
import { table } from './table.ts';
import { DASH_TIMING, LETTERS } from '../src/shared/games/dash.ts';
import { DASH_ANSWERS } from '../src/shared/content/dash.ts';
import { normalize } from '../src/shared/text.ts';

type G = ReturnType<typeof table>;
const write = (g: G, who: string, words: string[]) => words.forEach((text, i) => g.act(who, { k: 'fill', i, text }));
const begin = (g: G) => g.clock.tick(DASH_TIMING.ready);
const pts = (g: G, who: string) => g.dash('a').rows!.find((r) => g.dash('a').seats[r.seat].name === who)!.pts;

test('unique answers score 10, shared 5, wrong ones nothing', () => {
  const g = table(['a', 'b', 'c'], 'dash', { dash: { rounds: 3 } });
  assert.equal(g.dash('a').letter, '', 'the letter is hidden until everyone can write');
  begin(g);
  const L = g.dash('a').letter, l = L.toLowerCase();
  write(g, 'a', [`${L}one two`, `${l}same`, `${L}`, '']);
  write(g, 'b', [`${l}onetwo`, `${L}other`, '5wrong', `${L}́thing`]);
  write(g, 'c', [`${L}three`, ` ${L}same `, `${L}zz`, `${L}thing!`]);
  for (const p of ['a', 'b', 'c']) g.act(p, { k: 'done' });
  assert.equal(g.dash('a').step, 'review', 'everyone being done ends the writing');
  assert.deepEqual([pts(g, 'a'), pts(g, 'b'), pts(g, 'c')], [5, 5, 10], 'spaces and capitals do not matter');
  g.act('b', { k: 'next' }); assert.equal(g.dash('a').page, 0, 'only the owner moves on');
  g.act('a', { k: 'next' }); assert.deepEqual([pts(g, 'a'), pts(g, 'b'), pts(g, 'c')], [5, 10, 5]);
  g.act('a', { k: 'next' }); assert.deepEqual([pts(g, 'a'), pts(g, 'b'), pts(g, 'c')], [0, 0, 10]);
  g.act('a', { k: 'next' }); assert.deepEqual([pts(g, 'a'), pts(g, 'b'), pts(g, 'c')], [0, 10, 10]);
  g.act('a', { k: 'next' });
  assert.equal(g.dash('a').step, 'scores');
  assert.deepEqual(g.dash('a').seats.map((s) => s.total), [10, 25, 35]);
  assert.deepEqual(g.st('a').players.map((p) => p.score), [10, 25, 35]);
});

test('more than half of the others can reject an answer', () => {
  for (const [names, need] of [[['a', 'b'], 1], [['a', 'b', 'c'], 2], [['a', 'b', 'c', 'd'], 2], [['a', 'b', 'c', 'd', 'e'], 3]] as const) {
    const g = table([...names], 'dash'); begin(g);
    const L = g.dash('a').letter;
    write(g, 'a', [`${L}zz`, '', '', '']);
    g.clock.tick(62000);
    assert.equal(g.dash('a').step, 'review');
    g.act('a', { k: 'no', seat: 0 }); assert.equal(g.dash('a').rows![0].no, 0, 'not your own');
    names.slice(1).forEach((n, i) => {
      if (i >= need) return;
      assert.equal(pts(g, 'a'), 10, `${i} of ${names.length - 1}`);
      g.act(n, { k: 'no', seat: 0 });
    });
    assert.equal(pts(g, 'a'), 0);
    g.act(names[1], { k: 'no', seat: 0 }); assert.equal(pts(g, 'a'), 10, 'a vote can be taken back');
  }
});

test('nobody is sent answers before they are checked', () => {
  const g = table(['a', 'b'], 'dash'); begin(g);
  const L = g.dash('a').letter;
  write(g, 'b', [`${L}secretname`, `${L}secretplace`, '', '']);
  g.act('b', { k: 'done' });
  assert.ok(!JSON.stringify(g.inbox.a).includes('secret'));
  g.act('a', { k: 'done' });
  assert.ok(JSON.stringify(g.inbox.a).includes('secretname') && !JSON.stringify(g.inbox.a).includes('secretplace'));
});

test('late words count until the lock ends, and not after', () => {
  const g = table(['a', 'b'], 'dash', { dash: { time: 30 } }); begin(g);
  const L = g.dash('a').letter;
  g.clock.tick(30000); assert.equal(g.dash('a').step, 'lock');
  g.clock.tick(1400); g.act('b', { k: 'fill', i: 0, text: `${L}late` });
  g.clock.tick(200); g.act('b', { k: 'fill', i: 1, text: `${L}toolate` });
  assert.equal(pts(g, 'b'), 10); g.act('a', { k: 'next' }); assert.equal(pts(g, 'b'), 0);
});

test('a rush starts once, and only from four good answers', () => {
  const g = table(['a', 'b', 'c'], 'dash', { dash: { rush: true } }); begin(g);
  const L = g.dash('a').letter;
  g.act('a', { k: 'done' }); assert.ok(g.st('a').msLeft! > 50000);
  write(g, 'b', ['aa', 'bb', 'cc', 'dd'].map((x) => L + x)); g.act('b', { k: 'done' });
  assert.equal(g.st('a').msLeft, 10000);
  g.clock.tick(5000); write(g, 'c', ['ee', 'ff', 'gg', 'hh'].map((x) => L + x)); g.act('c', { k: 'done' });
  assert.notEqual(g.st('a').msLeft, 10000);
});

test('dropping out keeps your answers and points, and latecomers wait a round', () => {
  const g = table(['a', 'b', 'c'], 'dash'); begin(g);
  const L = g.dash('a').letter;
  write(g, 'b', [`${L}bee`, '', '', '']);
  g.room.leave('b');
  assert.equal(g.dash('a').seats[1].id, '');
  assert.equal(g.join('b2', 'b'), null);
  assert.deepEqual(g.dash('b2').mine, [`${L}bee`, '', '', '']);
  g.join('d');
  assert.equal(g.dash('d').me, -1); assert.deepEqual(g.dash('d').mine, []);
  g.act('d', { k: 'fill', i: 0, text: `${L}dee` });
  g.clock.tick(62000); assert.equal(g.dash('a').rows!.length, 3);
  for (let i = 0; i < 4; i++) g.act('a', { k: 'next' });
  g.clock.tick(DASH_TIMING.scores);
  assert.ok(g.dash('d').me >= 0); assert.equal(g.dash('b2').seats[1].total, 10);
  g.room.leave('b2'); g.room.leave('c'); g.room.leave('d');
  assert.equal(g.st('a').phase, 'lobby'); assert.equal(g.clock.q.size, 0);
});

test('a whole game ends on the table, with no letter twice', () => {
  const g = table(['a', 'b'], 'dash', { dash: { rounds: 10, time: 30 } }), seen: string[] = [];
  for (let r = 0; r < 10; r++) {
    begin(g); const L = g.dash('a').letter; seen.push(L);
    write(g, 'b', [`${L}ab`, `${L}ac`, `${L}ad`, `${L}ae`]);
    g.act('a', { k: 'done' }); g.act('b', { k: 'done' });
    for (let i = 0; i < 4; i++) g.act('a', { k: 'next' });
    g.clock.tick(DASH_TIMING.scores);
  }
  assert.equal(new Set(seen).size, 10); assert.ok(seen.every((l) => LETTERS.includes(l) && !'QXZ'.includes(l)));
  assert.equal(g.dash('a').step, 'over'); assert.equal(g.dash('a').seats[1].total, 400);
  assert.deepEqual(g.st('a').log, [{ game: 'Letter Dash', won: 'b won' }]);
  g.clock.tick(DASH_TIMING.over); assert.equal(g.st('a').phase, 'lobby');
});

test('20 players checking answers still fits in one message', () => {
  const names = Array.from({ length: 20 }, (_, i) => `player number ${String.fromCharCode(97 + i)}`);
  const g = table(names, 'dash'); begin(g);
  const L = g.dash(names[0]).letter;
  for (const n of names) { write(g, n, Array(4).fill(L + 'w'.repeat(23))); g.act(n, { k: 'done' }); }
  assert.equal(g.dash(names[3]).rows!.length, 20);
});

test('bots know real answers for every letter', () => {
  assert.deepEqual(Object.keys(DASH_ANSWERS), LETTERS);
  for (const [l, boxes] of Object.entries(DASH_ANSWERS)) {
    assert.equal(boxes.length, 4);
    for (const b of boxes) { assert.equal(b.length, 5, l); for (const w of b) assert.ok(normalize(w)[0].toUpperCase() === l && w.length > 1 && w.length <= 24, `${w} under ${l}`); }
  }
});
