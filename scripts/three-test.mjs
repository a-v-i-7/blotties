// Three players on the real relay. The second is drawing when the third arrives, and nobody may be dropped or fall behind.
// Then the second player's connection breaks, and they must get back in by themselves with their score.
// Usage: node scripts/three-test.mjs [folder with a built game]
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';

const dir = process.argv[2] ?? 'dist';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const web = createServer(async (q, r) => {
  const p = q.url.split('?')[0];
  try { const b = await readFile(join(dir, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); }
}).listen(0);
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const T = Date.now(), log = (s) => console.log(`${((Date.now() - T) / 1000).toFixed(1)}s ${s}`);
/** Messages per second on every relay connection, to explain a slow moment. */
const wires = [];
const wireReport = () => { for (const w of wires) if (w.in.length > 1) for (const k of ['in', 'out']) console.log(`    ${w.name} ${w.broker} ${k.padEnd(3)}${w.closed} | ${Array.from(w[k], (v) => v ?? 0).join(' ')}`); };
async function open(name) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', (e) => log(`${name} error: ${e}`));
  page.on('websocket', (ws) => {
    const broker = /emqx/.test(ws.url()) ? 'EMQX' : /hivemq/.test(ws.url()) ? 'HiveMQ' : null; if (!broker) return;
    const w = { name, broker, in: [], out: [], closed: '' }, tick = (a) => { const k = Math.floor((Date.now() - T) / 1000); a[k] = (a[k] ?? 0) + 1; }; wires.push(w);
    ws.on('framereceived', () => tick(w.in)); ws.on('framesent', () => tick(w.out)); ws.on('close', () => { w.closed = `, closed at ${((Date.now() - T) / 1000).toFixed(1)}s`; });
  });
  await page.addInitScript(() => { const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(c) { super({ ...c, iceTransportPolicy: 'relay' }); } };
    const W = WebSocket; window.lines = []; window.WebSocket = class extends W { constructor(...a) { super(...a); window.lines.push(this); if (window.dead) window.cut(this); } };
    window.cut = (w) => { w.send = () => {}; w.addEventListener('message', (e) => { if (w.cut) e.stopImmediatePropagation(); }); w.cut = true; Object.defineProperty(w, 'onmessage', { set() {}, get: () => null }); }; });
  await page.goto(`http://localhost:${web.address().port}`);
  await page.getByLabel('Your name').fill(name);
  return page;
}
const pixels = (p) => p.evaluate(() => { const c = document.querySelector('canvas'); if (!c) return null; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])) | 0; return h; });
const enter = async (p, room) => { await p.getByLabel('Room code').fill(room); await p.getByRole('button', { name: 'Join' }).click(); };
const seen = (p) => p.locator('body').innerText().then((t) => t.replace(/\s+/g, ' '), () => '');
let code = 1;
const host = await open('Hana'), gus = await open('Gus'), dee = await open('Dee');
try {
  await host.getByRole('button', { name: 'Create a private room' }).click();
  const room = await host.locator('.invite output').textContent({ timeout: 25000 });
  await enter(gus, room); await gus.getByText('Waiting for Hana').waitFor({ timeout: 40000 }); log('Gus joined');
  await host.getByRole('button', { name: 'Start Draw and Guess' }).click();
  await host.locator('.choices button').first().click();
  const word = (await host.locator('.known span').textContent()).replace(' + ', ' ');
  await gus.locator('#chat').fill(word); await gus.keyboard.press('Enter');
  await gus.locator('.choices button').first().click({ timeout: 25000 }); await gus.locator('.known span').waitFor(); log('Gus is drawing');
  const box = await gus.locator('canvas').boundingBox(), at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
  let dropped = null, drawing = true;
  const watch = (async () => { while (drawing) { const t = await seen(gus); if (!dropped && /Lost the connection|sending too much|Getting you back/.test(t)) { dropped = t.slice(0, 160); log(`Gus was dropped: ${dropped}`); } await gus.waitForTimeout(250); } })();
  const joins = (async () => { await dee.waitForTimeout(6000); const s = Date.now(); await enter(dee, room); await dee.locator('canvas').waitFor({ timeout: 45000 }); log(`Dee joined in ${Date.now() - s} ms`); })();
  await gus.mouse.move(...at(0.5, 0.5)); await gus.mouse.down();
  const s = Date.now();
  for (let i = 0; Date.now() - s < 20000 && !dropped; i++) { const a = i / 14; await gus.mouse.move(...at(0.5 + 0.4 * Math.cos(a) * Math.cos(a / 9), 0.48 + 0.4 * Math.sin(a))); await gus.waitForTimeout(12); }
  await gus.mouse.up().catch(() => {}); await joins; drawing = false; await watch;
  const end = Date.now(); let all = [];
  while (Date.now() - end < 20000) { all = await Promise.all([gus, host, dee].map(pixels)); if (new Set(all).size === 1) break; await gus.waitForTimeout(50); }
  log(`everyone has the whole drawing ${Date.now() - end} ms after the last line`);
  assert.equal(dropped, null, 'Gus was dropped');
  assert.equal(new Set(all).size, 1, 'the drawings differ');
  assert.ok(Date.now() - end < 2500, 'too far behind');
  if (process.env.LAG_ONLY) { console.log('PASS'); await browser.close(); process.exit(0); }
  // Break Gus's lines for good: nothing gets in or out, as when a phone loses its network without noticing.
  const score = async (p) => (await seen(p)).match(/Gus (\d+) pts/)?.[1];
  const had = await score(host);
  await gus.evaluate(() => { window.dead = true; for (const w of window.lines) { w.onmessage = null; window.cut(w); } });
  const cut = Date.now(); log(`Gus has ${had} points and loses the connection`);
  await gus.getByText('Getting you back in').waitFor({ timeout: 100000 }); log(`noticed after ${Date.now() - cut} ms`);
  await gus.evaluate(() => { window.dead = false; });
  await gus.locator('canvas').waitFor({ timeout: 45000 }); log(`back after ${Date.now() - cut} ms`);
  await gus.waitForTimeout(1500);
  assert.equal(await score(gus), had, 'the score came back'); assert.equal((await seen(host)).match(/Gus \d+ pts/g).length, 1, 'only one Gus');
  console.log('PASS'); code = 0;
} catch (e) { console.log('FAIL', e.message.split('\n')[0]); wireReport(); for (const p of [host, gus, dee]) console.log('   ', (await seen(p)).slice(0, 260)); }
await browser.close(); process.exit(code);
