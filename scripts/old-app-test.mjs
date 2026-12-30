// Players still on 1.0.3 in a room with the new version, and the other way round. Builds 1.0.3 from its tag first.
import { chromium } from 'playwright-core';
import { execSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import assert from 'node:assert/strict';
const OLD = 'shots/v1.0.3';
if (!existsSync(`${OLD}/dist/index.html`)) {
  mkdirSync(OLD, { recursive: true });
  execSync(`git archive -o ${OLD}/src.tar v1.0.3 index.html vite.config.ts src server public package.json tsconfig.json`);
  execSync('tar -xf src.tar', { cwd: OLD });
  execSync('npx vite build', { cwd: OLD, stdio: 'ignore' });
}
const serve = async (dir, port) => { const s = spawn(process.execPath, [`${dir}/server/index.ts`], { env: { ...process.env, PORT: String(port) }, stdio: ['ignore', 'pipe', 'inherit'] }); await new Promise((r) => s.stdout.once('data', r)); return s; };
const NEW = 3295, WAS = 3296;
const servers = [await serve('.', NEW), await serve(OLD, WAS)];
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const problems = [];
async function open(name, page, server) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 800 } });
  await ctx.addInitScript(([name, server]) => localStorage.setItem('blotties', JSON.stringify({ name, clientId: name, volume: 0, server })), [name, `ws://localhost:${server}`]);
  const p = await ctx.newPage(); p.setDefaultTimeout(12000);
  p.on('pageerror', (e) => problems.push(`${name}: ${e}`));
  await p.goto(`http://localhost:${page}`);
  return p;
}
const btn = (p, name) => p.getByRole('button', { name });
const create = async (p) => { await btn(p, 'Create a private room').click(); return p.locator('output').textContent(); };
const join = async (p, code) => { await p.locator('#code').fill(code); await p.getByRole('button', { name: 'Join', exact: true }).click(); await p.locator('.lobby').waitFor(); };
const drawOne = async (artist, guesser) => {
  await artist.locator('.choices button').first().click(); const word = (await artist.locator('.known span').textContent()).trim();
  await guesser.locator('#chat').fill(word); await guesser.locator('#chat').press('Enter'); await guesser.locator('.k-correct').waitFor();
};
try {
  // A new room, with someone on the old app in it.
  const [a, b, o] = await Promise.all([open('Asha', NEW, NEW), open('Ravi', NEW, NEW), open('Dadi', WAS, NEW)]);
  const code = await create(a); await join(b, code); await join(o, code);
  await o.getByText('too old for').waitFor(); await a.getByText('Needs update').waitFor();
  await btn(a, 'Change game').click(); await a.locator('.pick', { hasText: 'Letter Dash' }).click(); await a.getByText('Dadi needs the new Blotties').waitFor();
  await a.getByRole('button', { name: 'Start', exact: true }).click(); await b.locator('.letter').waitFor();
  await o.locator('output', { hasText: 'UPDATEAPP' }).waitFor(); await o.getByText('Asha started Letter Dash').waitFor();
  await o.screenshot({ path: 'shots/old-waits.png' });
  await o.locator('#chat').fill('what is happening'); await o.locator('#chat').press('Enter'); await b.locator('.frame .chatbtn.news').waitFor();
  await btn(a, 'Leave room').click(); await btn(a, 'End this game').click();
  await o.locator('output', { hasText: code }).waitFor();
  await btn(a, 'Change game').click(); await a.locator('.pick', { hasText: 'Draw and Guess' }).click(); await a.getByRole('button', { name: 'Start', exact: true }).click(); await drawOne(a, o);
  // The other way: the old server runs the room.
  const [h, n] = await Promise.all([open('Hari', WAS, WAS), open('Nila', NEW, WAS)]);
  await join(n, await create(h));
  await n.getByText('Hari has an older Blotties').waitFor(); assert.equal(await btn(n, 'Ask for another game').count(), 0);
  await n.screenshot({ path: 'shots/old-host.png' });
  await btn(h, 'Start game').click(); await drawOne(h, n);
  assert.deepEqual(problems, []);
  console.log('PASS: 1.0.3 and the new version share rooms, both ways');
} catch (e) { console.log('FAIL', e.stack.slice(0, 1200), problems); process.exitCode = 1; }
finally { await browser.close(); for (const s of servers) s.kill(); }
