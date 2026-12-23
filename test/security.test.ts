import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../src/shared/engine.ts';
import { MAX_FILLS, MAX_UNDOS, cleanServerMsg } from '../src/shared/clean.ts';
import type { ServerMsg } from '../src/shared/types.ts';

const avatar = { shape: 0, color: 0, eyes: 0, mouth: 0, extra: 0 };
function game(names = ['a', 'b', 'c']) {
  let now = 0;
  const out: { to: string; m: ServerMsg }[] = [];
  const room = new Room({ code: 'ABCDEF', isPublic: false, send: (to, m) => out.push({ to, m: structuredClone(m) }), clock: { now: () => now, set: () => 0, clear: () => {} } });
  for (const n of names) assert.equal(room.join(n, { name: n, avatar, clientId: `c-${n}` }), null);
  return { room, out, wait: (ms: number) => { now += ms; } };
}

test('a seat that is taken cannot be claimed again', () => {
  const { room } = game();
  assert.match(room.join('a', { name: 'thief', avatar, clientId: 'x' })!, /already/);
  assert.equal(room.view('b').players[0].name, 'a');
});

test('picking anything but a real choice does nothing', () => {
  const { room } = game();
  room.handle('a', { t: 'start' });
  for (const i of ['length', '0', -1, 1.5, 99, null, 'map', '__proto__', {}, [0]] as any[]) room.handle('a', { t: 'pick', i });
  assert.equal(room.phase, 'choosing');
  room.handle('a', { t: 'pick', i: 0 });
  assert.equal(room.phase, 'drawing');
});

test('junk messages never throw', () => {
  const { room } = game();
  const junk: any[] = [null, undefined, 0, 'length', {}, [], NaN, -1, 1e99, { t: 's' }, [[]], [null], '__proto__', true];
  for (const start of [false, true]) {
    if (start) { room.handle('a', { t: 'start' }); room.handle('a', { t: 'pick', i: 0 }); }
    for (const who of ['a', 'b', 'nobody']) for (const t of ['chat', 'ops', 'undo', 'pick', 'settings', 'rate', 'votekick', 'hello', 'zzz', null])
      for (const v of junk) room.handle(who, { t, text: v, ops: v, i: v, settings: v, customWords: v, v, id: v } as any);
  }
});

test('an artist cannot send endless fills, undos or votes', () => {
  const { room, out, wait } = game();
  room.handle('a', { t: 'start' }); room.handle('a', { t: 'pick', i: 0 });
  out.length = 0;
  for (let i = 0; i < 40; i++) room.handle('a', { t: 'ops', ops: Array.from({ length: 50 }, (_, k) => ({ t: 'f' as const, id: i * 50 + k, c: k % 24, x: 5, y: 5 })) });
  const fills = out.filter((o) => o.to === 'b').reduce((n, o) => n + (o.m.t === 'ops' ? o.m.ops.length : 0), 0);
  assert.equal(fills, MAX_FILLS);
  for (let i = 0; i < 2000; i++) { room.handle('a', { t: 'ops', ops: [{ t: 's', id: 1e6 + i, c: 1, w: 5, p: [1, 1] }] }); room.handle('a', { t: 'undo' }); }
  assert.equal(out.filter((o) => o.to === 'b' && o.m.t === 'undo').length, MAX_UNDOS);
  out.length = 0;
  for (let i = 0; i < 1000; i++) room.handle('b', { t: 'rate', v: i % 2 ? 1 : -1 });
  assert.ok(out.length < 10, `one vote gets through, sent ${out.length}`);
  wait(2000); room.handle('b', { t: 'rate', v: 1 });
  assert.equal(room.view('b').myVote, 1);
});

test('honest host messages pass through unchanged', () => {
  const { room, out } = game();
  room.handle('a', { t: 'settings', settings: { wordMode: 'combo', lang: 'fr' } });
  room.handle('a', { t: 'start' }); room.handle('a', { t: 'pick', i: 1 });
  room.handle('a', { t: 'ops', ops: [{ t: 's', id: 1, c: 3, w: 10, p: [1, 2, 3.5, 4] }, { t: 'f', id: 2, c: 4, x: 9, y: 9 }, { t: 'c', id: 3 }] });
  room.handle('b', { t: 'chat', text: 'bonjour' }); room.handle('b', { t: 'chat', text: room.secret().word });
  assert.ok(out.length > 20);
  for (const { m } of out) assert.deepEqual(cleanServerMsg(m), m);
});

test('a dishonest host cannot send shapes the screens do not expect', () => {
  const { room } = game();
  const good = room.view('a');
  assert.ok(cleanServerMsg({ t: 'state', s: good }));
  for (const bad of [{ word: 3 }, { players: null }, { players: [null] }, { players: [{}] }, { phase: 'x' }, { you: 'ghost' }, { settings: null }, { choices: 'length' }, { choices: [{}] }, { code: 'see https://evil.example' }, { msLeft: 'x' }]) {
    const m = cleanServerMsg({ t: 'state', s: { ...good, ...bad } });
    if (!m) continue;
    const s = (m as any).s;
    assert.ok(s.word === null || typeof s.word === 'string');
    assert.ok(Array.isArray(s.players) && s.players.every((p: any) => typeof p.name === 'string'));
    assert.ok(s.choices === null || s.choices.every((c: any) => typeof c === 'string'));
    assert.ok(typeof s.settings.drawTime === 'number' && /^[A-Z0-9]+$/.test(s.code));
  }
  for (const junk of [null, 5, 'x', [], {}, { t: 'chat' }, { t: 'chat', m: { kind: 'x', text: 'y' } }, { t: 'ops', ops: 5 }]) assert.equal(cleanServerMsg(junk), null);
  assert.deepEqual(cleanServerMsg({ t: 'ops', ops: [{ t: 's', id: 1, c: 1, w: 1e9, p: [1, 2] }, { t: 's', id: 1, c: 999, w: 5, p: [1, 2] }] }), { t: 'ops', ops: [{ t: 's', id: 1, c: 1, w: 60, p: [1, 2] }] });
  assert.ok((cleanServerMsg({ t: 'info', players: -5, max: 1e9 }) as any).max <= 20);
});
