// Plays real games in several browser windows. Usage: node scripts/playtest.mjs [server|p2p|relay] [game|match]  (no second argument plays both parts)
import { harmless, launch } from './browser.mjs';
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const mode = process.argv[2] ?? 'server', part = process.argv[3] ?? 'all';
const PORT = 3221 + ({ p2p: 1, relay: 4 }[mode] ?? 0) + (part === 'match' ? 2 : 0), URL_ = `http://localhost:${PORT}`;
mkdirSync('shots', { recursive: true });
const srv = spawn(process.execPath, ['server/index.ts'], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((r) => srv.stdout.once('data', r));
const browser = await launch();
const problems = [];

async function player(name, avatar, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, ...opts });
  await ctx.addInitScript(([n, a, s]) => {
    if (!localStorage.getItem('blotties')) localStorage.setItem('blotties', JSON.stringify({ name: n, avatar: a, clientId: n, volume: 0, server: s }));
  }, [name, avatar, mode === 'server' ? `ws://localhost:${PORT}` : '']);
  // Relay mode blocks every direct route, like two phones on strict networks.
  if (mode === 'relay') await ctx.addInitScript(() => { const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(c) { super({ ...c, iceTransportPolicy: 'relay' }); } }; });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error' && !harmless(m)) problems.push(`${name}: ${m.text()}`); });
  page.on('pageerror', (e) => problems.push(`${name}: ${e}`));
  await page.goto(URL_);
  page.who = name;
  page.shot = (n) => page.screenshot({ path: `shots/${mode}-${n}.png` });
  return page;
}
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const noOverflow = async (p, where) => assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${p.who} overflows on ${where}`);
const pixels = (p) => p.evaluate(() => {
  const c = document.querySelector('canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let h = 0, ink = 0;
  for (let i = 0; i < d.length; i += 4) { const v = (d[i] << 16) | (d[i + 1] << 8) | d[i + 2]; h = (h * 31 + v) | 0; if (v !== 0xffffff) ink++; }
  return { h, ink };
});
/** Waits until every screen shows the same picture, and that it is no longer the old one. */
async function same(ps, label, old, least = 0) {
  let r;
  for (let i = 0; i < 40; i++) { r = await Promise.all(ps.map(pixels)); if (new Set(r.map((x) => x.h)).size === 1 && r[0].h !== old && r[0].ink >= least) return r[0]; await ps[0].waitForTimeout(100); }
  assert.fail(`${label}: drawings differ ${JSON.stringify(r)}`);
}
async function doodle(p) {
  const b = await p.locator('canvas').boundingBox();
  const at = (x, y) => [b.x + b.width * x, b.y + b.height * y];
  const ring = async (cx, cy, r, n = 26) => {
    await p.mouse.move(...at(cx + r, cy)); await p.mouse.down();
    for (let i = 1; i <= n; i++) await p.mouse.move(...at(cx + r * Math.cos((i / n) * 6.35), cy + r * 1.33 * Math.sin((i / n) * 6.35)));
    await p.mouse.up();
  };
  const dot = async (x, y, button = 'left') => { await p.mouse.move(...at(x, y)); await p.mouse.down({ button }); await p.mouse.up({ button }); };
  await p.keyboard.press('2');
  await ring(0.5, 0.5, 0.26);
  await p.getByRole('button', { name: 'Yellow' }).click(); await p.keyboard.press('f'); await dot(0.5, 0.5);
  await p.keyboard.press('b'); await p.getByRole('button', { name: 'Black' }).click(); await p.keyboard.press('4');
  await dot(0.42, 0.42); await dot(0.58, 0.42);
  await p.keyboard.press('2'); await ring(0.5, 0.6, 0.06, 14);
  await p.getByRole('button', { name: 'Sky' }).click(); await p.keyboard.press('f'); await dot(0.05, 0.05);
}

try {
  const t0 = Date.now(), log = (s) => console.log(`${((Date.now() - t0) / 1000).toFixed(1)}s ${s}`);
  const [ann, bob, cal] = await Promise.all([
    player('Ann', { shape: 1, color: 0, eyes: 1, mouth: 1, extra: 5 }),
    player('Bob', { shape: 6, color: 2, eyes: 5, mouth: 4, extra: 1 }),
    player('Cal', { shape: 4, color: 4, eyes: 2, mouth: 0, extra: 7 }, phone),
  ]);
  const all = [ann, bob, cal];
  await ann.shot('1-home'); await cal.shot('1-home-phone');
  for (const p of all) await noOverflow(p, 'home');

  if (part !== 'match') {
  await ann.getByRole('button', { name: 'Create a private room' }).click();
  const code = await ann.locator('.invite output').textContent({ timeout: 25000 });
  log(`room ${code}`);
  await bob.getByLabel('Room code').fill(code.toLowerCase());
  await bob.getByRole('button', { name: 'Join' }).click();
  await bob.getByText('Waiting for Ann').waitFor({ timeout: 25000 });
  if (mode === 'relay') { await bob.getByRole('button', { name: 'Settings' }).click(); await bob.getByText('encrypted relay.').first().waitFor(); await bob.keyboard.press('Escape'); log('joined through the relay'); }
  await ann.getByRole('button', { name: 'Options' }).click(); await ann.getByLabel('Rounds').selectOption('2');
  await ann.getByText('More options').click(); await ann.getByLabel('Your own words').fill('zeppelin, igloo village');
  await ann.waitForTimeout(700); await ann.getByRole('button', { name: 'Done' }).click();
  await bob.getByLabel('Say hello').fill('hi <b>all</b>'); await bob.keyboard.press('Enter');
  await ann.getByText('hi <b>all</b>').waitFor();
  await ann.waitForTimeout(500);
  await ann.shot('2-lobby'); 
  await ann.getByRole('button', { name: 'Start', exact: true }).click();
  log('started');

  // Turn 1: Ann draws, Cal arrives late on a phone and must see the same picture.
  await ann.locator('.choices button').first().waitFor(); await bob.getByText('Ann is choosing').waitFor();
  await ann.shot('3-choose'); await bob.shot('3-wait');
  await ann.locator('.choices button').first().click();
  const word = async (p) => (await p.locator('.known span').textContent()).replace(' + ', ' ');
  let w = await word(ann);
  await doodle(ann);
  const pic = await same([ann, bob], 'live drawing, filled to the edges', undefined, 500000);
  await cal.getByLabel('Room code').fill(code); await cal.getByRole('button', { name: 'Join' }).click();
  await cal.locator('canvas').waitFor({ timeout: 25000 });
  await same([ann, cal], 'late joiner'); log('late joiner sees the drawing');
  await ann.keyboard.press('z'); const undone = await same(all, 'undo', pic.h); assert.ok(undone.ink < pic.ink / 2, 'undo removed the fill');
  await ann.keyboard.press('x'); const blank = await same(all, 'clear', undone.h); assert.equal(blank.ink, 0);
  await ann.keyboard.press('Control+z'); assert.equal((await same(all, 'undo clear', blank.h)).h, undone.h); log('undo and clear agree everywhere');
  await cal.getByRole('button', { name: /^Like/ }).tap(); await ann.getByText('Cal likes the drawing').waitFor();
  const guess = async (p, t) => { await p.locator('#chat').fill(t); await p.locator('.send').click(); };
  await guess(bob, 'is it a lemon'); await guess(cal, w.slice(0, -1) + (w.endsWith('q') ? 'x' : 'q'));
  await cal.getByText('is close!').waitFor();
  await ann.shot('4-draw'); await bob.shot('4-guess'); await cal.shot('4-guess-phone'); await noOverflow(cal, 'table');
  await guess(bob, w); await bob.getByText('You got it').waitFor();
  await guess(bob, `secret ${w}`); await ann.getByText(`secret ${w}`).waitFor();
  assert.equal(await cal.getByText(`secret ${w}`).count(), 0, 'word leaked to a guesser');
  await guess(cal, w);
  await ann.getByText('Everyone guessed it!').waitFor(); await ann.waitForTimeout(400);
  for (const p of all) assert.match(await p.locator('.place').innerText(), /(1st|2nd|3rd)/, `${p.who} can't see their place`);
  const points = (await cal.locator('.players small').allInnerTexts()).map((t) => parseInt(t, 10));
  assert.ok(points.length === 3 && points.every((n) => n > 0), `points ${points}`);
  assert.deepEqual((await cal.locator('.players .rank').allInnerTexts()).map(Number), points.map((n) => 1 + points.filter((m) => m > n).length), 'places match the points'); assert.ok(await cal.locator('.players .rank').first().isVisible(), 'phones show places');
  await ann.shot('5-reveal'); await cal.shot('5-reveal-phone'); log('turn 1 done');
  const [dl] = await Promise.all([ann.waitForEvent('download'), ann.getByRole('button', { name: 'Save drawing' }).click()]);
  assert.match(dl.suggestedFilename(), /^blotties-.*\.png$/);

  // Remaining turns, to the podium.
  for (let turn = 2; turn <= 6; turn++) {
    const drawer = all[(turn - 1) % 3];
    await drawer.locator('.choices button').first().click({ timeout: 12000 });
    w = await word(drawer);
    if (drawer === cal) {
      const b = await cal.locator('canvas').boundingBox();
      await cal.getByRole('button', { name: 'Magenta' }).tap();
      await cal.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
      assert.ok((await same(all, 'touch drawing')).ink > 50);
      if (turn === 3) { await cal.shot('6-draw-phone'); await cal.setViewportSize({ width: 844, height: 390 }); await cal.waitForTimeout(300); await cal.shot('6-draw-landscape'); await noOverflow(cal, 'landscape'); }
    } else if (turn === 2 || turn === 4) { await doodle(drawer); if (turn === 4) { await cal.waitForTimeout(300); await cal.shot('6-guess-landscape'); await cal.setViewportSize({ width: 390, height: 460 }); await cal.waitForTimeout(300); await cal.shot('6-guess-keyboard'); await cal.setViewportSize(phone.viewport); } }
    for (const p of all) if (p !== drawer) await guess(p, w);
    await ann.getByText('Everyone guessed it!').waitFor(); log(`turn ${turn} done`);
  }
  await ann.locator('.podium').waitFor({ timeout: 12000 }); await ann.waitForTimeout(400);
  await ann.shot('7-podium'); await cal.shot('7-podium-phone'); log('podium');
  await ann.getByRole('button', { name: 'Start', exact: true }).waitFor({ timeout: 20000 });
  await cal.shot('8-lobby-phone'); await noOverflow(cal, 'lobby');

  // The owner bans Cal, then leaves.
  await ann.locator('.gang button', { hasText: 'Cal' }).click(); await ann.shot('8-player-menu');
  await ann.getByRole('button', { name: 'Ban from room' }).click();
  await cal.getByText('You were banned from this room.').waitFor();
  await cal.getByLabel('Room code').fill(code); await cal.getByRole('button', { name: 'Join' }).click();
  await cal.getByText('You were banned from this room.').waitFor({ timeout: 20000 });
  await ann.getByRole('button', { name: 'Leave', exact: true }).click(); await ann.locator('.btn.danger').click();
  if (mode !== 'server') await bob.getByText('The host closed the room.').waitFor({ timeout: 15000 });
  else { await bob.getByText('needs 1 more player').waitFor(); await bob.getByRole('button', { name: 'Leave', exact: true }).click(); await bob.locator('.btn.danger').click(); }
  await cal.getByLabel('Room code').fill('ZZZZZ9'); await cal.getByRole('button', { name: 'Join' }).click();
  await cal.getByText('No room found with the code ZZZZZ9.').waitFor({ timeout: 40000 }); log('ban, leave and bad code handled');

  }
  if (part !== 'game') {
  // Two strangers press play and end up together.
  const lang = { p2p: 'pt', relay: 'it' }[mode] ?? 'en';
  for (const p of [ann, bob]) { await p.getByRole('button', { name: 'Settings' }).click(); await p.getByLabel('Word language').selectOption(lang); await p.getByRole('button', { name: 'Close' }).click(); }
  await ann.getByRole('button', { name: 'Play with anyone' }).click();
  await ann.getByText('Waiting for one more player').waitFor({ timeout: 40000 });
  await bob.getByRole('button', { name: 'Play with anyone' }).click();
  await bob.locator('.canvas').waitFor({ timeout: 40000 }); await ann.locator('.canvas').waitFor(); log('public match started');
  if (mode === 'p2p') {
    await ann.close();
    await bob.getByText('Waiting for one more player').waitFor({ timeout: 90000 }); log('host vanished, guest found a new room');
  }
  await bob.getByRole('button', { name: /Leave/ }).click(); await bob.locator('.btn.danger').click();
  await bob.getByRole('button', { name: 'Settings' }).click(); await bob.waitForTimeout(200); await bob.shot('9-settings');
  }
  assert.deepEqual(problems, []);
  console.log('PASS');
} catch (e) { console.log('FAIL', e.message, problems); process.exitCode = 1; for (const [i, c] of browser.contexts().entries()) for (const p of c.pages()) await p.screenshot({ path: `shots/${mode}-${part}-fail-${i}.png` }).catch(() => {}); }
finally { await browser.close(); srv.kill(); }
