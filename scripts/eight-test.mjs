// Eight players on one network. All seven guests press Join at the same moment, then everyone draws once.
//   wifi      devices on the Wi-Fi can reach each other, so everyone should connect directly
//   isolated  the router keeps devices apart (guest Wi-Fi, many offices and hotels), so everyone needs the relay
//   mixed     four guests connect directly and three need the relay
// Usage: node scripts/eight-test.mjs [wifi|isolated|mixed] [folder with a built game]
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';

const mode = process.argv[2] ?? 'wifi', dir = process.argv[3] ?? 'dist';
assert.ok(['wifi', 'isolated', 'mixed'].includes(mode), 'choose wifi, isolated or mixed');
const NAMES = ['Asha', 'Bela', 'Chan', 'Dev', 'Esme', 'Faiz', 'Gita', 'Hugo'], HOST = NAMES[0], guests = NAMES.slice(1);
const cutOff = (n) => mode === 'isolated' || (mode === 'mixed' && NAMES.indexOf(n) > 4);
mkdirSync('shots', { recursive: true });
const T = Date.now(), log = (s) => console.log(`${((Date.now() - T) / 1000).toFixed(1).padStart(6)}s ${s}`);
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const web = createServer(async (q, r) => {
  const p = q.url.split('?')[0];
  try { const b = await readFile(join(dir, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); }
}).listen(0);
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const problems = [], pages = {};
let relayed = 0;
async function open(name) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e}`));
  if (name === HOST) page.on('websocket', (ws) => { if (/emqx|hivemq/.test(ws.url())) ws.on('framesent', (f) => { relayed += f.payload.length; }); });
  await page.addInitScript((cut) => {
    const R = RTCPeerConnection; window.pcs = [];
    window.RTCPeerConnection = class extends R { constructor(c) { super(cut ? { ...c, iceTransportPolicy: 'relay' } : c); window.pcs.push(this); } };
  }, cutOff(name));
  await page.goto(`http://localhost:${web.address().port}`);
  await page.getByLabel('Your name').fill(name);
  pages[name] = page;
}
const pixels = (p) => p.evaluate(() => {
  const c = document.querySelector('canvas'); if (!c) return null;
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0, ink = 0;
  for (let i = 0; i < d.length; i += 4) { const v = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; h = (h * 31 + v) | 0; if (v !== 0xffffff) ink++; }
  return { h, ink };
});
/** Draws inside the page at the speed of a finger. */
const scribble = (p, turn) => p.evaluate(async (turn) => {
  const c = document.querySelector('canvas'), r = c.getBoundingClientRect(); c.setPointerCapture = () => {};
  const send = (type, a) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + r.width * (0.5 + 0.4 * Math.sin(a * (1 + turn % 3))), clientY: r.top + r.height * (0.5 - 0.4 * Math.cos(a * (1 + turn / 7))) }));
  send('pointerdown', 0);
  for (const s = performance.now(); performance.now() - s < 5000;) { await new Promise((f) => setTimeout(f, 16)); send('pointermove', (performance.now() - s) / 420); }
  send('pointerup', 5000 / 420);
}, turn);
const seen = (p) => p.locator('body').innerText().then((t) => t.replace(/\s+/g, ' '), () => '');
const scores = async (p) => { const t = await seen(p); return NAMES.map((n) => Number(t.match(new RegExp(`${n} (\\d+) pts`))?.[1] ?? NaN)); };
const route = async (p) => {
  await p.getByRole('button', { name: 'Settings' }).first().click();
  const t = await p.locator('dialog[open]').innerText(); await p.locator('dialog[open]').getByRole('button', { name: 'Close' }).click();
  return /encrypted relay\./.test(t) ? 'relay' : /directly/.test(t) ? 'direct' : '?';
};
/** 'host' on both ends means the two devices talk inside the network, without going out to the internet. */
const pathOf = (p) => p.evaluate(async () => {
  for (const pc of window.pcs) {
    if (pc.connectionState !== 'connected') continue;
    const s = [...(await pc.getStats()).values()], t = s.find((x) => x.type === 'transport'), pair = s.find((x) => x.id === t?.selectedCandidatePairId);
    if (pair) return ['localCandidateId', 'remoteCandidateId'].map((k) => s.find((x) => x.id === pair[k])?.candidateType).join('-');
  }
  return null;
});
const direct = (p) => p.evaluate(async () => { let n = 0; for (const pc of window.pcs) for (const x of (await pc.getStats()).values()) if (x.type === 'transport') n += x.bytesSent; return n; });
async function until(fn, ms, what) { const s = Date.now(); for (;;) { const v = await fn(); if (v) return v; assert.ok(Date.now() - s < ms, `timed out: ${what}`); await new Promise((r) => setTimeout(r, 60)); } }

let code = 1;
try {
  await Promise.all(NAMES.map(open));
  const host = pages[HOST];
  await host.getByRole('button', { name: 'Create a private room' }).click();
  const room = await host.locator('.invite output').textContent({ timeout: 30000 }); log(`${mode}: ${HOST} opened a room, and seven friends press Join together`);
  const joined = {};
  await Promise.all(guests.map((n) => pages[n].getByLabel('Room code').fill(room)));
  await Promise.all(guests.map(async (n) => { const s = Date.now(); await pages[n].getByRole('button', { name: 'Join' }).click(); await pages[n].getByText(`Waiting for ${HOST}`).waitFor({ timeout: 45000 }); joined[n] = Date.now() - s; }));
  log(`everyone is in: ${guests.map((n) => `${n} ${(joined[n] / 1000).toFixed(1)} s`).join(', ')}`);
  await host.getByRole('button', { name: 'Start Draw and Guess' }).click();
  const all = Object.fromEntries(NAMES.map((n) => [n, []])), drew = new Set(), began = Date.now(), sent = [await direct(host), relayed];
  let last = NAMES.map(() => 0);
  for (let turn = 0; turn < NAMES.length; turn++) {
    const drawer = await until(async () => { for (const n of NAMES) if (await pages[n].locator('.choices button').first().isVisible().catch(() => false)) return n; }, 30000, 'someone to choose a word');
    const p = pages[drawer], others = NAMES.filter((n) => n !== drawer); drew.add(drawer);
    await p.locator('.choices button').first().click();
    const word = (await p.locator('.known span').textContent()).replace(' + ', ' ');
    await Promise.all(NAMES.map((n) => pages[n].locator('canvas').waitFor({ timeout: 15000 })));
    await scribble(p, turn);
    const end = Date.now(), goal = await pixels(p);
    assert.ok(goal.ink > 1000, `${drawer}'s drawing is on their own screen`);
    await Promise.all(others.map(async (n) => { await until(async () => (await pixels(pages[n]))?.h === goal.h, 30000, `${n} sees ${drawer}'s drawing`); all[n].push(Date.now() - end); }));
    if (turn === 1) await host.screenshot({ path: `shots/eight-${mode}.png` });
    await Promise.all(others.map(async (n) => { await pages[n].locator('#chat').fill(word); await pages[n].locator('#chat').press('Enter'); }));
    // Everyone must end the turn with the same scores on screen, with this turn's points added for all eight.
    const table = await until(async () => {
      const a = await scores(host); if (!a.every((v, i) => v > last[i])) return;
      await host.waitForTimeout(300); return JSON.stringify(await scores(host)) === JSON.stringify(a) && a;
    }, 40000, `the points for "${word}"`);
    await Promise.all(guests.map((n) => until(async () => JSON.stringify(await scores(pages[n])) === JSON.stringify(table), 25000, `${n} sees the same scores as ${HOST}`)));
    last = table;
    log(`turn ${turn + 1}, ${drawer} drew: slowest ${Math.max(...others.map((n) => all[n].at(-1)))} ms`);
  }
  const secs = (Date.now() - began) / 1000, up = [(await direct(host)) - sent[0], relayed - sent[1]].map((b) => (b / 1024 / secs).toFixed(1));
  assert.equal(drew.size, 8, 'everyone drew once');
  const text = await seen(host); for (const n of guests) assert.doesNotMatch(text, new RegExp(`${n} (is back|left)`), `${n} dropped out`);
  for (const n of guests) {
    const s = [...all[n]].sort((a, b) => a - b), r = await route(pages[n]);
    log(`${n.padEnd(4)} ${r}${r === 'direct' ? ` (${await pathOf(pages[n])})` : ''}: typical wait ${s[s.length >> 1]} ms, longest ${s.at(-1)} ms`);
    assert.equal(r, cutOff(n) ? 'relay' : 'direct', `${n}'s connection`);
  }
  log(`${HOST}'s device sent ${up[0]} KB/s directly and ${up[1]} KB/s to the relay`);
  assert.deepEqual(problems, []);
  for (const n of NAMES) assert.ok(Math.max(...all[n]) < 3000, `${n} fell behind`);
  console.log(`PASS: eight players, ${mode}`); code = 0;
} catch (e) {
  console.log('FAIL', e.message.split('\n').slice(0, 2).join(' | '), problems);
  for (const [n, p] of Object.entries(pages)) console.log(`   ${n}:`, (await seen(p)).slice(0, 220));
}
await browser.close().catch(() => {}); process.exit(code);
