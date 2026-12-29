import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avatar, table } from './table.ts';
import { cleanServerMsg, cleanSetup } from '../src/shared/clean.ts';
import { DEFAULT_SETUP } from '../src/shared/types.ts';
import { FILMS_BY_LANGUAGE, filmsIn } from '../src/shared/words/films.ts';
import { normalize } from '../src/shared/text.ts';
import { shuffle } from '../src/shared/random.ts';

test('only the owner picks a game, and others can ask for one', () => {
  const g = table(['a', 'b', 'c'], 'draw', {}, { start: false });
  g.room.handle('b', { t: 'game', id: 'housie' });
  assert.equal(g.st('a').game, 'draw');
  assert.equal(g.st('a').players[1].ask, 'housie');
  g.room.handle('b', { t: 'game', id: 'dash' });
  assert.equal(g.st('a').players[1].ask, 'housie', 'no spamming');
  g.clock.tick(1100); g.room.handle('b', { t: 'game', id: 'housie' });
  assert.equal(g.st('a').players[1].ask, null, 'asking again takes it back');
  g.clock.tick(1100); g.room.handle('b', { t: 'game', id: 'dash' });
  g.room.handle('b', { t: 'setup', s: { dash: { rounds: 9 } } });
  g.room.handle('b', { t: 'start' });
  assert.equal(g.st('a').phase, 'lobby');
  assert.equal(g.st('a').setup.dash.rounds, 5);
  g.room.leave('b'); g.join('b');
  assert.equal(g.st('a').players[2].ask, null);
  g.room.handle('a', { t: 'game', id: 'nope' as any });
  g.room.handle('a', { t: 'game', id: 'dash' });
  g.room.handle('a', { t: 'start' });
  assert.equal(g.st('c').phase, 'play');
  g.room.handle('c', { t: 'stop' });
  assert.equal(g.st('c').phase, 'play');
  g.room.handle('a', { t: 'stop' });
  assert.equal(g.st('c').phase, 'lobby');
  assert.deepEqual(g.st('c').table, [], 'a stopped game does not count');
  assert.equal(g.clock.q.size, 0);
});

test('public rooms only have the drawing game', () => {
  const g = table(['a', 'b'], 'draw', {}, { isPublic: true });
  g.room.handle('a', { t: 'game', id: 'dash' }); g.room.handle('b', { t: 'game', id: 'dash' });
  g.room.handle('a', { t: 'setup', s: { dash: { rounds: 9 } } });
  assert.equal(g.st('a').game, 'draw'); assert.equal(g.st('a').players[1].ask, null); assert.equal(g.st('a').setup.dash.rounds, 5);
  g.clock.tick(5100);
  assert.equal(g.st('a').phase, 'choosing');
  g.room.handle('a', { t: 'stop' });
  assert.equal(g.st('a').phase, 'choosing');
});

test('options are kept inside their limits', () => {
  const s = cleanSetup({ dash: { rounds: 99, time: 61, rush: 'yes' }, housie: { pace: 5 }, chit: { kind: 'x', deals: -4, rajaPts: [1, 2], thiruPts: [1e9, -5, 1, 2, 3, 4], films: 'French', title: 'x'.repeat(99) + '\u0000', lines: Array(50).fill(`${'y'.repeat(99)}`), actTime: NaN } });
  assert.deepEqual(s.dash, { rounds: 10, time: 60, rush: false });
  assert.equal(s.housie.pace, 6);
  assert.deepEqual(s.chit.rajaPts, DEFAULT_SETUP.chit.rajaPts);
  assert.deepEqual(s.chit.thiruPts, [9999, 0, 1, 2, 3, 4]);
  assert.equal(s.chit.kind, 'raja'); assert.equal(s.chit.deals, 1); assert.equal(s.chit.films, 'all'); assert.equal(s.chit.actTime, 90);
  assert.equal(s.chit.title.length, 24); assert.equal(s.chit.lines.length, 20); assert.equal(s.chit.lines[0].length, 40);
  for (const junk of [null, 5, 'x', [], { dash: 5, housie: null, chit: [] }]) assert.deepEqual(cleanSetup(junk), DEFAULT_SETUP);
});

test('a finished drawing game goes on the table, and clearing empties it', () => {
  const g = table(['a', 'b'], 'draw');
  g.room.handle('a', { t: 'settings', settings: { rounds: 2 } });
  while (g.st('a').phase !== 'gameover') {
    const s = g.st('a');
    if (s.phase === 'choosing') g.room.handle(s.drawerId!, { t: 'pick', i: 0 });
    if (s.phase === 'drawing') g.room.handle(s.drawerId === 'a' ? 'b' : 'a', { t: 'chat', text: g.st(s.drawerId!).word! });
    g.clock.tick(3000);
  }
  assert.deepEqual(g.st('a').table, [{ id: 'a', name: 'a', wins: 1, played: 1 }, { id: 'b', name: 'b', wins: 1, played: 1 }]);
  assert.deepEqual(g.st('a').log, [{ game: 'Draw and Guess', won: 'a and b won' }]);
  g.room.handle('b', { t: 'cleartable' }); assert.equal(g.st('a').table.length, 2);
  g.clock.tick(20000); g.join('c'); g.room.leave('b');
  assert.equal(g.st('a').table[1].id, null, 'someone who left stays on the table');
  g.room.handle('a', { t: 'cleartable' }); assert.deepEqual(g.st('a').table, []);
});

test('film packs are clean, and the drawing game uses them', () => {
  const all = filmsIn('all');
  assert.equal(new Set(all.map(normalize)).size, all.length, 'no film twice');
  for (const [k, l] of Object.entries(FILMS_BY_LANGUAGE)) assert.ok(l.length >= 25, `${k} has ${l.length}`);
  for (const f of all) assert.match(f, /^[A-Za-z0-9][A-Za-z0-9 -]{0,31}$/);
  const g = table(['a', 'b'], 'draw', {}, { start: false });
  g.room.handle('a', { t: 'settings', settings: { films: 'Tamil', wordMode: 'combo' } });
  g.room.handle('a', { t: 'start' });
  for (const w of g.st('a').choices!) assert.ok(FILMS_BY_LANGUAGE.Tamil.includes(w), w);
});

test('a player on 1.0.3 can still draw, and waits out the other games', () => {
  const g = table(['a', 'b', 'old!'], 'dash', {}, { start: false });
  assert.ok(g.chats('old!').some((c) => /too old/.test(c.text)));
  assert.equal(g.st('a').players[2].old, true);
  g.room.handle('a', { t: 'start' });
  const s = g.st('old!');
  assert.equal(s.phase, 'lobby'); assert.equal(s.code, 'UPDATEAPP'); assert.equal(s.play, null);
  assert.ok(g.chats('old!').some((c) => /a started Letter Dash/.test(c.text)));
  assert.equal(g.dash('a').seats.length, 2, 'they have no seat');
  for (const a of [{ k: 'done' }, { k: 'fill', i: 0, text: 'x' }] as const) g.act('old!', a);
  g.room.handle('old!', { t: 'chat', text: 'hello' });
  assert.ok(g.chats('a').some((c) => c.text === 'hello'));
  assert.equal(g.join('late!'), null);
  assert.equal(g.st('late!').code, 'UPDATEAPP');
  g.room.leave('late!');
  g.room.handle('a', { t: 'stop' });
  assert.equal(g.st('old!').code, 'ABCDEF');
  g.room.handle('a', { t: 'game', id: 'draw' }); g.room.handle('a', { t: 'start' });
  assert.equal(g.st('old!').phase, 'choosing');
  g.room.leave('b');
  assert.equal(g.st('old!').phase, 'choosing', 'they count as a player when drawing');
});

test('old apps do not make up the numbers for a new game', () => {
  const g = table(['a', 'old!', 'older!'], 'dash', {}, { start: false });
  g.room.handle('a', { t: 'start' });
  assert.equal(g.st('a').phase, 'lobby');
  assert.ok(g.chats('a').some((c) => /at least 2.*new Blotties/.test(c.text)));
});

test('a room run by 1.0.3, or by something newer, never freezes this app', () => {
  const g = table(['a', 'b'], 'draw', {}, { start: false });
  const s: any = g.room.view('a');
  for (const k of ['v', 'game', 'setup', 'play', 'table', 'log']) delete s[k];
  for (const p of s.players) { delete p.old; delete p.ask; delete p.team; }
  delete s.settings.films;
  const got = (cleanServerMsg({ t: 'state', s }) as any).s;
  assert.equal(got.v, 1); assert.equal(got.game, 'draw'); assert.equal(got.play, null); assert.deepEqual(got.table, []);
  const future = (cleanServerMsg({ t: 'state', s: { ...g.room.view('a'), v: 7, phase: 'karaoke', game: 'karaoke', play: { game: 'karaoke' } } }) as any).s;
  assert.equal(future.phase, 'play'); assert.equal(future.play, null); assert.equal(future.v, 7);
});

test('junk from another device never throws, in any game', () => {
  const junk: any[] = [null, undefined, 0, 'length', {}, [], NaN, -1, 1e99, '__proto__', true, { k: 'fill', i: 9, text: 5 }, { k: 'pick', seat: 39 }, { k: 'pick', seat: -1 }, { k: 'claim', prize: 4 }, { k: 'no', seat: 20 }, { k: 'swap' }, { k: 'show' }, { k: 'result', ok: 1 }, { k: 'zzz' }];
  for (const game of ['draw', 'dash', 'housie', 'chit'] as const) for (const kind of ['raja', 'thirudan', 'charades', 'spy', 'own'] as const) {
    if (game !== 'chit' && kind !== 'raja') continue;
    const g = table(['a', 'b', 'c', 'd'], game, { chit: { kind } });
    for (let step = 0; step < 6; step++) {
      for (const who of ['a', 'b', 'nobody']) for (const v of junk) for (const t of ['act', 'game', 'setup', 'cleartable']) if (!(t === 'act' && v?.k === 'next')) g.room.handle(who, { t, a: v, id: v, s: v } as any);
      g.clock.tick(6000);
      if (g.st('a').phase !== 'lobby') g.act('a', { k: 'next' });
    }
  }
  for (const v of junk) for (const game of ['dash', 'housie', 'chit']) cleanServerMsg({ t: 'state', s: { ...table(['a', 'b'], 'draw', {}, { start: false }).room.view('a'), phase: 'play', play: { game, step: 'play', kind: 'raja', seats: v, rows: v, prizes: v, called: v, ticket: v, chit: v, teamPts: v, cats: v, mine: v } } });
});

test('shuffling is fair', () => {
  const n: Record<string, number> = {};
  for (let i = 0; i < 24000; i++) { const k = shuffle(['a', 'b', 'c', 'd'], Math.random).join(''); n[k] = (n[k] ?? 0) + 1; }
  assert.equal(Object.keys(n).length, 24);
  for (const [k, c] of Object.entries(n)) assert.ok(c > 830 && c < 1170, `${k} came up ${c} times`);
});
void avatar;
