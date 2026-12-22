import Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import { Room } from '../shared/engine.ts';
import type { ClientMsg, Lang, ServerMsg } from '../shared/types.ts';
import { PING_MS, SILENCE_MS, makeCode } from './session.ts';
import type { Handlers, Intent, Profile, Session } from './session.ts';

// Players connect straight to whoever opened the room. The PeerJS broker only introduces them.
const PREFIX = 'blotties-v1';
const roomPeer = (code: string) => `${PREFIX}-room-${code}`;
const publicPeer = (lang: Lang, slot: number) => `${PREFIX}-open-${lang}-${slot}`;
const PUBLIC_SLOTS = 4;
const ME = 'host';
// These only help players find a direct route. There is no relay, so very strict networks need a Blotties server.
const OPTIONS = { debug: 0, config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };

class NetError extends Error {
  type: string;
  constructor(type: string, message: string) { super(message); this.type = type; }
}

function openPeer(id?: string): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, OPTIONS) : new Peer(OPTIONS);
    const timer = setTimeout(() => fail('timeout', "Couldn't reach the matchmaking service. Check your internet connection."), 15000);
    const fail = (type: string, message: string) => { clearTimeout(timer); peer.destroy(); reject(new NetError(type, message)); };
    peer.once('open', () => { clearTimeout(timer); peer.removeAllListeners('error'); peer.on('error', () => {}); resolve(peer); });
    peer.on('error', (e) => fail(e.type, e.type === 'unavailable-id' ? 'That room is taken.' : "Couldn't reach the matchmaking service. Check your internet connection."));
  });
}

type Found = { conn: DataConnection; players: number; max: number };

/** Tries a room address. Null means nobody is hosting there; 'blocked' means someone is, but we can't get through. */
function probe(peer: Peer, target: string, ms: number): Promise<Found | 'blocked' | null> {
  return new Promise((resolve) => {
    const conn = peer.connect(target, { reliable: true, serialization: 'json' });
    const done = (v: Found | 'blocked' | null) => {
      clearTimeout(timer);
      peer.off('error', onError);
      conn.off('data', onData);
      if (!v || v === 'blocked') conn.close();
      resolve(v);
    };
    const timer = setTimeout(() => done('blocked'), ms);
    const onError = (e: Error) => { if (e.message.includes(target)) done(null); };
    const onData = (raw: unknown) => {
      const m = raw as ServerMsg;
      if (m?.t === 'info') done({ conn, players: m.players, max: m.max });
    };
    peer.on('error', onError);
    conn.on('data', onData);
  });
}

async function host(peerId: string, code: string, isPublic: boolean, lang: Lang, profile: Profile, h: Handlers): Promise<Session> {
  const peer = await openPeer(peerId);
  const guests = new Map<string, { conn: DataConnection; seen: number; joined: boolean }>();
  let closed = false;

  const sendTo = (to: string, msg: ServerMsg) => {
    if (to === ME) { queueMicrotask(() => { if (!closed) h.onMessage(msg); }); return; }
    const g = guests.get(to);
    if (g?.conn.open) g.conn.send(msg);
  };
  const drop = (id: string) => {
    const g = guests.get(id);
    if (!g) return;
    guests.delete(id);
    room.leave(id);
    // Give a goodbye message time to leave before hanging up.
    setTimeout(() => g.conn.close(), 500);
  };
  const room = new Room({ code, isPublic, settings: { lang }, hostId: ME, send: sendTo, onDrop: drop });

  peer.on('connection', (conn) => {
    const id = conn.connectionId;
    conn.on('open', () => {
      guests.set(id, { conn, seen: Date.now(), joined: false });
      conn.send({ t: 'info', players: room.size, max: room.settings.maxPlayers } satisfies ServerMsg);
    });
    conn.on('data', (raw) => {
      const g = guests.get(id), m = raw as ClientMsg;
      if (!g || !m || typeof m !== 'object') return;
      g.seen = Date.now();
      if (m.t === 'hello') {
        const err = room.join(id, m);
        if (err) { sendTo(id, { t: 'bye', reason: err }); drop(id); } else g.joined = true;
      } else if (m.t !== 'ping' && g.joined) room.handle(id, m);
    });
    conn.on('close', () => drop(id));
    conn.on('error', () => drop(id));
  });
  // Losing the broker does not affect players already here, but new ones need it.
  let retry: ReturnType<typeof setTimeout> | undefined;
  peer.on('disconnected', () => {
    if (!closed) retry = setTimeout(() => { if (!closed && !peer.destroyed) peer.reconnect(); }, 3000);
  });

  const beat = setInterval(() => {
    for (const [id, g] of guests) {
      if (Date.now() - g.seen > SILENCE_MS) drop(id); else sendTo(id, { t: 'ping' });
    }
  }, PING_MS);

  const close = () => {
    if (closed) return;
    for (const id of guests.keys()) sendTo(id, { t: 'bye', reason: 'The host closed the room.' });
    closed = true;
    clearInterval(beat);
    clearTimeout(retry);
    removeEventListener('pagehide', close);
    room.dispose();
    setTimeout(() => peer.destroy(), 300);
  };
  addEventListener('pagehide', close);
  room.join(ME, profile);
  return { hosting: true, send: (m) => room.handle(ME, m), close };
}

function guest(peer: Peer, found: Found, profile: Profile, h: Handlers): Session {
  const { conn } = found;
  let over = false, seen = Date.now();
  const finish = (reason: string | null) => {
    if (over) return;
    over = true;
    clearInterval(beat);
    removeEventListener('pagehide', close);
    setTimeout(() => peer.destroy(), 200);
    if (reason) h.onLost(reason);
  };
  const close = () => { conn.close(); finish(null); };
  conn.on('data', (raw) => {
    if (over) return;
    seen = Date.now();
    const m = raw as ServerMsg;
    if (m.t === 'bye') finish(m.reason); else if (m.t !== 'ping') h.onMessage(m);
  });
  conn.on('close', () => finish('Lost the connection to the host.'));
  const beat = setInterval(() => {
    if (Date.now() - seen > SILENCE_MS) return finish('Lost the connection to the host.');
    if (conn.open) conn.send({ t: 'ping' } satisfies ClientMsg);
  }, PING_MS);
  addEventListener('pagehide', close);
  conn.send({ t: 'hello', ...profile } satisfies ClientMsg);
  return { hosting: false, close, send: (m) => { if (conn.open) conn.send(m); } };
}

async function quick(lang: Lang, profile: Profile, h: Handlers): Promise<Session> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const peer = await openPeer();
    const slots = Array.from({ length: PUBLIC_SLOTS }, (_, i) => i);
    const found = await Promise.all(slots.map((s) => probe(peer, publicPeer(lang, s), 7000)));
    const open = found.filter((f): f is Found => !!f && f !== 'blocked' && f.players < f.max).sort((a, b) => b.players - a.players);
    for (const f of found) if (f && f !== 'blocked' && f !== open[0]) f.conn.close();
    if (open[0]) return guest(peer, open[0], profile, h);
    peer.destroy();
    // Nobody is waiting, so open a public room at the first free address.
    for (const s of slots) {
      if (found[s]) continue;
      try { return await host(publicPeer(lang, s), 'PUBLIC', true, lang, profile, h); } catch (e) {
        if (!(e instanceof NetError) || e.type !== 'unavailable-id') throw e;
        // Someone else claimed it a moment ago: look again and join them.
        break;
      }
    }
  }
  throw new Error('Public rooms are busy right now. Try again in a minute, or create a private room.');
}

export async function connectP2P(intent: Intent, profile: Profile, h: Handlers): Promise<Session> {
  if (intent.mode === 'quick') return quick(intent.lang, profile, h);
  if (intent.mode === 'create') {
    const code = makeCode();
    return host(roomPeer(code), code, false, intent.lang, profile, h);
  }
  const peer = await openPeer();
  const found = await probe(peer, roomPeer(intent.code), 15000);
  if (!found || found === 'blocked') {
    peer.destroy();
    throw new Error(found
      ? "That room exists, but your network and the host's won't connect directly. Try another network, such as mobile data, or use a game server (see Settings)."
      : `No room found with the code ${intent.code}.`);
  }
  return guest(peer, found, profile, h);
}
