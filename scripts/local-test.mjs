// Chit Box on one phone, passed around with the network switched off.
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('shots', { recursive: true });
const srv = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT: '3291' }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const problems = [], ROLES = ['Raja', 'Mantri', 'Sipahi', 'Chor'];
try {
  const ctx = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const p = await ctx.newPage(); p.setDefaultTimeout(10000);
  p.on('pageerror', (e) => problems.push(String(e)));
  await p.goto('http://localhost:3291', { waitUntil: 'networkidle' });
  await p.evaluate(() => Promise.all([...document.fonts].map((f) => f.load())));
  await ctx.setOffline(true);
  const btn = (name) => p.getByRole('button', { name }), shot = (n) => p.screenshot({ path: `shots/local-${n}.png` });
  await shot('0-home');
  await btn('Chit Box on one phone').click(); await shot('1-pick');
  await btn('Next: type the names').click();
  const names = ['Asha', 'Ravi', 'Meena', 'Kabir'];
  for (let i = 0; i < 4; i++) await p.locator('.names input').nth(i).fill(names[i]);
  await shot('2-names'); await btn('Deal the chits').click();
  /** The whole page as text, without the title and the lists that name the game. */
  const words = async () => (await p.locator('.gbody').innerText()) + (await p.locator('.chit').count() ? await p.locator('.chit').innerHTML() : '');
  const clean = async (when) => { const t = await words(); for (const r of ROLES) assert.ok(!new RegExp(`\\b${r}\\b`).test(t), `${r} is in the page ${when}: ${t.slice(0, 200)}`); };
  const press = async () => { const b = await p.locator('.chit').boundingBox(); await p.mouse.move(b.x + 100, b.y + 100); await p.mouse.down(); };
  const deal = async (peek = true) => {
    const got = {};
    for (const n of names) {
      await p.locator('.passto', { hasText: n }).waitFor(); await clean('before passing');
      if (n === 'Meena' && peek) await shot('3-pass');
      await btn(`I am ${n}`).click(); await clean('before holding');
      if (n === 'Ravi' && peek) { await press(); await p.waitForTimeout(120); await p.mouse.up(); await p.waitForTimeout(400); await clean('after a short tap'); assert.equal(await p.locator('.locked').count(), 0, 'a tap does not use it up'); }
      await press(); got[await p.locator('.t2').textContent()] = n;
      if (n === 'Meena' && peek) { await shot('4-held'); await p.evaluate(() => dispatchEvent(new Event('blur'))); } else await p.mouse.up();
      await p.locator('.locked').waitFor(); await clean('after letting go'); await p.mouse.up();
      if (n === 'Meena' && peek) await shot('5-locked');
      // Nothing brings it back: holding again, the keyboard, or going back.
      await press(); await p.waitForTimeout(450); await p.mouse.up(); await p.keyboard.press('Escape'); await clean('after trying again');
      await btn(n === 'Kabir' ? 'Everyone has looked. Play!' : /^Pass the phone to/).click();
    }
    return got;
  };
  await deal();
  await btn('I forgot my chit. Deal again').click(); await btn(/^Deal again$/).click();
  // Someone opens a chit that isn't theirs, and the owner of that chit sees it.
  await btn('I am Asha').click(); await press(); await p.locator('.t2').waitFor(); await p.mouse.up(); await btn(/^Pass the phone to Ravi/).click();
  assert.equal(await p.getByText('Opened', { exact: true }).count(), 1);
  await btn('My chit was opened by someone else').click(); await btn(/^Deal again$/).click();
  await p.locator('.passto', { hasText: 'Asha' }).waitFor(); assert.equal(await p.getByText('Opened', { exact: true }).count(), 0);
  const got = await deal(false);
  assert.deepEqual(Object.keys(got).sort(), [...ROLES].sort());
  await p.getByText(`${got.Mantri}, who is the Chor?`).waitFor(); await shot('6-accuse');
  await p.locator('.suspects button', { hasText: got.Sipahi }).click(); await btn('Yes, I am sure').click();
  await p.getByText(`${got.Chor} was the Chor`).waitFor(); await shot('7-result');
  await btn('End this game').click(); await btn('End game', { exact: true }).click(); await btn(/^Chit Box on one phone/).waitFor();
  // Charades: the film opens once, then the actor puts the phone down.
  await btn('Chit Box on one phone').click(); await p.locator('.kinds button', { hasText: 'Charades' }).click(); await btn('Next: type the names').click();
  assert.equal(await p.locator('.names input').first().inputValue(), 'Asha', 'names are remembered');
  await btn('Make the teams').click(); await btn('Start with Team Mango').click(); await btn(/^I am /).click(); await press();
  const film = await p.locator('.t2').textContent(); await p.mouse.up(); await btn('I am ready').click(); await btn('Start the clock').click();
  assert.ok(!(await p.content()).includes(film)); await shot('8-acting');
  await btn('Another film').click(); await btn(/^I am /).click(); await press(); assert.notEqual(await p.locator('.t2').textContent(), film); await p.mouse.up(); await btn('I am ready').click();
  await btn('They guessed it!').click(); await p.getByText('Team Mango gets 10 points').waitFor();
  assert.deepEqual(problems, []);
  console.log('PASS: one phone, no network, and every chit opened only once');
} catch (e) { console.log('FAIL', e.stack.slice(0, 1200), problems); process.exitCode = 1; }
finally { await browser.close(); srv.kill(); }
