import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { WebSocket } from 'ws';

const port = 3900 + (process.pid % 90);
const root = fileURLToPath(new URL('..', import.meta.url));
const proc = spawn(process.execPath, ['server/index.ts'], { cwd: root, env: { ...process.env, PORT: String(port) } });
after(() => { proc.kill(); });
await new Promise<void>((ok, no) => { proc.stdout.once('data', () => ok()); proc.once('exit', () => no(new Error('server exited'))); });

function client(name: string, intent: object) {
  const ws = new WebSocket(`ws://localhost:${port}`), msgs: any[] = [];
  ws.on('open', () => ws.send(JSON.stringify({ t: 'enter', intent, hello: { t: 'hello', name, avatar: {}, clientId: name } })));
  ws.on('message', (d) => msgs.push(JSON.parse(String(d))));
  const until = async (fn: (m: any) => boolean) => {
    for (let i = 0; i < 200; i++) { const m = msgs.findLast(fn); if (m) return m; await new Promise((r) => setTimeout(r, 10)); }
    throw new Error(`${name} timed out; got ${JSON.stringify(msgs).slice(0, 300)}`);
  };
  return { until, send: (m: object) => ws.send(JSON.stringify(m)), raw: (s: string) => ws.send(s), close: () => ws.close() };
}

test('private rooms by code, bad codes, and junk input', async () => {
  const a = client('ann', { mode: 'create', lang: 'fr' });
  const { s } = await a.until((m) => m.t === 'state');
  assert.match(s.code, /^[A-Z2-9]{6}$/);
  assert.equal(s.settings.lang, 'fr');
  const b = client('bob', { mode: 'join', code: s.code });
  await a.until((m) => m.t === 'state' && m.s.players.length === 2);
  b.raw('not json'); b.raw('null'); b.raw('{"t":"ops","ops":7}'); b.raw('{"t":"settings"}');
  a.send({ t: 'start' });
  await b.until((m) => m.t === 'state' && m.s.phase === 'choosing');
  const x = client('eve', { mode: 'join', code: 'ZZZZZZ' });
  assert.match((await x.until((m) => m.t === 'bye')).reason, /No room/);
  b.close();
  await a.until((m) => m.t === 'state' && m.s.players.length === 1 && m.s.phase === 'lobby');
  a.close();
});

test('quick play puts strangers together by language', async () => {
  const a = client('ann', { mode: 'quick', lang: 'de' }), first = await a.until((m) => m.t === 'state');
  assert.ok(first.s.isPublic);
  const c = client('cat', { mode: 'quick', lang: 'it' });
  await c.until((m) => m.t === 'state' && m.s.players.length === 1);
  const b = client('bob', { mode: 'quick', lang: 'de' });
  await b.until((m) => m.t === 'state' && m.s.players.length === 2);
  for (const x of [a, b, c]) x.close();
});

test('one malicious player cannot bring the server down', async () => {
  const other = client('ann', { mode: 'create', lang: 'en' });
  await other.until((m) => m.t === 'state');
  const a = client('mallory', { mode: 'create', lang: 'en' });
  const { s } = await a.until((m) => m.t === 'state');
  const b = client('accomplice', { mode: 'join', code: s.code });
  await a.until((m) => m.t === 'state' && m.s.players.length === 2);
  a.send({ t: 'start' });
  await a.until((m) => m.t === 'state' && m.s.phase === 'choosing');
  for (const i of ['length', 'map', -1, null]) { a.send({ t: 'pick', i }); b.send({ t: 'pick', i }); }
  a.send({ t: 'pick', i: 0 });
  await a.until((m) => m.t === 'state' && m.s.phase === 'drawing');
  other.send({ t: 'chat', text: 'still here' });
  await other.until((m) => m.t === 'chat' && m.m.text === 'still here');
  assert.equal(proc.exitCode, null);
  for (const x of [a, b, other]) x.close();
});
