// A stand-in for the public message broker, which can lose, delay and cut off messages. Shared by the relay tests.
import { after } from 'node:test';
import { WebSocketServer } from 'ws';
import type { AddressInfo } from 'node:net';

// A tiny MQTT broker that can lose messages, split packets, and record what it saw.
export function broker(loss: (topic: string) => boolean, delay = 0, sideOf: (nth: number) => number = () => 0) {
  const side = new Map<any, number>(); let nth = 0;
  const frozen = new Set<any>(), deaf = new Set<any>();
  const wss = new WebSocketServer({ port: 0, handleProtocols: () => 'mqtt' });
  const subs = new Map<any, string[]>(), seen: Buffer[] = [];
  wss.on('connection', (ws) => {
    subs.set(ws, []); side.set(ws, sideOf(nth++));
    ws.on('message', (d: Buffer) => {
      if (frozen.has(ws)) return;
      if (d[0] === 0xc0) ws.send(Buffer.from([0xd0, 0]));
      let i = 1; while (d[i] & 128) i++;
      const b = d.subarray(i + 1);
      if (d[0] === 0x10) ws.send(Buffer.from([0x20, 2, 0, 0]));
      if (d[0] === 0x82) {
        for (let p = 2; p < b.length;) { const n = b.readUInt16BE(p); subs.get(ws)!.push(b.subarray(p + 2, p + 2 + n).toString()); p += 3 + n; }
        ws.send(Buffer.from([0x90, 3, 0, 1, 0]));
      }
      if (d[0] === 0x30) {
        seen.push(d);
        const topic = b.subarray(2, 2 + b.readUInt16BE(0)).toString();
        if (loss(topic) || deaf.has(ws)) return;
        for (const [to, list] of subs) if (list.includes(topic) && side.get(to) === side.get(ws) && !frozen.has(to) && !deaf.has(to)) { const cut = Math.floor(d.length / 2), go = () => { to.send(d.subarray(0, cut)); to.send(d.subarray(cut)); }; if (delay) setTimeout(go, delay); else go(); }
      }
    });
    ws.on('close', () => subs.delete(ws));
  });
  after(() => { for (const c of wss.clients) c.terminate(); wss.close(); });
  const replay = (d: Buffer) => { let i = 1; while (d[i] & 128) i++; const b = d.subarray(i + 1), topic = b.subarray(2, 2 + b.readUInt16BE(0)).toString(); for (const [to, list] of subs) if (list.includes(topic)) to.send(d); };
  return { replay, url: () => `ws://localhost:${(wss.address() as AddressInfo).port}`, seen, /** Like a phone changing networks: the connections look open to both ends, but nothing gets through. */
    freeze: () => { for (const c of wss.clients) frozen.add(c); }, /** Still answers checks, but passes nothing on. */
    deafen: () => { for (const c of wss.clients) deaf.add(c); }, count: () => wss.clients.size, kick: () => { for (const c of wss.clients) c.terminate(); } };
}
export const until = async (ok: () => boolean, what: string) => { for (let i = 0; i < 400; i++) { if (ok()) return; await new Promise((r) => setTimeout(r, 25)); } throw new Error(`timed out: ${what}`); };
