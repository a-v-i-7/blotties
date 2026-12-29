import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knock, listen } from '../src/net/relay.ts';
import type { Link } from '../src/net/relay.ts';
import { broker, until } from './broker.ts';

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
