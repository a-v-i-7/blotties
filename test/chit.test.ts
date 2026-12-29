import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FakeClock, seeded, table } from './table.ts';
import { ACCUSE, CHIT_LIMITS, VOTE_MS, rolesFor } from '../src/shared/games/chit.ts';
import { PLACES } from '../src/shared/content/places.ts';
import { filmsIn } from '../src/shared/words/films.ts';
import { openLocal } from '../src/shared/local.ts';
import type { ChitView } from '../src/shared/types.ts';

type G = ReturnType<typeof table>;
const who = (g: G, names: string[], title: string) => names.find((n) => g.chit(n).chit?.title === title)!;
const seat = (g: G, n: string) => g.chit('a').seats.findIndex((s) => s.name === n);
const look = (g: G, names: string[]) => { for (const n of names) g.act(n, { k: 'done' }); };
const N = (n: number) => [...'abcdefghijklmnopqrst'].slice(0, n);

test('every size of game has one seeker and one target', () => {
  for (const kind of ['raja', 'thirudan'] as const) for (let n = CHIT_LIMITS[kind][0]; n <= CHIT_LIMITS[kind][1]; n++) {
    const r = rolesFor(kind, n), { seeker, target } = ACCUSE[kind];
    assert.equal(r.length, n);
    assert.equal(r.filter((x) => x === seeker).length, 1); assert.equal(r.filter((x) => x === target).length, 1);
  }
});

for (const [kind, seeker, target] of [['raja', 'Mantri', 'Chor'], ['thirudan', 'Police', 'Thirudan']] as const) test(`${kind}: right and wrong accusations`, () => {
  const names = N(4);
  for (const right of [true, false]) {
    const g = table(names, 'chit', { chit: { kind, deals: 1 } });
    assert.equal(g.chit('a').step, 'peek');
    const s = who(g, names, seeker), t = who(g, names, target);
    const pts = Object.fromEntries(names.map((n) => [n, g.chit(n).chit!.pts!]));
    const other = names.find((n) => n !== s && n !== t && !(kind === 'raja' && g.chit(n).chit!.title === 'Raja'))!;
    look(g, names);
    assert.equal(g.chit('a').step, 'play');
    assert.equal(g.chit('a').turn, seat(g, s));
    g.act(t, { k: 'pick', seat: seat(g, other) }); g.act(s, { k: 'pick', seat: seat(g, s) });
    if (kind === 'raja') g.act(s, { k: 'pick', seat: seat(g, who(g, names, 'Raja')) });
    assert.equal(g.chit('a').step, 'play', 'only the seeker accuses, and not someone who is known');
    g.act(s, { k: 'pick', seat: seat(g, right ? t : other) });
    const v = g.chit('b');
    assert.equal(v.step, 'result'); assert.equal(v.caught, right);
    const got = Object.fromEntries(v.seats.map((x) => [x.name, x.total]));
    assert.equal(got[s], right ? pts[s] : 0); assert.equal(got[t], right ? 0 : pts[s]); assert.equal(got[other], pts[other]);
    assert.deepEqual(v.seats.map((x) => x.role).filter((r) => r === target).length, 1, 'all chits are shown');
    g.act('b', { k: 'next' }); assert.equal(g.chit('a').step, 'result');
    g.act('a', { k: 'next' }); assert.equal(g.chit('a').step, 'over');
    assert.equal(g.st('a').table.length, 4);
    g.act('a', { k: 'next' }); assert.equal(g.st('a').phase, 'lobby');
  }
});

/** Everything a phone was sent while the round was still secret. */
const sent = (g: G, n: string) => g.inbox[n].flatMap((m) => (m.t === 'state' && m.s.play?.game === 'chit' && !['result', 'over'].includes(m.s.play.step) ? [m.s.play as ChitView] : []));

test('no phone is ever told what another player holds', () => {
  for (const kind of ['raja', 'thirudan', 'spy'] as const) for (let seed = 1; seed < 30; seed++) {
    const names = N(5), g = table(names, 'chit', { chit: { kind } }, { seed });
    look(g, names); g.act('b', { k: 'redeal' }); look(g, names);
    const open = kind === 'raja' ? ['Raja', 'Mantri'] : kind === 'thirudan' ? ['Police'] : [];
    for (const n of names) for (const v of sent(g, n)) {
      assert.equal(v.secret, null); assert.equal(v.caught, null); assert.ok(v.seats.every((s) => s.votes === 0));
      for (const s of v.seats) if (s.role) assert.ok(v.step === 'play' && open.includes(s.role), `${n} saw ${s.role} in ${v.step}`);
      if (kind === 'spy' && v.chit?.title === 'Spy') assert.ok(!PLACES.some((p) => JSON.stringify(v).includes(`"${p}"`)), 'the spy was sent the place');
    }
    // Two phones holding ordinary roles get messages of the same shape, so nothing gives them away.
    if (kind === 'spy') { const vs = names.map((n) => ({ ...g.chit(n), chit: null, me: 0 })); for (const v of vs) assert.deepEqual(v, vs[0]); }
  }
});

test('charades: only the actor gets the film', () => {
  const names = N(4), g = table(names, 'chit', { chit: { kind: 'charades', deals: 1, actTime: 60, films: 'Hindi' } });
  assert.equal(g.chit('a').step, 'teams');
  g.act('b', { k: 'pick', seat: 0 }); assert.equal(g.chit('a').seats[0].team, 1, 'you only move yourself');
  g.act('b', { k: 'pick', seat: 1 }); assert.equal(g.chit('a').seats[1].team, 1);
  g.act('a', { k: 'next' }); assert.equal(g.chit('a').step, 'teams', 'both teams need two people');
  g.act('a', { k: 'pick', seat: 1 }); g.act('a', { k: 'next' });
  for (let turn = 0; turn < 2; turn++) {
    assert.equal(g.chit('a').step, 'peek');
    const actor = names[g.chit('a').turn], film = g.chit(actor).chit!.title;
    assert.equal(g.chit('a').seats[g.chit('a').turn].team, turn + 1);
    assert.ok(filmsIn('Hindi').includes(film));
    for (const n of names) if (n !== actor) { g.act(n, { k: 'start' }); g.act(n, { k: 'swap' }); assert.ok(!JSON.stringify(g.inbox[n]).includes(film)); }
    g.act(actor, { k: 'start' }); assert.equal(g.chit('a').step, 'peek', 'they have to look first');
    g.act(actor, { k: 'done' }); g.act(actor, { k: 'swap' });
    const film2 = g.chit(actor).chit!.title; assert.notEqual(film2, film);
    g.act(actor, { k: 'swap' }); assert.equal(g.chit(actor).chit!.title, film2, 'one swap');
    g.act(actor, { k: 'done' }); g.act(actor, { k: 'start' });
    assert.equal(g.st('a').msLeft, 60000);
    g.clock.tick(61000); assert.equal(g.chit('a').step, 'play', 'the room still has to say what happened');
    g.act(names.find((n) => n !== actor && n !== 'a')!, { k: 'result', ok: true }); assert.equal(g.chit('a').step, 'play');
    g.act(actor, { k: 'result', ok: turn === 1 });
    assert.equal(g.chit('d').secret, film2);
    g.act('a', { k: 'next' });
  }
  assert.equal(g.chit('a').step, 'over'); assert.deepEqual(g.chit('a').teamPts, [0, 10]);
  assert.deepEqual(g.st('a').table.filter((r) => r.wins).map((r) => r.name), ['b', 'd']);
});

test('charades: the turn ends if the actor leaves', () => {
  const g = table(N(5), 'chit', { chit: { kind: 'charades' } });
  g.act('a', { k: 'next' });
  const actor = N(5)[g.chit('b').turn]; g.room.leave(actor);
  assert.equal(g.chit('b').step, 'result');
  assert.equal(g.join('z'), null); assert.ok(g.chit('z').seats.at(-1)!.team, 'a latecomer gets a team');
});

test('charades uses your own words when asked', () => {
  const g = table(N(4), 'chit', { chit: { kind: 'charades', films: '' } }, { start: false });
  g.room.handle('a', { t: 'settings', settings: {}, customWords: 'one thing, two things, three things' });
  g.room.handle('a', { t: 'start' }); g.act('a', { k: 'next' });
  assert.match(g.chit(N(4)[g.chit('a').turn]).chit!.title, /thing/);
});

test('spy: votes decide, a tie lets the spy go', () => {
  const names = N(5);
  for (const plan of ['caught', 'tie', 'wrong', 'silent'] as const) {
    const g = table(names, 'chit', { chit: { kind: 'spy', deals: 1, talkTime: 180 } });
    const spy = who(g, names, 'Spy'), rest = names.filter((n) => n !== spy);
    look(g, names); assert.equal(g.st('a').msLeft, 180000);
    g.clock.tick(180000); assert.equal(g.chit('a').step, 'vote');
    g.act('a', { k: 'pick', seat: 0 }); assert.equal(g.chit('a').picked, -1, 'not yourself');
    if (plan === 'caught') { for (const n of rest) g.act(n, { k: 'pick', seat: seat(g, spy) }); g.act(spy, { k: 'pick', seat: seat(g, rest[0]) }); }
    if (plan === 'tie') { g.act(rest[0], { k: 'pick', seat: seat(g, spy) }); g.act(spy, { k: 'pick', seat: seat(g, rest[0]) }); g.clock.tick(VOTE_MS); }
    if (plan === 'wrong') { for (const n of names) if (n !== rest[0]) g.act(n, { k: 'pick', seat: seat(g, rest[0]) }); g.clock.tick(VOTE_MS); }
    if (plan === 'silent') g.clock.tick(VOTE_MS);
    const v = g.chit('a');
    assert.equal(v.step, 'result', plan); assert.equal(v.caught, plan === 'caught'); assert.ok(PLACES.includes(v.secret!));
    assert.deepEqual(v.seats.map((s) => s.total), names.map((n) => (plan === 'caught' ? (n === spy ? 0 : 10) : n === spy ? 30 : 0)));
  }
});

test('own chits: every line is dealt once, plain chits fill up, nothing is counted', () => {
  const names = N(5), g = table(names, 'chit', { chit: { kind: 'own', title: 'Secret friend', lines: ['Red', 'Blue', 'Green'] } });
  const got = names.map((n) => g.chit(n).chit!.title).sort();
  assert.deepEqual(got, ['Blue', 'Green', 'Plain chit', 'Plain chit', 'Red']);
  assert.equal(g.chit('a').title, 'Secret friend');
  look(g, names); g.act('b', { k: 'show' }); assert.equal(g.chit('a').step, 'play');
  g.act('a', { k: 'show' }); assert.equal(g.chit('a').step, 'result');
  for (let i = 0; i < 20; i++) { g.act('a', { k: 'next' }); g.act('a', { k: 'show' }); g.clock.tick(1000); }
  assert.equal(g.chit('a').deal, 21); g.room.handle('a', { t: 'stop' }); assert.deepEqual(g.st('a').table, []);
});

test('a new deal makes the old chits useless, and leaving keeps your chit', () => {
  const names = N(4), g = table(names, 'chit', { chit: { kind: 'raja' } });
  const id = g.chit('a').dealId, mine = g.chit('b').chit;
  g.room.leave('b'); g.join('b2', 'b'); assert.deepEqual(g.chit('b2').chit, mine);
  look(g, ['a', 'b2', 'c', 'd']); assert.deepEqual(g.chit('b2').chit, mine, 'on your own phone you can look again');
  g.act('c', { k: 'redeal' });
  assert.ok(g.chit('a').dealId > id); assert.equal(g.chit('a').step, 'peek'); assert.ok(g.chit('a').seats.every((s) => !s.seen));
  assert.equal(g.chit('a').deal, 1, 'it does not use up a round');
  assert.ok(g.chats('a').some((c) => /c asked for a new deal/.test(c.text)));
  g.join('e'); assert.equal(g.chit('e').chit, null);
  look(g, ['a', 'b2', 'c']); g.act('a', { k: 'next' }); assert.equal(g.chit('a').step, 'play', 'the owner can go on without the last one');
  g.room.leave('b2'); g.room.leave('d'); g.room.leave('e');
  assert.equal(g.chit('a').step, 'play', 'a dropped connection does not end the round');
  g.clock.tick(10000); // nobody may ask twice within ten seconds
  g.act('c', { k: 'redeal' });
  assert.equal(g.st('a').phase, 'lobby', 'but two are too few for a new deal');
});

test('deals are fair', () => {
  const names = N(4), n: Record<string, number> = {};
  const g = table(names, 'chit', { chit: { kind: 'raja' } }, { onePhone: true, seed: 99 });
  for (let i = 0; i < 6000; i++) {
    const k = names.map((x) => (g.room.view(x).play as ChitView).chit!.title[0]).join(''); n[k] = (n[k] ?? 0) + 1;
    g.clock.tick(6000); for (const x of names) g.inbox[x] = []; g.act('a', { k: 'redeal' });
  }
  assert.equal(Object.keys(n).length, 24);
  for (const [k, c] of Object.entries(n)) assert.ok(c > 170 && c < 330, `${k} came up ${c} times`);
});

test('one phone: a chit opens once, and stays shut until the result', () => {
  let changes = 0, ended = 0;
  const clock = new FakeClock();
  const l = openLocal({ names: ['Asha', 'Ben', 'Cleo', 'Dev'], chit: { kind: 'raja', deals: 1 }, onChange: () => changes++, onEnd: () => ended++, clock, random: seeded(5) });
  const v = (i: number) => l.state(i).play as ChitView;
  const titles = [0, 1, 2, 3].map((i) => v(i).chit!.title);
  l.act(0, { k: 'done' }); assert.ok(changes > 0);
  assert.equal(v(0).chit, null, 'shut'); assert.ok(v(1).chit);
  l.act(0, { k: 'done' }); assert.equal(v(0).chit, null);
  l.owner({ t: 'act', a: { k: 'next' } }); assert.equal(v(0).step, 'peek', 'nobody can be skipped');
  l.owner({ t: 'act', a: { k: 'show' } }); assert.equal(v(0).step, 'peek');
  for (const i of [1, 2, 3]) l.act(i, { k: 'done' });
  assert.equal(v(0).step, 'play'); for (const i of [0, 1, 2, 3]) assert.equal(v(i).chit, null);
  l.act(titles.indexOf('Mantri'), { k: 'pick', seat: titles.indexOf('Chor') });
  assert.equal(v(0).caught, true); assert.deepEqual(v(0).seats.map((s) => s.role), titles);
  l.owner({ t: 'act', a: { k: 'next' } }); l.owner({ t: 'act', a: { k: 'next' } });
  assert.equal(ended, 1);
  l.close(); assert.equal(clock.q.size, 0);
});

test('one phone: twenty names, a spy named by the room, and the same name twice', () => {
  const l = openLocal({ names: ['Al', 'Al', 'Bo'], chit: { kind: 'spy', deals: 2 }, onChange() {}, onEnd() {}, clock: new FakeClock(), random: seeded(5) });
  const v = (i: number) => l.state(i).play as ChitView;
  assert.deepEqual(v(0).seats.map((s) => s.name), ['Al', 'Al 2', 'Bo']);
  const spy = [0, 1, 2].findIndex((i) => v(i).chit!.title === 'Spy');
  for (const i of [0, 1, 2]) l.act(i, { k: 'done' });
  l.act(0, { k: 'pick', seat: spy }); assert.equal(v(0).caught, true);
  l.close();
  const big = openLocal({ names: Array.from({ length: 20 }, (_, i) => `P${i}`), chit: { kind: 'own', lines: ['x'] }, onChange() {}, onEnd() {}, clock: new FakeClock() });
  assert.equal((big.state(19).play as ChitView).seats.length, 20); big.close();
});
