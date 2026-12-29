import { test } from 'node:test';
import assert from 'node:assert/strict';
import { knock, listen } from '../src/net/relay.ts';
import { broker, until } from './broker.ts';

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
