// A fallback for players whose networks refuse direct connections. Messages travel through public MQTT brokers,
// which any network that allows websites can reach. Each player and the host agree on their own key first,
// so a broker only ever sees encrypted bytes.

export interface Link {
  readonly id: string;
  readonly route: 'direct' | 'relay';
  readonly open: boolean;
  ondata: ((m: unknown) => void) | null;
  onclose: (() => void) | null;
  send(m: object): void;
  close(): void;
}

/** Best first. Everything goes through all of them at once and the first copy to arrive counts, so a slow or broken one holds nobody up. */
export const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
/** The best broker runs on two servers that now and then stop passing messages to each other, while everyone still looks connected.
 * Two connections usually land on both, and a connection that hears nothing is opened again until it lands on the right one. */
const PATHS = [...BROKERS, BROKERS[0]];
/** Brokers throw away what goes over their limit (about 10 messages a second), so stay well under it and send fewer, bigger ones. */
const GAP_MS = 150;
/** A moment for messages sent together to travel together. */
const GATHER_MS = 20;
/** Frames on their way at once. Past this, new messages wait and combine instead of queueing up somewhere on the way. */
const WINDOW = 10;
const ACK_MS = 400;
const BEAT_MS = 4000;
/** A path that brings nothing for this long is replaced, or after a third of it if another path did bring messages. */
const SILENT_MS = 9000;
/** How long to wait for the host's first answer on a path before trying another connection. */
const ANSWER_MS = 2500;
const KEEP_FRAMES = 1500;
const MAX_LINKS = 60;
/** Limits on what the other side can make us hold. */
const MAX_EARLY = 256;
const MAX_QUEUE = 5000;
const MAX_FRAME = 1 << 20;
const FRAME_CHARS = 24000;
const KEY_CHARS = 130;
/** How often to check that a broker is still there, and how long to wait for its answer. When we are talking and it has said nothing for `quietMs`, check at once. */
interface Times { pingMs: number; pongMs: number; quietMs?: number }
const TIMES: Times = { pingMs: 12000, pongMs: 3500, quietMs: 1500 };

type Bytes = Uint8Array<ArrayBuffer>;
const enc = new TextEncoder(), dec = new TextDecoder();
const join = (...parts: ArrayLike<number>[]): Bytes => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
};
const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (s: string): Bytes => new Uint8Array((s.match(/../g) ?? []).map((x) => parseInt(x, 16)));
const randomId = () => hex(crypto.getRandomValues(new Uint8Array(8)));

// ---- the small part of MQTT 3.1.1 that is needed ----

const str = (s: string) => { const b = enc.encode(s); return join([b.length >> 8, b.length & 255], b); };
function packet(type: number, ...body: ArrayLike<number>[]): Bytes {
  const b = join(...body), len: number[] = [];
  let n = b.length;
  do { let d = n % 128; n = Math.floor(n / 128); if (n) d |= 128; len.push(d); } while (n);
  return join([type], len, b);
}

/** Calls back when the app returns to the screen or the network changes. Returns a function that stops. */
export function onNetworkChange(fn: () => void): () => void {
  const g = globalThis as { document?: Document; navigator?: { connection?: EventTarget } };
  if (!g.document) return () => {};
  const shown = () => { if (g.document!.visibilityState === 'visible') fn(); };
  const link = g.navigator?.connection;
  g.document.addEventListener('visibilitychange', shown);
  addEventListener('online', fn);
  link?.addEventListener?.('change', fn);
  return () => {
    g.document!.removeEventListener('visibilitychange', shown);
    removeEventListener('online', fn);
    link?.removeEventListener?.('change', fn);
  };
}

/** Can this network reach a broker at all? */
export function canReach(url: string, ms = 12000): Promise<boolean> {
  return new Promise((resolve) => {
    const m = new Mqtt(url, [`blotties/v1/check/${randomId()}`]);
    const done = (ok: boolean) => { clearTimeout(t); m.close(); resolve(ok); };
    const t = setTimeout(() => done(false), ms);
    m.onready = () => done(true);
  });
}

/** Shares the brokers' message allowance fairly between the players using it. */
class Pace {
  private line = new Set<RelayLink>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private last = 0;
  private ready: () => boolean;
  constructor(ready: () => boolean) { this.ready = ready; }

  join(l: RelayLink) {
    this.line.add(l);
    this.timer ??= setTimeout(() => this.turn(), Math.max(GATHER_MS, this.last + GAP_MS - Date.now()));
  }

  private turn() {
    this.timer = undefined;
    if (this.ready()) {
      for (const l of this.line) {
        this.line.delete(l);
        if (!l.speak()) continue; // nothing to say after all
        this.last = Date.now();
        if (l.waiting) this.line.add(l);
        break;
      }
    }
    if (this.line.size) this.timer = setTimeout(() => this.turn(), GAP_MS);
  }
}

/** Replaces connections that look fine but have stopped delivering. Both sides of a link say something every BEAT_MS, so silence means trouble. */
class Watch {
  private paths = new Map<Mqtt, { at: number; missed: number; wait: number }>();
  private timer: ReturnType<typeof setInterval>;
  private last = Date.now();
  constructor() { this.timer = setInterval(() => this.look(), 500); }

  heard(from: Mqtt) {
    for (const [m, p] of this.paths) if (m !== from) p.missed++;
    const p = this.paths.get(from);
    // Trust comes back slowly, so a broker that keeps failing isn't called again and again.
    this.paths.set(from, { at: Date.now(), missed: 0, wait: Math.max(SILENT_MS, (p?.wait ?? 0) * 0.9) });
  }

  private look() {
    const now = Date.now(), slept = now - this.last > 3000;
    this.last = now;
    for (const [m, p] of this.paths) {
      // After a pause, or while it is reconnecting anyway, start counting afresh.
      if (slept || !m.ready) { p.at = now; p.missed = 0; continue; }
      const quiet = now - p.at;
      if (quiet < p.wait && !(p.missed >= 8 && quiet > p.wait / 3)) continue;
      p.at = now; p.missed = 0; p.wait = Math.min(120000, p.wait * 2);
      m.renew();
    }
  }
  /** Nobody left to hear from. */
  clear() { this.paths.clear(); }
  stop() { clearInterval(this.timer); }
}

class Mqtt {
  onmessage: (topic: string, body: Bytes) => void = () => {};
  onready: () => void = () => {};
  ready = false;
  private ws: WebSocket | null = null;
  private buf: Bytes = new Uint8Array(0);
  private closed = false;
  private wait = 500;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private ping: ReturnType<typeof setInterval> | undefined;
  private pong: ReturnType<typeof setTimeout> | undefined;
  private started = 0;
  private heard = 0;
  private times: Times;
  private url: string;
  private topics: string[];
  private will?: string;

  constructor(url: string, topics: string[], will?: string, times = TIMES) {
    this.url = url; this.topics = topics; this.will = will; this.times = times;
    this.connect();
    this.stopWatching = onNetworkChange(this.wake);
  }
  private stopWatching: () => void;

  /** Back from the background, or on a different network: check the line now, or stop waiting to retry. */
  private wake = () => {
    if (this.closed) return;
    if (this.ready) return this.check(3000);
    if (Date.now() - this.started > 2500) { this.wait = 500; this.connect(); }
  };

  /** Start over with a new connection, which often lands on a healthier server. */
  renew() { if (!this.closed) { this.wait = 500; this.connect(); } }

  /** A phone that slept or changed network can hold a dead connection that still looks open, so make the broker prove it is there. */
  private check(ms = this.times.pongMs) {
    this.raw(packet(0xc0));
    clearTimeout(this.pong);
    this.pong = setTimeout(() => { this.pong = undefined; if (this.ready && !this.closed) { this.wait = 500; this.connect(); } }, ms);
  }

  private connect() {
    clearTimeout(this.retry);
    this.drop();
    this.started = Date.now();
    let ws: WebSocket;
    try { ws = new WebSocket(this.url, 'mqtt'); } catch { return this.again(); }
    this.ws = ws;
    this.buf = new Uint8Array(0);
    ws.binaryType = 'arraybuffer';
    ws.onopen = () => {
      const will = this.will ? [str(this.will), str('gone')] : [];
      ws.send(packet(0x10, str('MQTT'), [4, 2 | (this.will ? 4 : 0), 0, 30], str(`blotties${randomId()}`), ...will));
    };
    ws.onmessage = (e) => { if (ws === this.ws) this.read(new Uint8Array(e.data as ArrayBuffer)); };
    ws.onclose = () => { if (ws === this.ws) { this.drop(); this.again(); } };
    this.retry = setTimeout(() => { if (!this.ready) { this.drop(); this.again(); } }, 15000);
  }

  private again() {
    if (this.closed) return;
    clearTimeout(this.retry);
    this.retry = setTimeout(() => this.connect(), this.wait);
    this.wait = Math.min(15000, this.wait * 2);
  }

  private drop() {
    this.ready = false;
    clearInterval(this.ping);
    clearTimeout(this.pong);
    this.pong = undefined;
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.onclose = null; ws.onerror = null; ws.close(); }
  }

  private read(more: Bytes) {
    clearTimeout(this.pong);
    this.pong = undefined;
    this.heard = Date.now();
    this.buf = this.buf.length ? join(this.buf, more) : more;
    for (;;) {
      let len = 0, shift = 1, i = 1;
      for (;; i++) {
        if (i >= this.buf.length) return;
        if (i > 4) return this.connect();
        len += (this.buf[i] & 127) * shift;
        shift *= 128;
        if (!(this.buf[i] & 128)) { i++; break; }
      }
      if (len > MAX_FRAME) return this.connect();
      if (this.buf.length < i + len) return;
      const type = this.buf[0], body = this.buf.slice(i, i + len);
      this.buf = this.buf.slice(i + len);
      if (type === 0x20) {
        if (body[1] !== 0) return this.drop(), this.again();
        this.ws?.send(packet(0x82, [0, 1], ...this.topics.flatMap((t) => [str(t), [0]])));
      } else if (type === 0x90) {
        clearTimeout(this.retry);
        this.ready = true;
        this.wait = 500;
        clearInterval(this.ping);
        this.ping = setInterval(() => this.check(), this.times.pingMs);
        this.onready();
      } else if (type >> 4 === 3) {
        const n = (body[0] << 8) | body[1];
        this.onmessage(dec.decode(body.subarray(2, 2 + n)), body.slice(2 + n + (type & 6 ? 2 : 0)));
      }
    }
  }

  private raw(b: Bytes) { if (this.ws?.readyState === 1) this.ws.send(b); }
  publish(topic: string, body: ArrayLike<number>) {
    if (!this.ready) return;
    this.raw(packet(0x30, str(topic), body));
    if (this.pong === undefined && Date.now() - this.heard > (this.times.quietMs ?? 1500)) this.check();
  }
  close() {
    this.closed = true;
    this.stopWatching();
    clearTimeout(this.retry);
    this.raw(packet(0xe0));
    this.drop();
  }
}

// ---- keys ----

/** Slow on purpose, so anyone watching a broker needs a lot of computing to work backwards to a room code. */
async function secretsFor(room: string) {
  const base = await crypto.subtle.importKey('raw', enc.encode(room), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode('blotties-relay-v1'), iterations: 150000 }, base, 384));
  return { topic: `blotties/v1/${hex(bits.subarray(0, 16))}`, salt: bits.slice(16) };
}
const newPair = () => crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']) as Promise<CryptoKeyPair>;
const publicOf = async (p: CryptoKeyPair) => hex(new Uint8Array(await crypto.subtle.exportKey('raw', p.publicKey)));
async function sharedKey(mine: CryptoKeyPair, theirs: string, salt: Bytes) {
  const pub = await crypto.subtle.importKey('raw', unhex(theirs), { name: 'ECDH', namedCurve: 'P-256' }, false, []);
  const raw = await crypto.subtle.importKey('raw', await crypto.subtle.deriveBits({ name: 'ECDH', public: pub }, mine.privateKey, 256), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt, info: enc.encode('link') }, raw, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

// ---- one player's encrypted, ordered, gap-free link ----

/** `ask` wants to hear what arrived. `got` is how many frames have arrived in order. `need` is the first missing one and `miss` lists them all; v1.0.2 sends neither `got` nor `miss`. */
type Frame = ({ s: number; m: object[] } | { need: number; n?: number; miss?: number[] } | { last: number; ask?: 1 } | { bye: 1 }) & { got?: number };

class RelayLink implements Link {
  readonly route = 'relay';
  open = true;
  ondata: ((m: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly id: string;
  private key: CryptoKey;
  private side: number;
  private out: (b: Bytes) => void;
  private pace: Pace;
  private beat: ReturnType<typeof setInterval>;
  // Sending
  private queue: object[] = [];
  private seq = 0;
  private sent = new Map<number, object[]>();
  private again = new Map<number, number>();
  private redo = new Set<number>();
  private theyGot: number | null = null;
  // Receiving
  private next = 0;
  private known = 0;
  private early = new Map<number, object[]>();
  private asked = new Map<number, { at: number; wait: number }>();
  private asks = 0;
  private heardAsk = 0;
  private miss: number[] = [];
  private report = false;
  private told = 0;
  /** True once something arrived that only the holder of the agreed key could have sent. */
  proven = false;
  private asking: ReturnType<typeof setTimeout> | undefined;
  private tail: ReturnType<typeof setTimeout> | undefined;
  private ack: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();
  private reading: Promise<void> = Promise.resolve();
  private doubt: ReturnType<typeof setTimeout> | undefined;

  constructor(id: string, key: CryptoKey, side: 0 | 1, pace: Pace, out: (b: Bytes) => void) {
    this.id = id; this.key = key; this.side = side; this.pace = pace; this.out = out;
    // Saying which frame was last lets the other side notice if the final ones went missing.
    this.beat = setInterval(() => this.tell(), BEAT_MS);
  }

  send(m: object) {
    if (!this.open) return;
    // They keep the link alive but never say what arrived.
    if (this.queue.length >= MAX_QUEUE) { this.queue = []; return this.close(); }
    this.queue.push(m);
    if (this.room) this.pace.join(this);
  }

  /** Is there room for another frame, or are too many still on their way? */
  private get room() { return this.theyGot === null || this.seq - this.theyGot < WINDOW; }
  get waiting() { return this.open && (this.miss.length > 0 || this.redo.size > 0 || this.report || (this.queue.length > 0 && this.room)); }
  private tell() { this.report = true; this.pace.join(this); }

  /** Sends one frame, the most urgent first. Returns whether there was anything to send. */
  speak(): boolean {
    if (!this.waiting) return false;
    if (this.miss.length) {
      this.write({ need: this.next, n: ++this.asks, miss: this.miss });
      this.miss = [];
      return true;
    }
    for (const s of this.redo) {
      this.redo.delete(s);
      const m = this.sent.get(s);
      if (!m) continue;
      this.again.set(s, Date.now());
      this.write({ s, m });
      return true;
    }
    if (this.queue.length && this.room) this.pack();
    else this.write(this.theyGot !== null && this.theyGot < this.seq ? { last: this.seq, ask: 1 } : { last: this.seq });
    // Once things go quiet, say what was last so a lost final message is noticed quickly.
    clearTimeout(this.tail);
    if (this.theyGot === null || this.theyGot < this.seq) this.tail = setTimeout(() => this.tell(), 800);
    return true;
  }

  /** Puts as much of the queue as fits into one frame. A late joiner gets the whole drawing, and brokers refuse very large messages. */
  private pack() {
    let n = 0, size = 0;
    while (n < this.queue.length) {
      size += JSON.stringify(this.queue[n]).length;
      if (n && size > FRAME_CHARS) break;
      n++;
    }
    const s = this.seq++, m = this.queue.splice(0, n);
    this.sent.set(s, m);
    this.sent.delete(s - KEEP_FRAMES);
    this.write({ s, m });
  }

  private write(f: Frame) {
    f.got = this.told = this.next;
    this.report = false;
    this.writing = this.writing.then(async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new Uint8Array([this.side]) }, this.key, enc.encode(JSON.stringify(f)));
      this.out(join(iv, new Uint8Array(body)));
    }).catch(() => {});
  }

  receive(b: Bytes): Promise<void> {
    return this.reading = this.reading.then(async () => {
      if (!this.open || b.length < 29 || b.length > MAX_FRAME) return;
      let f: Frame;
      try {
        f = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: new Uint8Array([1 - this.side]) }, this.key, b.slice(12))));
      } catch { return; } // not from the person we agreed a key with
      this.proven = true;
      clearTimeout(this.doubt);
      if ('bye' in f) return this.end();
      if (Number.isInteger(f.got) && f.got! <= this.seq && f.got! > (this.theyGot ?? -1)) {
        for (let s = this.theyGot ?? 0; s < f.got!; s++) { this.sent.delete(s); this.redo.delete(s); this.again.delete(s); }
        this.theyGot = f.got!;
        if (this.queue.length) this.pace.join(this);
      }
      if ('need' in f) return this.resend(f);
      if ('last' in f) {
        if (Number.isInteger(f.last)) this.known = Math.max(this.known, f.last);
        if (f.ask || this.told < this.next) this.confirm(!!f.ask);
        return this.ask();
      }
      if (!Number.isInteger(f.s) || !Array.isArray(f.m)) return;
      this.confirm();
      if (f.s < this.next) return;
      // Anything too far ahead is asked for again when its turn comes.
      if (f.s < this.next + MAX_EARLY) this.early.set(f.s, f.m);
      this.known = Math.max(this.known, f.s + 1);
      for (let m; (m = this.early.get(this.next)); this.next++) {
        this.early.delete(this.next);
        this.asked.delete(this.next);
        for (const one of m) if (this.open) this.ondata?.(one);
      }
      this.ask();
    }).catch(() => {});
  }

  /** Says what arrived, unless a message going that way says it first. They may be holding back until they hear. */
  private confirm(anyway = false) {
    if (anyway) this.told = -1;
    this.ack ??= setTimeout(() => { this.ack = undefined; if (this.told < this.next) this.tell(); }, ACK_MS);
  }

  private resend(f: { need: number; n?: number; miss?: number[] }) {
    // Requests are numbered, so a broker can't replay an old one to break the link.
    if (f.n !== undefined) { if (!(f.n > this.heardAsk)) return; this.heardAsk = f.n; }
    if (!Number.isInteger(f.need) || f.need < 0) return;
    if (f.need < this.seq && f.need >= (this.theyGot ?? 0) && !this.sent.has(f.need)) return f.n === undefined ? undefined : this.close();
    // Only what is missing: sending everything after a gap again would fill the line and lose even more.
    const want = Array.isArray(f.miss) ? f.miss.slice(0, 64) : [f.need, f.need + 1, f.need + 2, f.need + 3];
    const now = Date.now();
    for (const s of want) if (this.sent.has(s) && now - (this.again.get(s) ?? 0) > 500) this.redo.add(s);
    if (this.redo.size) this.pace.join(this);
  }

  /** Asks for each missing frame, waiting longer every time, until there is no gap left. */
  private ask() {
    if (!this.open || this.next >= this.known) return;
    const now = Date.now(), miss: number[] = [];
    for (let s = this.next; s < Math.min(this.known, this.next + MAX_EARLY) && miss.length < 64; s++) {
      if (this.early.has(s)) continue;
      const a = this.asked.get(s);
      if (a && now < a.at) continue;
      const wait = Math.min(4000, a ? a.wait * 1.6 : 900);
      this.asked.set(s, { at: now + wait, wait });
      miss.push(s);
    }
    if (miss.length) { this.miss = miss; this.pace.join(this); }
    this.asking ??= setTimeout(() => { this.asking = undefined; this.ask(); }, 300);
  }

  /** The broker says the other side dropped off. Give them a moment to come back. */
  suspect() { clearTimeout(this.doubt); this.doubt = setTimeout(() => this.end(), 20000); }

  close() {
    if (!this.open) return;
    while (this.queue.length) this.pack();
    this.write({ bye: 1 });
    this.end();
  }

  private end() {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.beat);
    for (const t of [this.doubt, this.asking, this.tail, this.ack]) clearTimeout(t);
    this.onclose?.();
  }
}

const HELLO = 0, DATA = 1;
const ID_BYTES = 8;

/** Waits for players on every broker. Returns a function that stops listening. */
export function listen(room: string, onLink: (l: Link) => void, brokers = PATHS, times = TIMES): () => void {
  let stopped = false;
  const clients: Mqtt[] = [];
  const pace = new Pace(() => clients.some((c) => c.ready)), watch = new Watch();
  type Guest = { link: Promise<RelayLink>; paths: Set<Mqtt> };
  const guests = new Map<string, Guest>();
  const live = new Map<string, RelayLink>();
  void Promise.all([secretsFor(room), newPair()]).then(async ([{ topic, salt }, pair]) => {
    const mine = await publicOf(pair);
    if (stopped) return;
    for (const url of brokers) {
      const mqtt = new Mqtt(url, [`${topic}/host`], `${topic}/gone`, times);
      clients.push(mqtt);
      mqtt.onmessage = async (_t, b) => {
        try {
          const id = hex(b.subarray(1, 1 + ID_BYTES)), rest = b.slice(1 + ID_BYTES);
          let g = guests.get(id);
          if (b[0] === DATA) {
            if (!g) return;
            const link = await g.link;
            const known = g.paths.has(mqtt);
            await link.receive(rest);
            // Hearing them here means they listen here too, even if their hello got lost.
            if (!known && link.proven) g.paths.add(mqtt);
            if (link.open && link.proven) watch.heard(mqtt);
            return;
          }
          if (b[0] !== HELLO || rest.length !== KEY_CHARS) return;
          const fresh = !g;
          if (!g) {
            if (guests.size >= MAX_LINKS) {
              // Real players prove themselves within seconds, so make room by dropping whoever has not.
              const idle = [...live.values()].find((l) => !l.proven);
              if (!idle) return;
              idle.close();
            }
            const paths = new Set<Mqtt>();
            const link = sharedKey(pair, dec.decode(rest), salt).then((key) => new RelayLink(id, key, 0, pace, (out) => { for (const p of paths) p.publish(`${topic}/${id}`, join([DATA], out)); }));
            g = { link, paths };
            guests.set(id, g);
            link.catch(() => guests.delete(id));
          }
          g.paths.add(mqtt);
          const link = await g.link;
          mqtt.publish(`${topic}/${id}`, join([HELLO], enc.encode(mine)));
          if (fresh) {
            const forget = () => { guests.delete(id); live.delete(id); if (!live.size) watch.clear(); };
            live.set(id, link);
            link.onclose = forget;
            onLink(link);
            const done = link.onclose;
            link.onclose = () => { forget(); done?.(); };
          }
        } catch { /* junk from a stranger */ }
      };
    }
  });
  return () => { stopped = true; watch.stop(); for (const c of clients) c.close(); };
}

/** Knocks on a room through every broker, and keeps using all that the host answers on. Null means nobody answered. */
export function knock(room: string, ms: number, brokers = PATHS, times = TIMES): { link: Promise<Link | null>; reached(): boolean; cancel(): void } {
  let reached = false;
  let settle!: (l: Link | null) => void, over = false;
  const clients: Mqtt[] = [];
  const pace = new Pace(() => clients.some((c) => c.ready)), watch = new Watch();
  const link = new Promise<Link | null>((r) => { settle = r; });
  const finish = (l: Link | null) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    clearInterval(again);
    if (!l) { watch.stop(); for (const c of clients) c.close(); }
    settle(l);
  };
  const timer = setTimeout(() => finish(null), ms);
  let hello = () => {};
  const again = setInterval(() => hello(), 800);
  void Promise.all([secretsFor(room), newPair()]).then(async ([{ topic, salt }, pair]) => {
    const mine = enc.encode(await publicOf(pair));
    if (over) return;
    // The same id everywhere, so the host knows it is one player with several paths.
    const id = randomId(), me = unhex(id);
    let live: RelayLink | null = null, made: RelayLink | null = null, starting = false;
    const waiting: Bytes[] = [];
    // Leave time for a goodbye to be encrypted and sent.
    const shut = () => { watch.stop(); setTimeout(() => { for (const c of clients) c.close(); }, 400); };
    const start = async (theirs: Bytes) => {
      starting = true;
      try {
        const key = await sharedKey(pair, dec.decode(theirs), salt);
        if (over) return;
        const l = made = new RelayLink(id, key, 1, pace, (out) => { for (const c of clients) c.publish(`${topic}/host`, join([DATA], me, out)); });
        l.onclose = shut;
        // Keep introducing ourselves on the brokers that have been silent so far.
        let tries = 0;
        const more = setInterval(() => { if (l.open && ++tries <= 20) hello(); else clearInterval(more); }, 3000);
        finish({
          id, route: 'relay', get open() { return l.open; },
          get ondata() { return l.ondata; }, set ondata(f) { l.ondata = f; live = l; for (const w of waiting.splice(0)) l.receive(w); },
          get onclose() { return l.onclose; }, set onclose(f) { l.onclose = () => { shut(); f?.(); }; },
          send: (m) => l.send(m), close: () => l.close(),
        });
      } catch { starting = false; }
    };
    const says: (() => void)[] = [], heard = new Set<Mqtt>();
    const began = Date.now();
    for (const url of brokers) {
      const rank = [...new Set(brokers)].indexOf(url);
      let since = 0, patience = ANSWER_MS;
      const mqtt = new Mqtt(url, [`${topic}/${id}`, `${topic}/gone`], undefined, times);
      clients.push(mqtt);
      // Hosts on v1.0.2 answer only on the broker that brings the first hello, so give the best one a head start.
      const say = () => {
        const now = Date.now();
        if (heard.has(mqtt) || !mqtt.ready || now - began < rank * 1500) return;
        since ||= now;
        if (now - since > patience) { since = 0; patience = Math.min(30000, patience * 1.6); return mqtt.renew(); }
        mqtt.publish(`${topic}/host`, join([HELLO], me, mine));
      };
      says.push(say);
      // Also when a broker comes late or comes back, so the host learns that this path works.
      mqtt.onready = () => { reached = true; heard.delete(mqtt); if (!made || made.open) say(); };
      mqtt.onmessage = (t, b) => {
        if (t.endsWith('/gone')) return live?.suspect();
        const rest = b.slice(1);
        heard.add(mqtt);
        if (b[0] === DATA) { watch.heard(mqtt); if (live) live.receive(rest); else if (waiting.length < 64) waiting.push(rest); return; }
        if (b[0] === HELLO && !starting && !over) void start(rest);
      };
    }
    hello = () => { for (const s of says) s(); };
  });
  return { link, reached: () => reached, cancel: () => finish(null) };
}
