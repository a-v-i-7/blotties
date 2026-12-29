import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knock, listen } from '../src/net/relay.ts';
import type { Link } from '../src/net/relay.ts';
import { broker, until } from './broker.ts';

test('drawing stays quick on a broker that throws away what goes over its limit, even with some losses', async () => {
  // Like broker.emqx.io: 10 messages a second for each player, and about 80 ms each way.
  const used = new Map<string, number[]>();
  let n = 0;
  const b = broker((topic) => {
    const who = topic.endsWith('/host') ? 'guest' : 'host';
    const now = Date.now(), list = (used.get(who) ?? []).filter((t) => now - t < 1000);
    used.set(who, list);
    if (list.length >= 10) return true;
    list.push(now);
    return ++n % 25 === 0;
  }, 80);
  let host: Link | null = null;
  const stop = listen('busy', (l) => { host = l; }, [b.url()]);
  const guest = await knock('busy', 8000, [b.url()]).link;
  assert.ok(guest);
  const lag: number[] = [], order: number[] = [];
  guest.ondata = (m: any) => { lag.push(Date.now() - m.at); order.push(m.i); };
  for (let i = 0; i < 200; i++) { host!.send({ i, at: Date.now(), ops: [{ t: 's', id: 1, c: 1, w: 8, p: Array(16).fill(123.4) }] }); await new Promise((r) => setTimeout(r, 40)); }
  await until(() => order.length === 200, `everything, got ${order.length}`);
  assert.deepEqual(order, Array.from({ length: 200 }, (_, i) => i));
  lag.sort((x, y) => x - y);
  assert.ok(lag[100] < 500 && lag.at(-1)! < 2500, `median ${lag[100]} ms, worst ${lag.at(-1)} ms`);
  // An idle link must go quiet instead of confirming confirmations forever.
  await new Promise((r) => setTimeout(r, 1500));
  const before = b.seen.length;
  await new Promise((r) => setTimeout(r, 4000));
  assert.ok(b.seen.length - before <= 6, `idle link sent ${b.seen.length - before}`);
  guest.close(); stop();
});

test('two brokers at once: the faster copy counts, and losing either one mid-game loses nothing', async () => {
  const slow = broker(() => false, 1500), fast = broker(() => false, 20);
  let host: Link | null = null, closed = false;
  const got: number[] = [], back: number[] = [], lag: number[] = [];
  const urls = [slow.url(), fast.url()], times = { pingMs: 300, pongMs: 4000 };
  const stop = listen('both', (l) => { host = l; l.ondata = (m: any) => back.push(m.i); l.onclose = () => { closed = true; }; }, urls, times);
  const guest = await knock('both', 8000, urls, times).link;
  assert.ok(guest);
  guest.ondata = (m: any) => { got.push(m.i); lag.push(Date.now() - m.at); };
  const say = async (from: number, to: number) => { for (let i = from; i < to; i++) { host!.send({ i, at: Date.now() }); guest.send({ i }); await new Promise((r) => setTimeout(r, 50)); } };
  await say(0, 60);
  await until(() => got.length === 60 && back.length === 60, 'both ways');
  assert.ok(Math.max(...lag) < 700, `worst ${Math.max(...lag)} ms, although one broker takes 1500`);
  await new Promise((r) => setTimeout(r, 1700)); // the slow path is known by now too
  fast.freeze(); fast.kick();
  await say(60, 100);
  await until(() => got.length === 100 && back.length === 100, `carried on, got ${got.length} and ${back.length}`);
  assert.deepEqual(got, Array.from({ length: 100 }, (_, i) => i));
  assert.deepEqual(back, got);
  assert.ok(!closed && guest.open);
  guest.close(); stop();
});
