import Peer from 'peerjs';
import type { DataConnection } from 'peerjs';
import { cleanServerMsg } from '../shared/clean.ts';
import { Room } from '../shared/engine.ts';
import type { ClientMsg, Lang, ServerMsg } from '../shared/types.ts';
import { BROKERS, canReach, knock, listen, onNetworkChange } from './relay.ts';
import type { Link } from './relay.ts';
import { PING_MS, SILENCE_MS, makeCode } from './session.ts';
import type { Handlers, Intent, Profile, Session } from './session.ts';

// Players connect straight to whoever opened the room, introduced by the PeerJS broker.
// When two networks refuse to talk directly, the encrypted relay carries the same messages instead.
const PREFIX = 'blotties-v1';
const roomPeer = (code: string) => `${PREFIX}-room-${code}`;
const publicPeer = (lang: Lang, slot: number) => `${PREFIX}-open-${lang}-${slot}`;
const PUBLIC_SLOTS = 4;
const ME = 'host';
/** Connections allowed beyond the seats in the room, for people still looking. */
const SPARE_LINKS = 10;
const LOOKING_MS = 30000;
/** Far more than a fast artist sends in one PING_MS. */
const MAX_GUEST_MSGS = 600;
/** A late joiner gets the whole drawing at once, so hosts may send more. */
const MAX_HOST_MSGS = 3000;
const OPTIONS = { debug: 0, config: { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] } };
const NO_INTERNET = "Couldn't reach the matchmaking service. Check your internet connection.";

class NetError extends Error {
  type: string;
  constructor(type: string, message: string) { super(message); this.type = type; }
}

function openPeer(id?: string): Promise<Peer> {
  return new Promise((resolve, reject) => {
    const peer = id ? new Peer(id, OPTIONS) : new Peer(OPTIONS);
    const timer = setTimeout(() => fail('timeout', NO_INTERNET), 15000);
    const fail = (type: string, message: string) => { clearTimeout(timer); peer.destroy(); reject(new NetError(type, message)); };
    peer.once('open', () => { clearTimeout(timer); peer.removeAllListeners('error'); peer.on('error', () => {}); resolve(peer); });
    peer.on('error', (e) => fail(e.type, e.type === 'unavailable-id' ? 'That room is taken.' : NO_INTERNET));
  });
}

function directLink(conn: DataConnection): Link {
  const link: Link = {
    id: conn.connectionId, route: 'direct', get open() { return conn.open; }, ondata: null, onclose: null,
    send: (m) => { if (conn.open) conn.send(m); }, close: () => conn.close(),
  };
  conn.on('data', (m) => link.ondata?.(m));
  conn.on('close', () => link.onclose?.());
  conn.on('error', () => link.onclose?.());
  return link;
}

type Found = { link: Link; players: number; max: number };
/** Null means nobody is hosting there. 'blocked' means someone is, but we can't get through. 'norelay' means our own network blocks the relay too. */
type Answer = Found | 'blocked' | 'norelay' | null;
const isFound = (a: Answer | undefined): a is Found => !!a && typeof a === 'object';
const sleep = (ms: number) => new Promise<undefined>((r) => { setTimeout(() => r(undefined), ms); });

/** The host introduces the room as soon as a link opens. */
function greeting(link: Link, ms: number): Promise<Found | null> {
  return new Promise((resolve) => {
    const done = (v: Found | null) => { clearTimeout(timer); link.ondata = null; link.onclose = null; resolve(v); };
    const timer = setTimeout(() => { done(null); link.close(); }, ms);
    link.onclose = () => done(null);
    link.ondata = (raw) => { const m = cleanServerMsg(raw); if (m?.t === 'info') done({ link, players: m.players, max: m.max }); };
  });
}

function probeDirect(peer: Peer, target: string, ms: number): Promise<Answer> {
  return new Promise((resolve) => {
    const conn = peer.connect(target, { reliable: true, serialization: 'json' });
    const onError = (e: Error) => { if (e.message.includes(target)) { peer.off('error', onError); resolve(null); } };
    peer.on('error', onError);
    void greeting(directLink(conn), ms).then((f) => { peer.off('error', onError); if (!f) conn.close(); resolve(f ?? 'blocked'); });
  });
}

/** Tries the direct route first, and brings in the relay if that is slow or blocked. */
async function reach(peer: Peer | null, target: string, o: { direct: number; relay: number; checkRelayIfMissing?: boolean; onSlow?: () => void }): Promise<Answer> {
  const direct: Promise<Answer> = peer ? probeDirect(peer, target, o.direct + o.relay) : Promise.resolve('blocked');
  const early = await Promise.race([direct, sleep(o.direct)]);
  if (isFound(early) || (early === null && !o.checkRelayIfMissing)) return early;
  if (early !== null) o.onSlow?.();
  const door = knock(target, early === null ? 4000 : o.relay);
  const relay: Promise<Answer> = door.link.then((l) => (l ? greeting(l, 8000) : null));
  let winner: Found | null = null;
  const take = (a: Answer) => { if (!isFound(a)) return; if (winner) a.link.close(); else winner = a; };
  await new Promise<void>((r) => {
    let left = 2;
    for (const p of [direct, relay]) void p.then((a) => { take(a); if (winner || !--left) r(); });
  });
  door.cancel();
  return winner ?? (early === null ? null : door.reached() ? 'blocked' : 'norelay');
}

async function host(peerId: string, code: string, isPublic: boolean, lang: Lang, profile: Profile, h: Handlers): Promise<Session> {
  const peer = await openPeer(peerId);
  const guests = new Map<string, { link: Link; since: number; seen: number; joined: boolean; sent: number }>();
  let opening = 0;
  let closed = false;

  const sendTo = (to: string, msg: ServerMsg) => {
    if (to === ME) { queueMicrotask(() => { if (!closed) h.onMessage(msg); }); return; }
    guests.get(to)?.link.send(msg);
  };
  const drop = (id: string) => {
    const g = guests.get(id);
    if (!g) return;
    guests.delete(id);
    room.leave(id, 'left', g.seen);
    // Give a goodbye message time to leave before hanging up.
    setTimeout(() => g.link.close(), 500);
  };
  const room = new Room({ code, isPublic, settings: { lang }, hostId: ME, send: sendTo, onDrop: drop });

  const accept = (link: Link) => {
    if (closed || guests.size >= room.settings.maxPlayers + SPARE_LINKS) return link.close();
    // Never use an id the other side chose: it could name the host or another player.
    const id = crypto.randomUUID();
    guests.set(id, { link, since: Date.now(), seen: Date.now(), joined: false, sent: 0 });
    link.ondata = (raw) => {
      const g = guests.get(id), m = raw as ClientMsg;
      if (!g || !m || typeof m !== 'object') return;
      g.seen = Date.now();
      if (++g.sent > MAX_GUEST_MSGS) return drop(id);
      if (m.t === 'hello') {
        if (g.joined) return;
        const err = room.join(id, m);
        if (err) { sendTo(id, { t: 'bye', reason: err }); drop(id); } else g.joined = true;
      } else if (m.t !== 'ping' && g.joined) room.handle(id, m);
    };
    link.onclose = () => drop(id);
    link.send({ t: 'info', players: room.size, max: room.settings.maxPlayers } satisfies ServerMsg);
  };
  peer.on('connection', (conn) => {
    if (closed || opening >= SPARE_LINKS) return conn.close();
    opening++;
    let waiting = true;
    const settled = () => { if (waiting) { waiting = false; opening--; clearTimeout(timer); } };
    const timer = setTimeout(() => { settled(); conn.close(); }, LOOKING_MS);
    conn.on('open', () => { if (waiting) { settled(); accept(directLink(conn)); } });
    conn.on('close', settled);
    conn.on('error', settled);
  });
  const stopRelay = listen(peerId, accept);

  // Losing the broker does not affect players already here, but new ones need it.
  let retry: ReturnType<typeof setTimeout> | undefined;
  const rejoinBroker = () => { if (!closed && !peer.destroyed && peer.disconnected) peer.reconnect(); };
  peer.on('disconnected', () => { if (!closed) { clearTimeout(retry); retry = setTimeout(rejoinBroker, 3000); } });

  // After a phone sleeps or changes network, its line to the broker may be dead without showing it. Dial in again.
  let refreshed = Date.now();
  const stopWatching = onNetworkChange(() => {
    if (closed || peer.destroyed || Date.now() - refreshed < 5000) return;
    refreshed = Date.now();
    if (!peer.disconnected) peer.disconnect();
    clearTimeout(retry);
    retry = setTimeout(rejoinBroker, 300);
  });

  let lastBeat = Date.now();
  const beat = setInterval(() => {
    const now = Date.now();
    // Phones pause apps in the background. After a pause, give everyone a fresh chance to be heard.
    if (now - lastBeat > PING_MS * 3) for (const g of guests.values()) g.seen = now;
    lastBeat = now;
    rejoinBroker();
    for (const [id, g] of guests) {
      g.sent = 0;
      if (now - g.seen > SILENCE_MS || (!g.joined && now - g.since > LOOKING_MS)) drop(id); else sendTo(id, { t: 'ping' });
    }
  }, PING_MS);

  const close = () => {
    if (closed) return;
    for (const g of guests.values()) { g.link.onclose = null; g.link.send({ t: 'bye', reason: 'The host closed the room.' } satisfies ServerMsg); if (g.link.route === 'relay') g.link.close(); }
    closed = true;
    clearInterval(beat);
    clearTimeout(retry);
    stopWatching();
    removeEventListener('pagehide', close);
    room.dispose();
    setTimeout(() => { peer.destroy(); stopRelay(); }, 500);
  };
  addEventListener('pagehide', close);
  room.join(ME, profile);
  return { hosting: true, route: 'host', send: (m) => room.handle(ME, m), close };
}

/** A different id for every room, so hosts can't recognise someone from another room or pass themselves off as them. */
async function forRoom(profile: Profile, target: string): Promise<Profile> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${profile.clientId}|${target}`)));
  return { ...profile, clientId: Array.from(hash.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('') };
}

function guest(peer: Peer | null, { link }: Found, profile: Profile, h: Handlers): Session {
  let over = false, seen = Date.now(), lastBeat = seen, got = 0;
  const finish = (reason: string | null) => {
    if (over) return;
    over = true;
    clearInterval(beat);
    removeEventListener('pagehide', close);
    link.close();
    setTimeout(() => peer?.destroy(), 200);
    if (reason) h.onLost(reason);
  };
  const close = () => finish(null);
  link.ondata = (raw) => {
    if (over) return;
    seen = Date.now();
    if (++got > MAX_HOST_MSGS) return finish('That room was sending too much, so Blotties left it.');
    const m = cleanServerMsg(raw);
    if (!m) return;
    if (m.t === 'bye') finish(m.reason); else if (m.t !== 'ping') h.onMessage(m);
  };
  link.onclose = () => finish('Lost the connection to the host.');
  const beat = setInterval(() => {
    const now = Date.now();
    if (now - lastBeat > PING_MS * 3) seen = now;
    lastBeat = now;
    got = 0;
    if (now - seen > SILENCE_MS) return finish('Lost the connection to the host.');
    link.send({ t: 'ping' } satisfies ClientMsg);
  }, PING_MS);
  addEventListener('pagehide', close);
  link.send({ t: 'hello', ...profile } satisfies ClientMsg);
  return { hosting: false, route: link.route, close, send: (m) => link.send(m) };
}

async function quick(lang: Lang, profile: Profile, h: Handlers): Promise<Session> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const peer = await openPeer();
    const slots = Array.from({ length: PUBLIC_SLOTS }, (_, i) => i);
    const found = await Promise.all(slots.map((s) => reach(peer, publicPeer(lang, s), { direct: 4000, relay: 7000 })));
    const open = found.filter(isFound).filter((f) => f.players < f.max).sort((a, b) => b.players - a.players);
    for (const f of found) if (isFound(f) && f !== open[0]) f.link.close();
    if (open[0]) return guest(peer, open[0], await forRoom(profile, publicPeer(lang, found.indexOf(open[0]))), h);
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
  const peer = await openPeer().catch(() => null);
  const slow = setTimeout(() => h.onStatus?.('Still trying. Ask the host to keep Blotties open on their screen'), 14000);
  const found = await reach(peer, roomPeer(intent.code), {
    direct: 4000, relay: 40000, checkRelayIfMissing: true, onSlow: () => h.onStatus?.('Taking another route to the host'),
  });
  clearTimeout(slow);
  if (isFound(found)) return guest(peer, found, await forRoom(profile, roomPeer(intent.code)), h);
  peer?.destroy();
  throw new Error(!found ? `No room found with the code ${intent.code}.`
    : found === 'norelay' ? (peer ? 'This network is blocking Blotties. Turn off any VPN, ad blocker or private DNS, or try another network. Settings has a connection check.' : NO_INTERNET)
    : "That room exists, but the host isn't answering. Ask them to open Blotties and run the connection check in Settings, then try again.");
}

export interface Check { matchmaking: boolean; direct: boolean; relays: boolean[] }

/** Tries each part of the connection on its own, so it is clear which one a network blocks. */
export async function checkConnection(): Promise<Check> {
  const direct = async () => {
    const pc = new RTCPeerConnection(OPTIONS.config);
    try {
      pc.createDataChannel('check');
      const seen = new Promise<boolean>((r) => { pc.onicecandidate = (e) => { if (e.candidate?.type === 'srflx') r(true); else if (!e.candidate) r(false); }; });
      await pc.setLocalDescription(await pc.createOffer());
      return (await Promise.race([seen, sleep(10000)])) ?? false;
    } catch { return false; } finally { pc.close(); }
  };
  const [matchmaking, open, relays] = await Promise.all([
    openPeer().then((p) => { p.destroy(); return true; }, () => false), direct(), Promise.all(BROKERS.map((b) => canReach(b))),
  ]);
  return { matchmaking, direct: open, relays };
}
