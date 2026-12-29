import { useState } from 'react';
import type { Act, ChitView, StateView } from '../shared/types.ts';
import { ACCUSE, TEAMS } from '../shared/games/chit.ts';
import { useGame } from './game.ts';
import { Blot } from './Blot.tsx';
import { Lock } from './art.tsx';
import { Dialog } from './dialogs.tsx';
import { Frame } from './Frame.tsx';
import { Peek } from './Peek.tsx';
import { Gains, Podium, face, ownerName } from './Scores.tsx';
import { Ruler, Soon, useSeconds } from './Ruler.tsx';
import type { Panel } from './App.tsx';

type Chit = NonNullable<ChitView['chit']>;
export const leadFor = (v: ChitView) => (c: Chit) => (v.kind === 'charades' ? 'Act out' : v.kind === 'own' ? 'Your chit' : v.kind === 'spy' && c.title !== 'Spy' ? 'The place is' : 'You are the');
export const whereFor = (v: ChitView) => (v.step === 'teams' ? 'Teams' : <>{v.kind === 'charades' ? 'Turn' : 'Deal'} <b>{v.deal}</b>{v.deals > 0 && ` of ${v.deals}`}</>);

export interface ChitProps {
  s: StateView;
  v: ChitView;
  deadline: number | null;
  owner: boolean;
  /** One phone is passed around, so this screen speaks for whoever's turn it is. */
  one?: boolean;
  act(a: Act, seat?: number): void;
}

export function Sure({ title, text, yes, go, close }: { title: string; text: string; yes: string; go: () => void; close: () => void }) {
  return (
    <Dialog title={title} close={close}>
      <p>{text}</p>
      <div className="row even"><button className="btn quiet" onClick={close}>Go back</button><button className="btn primary" onClick={() => { close(); go(); }}>{yes}</button></div>
    </Dialog>
  );
}

/** Starts the round over with new chits. Remembering is part of the game, so this is the only way out. */
export function Redeal({ act, label = 'I forgot my chit. Deal again' }: { act: () => void; label?: string }) {
  const [ask, setAsk] = useState(false);
  return <>
    <button className="btn quiet small" onClick={() => setAsk(true)}>{label}</button>
    {ask && <Sure title="Deal new chits?" text="Everyone gets a new chit, and the old ones no longer count. No points are lost." yes="Deal again" go={act} close={() => setAsk(false)} />}
  </>;
}

const Teams = ({ v }: { v: ChitView }) => {
  const now = v.seats[v.turn]?.team;
  return <div className="teams">{TEAMS.map((t, i) => <div key={t} className={now === i + 1 ? 'on' : ''}><b>{v.teamPts[i]}</b>{t}<small>{now === i + 1 ? 'Acting now' : v.turn < 0 ? '' : 'Watching'}</small></div>)}</div>;
};

function TeamSheet({ s, v, owner, act }: ChitProps) {
  const size = (t: number) => v.seats.filter((x) => x.team === t && x.id).length, ok = size(1) > 1 && size(2) > 1;
  return (
    <section className="paper card stack">
      <div><h2>Two teams</h2><p className="note">{owner ? 'Tap a name to move them to the other team.' : 'Tap your own name to change teams.'}</p></div>
      <div className="sides">{TEAMS.map((t, i) => (
        <div key={t}><h3>{t}</h3><ul>{v.seats.map((x, seat) => x.team === i + 1 && (
          <li key={seat}><button disabled={!owner && seat !== v.me} onClick={() => act({ k: 'pick', seat })}><Blot a={face(s, x.id)} /><span>{x.name}</span></button></li>
        ))}</ul></div>
      ))}</div>
      {owner ? <button className="btn primary big" disabled={!ok} onClick={() => act({ k: 'next' })}>{ok ? 'Start with Team Mango' : 'Each team needs 2 players'}</button> : <p className="waiting" role="status">Waiting for {ownerName(s)} to start</p>}
    </section>
  );
}

function Suspects({ s, v, pick, skip, chosen }: { s: StateView; v: ChitView; pick: (seat: number) => void; skip: (seat: number) => boolean; chosen?: number }) {
  return <div className="suspects">{v.seats.map((x, i) => x.in && !skip(i) && <button key={i} aria-pressed={chosen === i} onClick={() => pick(i)}><Blot a={face(s, x.id)} /><span>{x.name}</span></button>)}</div>;
}

function Accuse(p: ChitProps) {
  const { s, v, act, one } = p;
  const [who, setWho] = useState(-1);
  const { roles, target } = ACCUSE[v.kind as 'raja' | 'thirudan'];
  const mine = one || v.turn === v.me, name = v.seats[v.turn]?.name ?? '', bad = roles[target].name;
  return (
    <section className="paper card stack">
      <div className="chips">{v.seats.map((x, i) => x.role && <span key={i} className={`chip ${i === v.turn ? 'on' : ''}`}><Blot a={face(s, x.id)} />{i === v.me && !one ? 'You are' : `${x.name} is`} the {x.role}</span>)}</div>
      {mine ? <>
        <h2 aria-live="polite">{one ? `${name}, who` : 'Who'} is the {bad}?</h2>
        <Suspects s={s} v={v} pick={setWho} chosen={who} skip={(i) => !!v.seats[i].role} />
        <p className="note center">Ask, listen, watch their faces. Then tap one.</p>
      </> : <div className="moment"><h2 aria-live="polite">{name} is looking for the {bad}</h2><p>Play it out loud. If you are the {bad}, look innocent.</p></div>}
      {!one && v.chit && <Peek read={() => v.chit} lead={leadFor(v)} seen={() => {}} prompt="Hold to look again" />}
      {(one || v.me >= 0) && <Redeal act={() => act({ k: 'redeal' })} label={one ? undefined : 'Something went wrong. Deal again'} />}
      {who >= 0 && <Sure title={`Say ${v.seats[who].name} is the ${bad}?`} text="You cannot change it after this." yes="Yes, I am sure" close={() => setWho(-1)} go={() => act({ k: 'pick', seat: who }, v.turn)} />}
    </section>
  );
}

function Film({ s, v, act, owner, one, deadline }: ChitProps) {
  const actor = v.seats[v.turn], mine = one || v.turn === v.me, secs = useSeconds(deadline);
  const up = deadline === null || secs === 0;
  const result = (ok: boolean) => act({ k: 'result', ok }, one ? v.turn : undefined);
  const swap = v.swaps > 0 && mine && <button className="btn quiet" onClick={() => act({ k: 'swap' }, v.turn)}>Another film</button>;
  return <>
    <Teams v={v} />
    <section className="paper card stack">
      {v.step === 'play' && <div><div className="clock" role="timer">{up ? "Time's up" : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`}</div><Ruler deadline={deadline} total={s.msTotal} hurry /></div>}
      {!mine && <div className="moment"><Blot a={face(s, actor.id)} size={96} /><h2 aria-live="polite">{v.step === 'peek' ? `${actor.name} is reading the film` : `${actor.name} is acting`}</h2><p>{v.seats[v.me]?.team === actor.team ? 'Your team guesses. Shout it out!' : 'The other team guesses. Watch for cheating.'}</p></div>}
      {!one && v.chit && <Peek read={() => v.chit} lead={leadFor(v)} seen={() => act({ k: 'done' })} prompt={actor.seen ? 'Hold to look again' : 'Hold to see your film'} />}
      {one && <div className="moment"><Blot a={face(s, actor.id)} size={84} /><h2 aria-live="polite">{v.step === 'peek' ? `${actor.name}, are you ready?` : `${actor.name} is acting`}</h2><p>{TEAMS[actor.team - 1]} guesses. No words, no sounds.</p></div>}
      {v.step === 'peek' && mine && <div className="row even">{swap}<button className="btn primary" disabled={!actor.seen} onClick={() => act({ k: 'start' }, v.turn)}>{actor.seen ? 'Start the clock' : 'Look first'}</button></div>}
      {v.step === 'peek' && !mine && owner && <button className="btn quiet small" onClick={() => result(false)}>Skip this turn</button>}
      {v.step === 'play' && (mine || owner) && <>
        <button className="btn primary big" onClick={() => result(true)}>They guessed it!</button>
        <div className="row even"><button className="btn" onClick={() => result(false)}>Not guessed</button>{swap}</div>
      </>}
    </section>
  </>;
}

function Talk({ s, v, act, owner, one, deadline }: ChitProps) {
  const secs = useSeconds(deadline);
  const [who, setWho] = useState(-1);
  return (
    <section className="paper card stack">
      <div><div className="clock" role="timer">{deadline === null || !secs ? "Time's up" : `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`}</div><Ruler deadline={deadline} total={s.msTotal} hurry /></div>
      <div className="moment"><h2 aria-live="polite">Someone here is the spy</h2><p>Take turns asking each other about the place. Too clear, and the spy works it out. Too vague, and you look like the spy.</p></div>
      {!one && v.chit && <Peek read={() => v.chit} lead={leadFor(v)} seen={() => {}} prompt="Hold to look again" />}
      {one && <><h2 className="center">Who do you all say it is?</h2><Suspects s={s} v={v} pick={setWho} chosen={who} skip={() => false} /></>}
      {!one && owner && <button className="btn primary" onClick={() => act({ k: 'next' })}>Vote now</button>}
      {(one || v.me >= 0) && <Redeal act={() => act({ k: 'redeal' })} label={one ? undefined : 'Something went wrong. Deal again'} />}
      {who >= 0 && <Sure title={`Say ${v.seats[who].name} is the spy?`} text="You cannot change it after this." yes="Yes, we are sure" close={() => setWho(-1)} go={() => act({ k: 'pick', seat: who })} />}
    </section>
  );
}

function headline(v: ChitView): [string, string] {
  const named = (i: number) => v.seats[i]?.name ?? 'Nobody';
  if (v.kind === 'charades') return [v.caught ? `${TEAMS[v.seats[v.turn].team - 1]} gets 10 points` : 'No points this time', v.secret ?? ''];
  if (v.kind === 'own') return ['Everyone, show your chits', v.title];
  if (v.kind === 'spy') {
    const spy = v.seats.find((x) => x.role === 'Spy')?.name ?? 'The spy';
    return [`The place was: ${v.secret}`, v.caught ? `You caught ${spy}!` : `${spy} was the spy, and got away`];
  }
  const { roles, target } = ACCUSE[v.kind];
  const bad = v.seats.find((x) => x.role === roles[target].name)?.name;
  return [v.caught ? `${named(v.turn)} got it right!` : `${named(v.turn)} said ${named(v.picked)}. Wrong!`, `${bad} was the ${roles[target].name}`];
}

function Result({ s, v, act, owner, one }: ChitProps) {
  const [small, big] = headline(v), last = v.deals > 0 && v.deal >= v.deals;
  const may = owner || one || (v.kind === 'charades' && v.me === v.turn);
  const dealt = v.seats.filter((x) => x.in);
  return <>
    {v.kind === 'charades' && <Teams v={v} />}
    <section className="paper card stack">
      <div className="moment"><p className="note">{small}</p><h2 aria-live="polite">{big}</h2></div>
      {v.kind === 'own' ? <ul className="gains">{dealt.map((x, i) => <li key={i}><Blot a={face(s, x.id)} size={34} /><span>{x.name}</span><b>{x.role}</b></li>)}</ul>
        : v.kind !== 'charades' && <Gains s={s} you={one ? undefined : v.seats[v.me]} seats={dealt.map((x) => ({ ...x, note: v.kind === 'spy' ? [x.role === 'Spy' ? 'Spy' : '', x.votes ? `${x.votes} ${x.votes === 1 ? 'vote' : 'votes'}` : ''].filter(Boolean).join(' · ') : x.role }))} />}
      {(v.kind === 'raja' || v.kind === 'thirudan') && !v.caught && <p className="note">A wrong guess hands the {ACCUSE[v.kind].roles[ACCUSE[v.kind].seeker].name}'s points to the {ACCUSE[v.kind].roles[ACCUSE[v.kind].target].name}.</p>}
      {may ? <Soon key={`result${v.dealId}`} className="btn primary big" onClick={() => act({ k: 'next' })}>{last ? 'See who won' : v.kind === 'charades' ? 'Next turn' : 'Deal again'}</Soon> : <p className="waiting">Waiting for {ownerName(s)} to go on</p>}
    </section>
  </>;
}

function Over({ s, v, act, owner, one }: ChitProps) {
  const [a, b] = v.teamPts;
  return (
    <section className="paper card stack">
      {v.kind === 'charades' ? <div className="moment"><h2 aria-live="polite">{a === b ? `A draw, ${a} each` : `${TEAMS[a > b ? 0 : 1]} wins!`}</h2><Teams v={{ ...v, turn: a === b ? -1 : v.seats.findIndex((x) => x.team === (a > b ? 1 : 2)) }} /></div>
        : <div className="moment"><h2 aria-live="polite">{s.log[0]?.won ?? 'Game over'}</h2><Podium players={s.players.filter((p) => v.seats.some((x) => x.id === p.id))} you={one ? '' : s.you} /></div>}
      {owner || one ? <Soon key="over" className="btn primary big" onClick={() => act({ k: 'next' })}>{one ? 'Finish' : 'Back to the games'}</Soon> : <p className="waiting">Waiting for {ownerName(s)}</p>}
    </section>
  );
}

/** What everyone sees once the chits are out. Looking at them comes before, and differs between the two modes. */
export function ChitStage(p: ChitProps) {
  const { s, v, act, owner, one } = p;
  const secs = useSeconds(p.deadline);
  if (v.step === 'teams') return <TeamSheet {...p} />;
  if (v.step === 'result') return <Result {...p} />;
  if (v.step === 'over') return <Over {...p} />;
  if (v.kind === 'charades') return <Film {...p} />;
  if (v.step === 'vote') {
    const can = v.me >= 0;
    return (
      <section className="paper card stack">
        <div className="moment"><h2 aria-live="polite">Who is the spy?</h2><p role="timer">{can ? (v.picked < 0 ? 'Tap one. Everyone votes at once.' : 'You can still change it.') : 'The others are voting.'} {secs} left.</p></div>
        {can && <Suspects s={s} v={v} chosen={v.picked} pick={(seat) => act({ k: 'pick', seat })} skip={(i) => i === v.me} />}
      </section>
    );
  }
  if (v.step === 'play') {
    if (v.kind === 'spy') return <Talk {...p} />;
    if (v.kind !== 'own') return <Accuse {...p} />;
    return (
      <section className="paper card stack">
        <div className="moment"><h2 aria-live="polite">{v.title}</h2><p>Everyone has a chit. Play it your way.</p></div>
        {one ? <div className="chit locked"><Lock /><span className="hint">All chits are shut</span></div> : v.chit && <Peek read={() => v.chit} lead={leadFor(v)} seen={() => {}} prompt="Hold to look again" />}
        {owner || one ? <button className="btn primary" onClick={() => act({ k: 'show' })}>Show all the chits</button> : <p className="note center">{ownerName(s)} can show all the chits when you are done.</p>}
        {(one || v.me >= 0) && <Redeal act={() => act({ k: 'redeal' })} label="Deal again" />}
      </section>
    );
  }
  // Looking at chits, each on their own phone.
  const dealt = v.seats.filter((x) => x.in), waiting = dealt.filter((x) => !x.seen), mine = v.seats[v.me];
  return (
    <section className="paper card stack">
      {v.chit ? <>
        <div className="moment"><h2>{mine?.seen ? 'Remember it. Tell no one.' : 'This is your chit'}</h2></div>
        <Peek key={v.dealId} read={() => v.chit} lead={leadFor(v)} seen={() => act({ k: 'done' })} />
        <p className="note center" role="status">{mine?.seen ? `Waiting for ${waiting.length > 3 ? `${waiting.length} players` : waiting.map((x) => x.name).join(', ')} to look` : 'Hold your finger on the chit to look. Let go to hide it.'}</p>
      </> : <div className="moment"><h2 aria-live="polite">The chits are out</h2><p>You are watching this deal. You get a chit in the next one.</p></div>}
      {owner && waiting.length > 0 && waiting.length < dealt.length && <button className="btn quiet small" onClick={() => act({ k: 'next' })}>Go on without waiting</button>}
    </section>
  );
}

export function Chit({ v, open }: { v: ChitView; open: (p: Panel) => void }) {
  const g = useGame();
  const s = g.state!;
  return <Frame where={whereFor(v)} title={v.title} open={open}><ChitStage s={s} v={v} deadline={g.deadline} owner={s.players.some((p) => p.id === s.you && p.owner)} act={(a) => g.act(a)} /></Frame>;
}
