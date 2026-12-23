// Optional dedicated server: always-on rooms, public matchmaking, and the web version of the game.
import { createServer } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { Room } from '../src/shared/engine.ts';
import type { Lang, ServerMsg } from '../src/shared/types.ts';
import { WORDS } from '../src/shared/words/index.ts';

const PORT = Number(process.env.PORT ?? 3111);
const DIST = fileURLToPath(new URL('../dist', import.meta.url));
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.woff2': 'font/woff2', '.woff': 'font/woff', '.webmanifest': 'application/manifest+json',
};
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_ROOMS = 2000;
const MAX_SOCKETS = 5000;

const rooms = new Set<Room>();
const sockets = new Map<string, WebSocket>();
const say = (ws: WebSocket, m: ServerMsg) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };

function newRoom(isPublic: boolean, lang: Lang): Room | null {
  if (rooms.size >= MAX_ROOMS) return null;
  let code = 'PUBLIC';
  if (!isPublic) do { code = [...randomBytes(6)].map((b) => ALPHABET[b % 32]).join(''); } while ([...rooms].some((r) => r.code === code));
  const room = new Room({
    code, isPublic, settings: { lang },
    send: (to, m) => { const ws = sockets.get(to); if (ws) say(ws, m); },
    onDrop: (id) => sockets.get(id)?.close(),
  });
  rooms.add(room);
  return room;
}

const http = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    const file = normalize(join(DIST, path === '/' ? 'index.html' : path));
    if (!file.startsWith(DIST + sep)) throw new Error('outside');
    const body = await readFile(file);
    res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' });
    res.end(body);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
  }
});

const wss = new WebSocketServer({ server: http, maxPayload: 128 * 1024 });
wss.on('connection', (ws) => {
  if (sockets.size >= MAX_SOCKETS) return ws.close();
  const id = randomUUID();
  let room: Room | null = null, seen = Date.now(), budget = 200;
  sockets.set(id, ws);
  const beat = setInterval(() => {
    budget = 200;
    if (Date.now() - seen > 75000) ws.terminate(); else say(ws, { t: 'ping' });
  }, 5000);

  ws.on('message', (raw) => {
    seen = Date.now();
    if (--budget < 0) return;
    let m: any;
    try { m = JSON.parse(String(raw)); } catch { return; }
    if (!m || typeof m !== 'object' || m.t === 'ping') return;
    // One bad message must never take every other room down with it.
    if (room) { try { room.handle(id, m); } catch (e) { console.error('Dropped a player after a bad message:', e); ws.close(); } return; }
    if (m.t !== 'enter' || !m.intent || !m.hello) return;
    const lang: Lang = Object.hasOwn(WORDS, String(m.intent.lang)) ? m.intent.lang : 'en';
    let target: Room | null | undefined;
    if (m.intent.mode === 'join') {
      target = [...rooms].find((r) => !r.isPublic && r.code === m.intent.code);
      if (!target) { say(ws, { t: 'bye', reason: `No room found with the code ${String(m.intent.code).slice(0, 6)}.` }); return ws.close(); }
    } else if (m.intent.mode === 'quick') {
      target = [...rooms].filter((r) => r.isPublic && r.settings.lang === lang && !r.full).sort((a, b) => b.size - a.size)[0] ?? newRoom(true, lang);
    } else target = newRoom(false, lang);
    if (!target) { say(ws, { t: 'bye', reason: 'The server is full right now.' }); return ws.close(); }
    let err: string | null;
    try { err = target.join(id, m.hello); } catch { err = 'That did not work. Try again.'; }
    if (err) { say(ws, { t: 'bye', reason: err }); return ws.close(); }
    room = target;
  });
  ws.on('error', () => {});
  ws.on('close', () => {
    clearInterval(beat);
    sockets.delete(id);
    if (!room) return;
    room.leave(id, 'left', seen);
    if (!room.size) { room.dispose(); rooms.delete(room); }
  });
});

http.listen(PORT, () => console.log(`Blotties server on http://localhost:${PORT}`));
