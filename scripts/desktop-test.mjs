// Runs the packaged desktop app, hosts a room in it, and joins from a browser. Usage: node scripts/desktop-test.mjs <app executable>
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
mkdirSync('shots', { recursive: true });
const flags = [`--remote-debugging-port=9377`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'blotties-'))}`];
// Build machines for Mac can't look up the disguised local addresses that browsers use between apps.
const plain = process.platform === 'darwin' ? ['--disable-features=WebRtcHideLocalIpsWithMdns'] : [];
flags.push(...plain);
if (process.platform === 'linux') flags.push('--no-sandbox');
const app = spawn(process.argv[2], flags, { stdio: 'ignore' });
const srv = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT: '3240' }, stdio: ['ignore', 'pipe', 'inherit'] });
let desk, web;
try {
  for (let i = 0; !desk; i++) { try { desk = await chromium.connectOverCDP('http://127.0.0.1:9377'); } catch (e) { if (i > 40) throw e; await new Promise((r) => setTimeout(r, 500)); } }
  let a;
  for (let i = 0; !(a = desk.contexts()[0]?.pages()[0]) && i < 40; i++) await new Promise((r) => setTimeout(r, 250));
  await a.getByRole('heading', { name: 'Blotties' }).waitFor();
  assert.match(a.url(), /^app:\/\/blotties/);
  assert.equal(await a.evaluate(() => typeof window.require + typeof window.process), 'undefinedundefined');
  await a.getByRole('button', { name: 'Create a private room' }).click();
  const code = await a.locator('.invite output').textContent({ timeout: 30000 });
  web = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge', args: plain });
  const b = await web.newPage();
  await b.goto('http://localhost:3240');
  await b.getByLabel('Room code').fill(code); await b.getByRole('button', { name: 'Join' }).click();
  await b.getByText('Waiting for').waitFor({ timeout: 30000 });
  await a.getByRole('button', { name: 'Start Draw and Guess' }).click();
  await a.locator('.choices button').first().click();
  const word = (await a.locator('.known span').textContent());
  const box = await a.locator('canvas').boundingBox();
  await a.mouse.move(box.x + 60, box.y + 60); await a.mouse.down(); await a.mouse.move(box.x + 260, box.y + 200, { steps: 12 }); await a.mouse.up();
  await b.waitForFunction(() => { const c = document.querySelector('canvas'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 0 && v < 90); });
  await b.locator('#chat').fill(word); await b.keyboard.press('Enter');
  await a.getByText('Everyone guessed it!').waitFor();
  await a.screenshot({ path: 'shots/desktop.png' });
  console.log('PASS: the desktop app hosted a game and a browser player joined it');
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
finally { await web?.close(); await desk?.close().catch(() => {}); app.kill(); srv.kill(); }
