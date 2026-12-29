import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fits, openSolo } from '../src/shared/bots.ts';
import { DOODLES, doodleOps } from '../src/shared/doodles.ts';
import type { Clock } from '../src/shared/engine.ts';
import type { ClientMsg, DrawOp, ServerMsg, StateView } from '../src/shared/types.ts';

class FakeClock implements Clock {
  t = 0; n = 0; q = new Map<number, { at: number; fn: () => void }>();
  now() { return this.t; }
  set(fn: () => void, ms: number) { const id = ++this.n; this.q.set(id, { at: this.t + ms, fn }); return id; }
  clear(h: unknown) { this.q.delete(h as number); }
  step() { const n = [...this.q].sort((a, b) => a[1].at - b[1].at)[0]; if (!n) return false; this.q.delete(n[0]); this.t = n[1].at; n[1].fn(); return true; }
}
const seeded = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
const profile = { name: 'Me', avatar: { shape: 0, color: 0, eyes: 0, mouth: 0, extra: 0 }, clientId: 'me' };

test('blanks matching', () => {
  assert.ok(fits('cat', '_a_') && fits('yo-yo', '__-__') && fits('ice cream', '___ c____'));
  assert.ok(!fits('cat', '_o_') && !fits('cats', '___') && !fits('ice cream', '_________'));
});

test('every doodle stays on the page and has a word in each language', () => {
  assert.ok(DOODLES.length >= 20);
  for (const d of DOODLES) {
    for (const w of Object.values(d.words)) assert.ok(w.length > 1);
    const ops = doodleOps(d.words.en, 'en', seeded(3));
    assert.ok(ops.length > 5, d.words.en);
    for (const o of ops) {
      const p = o.t === 's' ? o.p : o.t === 'f' ? [o.x, o.y] : [];
      p.forEach((v, i) => assert.ok(v >= -5 && v <= (i % 2 ? 605 : 805), `${d.words.en} goes off the page: ${v}`));
    }
  }
});

for (const wordMode of ['normal', 'hidden', 'combo'] as const) {
  test(`bots play whole ${wordMode} games by themselves`, () => {
    let guessed = 0, guesses = 0, botDrawings = 0;
    for (let seed = 1; seed <= 8; seed++) {
      const clock = new FakeClock();
      let s: StateView | null = null, ops: DrawOp[] = [], over = false, turn = 0;
      const inbox: ClientMsg[] = [];
      const solo = openSolo({ lang: 'en', profile, settings: { rounds: 2, wordMode }, clock, random: seeded(seed), onMessage(m: ServerMsg) {
        if (m.t === 'ops') ops.push(...m.ops);
        if (m.t === 'wipe') ops = [];
        if (m.t === 'chat') { if (m.m.kind === 'correct') guessed++; if (m.m.kind === 'chat') guesses++; }
        if (m.t !== 'state') return;
        s = m.s;
        if (s.phase === 'gameover') over = true;
        if (s.phase === 'choosing' && s.drawerId === s.you && s.turn !== turn) { turn = s.turn; inbox.push({ t: 'pick', i: 0 }); }
        if (s.phase === 'drawing' && s.drawerId === s.you && !ops.length) inbox.push({ t: 'ops', ops: [{ t: 's', id: 1, c: 1, w: 8, p: [1, 1, 9, 9] }] });
        if (s.phase === 'reveal' && s.drawerId !== s.you) { assert.ok(ops.length > 5, `nothing drawn for ${s.word}`); botDrawings++; ops = Array(6).fill(ops[0]); }
      } });
      solo.send({ t: 'start' });
      for (let i = 0; i < 60000 && !over; i++) { while (inbox.length) solo.send(inbox.shift()!); assert.ok(clock.step(), 'the game stalled'); }
      assert.ok(over, 'the game finished');
      solo.close();
      assert.equal(clock.q.size, 0, 'closing leaves no timers behind');
    }
    assert.ok(botDrawings >= 8 * 6);
    // Up to 2 or 3 guessers in 64 turns: some should succeed and some should fail.
    assert.ok(guessed > 25 && guessed < 160, `${guessed} right`);
    assert.ok(guesses > guessed, 'bots also guess wrong');
  });
}

test('bots play whole games of Letter Dash and Blot Housie', () => {
  for (const id of ['dash', 'housie'] as const) {
    let bots = 0, claims = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const clock = new FakeClock();
      let s: StateView | null = null, over = false;
      const solo = openSolo({ lang: 'en', profile, clock, random: seeded(seed), onMessage(m: ServerMsg) {
        if (m.t !== 'state') return;
        s = m.s;
        const v = s.play;
        if (v?.step !== 'over' || over) return;
        over = true;
        for (const x of v.seats) if (x.id !== s.you) bots += x.total;
        if (v.game === 'housie') claims += v.prizes.filter((p) => p.by.length).length;
      } });
      solo.send({ t: 'game', id }); solo.send({ t: 'start' });
      for (let i = 0; i < 20000 && !over; i++) assert.ok(clock.step(), 'the game stalled');
      assert.ok(over);
      while (s!.phase !== 'lobby') assert.ok(clock.step());
      assert.equal(s!.table.length, s!.players.length);
      solo.close();
      assert.equal(clock.q.size, 0);
    }
    assert.ok(bots > 200, `the bots only made ${bots} points in ${id}`);
    if (id === 'housie') assert.ok(claims >= 24, `${claims} of 30 prizes were claimed`);
  }
});
