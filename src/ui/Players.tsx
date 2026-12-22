import { useState } from 'react';
import type { PlayerView } from '../shared/types.ts';
import { ordinal, ranks, started } from '../shared/rank.ts';
import { useGame } from './game.ts';
import { Blot } from './Blot.tsx';
import { Icon } from './icons.tsx';
import { Dialog } from './dialogs.tsx';

export function PlayerDialog({ p, close }: { p: PlayerView; close: () => void }) {
  const g = useGame();
  const s = g.state!;
  const iAmOwner = s.players.some((q) => q.id === s.you && q.owner);
  const muted = g.muted.has(p.id);
  const act = (fn: () => void) => () => { fn(); close(); };
  return (
    <Dialog title={p.name} close={close}>
      <div className="whois"><Blot a={p.avatar} size={120} />
        <div className="stack">
          <button className="btn" onClick={act(() => g.toggleMute(p.id))}>{muted ? 'Unmute chat' : 'Mute chat'}</button>
          {iAmOwner ? <>
            <button className="btn" onClick={act(() => g.send({ t: 'kick', id: p.id, ban: false }))}>Kick from room</button>
            <button className="btn danger" onClick={act(() => g.send({ t: 'kick', id: p.id, ban: true }))}>Ban from room</button>
          </> : !p.host && <button className="btn danger" disabled={s.players.length < 3} onClick={act(() => g.send({ t: 'votekick', id: p.id }))}>Vote to kick</button>}
        </div>
      </div>
      {!iAmOwner && (p.host ? <p>This player's device is running the room, so they can't be kicked.</p> : s.players.length < 3 && <p>A vote needs at least 3 players.</p>)}
    </Dialog>
  );
}

export function Players() {
  const g = useGame();
  const s = g.state!;
  const [who, setWho] = useState<string | null>(null);
  const places = ranks(s.players), scored = started(s.players);
  const list = [...s.players].sort((a, b) => b.score - a.score);
  const open = s.players.find((p) => p.id === who);
  return (
    <section className="players paper" aria-label="Players">
      <ol>
        {list.map((p) => {
          const you = p.id === s.you, draws = p.id === s.drawerId;
          return (
            <li key={p.id} className={`${p.guessed ? 'got' : ''} ${draws ? 'draws' : ''} ${you ? 'you' : ''}`}>
              <button disabled={you} onClick={() => setWho(p.id)}>
                <span className={`rank ${scored ? `r${places.get(p.id)}` : ''}`} aria-label={scored ? `${ordinal(places.get(p.id)!)} place` : 'No place yet'}>{scored ? places.get(p.id) : '–'}</span>
                <span className="face"><Blot a={p.avatar} />{draws && <i><Icon n="brush" size={14} /></i>}{p.guessed && <i><Icon n="check" size={14} /></i>}</span>
                <span className="who"><b>{p.name}</b><small>{p.score} pts{you && ' · you'}{p.bot && ' · bot'}{g.muted.has(p.id) && ' · muted'}</small></span>
                <span className="sr">{draws ? 'is drawing' : p.guessed ? 'guessed it' : ''}</span>
              </button>
            </li>
          );
        })}
      </ol>
      {open && <PlayerDialog p={open} close={() => setWho(null)} />}
    </section>
  );
}
