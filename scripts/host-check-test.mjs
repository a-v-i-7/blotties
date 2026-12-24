// Does "Check my connection" give the right advice on each kind of network? Uses two pretend address servers.
// Usage: node scripts/host-check-test.mjs [folder with a built game]
import { chromium } from 'playwright-core';
import { createServer } from 'node:http';
import dgram from 'node:dgram';
import { networkInterfaces } from 'node:os';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import assert from 'node:assert/strict';

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const web = createServer(async (q, r) => {
  const p = q.url.split('?')[0];
  try { const b = await readFile(join(process.argv[2] ?? 'dist', p === '/' ? 'index.html' : p)); r.writeHead(200, { 'content-type': types[extname(p) || '.html'] ?? 'application/octet-stream' }).end(b); } catch { r.writeHead(404).end(); }
}).listen(0);
const here = Object.values(networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal).address;
/** Answers every question with the made-up address 203.0.113.7 and the port that `door` returns. */
async function stun(door) {
  const s = dgram.createSocket('udp4');
  s.on('message', (m, from) => {
    const port = door(from.port); if (!port || m.readUInt16BE(0) !== 1) return;
    const a = Buffer.alloc(12); a.writeUInt16BE(0x20, 0); a.writeUInt16BE(8, 2); a[5] = 1; a.writeUInt16BE(port ^ 0x2112, 6);
    [203, 0, 113, 7].forEach((v, i) => { a[8 + i] = v ^ [0x21, 0x12, 0xa4, 0x42][i]; });
    const h = Buffer.from(m.subarray(0, 20)); h.writeUInt16BE(0x101, 0); h.writeUInt16BE(12, 2);
    s.send(Buffer.concat([h, a]), from.port, from.address);
  });
  await new Promise((r) => s.bind(0, '0.0.0.0', r));
  return s;
}
const same = (p) => p, other = (p) => (p > 40000 ? p - 5000 : p + 5000), silent = () => 0;
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
let bad = 0;
await Promise.all([
  ['both servers see the same door', same, same, /Direct connections: working/, /Good host/],
  ['a new door for every destination', same, other, /Direct connections: unreliable/, /Better to join than to host: this network often/],
  ['one server silent', same, silent, /Direct connections: working/, /You can host and join from here/],
  ['no answer at all', silent, silent, /Direct connections: blocked/, /Better to join than to host: this network blocks/],
].map(async ([what, one, two, direct, advice]) => {
  const servers = await Promise.all([stun(one), stun(two)]), urls = servers.map((s) => `stun:${here}:${s.address().port}`);
  const page = await (await browser.newContext()).newPage();
  await page.addInitScript((urls) => { const R = RTCPeerConnection; window.RTCPeerConnection = class extends R { constructor(c) { super({ ...c, iceServers: (c?.iceServers ?? []).map((s) => ({ urls: [s.urls].flat().map((u) => (/google/.test(u) ? urls[0] : urls[1])) })) }); } }; }, urls);
  await page.goto(`http://localhost:${web.address().port}`);
  await page.getByRole('button', { name: 'Settings' }).first().click();
  await page.getByRole('button', { name: 'Check my connection' }).click();
  await page.locator('.check [role=status]').waitFor({ timeout: 25000 });
  const said = (await page.locator('.check [role=status]').innerText()).replace(/\s+/g, ' ');
  try { assert.match(said, direct); assert.match(said, advice); console.log(`ok    ${what}: ${said}`); } catch { bad++; console.log(`WRONG ${what}: ${said}`); }
  if (what.startsWith('a new')) await page.locator('dialog[open]').screenshot({ path: 'shots/host-check.png' });
  for (const s of servers) s.close();
}));
await browser.close(); console.log(bad ? 'FAIL' : 'PASS'); process.exit(bad ? 1 : 0);
