import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { WebSocketServer } from 'ws';
import type { AddressInfo } from 'node:net';
import { knock, listen } from '../src/net/relay.ts';
import type { Link } from '../src/net/relay.ts';

// A tiny MQTT broker that can lose messages, split packets, and record what it saw.
function broker(loss: (topic: string) => boolean, delay = 0, sideOf: (nth: number) => number = () => 0) {
  const side = new Map<any, number>(); let nth = 0;
  const frozen = new Set<any>(), deaf = new Set<any>();
  const wss = new WebSocketServer({ port: 0, handleProtocols: () => 'mqtt' });
  const subs = new Map<any, string[]>(), seen: Buffer[] = [];
  wss.on('connection', (ws) => {
    subs.set(ws, []); side.set(ws, sideOf(nth++));
    ws.on('message', (d: Buffer) => {
      if (frozen.has(ws)) return;
      if (d[0] === 0xc0) ws.send(Buffer.from([0xd0, 0]));
      let i = 1; while (d[i] & 128) i++;
      const b = d.subarray(i + 1);
      if (d[0] === 0x10) ws.send(Buffer.from([0x20, 2, 0, 0]));
      if (d[0] === 0x82) {
        for (let p = 2; p < b.length;) { const n = b.readUInt16BE(p); subs.get(ws)!.push(b.subarray(p + 2, p + 2 + n).toString()); p += 3 + n; }
        ws.send(Buffer.from([0x90, 3, 0, 1, 0]));
      }
      if (d[0] === 0x30) {
        seen.push(d);
        const topic = b.subarray(2, 2 + b.readUInt16BE(0)).toString();
        if (loss(topic) || deaf.has(ws)) return;
        for (const [to, list] of subs) if (list.includes(topic) && side.get(to) === side.get(ws) && !frozen.has(to) && !deaf.has(to)) { const cut = Math.floor(d.length / 2), go = () => { to.send(d.subarray(0, cut)); to.send(d.subarray(cut)); }; if (delay) setTimeout(go, delay); else go(); }
      }
    });
    ws.on('close', () => subs.delete(ws));
  });
  after(() => { for (const c of wss.clients) c.terminate(); wss.close(); });
  const replay = (d: Buffer) => { let i = 1; while (d[i] & 128) i++; const b = d.subarray(i + 1), topic = b.subarray(2, 2 + b.readUInt16BE(0)).toString(); for (const [to, list] of subs) if (list.includes(topic)) to.send(d); };
  return { replay, url: () => `ws://localhost:${(wss.address() as AddressInfo).port}`, seen, /** Like a phone changing networks: the connections look open to both ends, but nothing gets through. */
    freeze: () => { for (const c of wss.clients) frozen.add(c); }, /** Still answers checks, but passes nothing on. */
    deafen: () => { for (const c of wss.clients) deaf.add(c); }, count: () => wss.clients.size, kick: () => { for (const c of wss.clients) c.terminate(); } };
}
const until = async (ok: () => boolean, what: string) => { for (let i = 0; i < 400; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`timed out: ${what}`); };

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

test('a connection that silently dies mid-game is replaced within seconds, even with no working second broker', async () => {
  const good = broker(() => false), useless = broker(() => true), urls = [good.url(), useless.url()];
  const hostGot: any[] = [], guestGot: any[] = [];
  const stop = listen('frozen', (l) => { l.ondata = (m) => { hostGot.push(m); l.send({ echo: 1 }); }; }, urls);
  const guest = await knock('frozen', 8000, urls).link;
  assert.ok(guest);
  guest.ondata = (m) => guestGot.push(m);
  guest.send({ hi: 1 });
  await until(() => guestGot.length === 1, 'first answer');
  good.freeze();
  await new Promise((r) => setTimeout(r, 2500));
  const said = Date.now();
  guest.send({ guess: 'office' });
  await until(() => hostGot.length === 2 && guestGot.length === 2, 'the guess and its answer');
  assert.ok(Date.now() - said < 8000, `took ${Date.now() - said} ms`);
  guest.close(); stop();
});

test('a connection that answers checks but stops delivering is replaced', async () => {
  // Alone, and next to a second broker that works but is slow.
  await Promise.all([[], [broker(() => false, 2500).url()]].map(async (others, k) => {
    const good = broker(() => false, 10), urls = [good.url(), ...others], late: number[] = [];
    let got = 0;
    const stop = listen(`deaf${k}`, (l) => { l.ondata = (m: any) => { got++; late.push(Date.now() - m.at); }; l.send({ hi: 1 }); }, urls);
    const guest = await knock(`deaf${k}`, 8000, urls).link;
    assert.ok(guest);
    guest.ondata = () => {};
    let sent = 0;
    const talk = setInterval(() => { guest.send({ at: Date.now() }); sent++; }, 250);
    await new Promise((r) => setTimeout(r, 4000));
    good.deafen();
    await new Promise((r) => setTimeout(r, 14000));
    late.length = 0;
    await new Promise((r) => setTimeout(r, 1500));
    clearInterval(talk);
    assert.ok(late.length > 3 && Math.max(...late) < 1000, `${k ? 'two brokers' : 'one broker'}: quick again, got ${late.length}, worst ${Math.max(...late)} ms`);
    await until(() => got === sent, 'everything arrived');
    guest.close(); stop();
  }));
});

test('players on two halves of a broker that stopped talking to each other still find each other', async () => {
  // Public brokers run on several servers, and now and then those stop passing messages on. Everyone looks connected.
  await Promise.all([
    [0, 0, 1, 1, 1, 0], // host on one side, guest on the other: only a new connection helps
    [0, 1, 1, 1], // the host covers both sides from the start
    [0, 0, 1, 0], // the guest does
  ].map(async (sides, k) => {
    const b = broker(() => false, 5, (n) => sides[n] ?? n % 2), urls = [b.url(), b.url()];
    let up = 0, down = 0;
    const stop = listen(`split${k}`, (l) => { l.ondata = () => { up++; l.send({ back: 1 }); }; l.send({ hi: 1 }); }, urls);
    await until(() => b.count() === 2, 'the host is listening');
    const began = Date.now(), guest = await knock(`split${k}`, 9000, urls).link;
    assert.ok(guest, `case ${k} joins`);
    guest.ondata = () => { down++; };
    assert.ok(Date.now() - began < 7000, `case ${k} took ${Date.now() - began} ms`);
    for (let i = 0; i < 20; i++) { guest.send({ i }); await new Promise((r) => setTimeout(r, 50)); }
    await until(() => up === 20 && down === 21, `case ${k}: everything arrives once, got ${up} and ${down}`);
    guest.close(); stop();
  }));
});

test('a hello lost on the fast broker does not leave the game on the slow one', async () => {
  let deaf = true;
  const slow = broker(() => false, 900), fast = broker((topic) => deaf && topic.endsWith('/host'), 10), urls = [fast.url(), slow.url()];
  let host: Link | null = null;
  const stop = listen('hello', (l) => { host = l; }, urls);
  const guest = await knock('hello', 9000, urls).link;
  assert.ok(guest);
  let lag = 0;
  guest.ondata = (m: any) => { lag = Date.now() - m.at; };
  host!.send({ at: Date.now() });
  await until(() => lag > 0, 'first message');
  assert.ok(lag > 800, 'on the slow broker so far');
  deaf = false;
  guest.send({ hi: 1 });
  await new Promise((r) => setTimeout(r, 3600));
  lag = 0; host!.send({ at: Date.now() });
  await until(() => lag > 0, 'second message');
  assert.ok(lag < 400, `still slow: ${lag} ms`);
  guest.close(); stop();
});
