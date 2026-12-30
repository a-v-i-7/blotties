// Two iPhones join a room on a computer and play with it: Safari's engine on one side, Edge on the other, over the real relay.
// WebKit on Windows has no direct connections, so this is also what an iPhone in Lockdown Mode gets. Direct connections need a real iPhone.
// Usage: node scripts/iphone-test.mjs [folder with a built game]     Get WebKit once, see scripts/browser.mjs
import { chromium, devices, webkit } from 'playwright-core';
import { harmless } from './browser.mjs';
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';

const dir = process.argv[2] ?? 'dist', T = Date.now(), log = (s) => console.log(`${((Date.now() - T) / 1000).toFixed(1).padStart(6)}s ${s}`);
mkdirSync('shots', { recursive: true });
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };
const web = createServer(async (q, r) => {
  const p = q.url.split('?')[0];
  try { const b = await readFile(join(dir, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); }
}).listen(0);
const base = `http://localhost:${web.address().port}/`, problems = [], pages = {};
const [edge, safari] = await Promise.all([chromium.launch({ channel: process.env.BROWSER ?? 'msedge' }), webkit.launch()]);
async function open(browser, name, opts, hash = '') {
  const ctx = await browser.newContext(opts);
  // WebKit on Windows has no share sheet and no sound, so stand-ins note what the game asks of them. Sound starts off, as on an iPhone.
  if (browser === safari) await ctx.addInitScript(() => {
    window.shared = []; window.notes = 0; window.early = 0;
    navigator.share = async (d) => { window.shared.push({ url: d.url, files: d.files?.map((f) => [f.name, f.type, f.size]), tap: navigator.userActivation?.isActive }); };
    navigator.canShare = () => true;
    const param = { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} };
    let tapped = false; addEventListener('pointerup', () => { tapped = true; }, true);
    window.AudioContext = class {
      state = 'suspended'; currentTime = 0; destination = {};
      async resume() { if (!tapped) throw new Error('needs a tap'); this.state = 'running'; }
      createGain() { return { gain: param, connect: (x) => x }; }
      createOscillator() { if (this.state !== 'running') window.early++; window.notes++; return { frequency: {}, connect: (x) => x, start() {}, stop() {} }; }
    };
  });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => problems.push(`${name}: ${e}`));
  p.on('console', (m) => { if (m.type() === 'error' && !harmless(m)) problems.push(`${name}: ${m.text()}`); });
  p.setDefaultTimeout(25000); await p.goto(base + hash); pages[name] = p; p.who = name;
  p.press_ = (n) => { const b = p.getByRole('button', { name: n, exact: true }).first(); return opts.hasTouch ? b.tap() : b.click(); };
  p.shot = async (n) => {
    const wide = await p.evaluate(() => [...document.querySelectorAll('main *, dialog *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest('.players ol, svg, .sr'); }).slice(0, 3).map((e) => e.outerHTML.slice(0, 120)));
    await p.screenshot({ path: `shots/ios-${n}.png` }); assert.deepEqual(wide, [], `${name} ${n}: too wide`);
  };
  return p;
}
// Brightness of 40 x 30 squares, because the two engines smooth edges a little differently.
const board = (p) => p.evaluate(() => {
  const c = document.querySelector('canvas'); if (!c) return null;
  const w = c.width, h = c.height, d = c.getContext('2d').getImageData(0, 0, w, h).data, sum = Array(1200).fill(0), n = Array(1200).fill(0);
  for (let y = 0; y < h; y += 3) for (let x = 0; x < w; x += 3) { const i = (y * w + x) * 4, k = Math.floor(y * 30 / h) * 40 + Math.floor(x * 40 / w); sum[k] += d[i] + d[i + 1] + d[i + 2]; n[k]++; }
  return sum.map((v, k) => Math.round(v / n[k] / 3));
});
const apart = (a, b) => (!a || !b ? Infinity : a.reduce((n, v, i) => n + (Math.abs(v - b[i]) > 25 ? 1 : 0), 0));
const ink = (a) => a.filter((v) => v < 245).length;
const scribble = (p, turn) => p.evaluate(async (turn) => {
  const c = document.querySelector('canvas'), r = c.getBoundingClientRect(); c.setPointerCapture = () => {};
  const send = (type, a) => c.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 7, pointerType: 'touch', isPrimary: true, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: r.left + r.width * (0.5 + 0.4 * Math.sin(a * (1 + turn % 3))), clientY: r.top + r.height * (0.5 - 0.4 * Math.cos(a * (1 + turn / 7))) }));
  send('pointerdown', 0);
  for (const s = performance.now(); performance.now() - s < 2500;) { await new Promise((f) => setTimeout(f, 16)); send('pointermove', (performance.now() - s) / 400); }
  send('pointerup', 2500 / 400);
}, turn);
async function until(fn, ms, what) { const s = Date.now(); for (;;) { const v = await fn(); if (v) return v; assert.ok(Date.now() - s < ms, `timed out: ${what}`); await new Promise((r) => setTimeout(r, 100)); } }

let code = 1;
try {
  const asha = await open(edge, 'Asha', { viewport: { width: 1280, height: 800 } });
  await asha.getByLabel('Your name').fill('Asha'); await asha.press_('Create a private room');
  const room = await asha.locator('.invite output').textContent();
  const small = { ...devices['iPhone SE'], viewport: { width: 320, height: 568 } };
  const [ira, sam, dev] = await Promise.all([open(safari, 'Ira', devices['iPhone 13'], `#${room}`), open(safari, 'Sam', small, `#${room}`), open(edge, 'Dev', { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })]);
  assert.equal(await ira.getByLabel('Room code').inputValue(), room, 'the link fills in the code');
  assert.equal(await ira.evaluate(() => location.hash), '', 'and is used once'); assert.equal(await ira.locator('.lobby').count(), 0, 'but joining takes a tap');
  await ira.shot('home'); await sam.shot('home-small'); await dev.getByLabel('Room code').fill(room);
  await Promise.all([ira, sam, dev].map(async (p) => { await p.getByLabel('Your name').fill(p.who); const s = Date.now(); await p.press_('Join'); await p.getByText('Waiting for Asha').waitFor({ timeout: 45000 }); log(`${p.who} joined in ${((Date.now() - s) / 1000).toFixed(1)} s`); }));
  await ira.shot('lobby'); await sam.shot('lobby-small');
  await ira.press_('Share code'); assert.equal((await ira.evaluate(() => window.shared))[0].url, `${base}#${room}`, 'sharing sends a link to the room');
  // A long press on a button must not select text, and the keyboard must not hide the chat box.
  await ira.press_('Chat'); await ira.evaluate(() => document.documentElement.style.setProperty('--app-h', '400px')); await ira.waitForTimeout(150); await ira.shot('keyboard');
  const box = await ira.locator('dialog #chat').boundingBox(); assert.ok(box.y + box.height < 400, `the chat box is above the keyboard (${Math.round(box.y + box.height)})`);
  await ira.locator('dialog #chat').fill('hello from an iPhone'); await ira.locator('dialog #chat').press('Enter'); await asha.getByText('hello from an iPhone').waitFor();
  await ira.evaluate(() => dispatchEvent(new Event('resize'))); await ira.press_('Close');

  await asha.press_('Start');
  const all = [asha, ira, sam, dev], drew = new Set();
  for (let turn = 0; turn < 4; turn++) {
    const p = await until(async () => { for (const q of all) if (await q.locator('.choices button').first().isVisible().catch(() => false)) return q; }, 30000, 'someone to choose a word');
    const others = all.filter((q) => q !== p); drew.add(p.who);
    await p.locator('.choices button').first().click(); const word = (await p.locator('.known span').textContent()).replace(' + ', ' ');
    await Promise.all(all.map((q) => q.locator('canvas').waitFor()));
    await scribble(p, turn); const end = Date.now(), goal = await board(p); assert.ok(ink(goal) > 40, `${p.who} drew`);
    if (p === ira) await p.shot('draw'); if (p === sam) await p.shot('draw-small');
    await Promise.all(others.map((q) => until(async () => apart(goal, await board(q)) < 20, 20000, `${q.who} sees ${p.who}'s drawing`)));
    log(`${p.who} drew, everyone saw it ${Date.now() - end} ms later`);
    if (turn === 1) {
      // Like walking out of the Wi-Fi for a moment.
      const q = others.find((x) => x === ira || x === sam); await q.context().setOffline(true); await q.waitForTimeout(4000); await q.context().setOffline(false); log(`${q.who} lost the network for 4 seconds`);
    }
    for (const q of others) { await q.locator('#chat').fill(word); await q.locator('#chat').press('Enter'); }
    await until(async () => !(await Promise.all(all.map((q) => q.locator('canvas').isVisible().then((v) => v && q.locator('.known, .tiles').first().isVisible())))).every(Boolean) || (await asha.locator('.choices, .podium, .overlay').first().isVisible()), 40000, 'the turn to end');
    if (turn === 0) {
      await ira.press_('Save drawing'); const [name, type, size] = await until(() => ira.evaluate(() => window.shared[1]?.files?.[0]), 5000, 'the share sheet for the drawing');
      assert.match(name, /^blotties-.*\.png$/); assert.equal(type, 'image/png'); assert.ok(size > 2000); log('the drawing went to the share sheet as a picture');
    }
    await asha.waitForTimeout(500);
  }
  assert.ok(await ira.evaluate(() => window.notes > 3), 'an iPhone plays sounds once it was tapped'); assert.equal(await ira.evaluate(() => window.early), 0, 'and queues none before that');
  assert.equal(drew.size, 4, 'everyone drew once');
  // A computer that opens a room is told the truth if this browser can't connect directly.
  const solo = await open(safari, 'Lock', devices['iPhone 13']); await solo.press_('Create a private room');
  await solo.getByText("This browser can't open a room").waitFor(); log('without direct connections, an iPhone is told it can join but not host');
  assert.deepEqual(problems, []); console.log('PASS: iPhones, a phone and a computer played together'); code = 0;
} catch (e) {
  console.log('FAIL', e.message.split('\n').slice(0, 3).join(' | '), problems.slice(0, 6));
  for (const [n, p] of Object.entries(pages)) { console.log(`   ${n}:`, (await p.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').slice(0, 200)); await p.screenshot({ path: `shots/ios-fail-${n}.png` }).catch(() => {}); }
}
await Promise.all([edge.close(), safari.close()]).catch(() => {}); process.exit(code);
