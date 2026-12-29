// Shared by the game tests: a room on a pretend clock, with everything each player was sent.
import assert from 'node:assert/strict';
import { Room } from '../src/shared/engine.ts';
import type { Clock } from '../src/shared/engine.ts';
import { cleanServerMsg } from '../src/shared/clean.ts';
import { cleanServerMsg as clean103 } from './fixtures/v1.0.3/clean.ts';
import type { Act, ChitView, DashView, GameId, HousieView, ServerMsg, Setup, SetupChange, StateView } from '../src/shared/types.ts';

export class FakeClock implements Clock {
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
export const seeded = (s: number) => () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; };
export const avatar = { shape: 0, color: 0, eyes: 0, mouth: 0, extra: 0 };

/** Names ending in "!" join with an app from 1.0.x, which sends no version. */
export function table(names: string[], game: GameId, setup: SetupChange = {}, o: { isPublic?: boolean; onePhone?: boolean; seed?: number; start?: boolean } = {}) {
  const clock = new FakeClock(), inbox: Record<string, ServerMsg[]> = {};
  const room = new Room({
    code: 'ABCDEF', isPublic: !!o.isPublic, onePhone: o.onePhone, clock, random: seeded(o.seed ?? 7), settings: { maxPlayers: 20 },
    send: (to, m) => {
      // Every message has to survive the checks on the other side, on new apps and on the ones people already have.
      const old = to.endsWith('!');
      assert.deepEqual(cleanServerMsg(structuredClone(m)), m, 'a new app changes nothing');
      if (old) assert.ok(clean103(structuredClone(m)), `1.0.3 can't read ${JSON.stringify(m).slice(0, 200)}`);
      if (m.t === 'state') assert.ok(JSON.stringify(m).length < 14000, `a state of ${JSON.stringify(m).length}`);
      (inbox[to] ??= []).push(structuredClone(m));
    },
  });
  const join = (n: string, as = n) => room.join(n, { name: as, avatar, clientId: `c-${as}`, ...(n.endsWith('!') ? {} : { v: 2 }) });
  for (const n of names) assert.equal(join(n), null);
  const st = (n: string): StateView => (inbox[n].filter((m) => m.t === 'state').at(-1) as any).s;
  const act = (n: string, a: Act) => room.handle(n, { t: 'act', a });
  const chats = (n: string) => inbox[n].flatMap((m) => (m.t === 'chat' ? [m.m] : []));
  if (!o.isPublic) {
    room.handle(names[0], { t: 'game', id: game });
    room.handle(names[0], { t: 'setup', s: setup });
    if (o.start !== false) room.handle(names[0], { t: 'start' });
  }
  return {
    room, clock, inbox, join, st, act, chats,
    dash: (n: string) => st(n).play as DashView, housie: (n: string) => st(n).play as HousieView, chit: (n: string) => st(n).play as ChitView,
  };
}
export type { Setup };
