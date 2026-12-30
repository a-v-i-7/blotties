// Four devices play a whole three-round game, each on a different kind of connection:
//   Asha  virtual Android phone, hosts the room
//   Dev   virtual Android phone on a slow, lossy mobile network that refuses direct connections
//   Bela  desktop browser, connects directly if it can
//   Chan  phone-sized browser that starts on the relay, and can connect directly from round 2 on
// Usage: npm run android:four
import { _android, chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';

const PKG = 'app.blotties.game', NAMES = ['Asha', 'Bela', 'Chan', 'Dev'];
mkdirSync('shots', { recursive: true });
const T = Date.now(), log = (s) => console.log(`${((Date.now() - T) / 1000).toFixed(1).padStart(6)}s ${s}`);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const web = createServer(async (q, r) => {
  const p = q.url.split('?')[0];
  try { const b = await readFile(join('dist', p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); }
}).listen(0);
// Browsers hide this computer's address behind a name that real phones look up on the Wi-Fi. Virtual phones sit behind
// their own router and can't, so show them the address. Without this no direct connection is possible here at all.
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge', args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] });
const problems = [], pages = {};
/** What each device's relay connections did, so a slow moment can be explained. */
const wires = [];
const listen = (name, page) => {
  page.on('pageerror', (e) => problems.push(`${name}: ${e}`));
  page.on('websocket', (ws) => {
    const broker = /emqx/.test(ws.url()) ? 'EMQX' : /hivemq/.test(ws.url()) ? 'HiveMQ' : null;
    if (!broker) return;
    const w = { name, broker, out: 0, in: 0, silent: 0, last: Date.now(), ins: [], outs: [] }; wires.push(w);
    const tick = (a) => { const k = Math.floor((Date.now() - T) / 5000); a[k] = (a[k] ?? 0) + 1; };
    const heard = () => { const gap = Date.now() - w.last; if (w.in && gap > w.silent) { w.silent = gap; w.when = ((w.last - T) / 1000).toFixed(0); } w.last = Date.now(); };
    ws.on('framesent', () => { w.out++; tick(w.outs); });
    ws.on('framereceived', () => { heard(); w.in++; tick(w.ins); });
    ws.on('close', () => { heard(); w.closed = ((Date.now() - T) / 1000).toFixed(0); });
  });
  pages[name] = page; return page;
};
const wireReport = () => {
  for (const n of NAMES) for (const b of ['EMQX', 'HiveMQ']) {
    const mine = wires.filter((w) => w.name === n && w.broker === b), busy = mine.reduce((a, w) => (w.in > (a?.in ?? -1) ? w : a), null);
    if (busy) console.log(`   ${n} ${b}: connected ${mine.length}x, closed at ${mine.map((w) => w.closed).filter(Boolean).slice(0, 6).join(', ') || 'never'}; busiest one received ${busy.in}, longest silence ${busy.silent} ms at ${busy.when ?? '-'} s`);
    if (busy && process.env.TIMELINE) for (const [i, w] of mine.entries()) for (const k of ['ins', 'outs']) console.log(`      #${i + 1} ${k.padEnd(4)} per 5 s: ${Array.from(w[k], (v) => v ?? 0).join(' ')}`);
  }
};

async function phone(name, serial, setup) {
  const device = (await _android.devices()).find((d) => d.serial() === serial);
  assert.ok(device, `${serial} is not running`);
  const sh = async (c) => (await device.shell(c)).toString().trim();
  await sh(`pm clear ${PKG}`);
  await setup?.(sh);
  // Android is still cleaning up after the wipe for a moment, and would close a game opened right away.
  for (let i = 0; i < 5; i++) {
    await new Promise((r) => setTimeout(r, 4000));
    await sh(`am start -n ${PKG}/.MainActivity`);
    await new Promise((r) => setTimeout(r, 3000));
    if (await sh(`pidof ${PKG}`)) break;
    await sh(`am force-stop ${PKG}`);
  }
  const view = await device.webView({ pkg: PKG }, { timeout: 60000 });
  return listen(name, await view.page());
}
async function window_(name, blocked, opts) {
  const page = await (await browser.newContext(opts)).newPage();
  await page.addInitScript((b) => { window.blocked = b; const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(c) { super(window.blocked ? { ...c, iceTransportPolicy: 'relay' } : c); } }; }, blocked);
  await page.goto(`http://localhost:${web.address().port}`);
  return listen(name, page);
}
// The average brightness of 40 x 30 squares, because phones and desktops smooth edges a little differently.
const board = (p) => p.evaluate(() => {
  const c = document.querySelector('canvas'); if (!c) return null;
  const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, sum = Array(1200).fill(0), n = Array(1200).fill(0);
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const i = (y * w + x) * 4, k = Math.floor(y * 30 / h) * 40 + Math.floor(x * 40 / w); sum[k] += d[i] + d[i + 1] + d[i + 2]; n[k]++; }
  return sum.map((v, k) => Math.round(v / n[k] / 3));
});
const apart = (a, b) => (!a || !b ? Infinity : a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 25 ? 1 : 0), 0));
/** Draws inside the page at the speed of a finger, so the test itself doesn't slow a phone down. */
const scribble = (p, turn) => p.evaluate(async (turn) => {
  const c = document.querySelector('canvas'), r = c.getBoundingClientRect(); c.setPointerCapture = () => {};
  const send = (type, a) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + r.width * (0.5 + 0.4 * Math.sin(a * (1 + turn % 3))), clientY: r.top + r.height * (0.5 - 0.4 * Math.cos(a * (1 + turn / 7))) }));
  let moves = 0; send('pointerdown', 0);
  for (const s = performance.now(); performance.now() - s < 5000;) { await new Promise((r) => setTimeout(r, 16)); send('pointermove', (performance.now() - s) / 420); moves++; }
  send('pointerup', 5000 / 420); return moves;
}, turn);
const seen = (p) => p.locator('body').innerText().then((t) => t.replace(/\s+/g, ' '), () => '');
const scores = async (p) => { const t = await seen(p); return NAMES.map((n) => Number(t.match(new RegExp(`${n} (\\d+) pts`))?.[1] ?? NaN)); };
const route = async (p) => {
  await p.getByRole('button', { name: 'Settings' }).first().click();
  const t = await p.locator('dialog[open]').innerText(); await p.locator('dialog[open]').getByRole('button', { name: 'Close' }).click();
  return /encrypted relay\./.test(t) ? 'relay' : /directly/.test(t) ? 'direct' : /running the room/.test(t) ? 'host' : '?';
};
async function until(fn, ms, what) { const s = Date.now(); for (;;) { const v = await fn(); if (v) return v; assert.ok(Date.now() - s < ms, `timed out: ${what}`); await new Promise((r) => setTimeout(r, 120)); } }

let code = 1;
try {
  const mobile = async (sh) => { for (const t of ['iptables', 'ip6tables']) await sh(`${t} -C OUTPUT -p udp ! --dport 53 -j DROP || ${t} -I OUTPUT -p udp ! --dport 53 -j DROP`); };
  await Promise.all([
    phone('Asha', 'emulator-5554'), phone('Dev', 'emulator-5556', mobile),
    window_('Bela', false, { viewport: { width: 1280, height: 800 } }),
    window_('Chan', true, { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
  ]);
  for (const n of NAMES) await pages[n].getByLabel('Your name').fill(n);
  const { Asha } = pages, guests = NAMES.slice(1);
  await Asha.getByRole('button', { name: 'Create a private room' }).click();
  const room = await Asha.locator('.invite output').textContent({ timeout: 30000 }); log(`Asha opened room ${room} on a phone`);
  for (const n of guests) {
    const s = Date.now(), p = pages[n];
    await p.getByLabel('Room code').fill(room); await p.getByRole('button', { name: 'Join' }).click();
    await p.getByText('Waiting for Asha').waitFor({ timeout: 45000 }); log(`${n} joined in ${((Date.now() - s) / 1000).toFixed(1)} s, connection: ${await route(p)}`);
  }
  await Asha.getByRole('button', { name: 'Start', exact: true }).click();

  let last = [0, 0, 0, 0];
  const all = Object.fromEntries(NAMES.map((n) => [n, []])), drew = Object.fromEntries(NAMES.map((n) => [n, 0]));
  for (let turn = 0; turn < 12; turn++) {
    const round = 1 + Math.floor(turn / 4);
    if (turn === 4) { await pages.Chan.evaluate(() => { window.blocked = false; }); log('Chan\'s network now allows direct connections'); }
    const drawer = await until(async () => { for (const n of NAMES) if (await pages[n].locator('.choices button').first().isVisible().catch(() => false)) return n; }, 30000, 'someone to choose a word');
    const p = pages[drawer]; drew[drawer]++;
    await p.locator('.choices button').first().click();
    const word = (await p.locator('.known span').textContent()).replace(' + ', ' ');
    for (const n of NAMES) await pages[n].locator('canvas').waitFor({ timeout: 15000 });
    const moves = await scribble(p, turn);
    const end = Date.now(), goal = await board(p), waits = {};
    assert.ok(goal.filter((v) => v < 230).length > 40, `${drawer}'s drawing is on their own screen`);
    assert.ok(moves > 60, `this computer is too busy to test with: ${drawer}'s device managed only ${moves} pen moves in 5 seconds`);
    await Promise.all(NAMES.filter((n) => n !== drawer).map(async (n) => {
      await until(async () => apart(await board(pages[n]), goal) <= 2, 30000, `${n} sees ${drawer}'s drawing`);
      waits[n] = Date.now() - end; all[n].push(waits[n]);
    }));
    if (turn === 0) for (const n of NAMES) await pages[n].screenshot({ path: `shots/four-${n}.png` }).catch(() => {});
    for (const n of NAMES) if (n !== drawer) { await pages[n].locator('#chat').fill(word); await pages[n].locator('#chat').press('Enter'); }
    // Everyone must end the turn with the same scores on screen, with this turn's points already added for all four.
    const table = await until(async () => {
      const a = await scores(Asha); if (!a.every((v, i) => v > last[i])) return;
      await Asha.waitForTimeout(400); return JSON.stringify(await scores(Asha)) === JSON.stringify(a) && a;
    }, 40000, `the points for "${word}" on Asha's phone`);
    await Promise.all(guests.map((n) => until(async () => JSON.stringify(await scores(pages[n])) === JSON.stringify(table), 25000, `${n} sees the same scores as Asha`)));
    last = table;
    log(`round ${round}, ${drawer} drew "${word}": ${Object.entries(waits).map(([n, ms]) => `${n} ${ms} ms`).join(', ')} | scores ${NAMES.map((n, i) => `${n} ${table[i]}`).join(', ')}`);
  }
  for (const n of NAMES) await pages[n].locator('.podium').waitFor({ timeout: 20000 });
  log('all four devices show the podium'); await pages.Bela.screenshot({ path: 'shots/four-podium.png' });
  assert.deepEqual(Object.values(drew), [3, 3, 3, 3], 'everyone drew three times');
  for (const n of NAMES) await pages[n].getByText(n === 'Asha' ? /^Start$/ : 'Waiting for Asha').first().waitFor({ timeout: 25000 });
  const routes = {}; for (const n of NAMES) routes[n] = await route(pages[n]);
  for (const n of NAMES) { const s = [...all[n]].sort((a, b) => a - b); log(`${n.padEnd(4)} (${routes[n]}): typical wait ${s[s.length >> 1]} ms, longest ${s.at(-1)} ms`); }
  wireReport();
  assert.equal(routes.Dev, 'relay'); assert.equal(routes.Chan, 'direct', 'Chan moved to a direct connection');
  assert.deepEqual(problems, []);
  for (const n of NAMES) assert.ok(Math.max(...all[n]) < 3000, `${n} fell behind`);
  console.log('PASS: four devices, three rounds'); code = 0;
} catch (e) {
  console.log('FAIL', e.message.split('\n').slice(0, 2).join(' | '), problems);
  if (!/moved to a direct|fell behind/.test(e.message)) wireReport();
  for (const [n, p] of Object.entries(pages)) { console.log(`   ${n}:`, (await seen(p)).slice(0, 260)); await p.screenshot({ path: `shots/four-fail-${n}.png`, timeout: 5000 }).catch(() => {}); }
}
await browser.close().catch(() => {}); process.exit(code);
