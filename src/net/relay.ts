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

export const BROKERS = ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt'];
const FLUSH_MS = 70;
const BEAT_MS = 4000;
const KEEP_FRAMES = 1500;
const MAX_LINKS = 60;
/** Limits on what the other side can make us hold. */
const MAX_EARLY = 256;
const MAX_FRAME = 1 << 20;
const FRAME_CHARS = 24000;
const KEY_CHARS = 130;
/** How often to check that a broker is still there, and how long to wait for its answer. */
const TIMES = { pingMs: 12000, pongMs: 6000 };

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
  private times: typeof TIMES;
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

  /** A phone that slept or changed network can hold a dead connection that still looks open, so make the broker prove it is there. */
  private check(ms = this.times.pongMs) {
    this.raw(packet(0xc0));
    clearTimeout(this.pong);
    this.pong = setTimeout(() => { if (this.ready && !this.closed) { this.wait = 500; this.connect(); } }, ms);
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
    const ws = this.ws;
    this.ws = null;
    if (ws) { ws.onclose = null; ws.onerror = null; ws.close(); }
  }

  private read(more: Bytes) {
    clearTimeout(this.pong);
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
  publish(topic: string, body: ArrayLike<number>) { if (this.ready) this.raw(packet(0x30, str(topic), body)); }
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

type Frame = { s: number; m: object[] } | { need: number; n?: number } | { last: number } | { bye: 1 };

class RelayLink implements Link {
  readonly route = 'relay';
  open = true;
  ondata: ((m: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  readonly id: string;
  private key: CryptoKey;
  private side: number;
  private out: (b: Bytes) => void;
  private queue: object[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private beat: ReturnType<typeof setInterval>;
  private seq = 0;
  private sent = new Map<number, object[]>();
  private next = 0;
  private early = new Map<number, object[]>();
  private known = 0;
  private asks = 0;
  private heardAsk = 0;
  private lastResend = 0;
  /** True once something arrived that only the holder of the agreed key could have sent. */
  proven = false;
  private asking: ReturnType<typeof setTimeout> | undefined;
  private tail: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();
  private reading: Promise<void> = Promise.resolve();
  private doubt: ReturnType<typeof setTimeout> | undefined;

  constructor(id: string, key: CryptoKey, side: 0 | 1, out: (b: Bytes) => void) {
    this.id = id; this.key = key; this.side = side; this.out = out;
    // Saying which frame was last lets the other side notice if the final ones went missing.
    this.beat = setInterval(() => this.write({ last: this.seq }), BEAT_MS);
  }

  send(m: object) {
    if (!this.open) return;
    this.queue.push(m);
    this.timer ??= setTimeout(() => this.flush(), FLUSH_MS);
  }

  private flush() {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.queue.length) return;
    // A late joiner gets the whole drawing at once. Brokers refuse very large messages, so split it.
    let m: object[] = [], size = 0;
    const out = () => {
      if (!m.length) return;
      const s = this.seq++;
      this.sent.set(s, m);
      this.sent.delete(s - KEEP_FRAMES);
      this.write({ s, m });
      m = []; size = 0;
    };
    for (const one of this.queue) {
      const n = JSON.stringify(one).length;
      if (size + n > FRAME_CHARS) out();
      m.push(one);
      size += n;
    }
    this.queue = [];
    out();
    // Once things go quiet, say what was last so a lost final message is noticed quickly.
    clearTimeout(this.tail);
    this.tail = setTimeout(() => this.write({ last: this.seq }), 500);
  }

  private write(f: Frame) {
    this.writing = this.writing.then(async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: new Uint8Array([this.side]) }, this.key, enc.encode(JSON.stringify(f)));
      this.out(join(iv, new Uint8Array(body)));
    }).catch(() => {});
  }

  receive(b: Bytes) {
    this.reading = this.reading.then(async () => {
      if (!this.open || b.length < 29 || b.length > MAX_FRAME) return;
      let f: Frame;
      try {
        f = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: new Uint8Array([1 - this.side]) }, this.key, b.slice(12))));
      } catch { return; } // not from the person we agreed a key with
      this.proven = true;
      clearTimeout(this.doubt);
      if ('bye' in f) return this.end();
      if ('need' in f) {
        // Requests are numbered, so a broker can't replay an old one to break the link.
        if (f.n !== undefined) { if (!(f.n > this.heardAsk)) return; this.heardAsk = f.n; }
        if (!Number.isInteger(f.need) || f.need < 0 || Date.now() - this.lastResend < 250) return;
        if (f.need < this.seq && !this.sent.has(f.need)) return f.n === undefined ? undefined : this.close();
        this.lastResend = Date.now();
        for (let s = f.need; s < Math.min(this.seq, f.need + 200); s++) this.write({ s, m: this.sent.get(s)! });
        return;
      }
      if ('last' in f) { this.known = Math.max(this.known, f.last); return this.ask(); }
      if (!Number.isInteger(f.s) || !Array.isArray(f.m) || f.s < this.next) return;
      // Anything too far ahead is asked for again when its turn comes.
      if (f.s < this.next + MAX_EARLY) this.early.set(f.s, f.m);
      this.known = Math.max(this.known, f.s + 1);
      for (let m; (m = this.early.get(this.next)); this.next++) {
        this.early.delete(this.next);
        for (const one of m) if (this.open) this.ondata?.(one);
      }
      this.ask();
    }).catch(() => {});
  }

  /** Keeps asking for the first missing frame until there is no gap left. */
  private ask() {
    if (this.asking || !this.open || this.next >= this.known) return;
    this.write({ need: this.next, n: ++this.asks });
    this.asking = setTimeout(() => { this.asking = undefined; this.ask(); }, 600);
  }

  /** The broker says the other side dropped off. Give them a moment to come back. */
  suspect() { clearTimeout(this.doubt); this.doubt = setTimeout(() => this.end(), 20000); }

  close() {
    if (!this.open) return;
    this.flush();
    this.write({ bye: 1 });
    this.end();
  }

  private end() {
    if (!this.open) return;
    this.open = false;
    clearInterval(this.beat);
    clearTimeout(this.timer);
    clearTimeout(this.doubt);
    clearTimeout(this.asking);
    clearTimeout(this.tail);
    this.onclose?.();
  }
}

const HELLO = 0, DATA = 1;
const ID_BYTES = 8;

/** Waits for players on every broker. Returns a function that stops listening. */
export function listen(room: string, onLink: (l: Link) => void, brokers = BROKERS, times = TIMES): () => void {
  let stopped = false;
  const clients: Mqtt[] = [];
  const links = new Map<string, Promise<RelayLink>>();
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
          if (b[0] === DATA) return void (await links.get(id))?.receive(rest);
          if (b[0] !== HELLO || rest.length !== KEY_CHARS) return;
          let made = links.get(id);
          const fresh = !made;
          if (!made) {
            if (links.size >= MAX_LINKS) {
              // Real players prove themselves within seconds, so make room by dropping whoever has not.
              const idle = [...live.values()].find((l) => !l.proven);
              if (!idle) return;
              idle.close();
            }
            made = sharedKey(pair, dec.decode(rest), salt).then((key) => new RelayLink(id, key, 0, (out) => mqtt.publish(`${topic}/${id}`, join([DATA], out))));
            links.set(id, made);
            made.catch(() => links.delete(id));
          }
          const link = await made;
          mqtt.publish(`${topic}/${id}`, join([HELLO], enc.encode(mine)));
          if (fresh) {
            live.set(id, link);
            link.onclose = () => { links.delete(id); live.delete(id); };
            onLink(link);
            const done = link.onclose;
            link.onclose = () => { links.delete(id); live.delete(id); done?.(); };
          }
        } catch { /* junk from a stranger */ }
      };
    }
  });
  return () => { stopped = true; for (const c of clients) c.close(); };
}

/** Knocks on a room through every broker. The first one the host answers on wins. Null means nobody answered. */
export function knock(room: string, ms: number, brokers = BROKERS, times = TIMES): { link: Promise<Link | null>; reached(): boolean; cancel(): void } {
  let reached = false;
  let settle!: (l: Link | null) => void, over = false;
  const clients: Mqtt[] = [];
  const link = new Promise<Link | null>((r) => { settle = r; });
  const finish = (l: Link | null, keep?: Mqtt) => {
    if (over) return;
    over = true;
    clearTimeout(timer);
    clearInterval(again);
    for (const c of clients) if (c !== keep) c.close();
    settle(l);
  };
  const timer = setTimeout(() => finish(null), ms);
  let hello = () => {};
  const again = setInterval(() => hello(), 1500);
  void Promise.all([secretsFor(room), newPair()]).then(async ([{ topic, salt }, pair]) => {
    const mine = enc.encode(await publicOf(pair));
    if (over) return;
    const says: (() => void)[] = [];
    for (const url of brokers) {
      const id = randomId(), me = unhex(id);
      const mqtt = new Mqtt(url, [`${topic}/${id}`, `${topic}/gone`], undefined, times);
      clients.push(mqtt);
      const say = () => mqtt.publish(`${topic}/host`, join([HELLO], me, mine));
      says.push(say);
      mqtt.onready = () => { reached = true; say(); };
      let live: RelayLink | null = null, starting = false;
      const waiting: Bytes[] = [];
      mqtt.onmessage = async (t, b) => {
        if (t.endsWith('/gone')) return live?.suspect();
        const rest = b.slice(1);
        if (b[0] === DATA) { if (live) live.receive(rest); else if (waiting.length < 64) waiting.push(rest); return; }
        if (b[0] !== HELLO || starting || over) return;
        starting = true;
        try {
          const key = await sharedKey(pair, dec.decode(rest), salt);
          if (over) return;
          const l = new RelayLink(id, key, 1, (out) => mqtt.publish(`${topic}/host`, join([DATA], me, out)));
          live = l;
          mqtt.onready = () => {};
          // Leave time for a goodbye to be encrypted and sent.
          const shut = () => { setTimeout(() => mqtt.close(), 400); };
          l.onclose = shut;
          finish({
            id, route: 'relay', get open() { return l.open; },
            get ondata() { return l.ondata; }, set ondata(f) { l.ondata = f; for (const w of waiting.splice(0)) l.receive(w); },
            get onclose() { return l.onclose; }, set onclose(f) { l.onclose = () => { shut(); f?.(); }; },
            send: (m) => l.send(m), close: () => l.close(),
          }, mqtt);
        } catch { starting = false; }
      };
    }
    hello = () => { for (const s of says) s(); };
  });
  return { link, reached: () => reached, cancel: () => finish(null) };
}
