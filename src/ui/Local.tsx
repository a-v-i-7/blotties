import { useEffect, useRef, useState } from 'react';
import { DEFAULT_SETUP } from '../shared/types.ts';
import type { ChitView, Setup } from '../shared/types.ts';
import { CHIT_LIMITS } from '../shared/games/chit.ts';
import { cleanSetup } from '../shared/clean.ts';
import { openLocal } from '../shared/local.ts';
import type { Local as LocalRoom } from '../shared/local.ts';
import { useGame } from './game.ts';
import { Blot } from './Blot.tsx';
import { Lock, Seal } from './art.tsx';
import { ChitStage, Redeal, leadFor, whereFor } from './Chit.tsx';
import { ChitOptions, KINDS, span } from './ChitSetup.tsx';
import { KindRows } from './Chooser.tsx';
import { Dialog } from './dialogs.tsx';
import { Icon } from './icons.tsx';
import { Peek } from './Peek.tsx';
import { face } from './Scores.tsx';
import { play } from './sound.ts';

/** From a room, the names and game are known already. From the home screen, they are what was used last. */
export interface LocalStart { names: string[]; chit: Setup['chit'] | null }

export function Local({ start, leave, quit, playing }: { start: LocalStart; leave: () => void; quit: () => void; playing: (on: boolean) => void }) {
  const g = useGame();
  const [chit, setChitState] = useState(() => start.chit ?? cleanSetup({ chit: g.prefs.localChit }, DEFAULT_SETUP).chit);
  const [step, setStep] = useState<'pick' | 'names'>(start.chit ? 'names' : 'pick');
  const [names, setNames] = useState(() => { const n = start.names.length ? start.names : g.prefs.localNames; return n.length ? n : ['', '', '', '']; });
  const [room, setRoom] = useState<LocalRoom | null>(null);
  const [tuning, setTuning] = useState(false);
  const [, redraw] = useState(0);
  const deadline = useRef<number | null>(null), current = useRef<LocalRoom | null>(null), last = useRef('');
  const boxes = useRef<HTMLOListElement>(null);

  const setChit = (p: Partial<Setup['chit']>) => {
    const next = cleanSetup({ chit: p }, { ...DEFAULT_SETUP, chit }).chit;
    setChitState(next);
    g.setPrefs({ localChit: next });
  };
  const stop = () => { current.current?.close(); current.current = null; setRoom(null); playing(false); };
  useEffect(() => () => { current.current?.close(); }, []);

  const [min, max] = CHIT_LIMITS[chit.kind];
  const typed = names.map((n) => n.trim()).filter(Boolean);
  const begin = () => {
    g.setPrefs({ localNames: typed });
    setNames(typed);
    const changed = () => {
      const s = current.current?.state(0);
      if (!s) return;
      deadline.current = s.msLeft === null ? null : performance.now() + s.msLeft;
      const now = (s.play as ChitView | null)?.step ?? '';
      if (now !== last.current) { last.current = now; if (now === 'result') play('end'); if (now === 'over') play('win'); }
      redraw((n) => n + 1);
    };
    const r = openLocal({ names: typed, chit, words: g.prefs.customWords, onChange: changed, onEnd: stop });
    current.current = r;
    setRoom(r);
    playing(true);
    changed();
  };

  if (room) return <Passing room={room} deadline={deadline.current} quit={quit} />;
  const back = <header className="bar"><button className="btn ghost small" onClick={() => (step === 'names' && !start.chit ? setStep('pick') : leave())}><Icon n="left" size={18} />Back</button></header>;
  if (step === 'pick') return (
    <main className="frame single"><div className="gbody">{back}
      <section className="paper card stack">
        <div><h2>Pass one phone around</h2><p className="note">The app deals the secret chits. You play out loud.</p></div>
        <KindRows pick={(kind) => { setChit({ kind }); setStep('names'); }} />
      </section>
    </div></main>
  );
  const blank = chit.kind === 'own' && !chit.lines.length, go = () => (blank ? setTuning(true) : begin());
  const problem = typed.length < min ? `Needs ${min - typed.length} more` : typed.length > max ? `At most ${max} can play` : '';
  return (
    <main className="frame single"><div className="gbody">{back}
      <form className="paper card stack" onSubmit={(e) => { e.preventDefault(); const list = [...boxes.current!.querySelectorAll('input')], at = list.indexOf(document.activeElement as HTMLInputElement); if (at >= 0 && at < list.length - 1) list[at + 1].focus(); else if (!problem) go(); }}>
        <div><h2>{KINDS[chit.kind].name}</h2><p className="note">{span([min, max])}. Sit in this order to pass the phone easily.</p></div>
        <ol className="names" ref={boxes}>{names.map((n, i) => (
          <li key={i}><em>{i + 1}</em><input aria-label={`Player ${i + 1}`} value={n} placeholder="Name" maxLength={20} autoComplete="off" autoCapitalize="words" spellCheck={false} enterKeyHint={i < names.length - 1 ? 'next' : 'done'} onChange={(e) => setNames(names.map((x, k) => (k === i ? e.target.value : x)))} />
            <button type="button" className="iconbtn" aria-label={`Remove ${n || `player ${i + 1}`}`} onClick={() => setNames(names.filter((_, k) => k !== i))}><Icon n="close" size={18} /></button></li>
        ))}</ol>
        <div className="row even">{names.length < max && <button type="button" className="btn" onClick={() => { setNames([...names, '']); setTimeout(() => boxes.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus()); }}>Add a player</button>}
          <button type="button" className="btn" onClick={() => setTuning(true)}>{chit.kind === 'own' ? 'Write the chits' : 'Options'}</button></div>
        <button type="button" className="btn primary big" disabled={!!problem} onClick={go}>{problem || (blank ? 'Write the chits' : chit.kind === 'charades' ? 'Make the teams' : 'Deal the chits')}</button>
      </form>
      {tuning && <Dialog title={KINDS[chit.kind].name} close={() => setTuning(false)}><ChitOptions key={chit.kind} c={chit} set={setChit} words={() => {}} /><button className="btn primary" onClick={() => setTuning(false)}>Done</button></Dialog>}
    </div></main>
  );
}

/** The phone goes round: pass, hold to look, locked, pass on. No step can be gone back to. */
function Passing({ room, deadline, quit }: { room: LocalRoom; deadline: number | null; quit: () => void }) {
  const [looking, setLooking] = useState<{ seat: number; deal: number; stage: 'look' | 'locked' } | null>(null);
  const s = room.state(0), v = s.play as ChitView;
  const act: Parameters<typeof ChitStage>[0]['act'] = (a, seat = 0) => room.act(seat, a);
  const here = looking?.deal === v.dealId ? looking : null;
  const film = v.kind === 'charades';
  const next = film ? (v.seats[v.turn]?.seen ? -1 : v.turn) : v.seats.findIndex((x) => x.in && !x.seen);
  const need = here || ((v.step === 'peek' || (film && v.step === 'play')) && next >= 0);
  const pass = () => setLooking(null);

  let body;
  if (!need) body = <ChitStage s={s} v={v} deadline={deadline} owner one act={act} />;
  else if (here) {
    const me = v.seats[here.seat];
    body = (
      <section className="paper card stack">
        <div className="moment"><h2>{me.name}, this is your {film ? 'film' : 'chit'}</h2></div>
        {here.stage === 'locked'
          ? <div className="chit locked"><Lock /><span className="hint">Locked</span><span className="t3">Nobody can open this chit again.</span></div>
          : <Peek read={() => (room.state(here.seat).play as ChitView).chit} lead={leadFor(v)} seen={() => { setLooking({ ...here, stage: 'locked' }); room.act(here.seat, { k: 'done' }); }} />}
        <p className="note center" role="status">{here.stage === 'locked' ? 'Remember it. Tell no one.' : 'Hold your finger on the chit to look. Let go to hide it. It opens only once.'}</p>
        {here.stage === 'locked'
          ? <button className="btn primary big" onClick={pass}>{next < 0 ? (film ? 'I am ready' : 'Everyone has looked. Play!') : `Pass the phone to ${v.seats[next].name}`}</button>
          : <button className="btn quiet small" onClick={pass}>I am not {me.name}</button>}
      </section>
    );
  } else {
    const who = v.seats[next];
    body = <>
      <section className="paper card moment">
        <p className="note">{film ? 'Next to act. Pass the phone to' : 'Pass the phone to'}</p>
        <Blot a={face(s, who.id)} size={124} />
        <h2 className="passto" aria-live="polite">{who.name}</h2>
        <button className="btn primary big" onClick={() => setLooking({ seat: next, deal: v.dealId, stage: 'look' })}>I am {who.name}</button>
        <p className="note">Only {who.name} should look at the next screen.</p>
      </section>
      {!film && <section className="paper card stack">
        <ul className="seals" aria-label="Chits">{v.seats.map((x, i) => x.in && <li key={i} className={i === next ? 'next' : ''}><Seal open={x.seen} /><span>{x.name}</span><small>{x.seen ? 'Opened' : i === next ? 'Next' : 'Sealed'}</small></li>)}</ul>
        <Redeal act={() => room.act(0, { k: 'redeal' })} label="My chit was opened by someone else" />
      </section>}
    </>;
  }
  return <main className="frame single"><header className="top"><div className="round"><span className="rnd">{whereFor(v)}</span></div><h1 className="word">{v.title}</h1><div className="actions"><button className="iconbtn light" aria-label="End this game" onClick={quit}><Icon n="exit" /></button></div></header><div className="gbody">{body}</div></main>;
}
