import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room, TIMING } from '../src/shared/engine.ts';
import type { Clock } from '../src/shared/engine.ts';
import type { ServerMsg, Settings, StateView } from '../src/shared/types.ts';
import { isClose, isCorrect, maskWord, normalize, parseCustomWords } from '../src/shared/text.ts';
import { WORDS } from '../src/shared/words/index.ts';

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

function setup(names: string[], settings: Partial<Settings> = {}, isPublic = false, hostId?: string) {
  const clock = new FakeClock();
  const inbox: Record<string, ServerMsg[]> = {};
  const dropped: string[] = [];
  const room = new Room({ code: 'TEST', isPublic, settings, clock, hostId, onDrop: (id) => dropped.push(id), send: (to, m) => (inbox[to] ??= []).push(structuredClone(m)) });
  const join = (n: string) => room.join(n, { name: n, avatar, clientId: `c-${n}` });
  names.forEach((n) => assert.equal(join(n), null));
  const st = (n: string): StateView => { const l = inbox[n].filter((m) => m.t === 'state'); return (l[l.length - 1] as any).s; };
  const chats = (n: string) => inbox[n].filter((m) => m.t === 'chat').map((m: any) => m.m);
  const say = (n: string, text: string) => room.handle(n, { t: 'chat', text });
  return { clock, inbox, room, join, st, chats, say, dropped };
}

test('text matching ignores case, accents and punctuation', () => {
  assert.equal(normalize('  Arc-en-Ciel '), 'arc en ciel');
  assert.ok(isCorrect('muneco de nieve', 'muñeco de nieve'));
  assert.ok(isCorrect('yo yo', 'yo-yo'));
  assert.ok(isCorrect('oeuf', 'œuf'));
  assert.ok(isCorrect('piano cat', 'cat+piano'));
  assert.ok(isCorrect('cat piano', 'cat+piano'));
  assert.ok(!isCorrect('cat', 'cat+piano'));
  assert.ok(!isCorrect('', 'cat'));
});

test('close guesses are one edit away', () => {
  assert.ok(isClose('guitr', 'guitar'));
  assert.ok(isClose('guitarr', 'guitar'));
  assert.ok(isClose('gjitar', 'guitar'));
  assert.ok(isClose('giutar', 'guitar'));
  assert.ok(!isClose('guitar', 'guitar'));
  assert.ok(!isClose('violin', 'guitar'));
  assert.ok(!isClose('gutr', 'guitar'));
});

test('masking and custom words', () => {
  assert.equal(maskWord('yo-yo ma', new Set([0])), 'y_-__ __');
  assert.deepEqual(parseCustomWords('Cat, cat ,, big dog\n+x+'), ['Cat', 'big dog', 'x']);
});

test('word lists are clean', () => {
  for (const [lang, list] of Object.entries(WORDS)) {
    assert.ok(list.length > 150, `${lang} has ${list.length}`);
    assert.equal(new Set(list.map(normalize)).size, list.length, `${lang} has duplicates`);
    for (const w of list) assert.match(w, /^[\p{L}][\p{L}' -]*$/u);
  }
});

test('a full private game runs from lobby to podium and back', () => {
  const g = setup(['a', 'b', 'c'], { rounds: 2, wordCount: 3 });
  g.room.handle('b', { t: 'start' });
  assert.equal(g.st('a').phase, 'lobby', 'only the owner can start');
  g.room.handle('a', { t: 'start' });
  const drawers: string[] = [];
  for (let turn = 0; turn < 6; turn++) {
    const d = g.st('a').drawerId!;
    drawers.push(d);
    assert.equal(g.st(d).choices!.length, 3);
    const others = ['a', 'b', 'c'].filter((x) => x !== d);
    assert.equal(g.st(others[0]).choices, null);
    const word = g.st(d).choices![1];
    g.room.handle(others[0], { t: 'pick', i: 0 });
    assert.equal(g.st('a').phase, 'choosing', 'guessers cannot pick');
    g.room.handle(d, { t: 'pick', i: 1 });
    assert.equal(g.st(d).word, word);
    assert.match(g.st(others[0]).word!, /_/);
    g.clock.tick(5000);
    g.say(others[0], word);
    g.clock.tick(5000);
    g.say(others[1], word.toUpperCase());
    assert.equal(g.st('a').phase, 'reveal');
    const [p0, p1] = others.map((o) => g.st('a').players.find((p) => p.id === o)!);
    assert.ok(p0.gained > p1.gained && p1.gained > 0, 'faster guess earns more');
    assert.ok(g.st('a').players.find((p) => p.id === d)!.gained > 0);
    g.clock.tick(TIMING.reveal);
  }
  assert.deepEqual(drawers, ['a', 'b', 'c', 'a', 'b', 'c']);
  assert.equal(g.st('a').phase, 'gameover');
  assert.ok(g.st('a').players.every((p) => p.score > 0));
  g.clock.tick(TIMING.gameover);
  assert.equal(g.st('a').phase, 'lobby');
  assert.ok(g.st('a').players.every((p) => p.score === 0));
});

test('the word never reaches players who have not guessed it', () => {
  const g = setup(['a', 'b', 'c']);
  g.room.handle('a', { t: 'start' });
  const word = g.st('a').choices![0];
  g.room.handle('a', { t: 'pick', i: 0 });
  g.say('b', word);
  g.say('b', `it is ${word}`);
  g.say('a', `yes ${word}`);
  assert.ok(!JSON.stringify(g.inbox.c).includes(`"${word}"`) && !JSON.stringify(g.chats('c')).includes(word));
  assert.ok(JSON.stringify(g.chats('a')).includes(`it is ${word}`), 'drawer sees guessed players chat');
  assert.ok(g.chats('c').some((m: any) => m.kind === 'correct'));
});

test('hints, timeout and automatic word choice', () => {
  const g = setup(['a', 'b'], { hints: 2, drawTime: 60 });
  g.room.handle('a', { t: 'start' });
  g.clock.tick(TIMING.choose);
  assert.equal(g.st('a').phase, 'drawing');
  const hiddenAtStart = g.st('b').word!.split('_').length;
  g.clock.tick(59000);
  assert.equal(g.st('b').word!.split('_').length, hiddenAtStart - Math.min(2, Math.max(0, hiddenAtStart - 3)));
  g.clock.tick(1000);
  assert.equal(g.st('b').phase, 'reveal');
  assert.equal(g.st('b').endReason, 'time');
  assert.equal(g.st('a').players.find((p) => p.id === 'a')!.gained, 0);
});

test('hidden and combination modes', () => {
  const h = setup(['a', 'b'], { wordMode: 'hidden', hints: 5 });
  h.room.handle('a', { t: 'start' });
  h.room.handle('a', { t: 'pick', i: 0 });
  h.clock.tick(70000);
  assert.equal(h.st('b').word, null);
  const c = setup(['a', 'b'], { wordMode: 'combo' });
  c.room.handle('a', { t: 'start' });
  const w = c.st('a').choices![0];
  assert.match(w, /.\+./);
  c.room.handle('a', { t: 'pick', i: 0 });
  assert.match(c.st('b').word!, /_\+_/);
  c.say('b', w.replace('+', ' '));
  assert.equal(c.st('b').phase, 'reveal');
});

test('custom words only', () => {
  const g = setup(['a', 'b'], { wordCount: 5 });
  const words = Array.from({ length: 12 }, (_, i) => `custom ${'abcdefghijkl'[i]}`);
  g.room.handle('b', { t: 'settings', settings: { rounds: 9 } });
  assert.equal(g.st('b').settings.rounds, 3, 'guests cannot change settings');
  g.room.handle('a', { t: 'settings', settings: { customOnly: true, drawTime: 9999 }, customWords: words.join(',') });
  assert.equal(g.st('b').customCount, 12);
  assert.equal(g.st('b').settings.drawTime, 240);
  g.room.handle('a', { t: 'start' });
  assert.ok(g.st('a').choices!.every((w) => words.includes(w)));
});

test('a few custom words mixed in come up once each', () => {
  const g = setup(['a', 'b'], { rounds: 10, wordCount: 3 });
  g.room.handle('a', { t: 'settings', settings: {}, customWords: 'zeppelin, igloo village' });
  g.room.handle('a', { t: 'start' });
  const seen: string[] = [];
  while (g.st('a').phase !== 'gameover') {
    const d = g.st('a').drawerId!, list = g.st(d).choices!;
    const i = Math.max(0, list.findIndex((w) => /zepp|igloo v/.test(w)));
    seen.push(list[i]);
    g.room.handle(d, { t: 'pick', i });
    g.clock.tick(80000 + TIMING.reveal);
  }
  assert.equal(new Set(seen).size, 20);
  assert.ok(seen.includes('zeppelin') && seen.includes('igloo village'));
});

test('drawing is relayed, validated, undone and replayed to late joiners', () => {
  const g = setup(['a', 'b'], { maxPlayers: 5 });
  g.room.handle('a', { t: 'start' });
  g.room.handle('a', { t: 'pick', i: 0 });
  const s = (id: number) => ({ t: 's' as const, id, c: 1, w: 8, p: [1, 2, 3, 4] });
  g.room.handle('b', { t: 'ops', ops: [s(1)] });
  g.room.handle('a', { t: 'ops', ops: [s(1), { ...s(1), c: 99 }, { ...s(1), p: [1, NaN] }, null as any, s(2), s(2)] });
  g.room.handle('a', { t: 'undo' });
  const got = g.inbox.b.filter((m) => m.t === 'ops').flatMap((m: any) => m.ops);
  assert.equal(got.length, 3);
  assert.equal(g.inbox.b.filter((m) => m.t === 'undo').length, 1);
  g.join('c');
  assert.deepEqual(g.inbox.c.filter((m) => m.t === 'ops').flatMap((m: any) => m.ops), [s(1)]);
});

test('drawer leaving ends the turn, and too few players ends the game', () => {
  const g = setup(['a', 'b', 'c']);
  g.room.handle('a', { t: 'start' });
  g.room.handle('a', { t: 'pick', i: 0 });
  g.room.leave('a');
  assert.equal(g.st('b').endReason, 'left');
  g.clock.tick(TIMING.reveal);
  assert.equal(g.st('b').drawerId, 'b');
  g.room.leave('c');
  assert.equal(g.st('b').phase, 'lobby');
  assert.ok(g.st('b').players[0].owner, 'ownership passes on');
});

test('kick, ban, votekick and host protection', () => {
  const g = setup(['a', 'b', 'c', 'd'], {}, false, 'a');
  g.room.handle('b', { t: 'kick', id: 'c', ban: false });
  assert.equal(g.room.size, 4);
  g.room.handle('a', { t: 'kick', id: 'd', ban: false });
  assert.equal(g.join('d'), null);
  g.room.handle('a', { t: 'kick', id: 'd', ban: true });
  assert.match(g.join('d')!, /banned/);
  g.room.handle('b', { t: 'votekick', id: 'a' });
  g.room.handle('c', { t: 'votekick', id: 'a' });
  assert.equal(g.room.size, 3);
  g.room.handle('a', { t: 'votekick', id: 'c' });
  g.room.handle('a', { t: 'votekick', id: 'c' });
  assert.equal(g.room.size, 3, 'one person cannot vote twice');
  g.room.handle('b', { t: 'votekick', id: 'c' });
  assert.equal(g.room.size, 2);
  assert.deepEqual(g.dropped, ['d', 'd', 'c']);
});

test('public rooms start on their own and loop', () => {
  const g = setup(['a'], { rounds: 2 }, true);
  g.clock.tick(60000);
  assert.equal(g.st('a').phase, 'lobby');
  g.join('b');
  g.clock.tick(TIMING.publicStart);
  assert.equal(g.st('a').phase, 'choosing');
  g.clock.tick(4 * (TIMING.choose + 80000 + TIMING.reveal));
  assert.equal(g.st('a').phase, 'gameover');
  g.clock.tick(TIMING.gameover + TIMING.publicStart);
  assert.equal(g.st('a').phase, 'choosing');
});

test('chat is rate limited and full rooms refuse', () => {
  const g = setup(['a', 'b'], { maxPlayers: 2 });
  assert.match(g.join('c')!, /full/);
  for (let i = 0; i < 12; i++) g.say('a', `m${i}`);
  assert.equal(g.chats('b').filter((m: any) => m.kind === 'chat').length, 8);
});
