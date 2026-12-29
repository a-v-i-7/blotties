// Runs two copies of the packaged desktop app and plays a turn between them. Usage: node scripts/two-apps-test.mjs <app executable>
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
mkdirSync('shots', { recursive: true });
const procs = [];
async function open(port) {
  procs.push(spawn(process.argv[2], [`--remote-debugging-port=${port}`, `--user-data-dir=${mkdtempSync(join(tmpdir(), 'blotties-'))}`], { stdio: 'ignore' }));
  for (let i = 0; i < 60; i++) {
    try { const page = (await chromium.connectOverCDP(`http://127.0.0.1:${port}`)).contexts()[0]?.pages()[0]; if (page) return page; } catch { /* still starting */ }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('the app did not start');
}
try {
  const [a, b] = await Promise.all([open(9381), open(9382)]);
  await a.getByLabel('Your name').fill('One'); await b.getByLabel('Your name').fill('Two');
  await a.getByRole('button', { name: 'Create a private room' }).click();
  const code = await a.locator('.invite output').textContent({ timeout: 30000 });
  await b.getByLabel('Room code').fill(code); await b.getByRole('button', { name: 'Join' }).click();
  await b.getByText('Waiting for One').waitFor({ timeout: 30000 });
  await a.getByRole('button', { name: 'Start Draw and Guess' }).click();
  await a.locator('.choices button').first().click();
  const word = await a.locator('.known span').textContent(), box = await a.locator('canvas').boundingBox();
  await a.mouse.move(box.x + 60, box.y + 60); await a.mouse.down(); await a.mouse.move(box.x + 260, box.y + 200, { steps: 12 }); await a.mouse.up();
  await b.waitForFunction(() => { const c = document.querySelector('canvas'); return c.getContext('2d').getImageData(0, 0, c.width, c.height).data.some((v, i) => i % 4 === 0 && v < 90); });
  await b.locator('#chat').fill(word); await b.keyboard.press('Enter');
  await a.getByText('Everyone guessed it!').waitFor();
  console.log('PASS: two copies of the app played each other');
} catch (e) { console.log('FAIL', e.message); process.exitCode = 1; }
finally { for (const p of procs) p.kill(); setTimeout(() => process.exit(), 500); }
