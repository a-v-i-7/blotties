// A dishonest player tries to take over a room hosted in a browser. Usage: node scripts/attack-test.mjs [folder with a built game]
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';

const dir = process.argv[2] ?? 'dist';
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const web = createServer(async (q, r) => {
  const p = q.url.split('?')[0];
  if (p === '/attacker') return r.writeHead(200, { 'content-type': 'text/html' }).end('<!doctype html>');
  try { const b = await readFile(join(dir, p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); }
}).listen(0);
const base = `http://localhost:${web.address().port}`;
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const page = async (path = '/') => { const p = await (await browser.newContext()).newPage(); await p.goto(base + path); return p; };
let code = 1;
try {
  const [host, friend, bad] = [await page(), await page(), await page('/attacker')];
  await host.getByLabel('Your name').fill('RealHost'); await host.getByRole('button', { name: 'Create a private room' }).click();
  const room = await host.locator('.invite output').textContent({ timeout: 25000 });
  await friend.getByLabel('Your name').fill('Friend'); await friend.getByLabel('Room code').fill(room); await friend.getByRole('button', { name: 'Join' }).click();
  await friend.getByText('Waiting for RealHost').waitFor({ timeout: 25000 });
  await bad.addScriptTag({ path: 'node_modules/peerjs/dist/peerjs.min.js' });
  const saw = await bad.evaluate(async (target) => {
    const peer = new window.Peer({ debug: 0 }); await new Promise((r) => peer.on('open', r));
    const got = [];
    const c = peer.connect(target, { reliable: true, serialization: 'json', connectionId: 'host' });
    c.on('data', (m) => got.push(m)); await new Promise((r) => c.on('open', r));
    c.send({ t: 'hello', name: 'Mallory', avatar: {}, clientId: 'm' }); await new Promise((r) => setTimeout(r, 800));
    c.send({ t: 'chat', text: 'I am the host now' });
    c.send({ t: 'settings', settings: { rounds: 9 } });
    const state = got.filter((m) => m.t === 'state').at(-1)?.s;
    for (const p of state?.players ?? []) if (p.name === 'Friend') c.send({ t: 'kick', id: p.id, ban: true });
    await new Promise((r) => setTimeout(r, 1200));
    const joinedAs = got.filter((m) => m.t === 'state').at(-1)?.s;
    c.close(); await new Promise((r) => setTimeout(r, 1500));
    return joinedAs?.players.find((p) => p.id === joinedAs.you)?.name;
  }, `blotties-v1-room-${room}`);
  const text = await host.locator('main').innerText();
  const checks = {
    'attacker only gets their own seat': saw === 'Mallory',
    'attacker cannot speak as the host': !/RealHost I am the host now/.test(text.replace(/\s+/g, ' ')),
    'their chat carries their own name': /Mallory I am the host now/.test(text.replace(/\s+/g, ' ')),
    'settings are unchanged': (await friend.locator('main').innerText()).replace(/\s+/g, ' ').includes('3 rounds'),
    'friend was not banned': await friend.getByText('Waiting for RealHost').isVisible(),
    'host is still in the room': await host.getByRole('button', { name: 'Start', exact: true }).isEnabled(),
  };
  for (const [k, ok] of Object.entries(checks)) console.log(ok ? 'ok  ' : 'BAD ', k);
  assert.ok(Object.values(checks).every(Boolean), 'the room can be attacked');
  console.log('PASS'); code = 0;
} catch (e) { console.log('FAIL', e.message.split('\n')[0]); }
await browser.close(); web.close(); process.exit(code);
