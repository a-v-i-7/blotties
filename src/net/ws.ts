import { cleanServerMsg } from '../shared/clean.ts';
import { PROTO } from '../shared/types.ts';
import { PING_MS, SILENCE_MS, forRoom } from './session.ts';
import type { Handlers, Intent, Profile, Session } from './session.ts';

/** Plays through a self-hosted Blotties server instead of directly between players. */
export async function connectWS(url: string, intent: Intent, me: Profile, h: Handlers): Promise<Session> {
  const profile = await forRoom(me, url);
  return new Promise((resolve, reject) => {
    let ws: WebSocket;
    try { ws = new WebSocket(url); } catch { return reject(new Error("That server address doesn't look right. Check it in Settings.")); }
    let live = false, over = false, seen = Date.now();
    let beat: ReturnType<typeof setInterval> | undefined;
    const finish = (reason: string | null) => {
      if (over) return;
      over = true;
      clearInterval(beat);
      clearTimeout(timer);
      ws.close();
      if (!live) reject(new Error(reason ?? 'Cancelled')); else if (reason) h.onLost(reason);
    };
    const timer = setTimeout(() => finish("The server didn't answer."), 15000);
    ws.onopen = () => ws.send(JSON.stringify({ t: 'enter', intent, hello: { t: 'hello', ...profile, v: PROTO } }));
    ws.onmessage = (e) => {
      if (over) return;
      seen = Date.now();
      let raw: unknown;
      try { raw = JSON.parse(e.data); } catch { return; }
      const m = cleanServerMsg(raw);
      if (!m) return;
      if (m.t === 'bye') return finish(m.reason);
      if (!live) {
        live = true;
        clearTimeout(timer);
        beat = setInterval(() => {
          if (Date.now() - seen > SILENCE_MS) finish('Lost the connection to the server.');
          else if (ws.readyState === WebSocket.OPEN) ws.send('{"t":"ping"}');
        }, PING_MS);
        resolve({ hosting: false, route: 'server', close: () => finish(null), send: (msg) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); } });
      }
      if (m.t !== 'ping') h.onMessage(m);
    };
    ws.onclose = () => finish(live ? 'Lost the connection to the server.' : "Couldn't connect to the server.");
  });
}
