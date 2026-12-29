// Plays the newer games between phones. Usage: [NET=p2p] node scripts/games-test.mjs [dash|housie|chit]  (nothing plays all three at once, p2p hosts the room in a player's browser)
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
mkdirSync('shots', { recursive: true });
const P2P = process.env.NET === 'p2p', PORT = (P2P ? 3300 : 3310) + ['dash', 'housie', 'chit'].indexOf(process.argv[2]), NAMES = ['Asha', 'Ravi', 'Meena', 'Kabir'];
const srv = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const problems = [], t0 = Date.now();
const log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);

/** A room of four: three small phones and a computer. */
async function room(part) {
  const pages = await Promise.all(NAMES.map(async (n, i) => {
    const ctx = await browser.newContext(i === 3 ? { viewport: { width: 1180, height: 740 } } : { viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
    await ctx.addInitScript(([name, server, i]) => localStorage.setItem('blotties', JSON.stringify({ name, clientId: name, volume: 0, server, avatar: { shape: i + 1, color: i, eyes: i, mouth: i, extra: i * 2 } })), [n, P2P ? '' : `ws://localhost:${PORT}`, i]);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => problems.push(`${part} ${n}: ${e}`));
    p.on('console', (m) => { if (m.type() === 'error' && !m.location().url.endsWith('/icon.svg')) problems.push(`${part} ${n}: ${m.text()}`); });
    await p.goto(`http://localhost:${PORT}`);
    p.setDefaultTimeout(20000);
    p.who = n;
    p.shot = async (name) => {
      // Nothing may be wider than the screen, however long the names are.
      const wide = await p.evaluate(() => [...document.querySelectorAll('main *, dialog *')].filter((e) => { const r = e.getBoundingClientRect(); return r.width && r.right > innerWidth + 1 && !e.closest('.players ol, svg, .sr'); }).slice(0, 3).map((e) => e.outerHTML.slice(0, 120)));
      assert.deepEqual(wide, [], `${name}: too wide`);
      await p.screenshot({ path: `shots/${part}-${name}.png` });
    };
    return p;
  }));
  const [a, ...rest] = pages;
  await a.getByRole('button', { name: 'Create a private room' }).click();
  const code = await a.locator('output').textContent();
  for (const p of rest) { await p.locator('#code').fill(code); await p.getByRole('button', { name: 'Join', exact: true }).click(); await p.locator('.lobby').waitFor(); }
  await a.getByText('4 of 8 players').waitFor();
  return pages;
}
const btn = (p, name) => p.getByRole('button', { name });
const pick = async (a, tile) => { await a.locator('.gtile', { hasText: tile }).click(); await a.locator('.gtile[aria-pressed=true]', { hasText: tile }).waitFor(); };
/** Holds a chit down, reads it, and lets go. */
async function look(p) {
  const chit = p.locator('.chit:not(.locked)');
  await chit.waitFor();
  assert.equal(await p.locator('.t2').count(), 0, 'the words are not in the page before');
  const b = await chit.boundingBox();
  await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await p.mouse.down();
  const t = await p.locator('.t2').textContent();
  p.held = async () => { await p.mouse.up(); await p.locator('.t2').waitFor({ state: 'detached' }); };
  return t;
}

const parts = {
  async dash() {
    const pages = await room('dash'), [a, b, c, d] = pages;
    await b.locator('.gtile', { hasText: 'Blot Housie' }).click();
    await a.locator('.gtile .asks svg').waitFor();
    await pick(a, 'Letter Dash');
    await a.locator('summary').click(); await a.getByLabel('Rounds').selectOption('3'); await a.locator('summary').click();
    await Promise.all([a.shot('1-owner'), b.shot('1-guest'), d.shot('1-desktop')]);
    await btn(a, 'Start Letter Dash').click();
    for (let r = 1; r <= 3; r++) {
      const letter = await a.locator('.letter').textContent({ timeout: 25000 });
      const words = { a: ['one', 'two', 'abc', 'same'], b: ['une', 'two', 'def', 'same'], c: ['uno', 'three', '', 'same'], d: ['ein', 'four', 'ghi', ''] };
      await Promise.all(pages.map(async (p, i) => { const w = Object.values(words)[i], boxes = p.locator('.boxes input'); for (let k = 0; k < 4; k++) if (w[k]) await boxes.nth(k).fill(letter + w[k]); }));
      if (r === 1) {
        // A phone keyboard takes about 300 px. The box being typed in and the letter must both stay in view.
        await c.setViewportSize({ width: 360, height: 400 });
        for (const k of [0, 3]) {
          await c.locator('.boxes input').nth(k).focus(); await c.waitForTimeout(250);
          const seen = await c.evaluate(() => [document.activeElement, document.querySelector('.letter')].map((e) => { const r = e.getBoundingClientRect(); return r.top >= -1 && r.bottom <= innerHeight + 1; }));
          assert.deepEqual(seen, [true, true], `box ${k} with the keyboard open`);
        }
        await c.shot('2-keyboard'); await c.setViewportSize({ width: 360, height: 740 });
        await btn(d, 'Done').click(); await a.locator('.chip').waitFor();
        await Promise.all([a.shot('2-write'), d.shot('2-write-desktop')]);
        for (const p of [a, b, c]) await btn(p, 'Done').click();
      } else for (const p of pages) await btn(p, 'Done').click();
      for (const cat of ['Name', 'Place', 'Animal', 'Thing']) {
        await b.locator('.dashhead h2', { hasText: cat }).waitFor();
        if (r === 1 && cat === 'Animal') { for (const p of [a, c]) await p.locator('.answers li', { hasText: `${letter}def` }).getByRole('button').click(); await b.locator('.answers .out').waitFor(); await Promise.all([a.shot('3-review'), d.shot('3-review-desktop')]); }
        await btn(a, 'Next').click();
      }
      await b.locator('.gains').waitFor();
      if (r === 1) { const all = await b.locator('.gains li').allTextContents(); assert.deepEqual(all, ['Asha+3030', 'Kabir+3030', 'Meena+2525', 'Ravi+2020']); await b.shot('4-scores'); }
    }
    await b.locator('.podium').waitFor(); await Promise.all([b.shot('5-over'), d.shot('5-over-desktop')]);
    await btn(a, 'Scores').click({ timeout: 25000 }); await a.locator('.tablelist .me').waitFor(); await a.shot('6-table');
    log('Letter Dash: three rounds, scores as expected, on the table');
  },

  async housie() {
    const pages = await room('housie'), [a, b] = pages;
    await pick(a, 'Blot Housie');
    await a.locator('summary').click(); await a.getByLabel('New number').selectOption('0'); await btn(a, 'Start Blot Housie').click();
    await a.locator('.ticket').waitFor();
    const read = (p) => p.locator('.ticket button span').allTextContents();
    const tickets = await Promise.all(pages.map(read)); assert.ok(tickets.every((t) => t.length === 15));
    await btn(a, 'Next number').waitFor({ timeout: 10000 });
    await btn(b, /^Claim Full house/).click(); await b.getByText('Not complete yet').waitFor();
    let shared = false, sharing = false;
    for (let n = 1; n < 90; n++) {
      await btn(a, 'Next number').click({ timeout: 8000 });
      await b.locator('.rnd b', { hasText: new RegExp(`^${n + 1}$`) }).waitFor();
      if (sharing) { sharing = false; await b.getByText('Asha, You · 15 each').waitFor(); }
      if (n === 24) { await btn(a, 'Mark all called').click(); await btn(b, 'Mark all called').click(); await Promise.all([a.shot('1-play'), pages[3].shot('1-play-desktop')]); await btn(a, 'All numbers').click(); await a.shot('2-board'); await a.getByRole('button', { name: 'Close' }).click(); }
      await b.waitForTimeout(520); // the button ignores taps for half a second after each number
      const called = await b.locator('.ticket button').evaluateAll((l) => l.filter((x) => /called/.test(x.ariaLabel)).length);
      const mine = await a.locator('.ticket button').evaluateAll((l) => l.filter((x) => /called/.test(x.ariaLabel)).length);
      if (!shared && called >= 5 && mine >= 5) { shared = true; await btn(a, /^Claim Early five/).click(); await btn(b, /^Claim Early five/).click(); await b.getByText('Asha, You · claimed').waitFor(); await b.shot('3-claimed'); sharing = true; }
      if (called === 15) { await btn(b, /^Claim Full house/).click(); break; }
    }
    assert.ok(shared);
    await b.locator('.podium').waitFor(); await b.shot('4-over');
    log('Blot Housie: a wrong claim, a shared prize and a full house');
  },

  async chit() {
    const pages = await room('chit'), [a, b, c, d] = pages;
    await pick(a, 'Chit Box'); await a.locator('summary').click(); await a.getByLabel('Deals').selectOption('1');
    await Promise.all([a.shot('1-owner'), b.shot('1-guest'), d.shot('1-desktop')]); await a.locator('summary').click();
    await btn(a, 'Start Raja Mantri').click();
    const roles = {};
    for (const p of pages) { roles[await look(p)] = p; if (p === c) await p.shot('2-held'); if (p === d) await p.shot('2-held-desktop'); await p.held(); if (p === c) await c.shot('2-after'); }
    assert.deepEqual(Object.keys(roles).sort(), ['Chor', 'Mantri', 'Raja', 'Sipahi']);
    const m = roles.Mantri; await m.locator('.suspects').waitFor();
    assert.equal(await m.locator('.suspects button').count(), 2);
    await m.locator('.suspects button', { hasText: roles.Chor.who }).click(); await m.shot('3-sure'); await btn(m, 'Yes, I am sure').click();
    await b.getByText(`${roles.Chor.who} was the Chor`).waitFor(); await b.shot('4-result');
    await btn(a, 'See who won').click(); await b.locator('.podium').waitFor(); await btn(a, 'Back to the games').click();
    log('Raja Mantri: dealt, accused, scored');

    await a.locator('.kinds button', { hasText: 'Dumb Charades' }).click(); await btn(a, 'Start Dumb Charades').click();
    await b.locator('.sides').waitFor(); await b.shot('5-teams'); await btn(a, 'Start with Team Mango').click();
    const actor = pages[NAMES.indexOf((await d.locator('.moment h2').textContent().catch(() => '')).split(' ')[0])] ?? d;
    const film = await look(actor); await actor.held(); await btn(actor, 'Start the clock').click();
    const other = pages.find((p) => p !== actor && p !== a && p !== d); await other.getByText('is acting').waitFor(); await Promise.all([actor.shot('6-actor'), other.shot('6-others')]);
    await btn(actor, 'They guessed it!').click(); await other.getByRole('heading', { name: film }).waitFor(); await other.shot('7-guessed');
    await btn(a, 'Leave room').click(); await a.shot('8-end'); await btn(a, 'End this game').click();
    log('Dumb Charades: teams, a film, a point, and the owner ended it');

    await a.locator('.kinds button', { hasText: 'Find the Spy' }).click(); await btn(a, 'Start Find the Spy').click();
    let spy; for (const p of pages) { if (await look(p) === 'Spy') spy = p; await p.held(); }
    await btn(a, 'Vote now').waitFor(); await b.shot('9-talk'); await btn(a, 'Vote now').click();
    for (const p of pages) { await p.locator('.suspects').waitFor(); const s = p.locator('.suspects button', { hasText: spy.who }); await (p === spy ? p.locator('.suspects button').first() : s).click(); }
    await b.getByText(`You caught ${spy.who}!`).waitFor(); await b.shot('10-spy');
    log('Find the Spy: voted and caught');

    await btn(a, 'Leave room').click(); await btn(a, 'End this game').click();
    await a.locator('.kinds button', { hasText: 'Make your own' }).click(); await a.locator('summary').click(); await a.locator('#lines').fill('Sing\nDance\nJoke\nPoem'); await btn(a, 'Start Make your own').click();
    const got = []; for (const p of pages) { got.push(await look(p)); await p.held(); }
    assert.deepEqual(got.sort(), ['Dance', 'Joke', 'Poem', 'Sing']); await btn(a, 'Show all the chits').click(); await b.getByText('Everyone, show your chits').waitFor();
    log('Own chits: every line dealt once');
  },
};
const chosen = process.argv[2] ? [process.argv[2]] : Object.keys(parts);
const results = await Promise.allSettled(chosen.map((k) => parts[k]()));
results.forEach((r, i) => { if (r.status === 'rejected') problems.push(`${chosen[i]}: ${r.reason.stack.slice(0, 900)}`); });
if (problems.length) { console.log('FAIL', problems.join('\n')); process.exitCode = 1; } else console.log('PASS');
await browser.close(); srv.kill();
