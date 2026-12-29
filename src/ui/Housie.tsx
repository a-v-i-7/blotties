import { useState } from 'react';
import type { HousieView } from '../shared/types.ts';
import { PRIZES } from '../shared/games/housie.ts';
import { useGame } from './game.ts';
import { Dab } from './art.tsx';
import { Dialog } from './dialogs.tsx';
import { Frame } from './Frame.tsx';
import { Podium, ownerName } from './Scores.tsx';
import { Ruler, Soon, useSeconds } from './Ruler.tsx';
import type { Panel } from './App.tsx';

/** Outlives the screen, so a dropped connection doesn't wipe the ticket clean. */
let marks = { ticket: '', set: new Set<number>() };

export function Housie({ v, open }: { v: HousieView; open: (p: Panel) => void }) {
  const g = useGame();
  const s = g.state!, owner = s.players.some((p) => p.id === s.you && p.owner), secs = useSeconds(g.deadline);
  const [all, setAll] = useState(false);
  const [, redraw] = useState(0);
  const [slip, setSlip] = useState('');
  const key = v.ticket?.join() ?? '';
  if (key && marks.ticket !== key) marks = { ticket: key, set: new Set() };
  const called = new Set(v.called), last = v.called.at(-1);
  const mark = (nums: number[], on: boolean) => { for (const n of nums) if (on) marks.set.add(n); else marks.set.delete(n); redraw((x) => x + 1); };
  const tap = (n: number) => { if (!called.has(n)) return setSlip(`${n} has not been called yet`); setSlip(''); mark([n], !marks.set.has(n)); };
  const names = (by: number[]) => by.map((i) => (i === v.me ? 'You' : v.seats[i].name)).join(', ');

  return (
    <Frame where={<>Number <b>{v.called.length}</b> of 90</>} title="Blot Housie" open={open} tall={v.step !== 'over'}>
      {v.step === 'over' ? <section className="paper card moment"><h2 aria-live="polite">{s.log[0]?.won ?? 'Game over'}</h2><Podium players={s.players.filter((p) => v.seats.some((x) => x.id === p.id))} you={s.you} /></section> : <>
        <div className="caller">
          <div className="ball" role="status" aria-label={last ? `Number ${last}` : 'Get ready'}>{last ?? secs}</div>
          <div className="stack"><b>{last ? v.called.length > 1 ? 'Before that' : 'Here we go' : 'Here are your tickets. First number soon.'}</b><div className="past" aria-hidden="true">{v.called.slice(-6, -1).reverse().map((n) => <i key={n}>{n}</i>)}</div></div>
          {owner && !v.pace && v.step === 'play' && v.called.length < 90
            ? <Soon key={v.called.length} className="btn primary" disabled={s.msLeft !== null} onClick={() => g.act({ k: 'next' })}>{s.msLeft !== null ? 'Checking a claim' : 'Next number'}</Soon>
            : g.deadline !== null ? <Ruler deadline={g.deadline} total={s.msTotal} /> : v.step === 'play' && <p>{ownerName(s)} calls the next number</p>}
        </div>
        {v.ticket ? <>
          <section className="paper" aria-label="Your ticket">
            <div className="ticket">{v.ticket.map((n, i) => (n
              ? <button key={i} className={marks.set.has(n) ? 'dab' : ''} aria-pressed={marks.set.has(n)} aria-label={`${n}${called.has(n) ? ', called' : ''}`} onClick={() => tap(n)}>{marks.set.has(n) && <Dab n={n} />}<span>{n}</span></button>
              : <i key={i} />))}</div>
          </section>
          <p className="slip" role="status">{v.locked ? 'Not complete yet. You can claim again after the next number.' : slip}</p>
          <div className="row even"><button className="btn ghost small" onClick={() => { setSlip(''); mark(v.ticket!.filter((n) => called.has(n)), true); }}>Mark all called</button><button className="btn ghost small" onClick={() => setAll(true)}>All numbers</button></div>
        </> : <p className="waiting light">You are watching this game, because you came in late or left partway. You get a ticket in the next one.</p>}
        <section className="paper card tight">
          <ul className="prizes">
            {v.prizes.map((p, i) => {
              const claimed = p.by.includes(v.me);
              return (
                <li key={i}><b>{PRIZES[i].name}</b><em aria-label={`${p.pts} points`}>{p.pts}</em>
                  {p.by.length > 0 && (!p.open || claimed || v.me < 0) ? <span className={p.open ? 'wait' : 'won'}>{names(p.by)}{p.open ? ' · claimed' : p.by.length > 1 ? ` · ${Math.floor(p.pts / p.by.length)} each` : ' won'}</span>
                    : v.me >= 0 && <button className="btn primary small" disabled={v.locked || v.step !== 'play'} aria-label={`Claim ${PRIZES[i].name}`} onClick={() => g.act({ k: 'claim', prize: i })}>{p.open ? 'Claim too' : 'Claim'}</button>}
                </li>
              );
            })}
          </ul>
        </section>
      </>}
      {all && <Dialog title="All numbers" close={() => setAll(false)}><div className="board">{Array.from({ length: 90 }, (_, i) => i + 1).map((n) => <i key={n} className={n === last ? 'last' : called.has(n) ? 'on' : ''}>{n}</i>)}</div><p className="note">{v.called.length} called, {90 - v.called.length} to go.</p></Dialog>}
    </Frame>
  );
}
