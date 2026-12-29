import type { Avatar, PlayerView, SeatView, StateView } from '../shared/types.ts';
import { ordinal } from '../shared/rank.ts';
import { useGame } from './game.ts';
import { Blot } from './Blot.tsx';
import { Star } from './art.tsx';
import { Dialog } from './dialogs.tsx';

/** Stands in for someone who has left. */
const AWAY: Avatar = { shape: 0, color: 6, eyes: 2, mouth: 2, extra: 0 };
export const ownerName = (s: StateView) => (s.players.find((p) => p.owner) ?? s.players[0]).name;
export const face = (s: StateView, id: string | null) => s.players.find((p) => p.id === id)?.avatar ?? AWAY;

export function Podium({ players, you }: { players: PlayerView[]; you: string }) {
  const list = [...players].sort((a, b) => b.score - a.score), top = list.slice(0, 3);
  const place = (score: number) => 1 + list.filter((p) => p.score > score).length;
  return <>
    <ol className="podium">{[top[1], top[0], top[2]].map((p) => p && <li key={p.id} className={`p${place(p.score)}`}><Blot a={p.avatar} /><b>{p.name}</b><span>{ordinal(place(p.score))}<small>{p.score}</small></span></li>)}</ol>
    {list.length > 3 && <ol className="rest">{list.slice(3).map((p) => <li key={p.id} className={p.id === you ? 'me' : ''}><em>{place(p.score)}</em><Blot a={p.avatar} size={26} /><span>{p.name}</span><small>{p.score}</small></li>)}</ol>}
  </>;
}

/** What everyone earned just now, best total first. The note says who or what they were. */
export function Gains({ s, seats, you }: { s: StateView; seats: (SeatView & { gained: number; note?: string | null })[]; you?: SeatView }) {
  return (
    <ul className="gains">
      {[...seats].sort((a, b) => b.total - a.total || b.gained - a.gained).map((x, i) => (
        <li key={i} className={you && x.name === you.name ? 'me' : ''}>
          <Blot a={face(s, x.id)} size={34} /><span>{x.name}{x.note && <small>{x.note}</small>}</span>
          <b className={x.gained ? 'plus' : ''}>{x.gained ? `+${x.gained}` : '0'}</b><small>{x.total}</small>
        </li>
      ))}
    </ul>
  );
}

export function TableDialog({ close }: { close: () => void }) {
  const g = useGame();
  const s = g.state!;
  const owner = !s.isPublic && s.players.some((p) => p.id === s.you && p.owner);
  const rows = [...s.table].sort((a, b) => b.wins - a.wins || a.played - b.played);
  return (
    <Dialog title="Today's table" close={close}>
      {rows.length ? <>
        <ol className="tablelist">
          {rows.map((r, i) => {
            const place = 1 + rows.filter((q) => q.wins > r.wins).length;
            return (
              <li key={i} className={r.id === s.you ? 'me' : r.id ? '' : 'gone'}>
                <span className={`rank ${r.wins ? `r${place}` : ''}`}>{r.wins ? place : '–'}</span><Blot a={face(s, r.id)} />
                <span className="who"><b>{r.name}</b><small>{r.id === s.you ? 'You · ' : r.id ? '' : 'Left · '}{r.played} {r.played === 1 ? 'game' : 'games'}</small></span>
                <span className="stars" role="img" aria-label={`${r.wins} ${r.wins === 1 ? 'win' : 'wins'}`}>{r.wins > 5 ? <>{r.wins}<Star /></> : r.wins ? Array.from({ length: r.wins }, (_, k) => <Star key={k} />) : '–'}</span>
              </li>
            );
          })}
        </ol>
        <ul className="log" aria-label="Games played">{s.log.map((l, i) => <li key={i}><span>{l.game}</span><b>{l.won}</b></li>)}</ul>
        {owner && <button className="btn quiet" onClick={() => g.send({ t: 'cleartable' })}>Clear table</button>}
      </> : <p>One star for each game won. Finish a game and it shows up here.</p>}
    </Dialog>
  );
}
