// Plays a practice game with the network switched off.
import { harmless, launch } from './browser.mjs';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('shots', { recursive: true });
const srv = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT: '3260' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const browser = await launch();
const problems = [];
// Browsers fetch the tab icon whenever they like. The apps don't use it.
const tabIcon = (url) => url.endsWith('/icon.svg');
try {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('requestfailed', (r) => tabIcon(r.url()) || problems.push(`could not load ${r.url()}`));
  page.on('console', (m) => { if (m.type() === 'error' && !harmless(m) && !tabIcon(m.location().url)) problems.push(m.text()); });
  await page.goto('http://localhost:3260', { waitUntil: 'networkidle' });
  // The apps carry their fonts with them. A web page has to fetch them first.
  await page.evaluate(() => Promise.all([...document.fonts].map((f) => f.load())));
  await ctx.setOffline(true);
  await page.getByRole('button', { name: 'Practice with bots' }).tap();
  await page.getByRole('heading', { name: 'Practice with bots' }).waitFor();
  assert.equal(await page.locator('.gang li').count(), 4);
  await page.getByRole('button', { name: 'Options' }).tap();
  await page.getByLabel('Drawing time').selectOption('30'); await page.getByRole('button', { name: 'Done' }).tap();
  await page.screenshot({ path: 'shots/bots-lobby.png' });
  await page.getByRole('button', { name: 'Start', exact: true }).tap();
  await page.locator('.choices button').first().tap();
  const b = await page.locator('canvas').boundingBox();
  await page.mouse.move(b.x + 60, b.y + 60); await page.mouse.down(); await page.mouse.move(b.x + 200, b.y + 160, { steps: 8 }); await page.mouse.up();
  await page.locator('.k-chat, .k-correct').first().waitFor({ timeout: 25000 });
  await page.locator('.players .draws', { hasText: 'Smudge' }).waitFor({ timeout: 45000 });
  await page.waitForFunction(() => { const c = document.querySelector('canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 700) n++; return n > 8000; }, null, { timeout: 25000 });
  await page.waitForTimeout(3000);
  await page.screenshot({ path: 'shots/bots-draw.png' });
  await page.getByRole('button', { name: 'Leave room' }).tap(); await page.locator('.btn.danger').tap();
  await page.getByRole('button', { name: 'Practice with bots' }).waitFor();
  assert.deepEqual(problems, []);
  console.log('PASS: played against bots with no network');
} catch (e) { console.log('FAIL', e.message, problems); process.exitCode = 1; }
finally { await browser.close(); srv.kill(); }
