import { Room } from './engine.ts';
import type { Clock } from './engine.ts';
import { PROTO } from './types.ts';
import type { Act, ClientMsg, ServerMsg, Setup, StateView } from './types.ts';

/** One phone passed around the room. It is a normal room with nobody connected to it, so it needs no code and no internet. */
export interface Local {
  /** Exactly what this player would see on a phone of their own. */
  state(seat: number): StateView;
  act(seat: number, a: Act): void;
  /** What the room's owner can do. */
  owner(m: ClientMsg): void;
  close(): void;
}

export function openLocal(o: { names: string[]; chit: Partial<Setup['chit']>; words?: string; onChange(): void; onEnd(): void; clock?: Clock; random?: () => number }): Local {
  let open = true, started = false;
  const id = (seat: number) => `s${seat}`;
  const room = new Room({
    code: 'LOCAL', isPublic: false, onePhone: true, settings: { maxPlayers: 20 }, clock: o.clock, random: o.random,
    send: (to: string, m: ServerMsg) => {
      if (!open || !started || to !== id(0) || m.t !== 'state') return;
      if (m.s.phase === 'lobby') { started = false; o.onEnd(); } else o.onChange();
    },
  });
  o.names.forEach((name, i) => room.join(id(i), { name, clientId: id(i), v: PROTO, avatar: { shape: (i * 5 + 1) % 8, color: i % 10, eyes: (i * 3 + 1) % 8, mouth: (i * 5) % 8, extra: (i * 7) % 9 } }));
  const owner = (m: ClientMsg) => room.handle(id(0), m);
  owner({ t: 'settings', settings: {}, customWords: o.words ?? '' });
  owner({ t: 'game', id: 'chit' });
  owner({ t: 'setup', s: { chit: o.chit } });
  owner({ t: 'start' });
  started = true;
  return { state: (seat) => room.view(id(seat)), act: (seat, a) => room.handle(id(seat), { t: 'act', a }), owner, close: () => { open = false; room.dispose(); } };
}
