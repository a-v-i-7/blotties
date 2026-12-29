// Someone joins through the real relay, then a direct connection becomes possible in the middle of a drawing.
// Usage: node scripts/route-test.mjs [built game for the host] [built game for the guest]   (two folders check that versions mix)
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';

const [hostDir = 'dist', guestDir = hostDir] = process.argv.slice(2), mixed = hostDir !== guestDir;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const serve = (dir) => createServer(async (q, r) => {
  const p = q.url.split('?')[0];
  try { const b = await readFile(join(dir, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); }
}).listen(0);
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const problems = [];
async function open(dir, name) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  page.on('pageerror', (e) => problems.push(`${name}: ${e}`));
  // No direct route is possible while "blocked" is set, like two phones on strict networks.
  await page.addInitScript(() => { window.blocked = true; const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(c) { super(window.blocked ? { ...c, iceTransportPolicy: 'relay' } : c); } }; });
  await page.goto(`http://localhost:${serve(dir).address().port}`);
  await page.getByLabel('Your name').fill(name);
  return page;
}
const pixels = (p) => p.evaluate(() => { const c = document.querySelector('canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let h = 0; for (let i = 0; i < d.length; i += 4) h = (h * 31 + ((d[i] << 16) | (d[i + 1] << 8) | d[i + 2])) | 0; return h; });
let code = 1;
const t0 = Date.now(), log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);
try {
  const host = await open(hostDir, 'Hana'), guest = await open(guestDir, 'Gus');
  await host.getByRole('button', { name: 'Create a private room' }).click();
  const room = await host.locator('.invite output').textContent({ timeout: 25000 });
  await guest.getByLabel('Room code').fill(room); await guest.getByRole('button', { name: 'Join' }).click();
  await guest.getByText('Waiting for Hana').waitFor({ timeout: 40000 });
  const route = async () => { await guest.getByRole('button', { name: 'Settings' }).click(); const t = await guest.locator('dialog[open]').innerText(); await guest.keyboard.press('Escape'); return /encrypted relay\./.test(t) ? 'relay' : /directly/.test(t) ? 'direct' : '?'; };
  assert.equal(await route(), 'relay'); log('joined through the relay');
  await host.getByRole('button', { name: 'Start Draw and Guess' }).click();
  await host.locator('.choices button').first().click();
  await guest.locator('canvas').waitFor();
  const box = await host.locator('canvas').boundingBox(), at = (x, y) => [box.x + box.width * x, box.y + box.height * y];
  await host.waitForTimeout(800);
  const lag = async (i) => { const old = await pixels(guest); await host.mouse.move(...at(0.03 + i * 0.03, 0.96)); await host.mouse.down(); await host.mouse.up(); const s = Date.now(); while (await pixels(guest) === old) { assert.ok(Date.now() - s < 20000, 'the dot never arrived'); await guest.waitForTimeout(15); } return Date.now() - s; };
  const lags = []; for (let i = 0; i < 5; i++) lags.push(await lag(i));
  log(`relay: a dot shows up after ${lags.join(', ')} ms`);
  for (const p of [host, guest]) await p.evaluate(() => { window.blocked = false; });
  // Keep drawing and chatting without a pause while the switch happens.
  let n = 0, drawing = true;
  const chat = (async () => { while (drawing) { await guest.locator('#chat').fill(`note ${++n}`); await guest.keyboard.press('Enter'); await guest.waitForTimeout(1500); } })();
  await host.mouse.move(...at(0.1, 0.1)); await host.mouse.down();
  for (let i = 0; i < 900 && Date.now() - t0 < 60000; i++) { const a = i / 14; await host.mouse.move(...at(0.5 + 0.38 * Math.cos(a) * Math.cos(a / 9), 0.45 + 0.38 * Math.sin(a))); await host.waitForTimeout(12); }
  await host.mouse.up(); drawing = false; await chat;
  const done = Date.now(); let same = false;
  while (Date.now() - done < 8000 && !(same = (await pixels(host)) === (await pixels(guest)))) await host.waitForTimeout(50);
  assert.ok(same, 'both screens show the same drawing'); log(`drawings match ${Date.now() - done} ms after the last line`);
  const notes = (await host.locator('main').innerText()).match(/note \d+/g).map((x) => Number(x.slice(5)));
  assert.deepEqual(notes, Array.from({ length: notes.length }, (_, i) => notes[0] + i), `chat has gaps: ${notes}`); assert.equal(notes.at(-1), n);
  const now = await route(); log(`route is now ${now}`);
  assert.equal(now, mixed ? 'relay' : 'direct');
  const after = []; for (let i = 5; i < 10; i++) after.push(await lag(i));
  log(`${now}: a dot shows up after ${after.join(', ')} ms`);
  await guest.getByRole('button', { name: 'Leave room' }).first().click(); await guest.locator('dialog[open]').getByRole('button', { name: 'Leave room' }).click(); await host.getByText('needs 1 more player').waitFor({ timeout: 15000 });
  assert.deepEqual(problems, []);
  console.log('PASS'); code = 0;
} catch (e) { for (const c of browser.contexts()) console.log('   on screen:', (await c.pages()[0].locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 400)); console.log('FAIL', e.message.split('\n').slice(0, 3).join(' | '), problems.join(' ')); }
await browser.close(); process.exit(code);
