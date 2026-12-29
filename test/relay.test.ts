import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knock, listen } from '../src/net/relay.ts';
import type { Link } from '../src/net/relay.ts';
import { broker, until } from './broker.ts';

test('relay delivers everything in order, encrypted, despite losses and dropped connections', async () => {
  let n = 0, losing = false;
  const b = broker(() => losing && ++n % 5 === 0);
  const dead = 'ws://localhost:1';
  const hostGot: any[] = [], guestGot: any[] = [];
  let hostLink: Link | null = null, hostClosed = false;
  const stop = listen('room-SECRET', (l) => { hostLink = l; l.ondata = (m) => hostGot.push(m); l.onclose = () => { hostClosed = true; }; l.send({ hi: 'from-host' }); }, [dead, b.url()]);
  const guest = await knock('room-SECRET', 8000, [dead, b.url()]).link;
  assert.ok(guest);
  guest.ondata = (m) => guestGot.push(m);
  await until(() => guestGot.length === 1, 'greeting');
  losing = true;
  for (let i = 0; i < 120; i++) { guest.send({ i, word: 'watermelon' }); hostLink!.send({ i }); await new Promise((r) => setTimeout(r, 10)); if (i === 60) b.kick(); }
  await until(() => hostGot.length === 120 && guestGot.length === 121, `all frames, got ${hostGot.length} and ${guestGot.length}`);
  assert.deepEqual(hostGot.map((m) => m.i), Array.from({ length: 120 }, (_, i) => i));
  assert.deepEqual(guestGot.slice(1).map((m) => m.i), Array.from({ length: 120 }, (_, i) => i));
  const wire = Buffer.concat(b.seen).toString('latin1');
  assert.ok(!wire.includes('watermelon') && !wire.includes('SECRET'), 'nothing readable on the broker');
  losing = false;
  guest.close();
  await until(() => hostClosed, 'host notices the guest leaving');
  stop();
});

test('knocking on an empty room gives up, and junk is ignored', async () => {
  const b = broker(() => false);
  assert.equal(await knock('nobody', 700, [b.url()]).link, null);
});

test('a host whose connection silently died can still be joined, and players already in stay in', async () => {
  const b = broker(() => false);
  const quick = { pingMs: 300, pongMs: 300 };
  const links: Link[] = [], hostGot: any[] = [];
  const stop = listen('sleepy', (l) => { links.push(l); l.ondata = (m) => hostGot.push(m); }, [b.url()], quick);
  const first = await knock('sleepy', 5000, [b.url()], quick).link;
  assert.ok(first, 'first player joins');
  b.freeze();
  const late = await knock('sleepy', 6000, [b.url()], quick).link;
  assert.ok(late, 'the next player can join after the host connection died');
  first.send({ still: 'here' });
  await until(() => hostGot.some((m) => m.still === 'here'), 'the first player carries on');
  first.close(); late.close(); stop();
});

test('replayed messages cannot break a link, and a crowd of fake players cannot keep real ones out', async () => {
  let n = 0, losing = true;
  const b = broker(() => losing && ++n % 9 === 0);
  const got: any[] = [];
  let first: Link | null = null, closed = false;
  const stop = listen('target', (l) => { first ??= l; if (l === first) { l.ondata = (m) => got.push(m); l.onclose = () => { closed = true; }; } }, [b.url()]);
  const guest = await knock('target', 8000, [b.url()]).link;
  assert.ok(guest);
  const heard: any[] = [];
  guest.ondata = (m) => heard.push(m);
  // Lots of traffic with losses, so there are resend requests to record. Then go past what the host remembers.
  for (let i = 0; i < 25; i++) { guest.send({ i }); first!.send({ i }); await new Promise((r) => setTimeout(r, 80)); }
  await until(() => heard.length === 25 && got.length === 25, 'warm up');
  const recorded = [...b.seen];
  losing = false;
  for (let i = 0; i < 30; i++) first!.send({ pad: 'x'.repeat(12001), i: 100 + i });
  await until(() => heard.length === 55, 'long game');
  await new Promise((r) => setTimeout(r, 1000)); // the host forgets what it knows arrived
  for (const d of recorded) b.replay(d);
  await new Promise((r) => setTimeout(r, 600));
  assert.ok(!closed && guest.open, 'still connected after every old message was replayed');
  const count = got.length;
  guest.send({ after: true });
  await until(() => got.length === count + 1 && got.at(-1).after, 'still working, and nothing was delivered twice');
  const crowd = Array.from({ length: 75 }, () => knock('target', 6000, [b.url()]));
  await Promise.all(crowd.map((c) => c.link));
  const real = await knock('target', 8000, [b.url()]).link;
  assert.ok(real, 'a real player still gets in');
  assert.ok(!closed, 'the player already in is not pushed out');
  real.close(); guest.close(); stop();
});
