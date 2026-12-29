import { useEffect, useRef, useState } from 'react';
import type { DashView } from '../shared/types.ts';
import { useGame } from './game.ts';
import { Blot } from './Blot.tsx';
import { Frame } from './Frame.tsx';
import { Gains, Podium, face } from './Scores.tsx';
import { Ruler, Soon, useSeconds } from './Ruler.tsx';
import type { Panel } from './App.tsx';

const SEND_MS = 250;

/** The four boxes. Words go to the room as they are typed, so running out of time loses nothing. */
function Write({ v }: { v: DashView }) {
  const g = useGame();
  const [words, setWords] = useState(() => v.cats.map((_, i) => v.mine[i] ?? ''));
  const now = useRef(words), sent = useRef(words), timer = useRef<ReturnType<typeof setTimeout>>(undefined), boxes = useRef<(HTMLInputElement | null)[]>([]);
  const flush = useRef(() => {
    clearTimeout(timer.current);
    now.current.forEach((text, i) => { if (text !== sent.current[i]) g.act({ k: 'fill', i, text }); });
    sent.current = now.current;
  }).current;
  useEffect(() => { boxes.current[0]?.focus({ preventScroll: true }); return flush; }, [flush]);
  useEffect(() => { if (v.step === 'lock') flush(); }, [v.step, flush]);
  useEffect(() => {
    const show = () => { const el = document.activeElement; if (el instanceof HTMLInputElement) el.scrollIntoView({ block: 'center' }); };
    window.visualViewport?.addEventListener('resize', show);
    return () => window.visualViewport?.removeEventListener('resize', show);
  }, []);
  const type = (i: number, text: string) => {
    now.current = now.current.map((w, k) => (k === i ? text : w));
    setWords(now.current);
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, SEND_MS);
  };
  const done = () => { flush(); g.act({ k: 'done' }); };
  const mine = v.seats[v.me], ready = v.seats.filter((s) => s.done && s.id);
  return (
    <form onSubmit={(e) => { e.preventDefault(); const at = boxes.current.indexOf(document.activeElement as HTMLInputElement); if (at >= 0 && at < v.cats.length - 1) boxes.current[at + 1]?.focus(); else done(); }}>
      <div className="boxes">
        {v.cats.map((c, i) => (
          <label className="field" key={c}>{c}
            <input ref={(el) => { boxes.current[i] = el; }} value={words[i]} maxLength={24} placeholder={`Starts with ${v.letter}`} disabled={v.step === 'lock'} autoComplete="off" autoCorrect="off" autoCapitalize="words" spellCheck={false}
              enterKeyHint={i < v.cats.length - 1 ? 'next' : 'done'} onChange={(e) => type(i, e.target.value)} onFocus={(e) => { const el = e.currentTarget; setTimeout(() => el.scrollIntoView({ block: 'center' }), 50); }} />
          </label>
        ))}
      </div>
      <button type="button" className="btn primary big" disabled={mine?.done || v.step === 'lock'} onClick={done}>{v.step === 'lock' ? "Time's up" : mine?.done ? 'Done. Type to change it' : 'Done'}</button>
      {ready.length > 0 && <div className="chips"><span className="sr">{ready.length} of {v.seats.length} are done</span>{ready.map((s) => <span className="chip" key={s.id}><Blot a={face(g.state!, s.id)} />Done</span>)}</div>}
    </form>
  );
}

function Review({ v, owner }: { v: DashView; owner: boolean }) {
  const g = useGame();
  const s = g.state!, cat = v.cats[v.page], rows = v.rows ?? [];
  const secs = useSeconds(g.deadline), any = rows.some((r) => r.ok);
  return <>
    <div className="dashhead"><div className="letter small">{v.letter}</div><div><h2 aria-live="polite">{cat}</h2><p className="note">{any ? `Not a real ${cat === 'Name' ? 'name' : cat.toLowerCase()}? Tap No.` : 'Nobody had one!'}</p></div></div>
    <div className="dots" aria-hidden="true">{v.cats.map((c, i) => <span key={c} className={i === v.page ? 'now' : ''}>{c}</span>)}</div>
    <ul className="answers">
      {rows.map((r) => {
        const seat = v.seats[r.seat], me = r.seat === v.me;
        return (
          <li key={r.seat} className={!r.text ? 'none' : r.pts ? '' : 'out'}>
            <Blot a={face(s, seat.id)} />
            <div><small>{seat.name}{me && ' · you'}{r.no > 0 && ` · ${r.no} said no`}{r.text && !r.ok && ` · not a word with ${v.letter}`}</small><b>{r.text || 'No answer'}</b></div>
            <span className={`pts ${r.pts === 10 ? '' : r.pts ? 'half' : 'zero'}`} aria-label={`${r.pts} points${r.pts === 5 ? ', shared' : ''}`}>{r.pts}</span>
            {r.ok && !me && v.me >= 0 ? <button className="nobtn" aria-pressed={r.myNo} aria-label={`No, ${r.text} is not right`} onClick={() => g.act({ k: 'no', seat: r.seat })}>No</button> : <span />}
          </li>
        );
      })}
    </ul>
    <div className="row split"><span className="note" role="timer">{v.page < v.cats.length - 1 ? 'Next box' : 'Scores'} in {secs}</span>{owner && <Soon key={v.page} className="btn" onClick={() => g.act({ k: 'next' })}>Next</Soon>}</div>
  </>;
}

export function Dash({ v, open }: { v: DashView; open: (p: Panel) => void }) {
  const g = useGame();
  const s = g.state!, owner = s.players.some((p) => p.id === s.you && p.owner), secs = useSeconds(g.deadline);
  const writing = v.step === 'write' || v.step === 'lock';
  return (
    <Frame where={<>Round <b>{v.round}</b> of {v.rounds}</>} title="Letter Dash" open={open}>
      <section className={`paper card stack ${writing ? 'writing' : ''}`}>
        {v.step === 'ready' && <div className="moment"><p className="note">Round {v.round}</p><h2 aria-live="polite">Get ready to write</h2><div className="count">{secs}</div><p>One name, place, animal and thing. All with the same letter.</p></div>}
        {writing && <>
          <div className="dashhead sticky">
            <div className="letter" role="img" aria-label={`The letter is ${v.letter}`}>{v.letter}</div>
            <div className="stack"><b className="hush">Every answer starts with {v.letter}</b><Ruler deadline={g.deadline} total={s.msTotal} hurry={v.step === 'write'} /></div>
          </div>
          {v.me >= 0 ? <Write key={v.round} v={v} /> : <p className="waiting" role="status">You join in the next round</p>}
        </>}
        {v.step === 'review' && <Review v={v} owner={owner} />}
        {v.step === 'scores' && <><h2 aria-live="polite">After round {v.round}</h2><Gains s={s} seats={v.seats} you={v.seats[v.me]} /><p className="note center" role="timer">{v.round < v.rounds ? 'Next letter' : 'Results'} in {secs}</p></>}
        {v.step === 'over' && <div className="moment"><h2 aria-live="polite">{s.log[0]?.won ?? 'Game over'}</h2><Podium players={s.players.filter((p) => v.seats.some((x) => x.id === p.id))} you={s.you} /></div>}
      </section>
    </Frame>
  );
}
