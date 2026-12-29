import { useState } from 'react';
import type { ReactNode } from 'react';
import { GAME_IDS } from '../shared/types.ts';
import type { GameId, Setup, StateView } from '../shared/types.ts';
import { GAMES } from '../shared/games/index.ts';
import { useGame } from './game.ts';
import { Blot } from './Blot.tsx';
import { TileArt } from './art.tsx';
import { Icon } from './icons.tsx';
import { ownerName } from './Scores.tsx';
import { Choice, ChitOptions, KINDS, KindList, chitSummary } from './ChitSetup.tsx';

const ABOUT: Record<GameId, string> = {
  draw: 'One draws. The rest guess.', dash: 'Name, place, animal, thing.', housie: 'Tambola. First full ticket wins.', chit: 'Secret chits. Raja Mantri and more.',
};

/** Players who can join in, how many are missing, and what to call the game on the button. */
export function readiness(s: StateView) {
  const [min, max] = GAMES[s.game].limits(s.setup), old = s.game === 'draw' ? [] : s.players.filter((p) => p.old);
  const able = s.players.length - old.length;
  return { min, max, old, able, missing: Math.max(0, min - able), name: s.game === 'chit' ? KINDS[s.setup.chit.kind].name : GAMES[s.game].name };
}

export function Tiles({ owner, solo }: { owner: boolean; solo: boolean }) {
  const g = useGame();
  const s = g.state!, me = s.players.find((p) => p.id === s.you);
  return (
    <div className="games" role="group" aria-label="Games">
      {GAME_IDS.map((id) => {
        const picked = s.game === id, asked = s.players.filter((p) => p.ask === id), off = solo && !GAMES[id].solo;
        return (
          <button key={id} className="gtile" aria-pressed={picked} disabled={off || (!owner && picked)} onClick={() => g.send({ t: 'game', id })}>
            <TileArt n={id} />
            {picked && (owner ? <span className="tick"><Icon n="check" size={16} /></span> : <span className="tag dark">{ownerName(s)}'s pick</span>)}
            {!picked && me?.ask === id && <span className="tag">You asked</span>}
            {asked.length > 0 && <span className="asks"><span className="sr">{asked.map((p) => p.name).join(', ')} asked for this. </span>{asked.slice(0, 4).map((p) => <Blot key={p.id} a={p.avatar} />)}{asked.length > 4 && <b>+{asked.length - 4}</b>}</span>}
            <b>{GAMES[id].name}</b><small>{off ? 'Needs real people.' : ABOUT[id]}</small>
          </button>
        );
      })}
    </div>
  );
}

/** Options stay folded on phones, so the start button is in reach. */
export function Options({ summary, children }: { summary: string; children: ReactNode }) {
  const [open] = useState(() => matchMedia('(min-width: 861px) and (min-height: 700px)').matches);
  return <details className="opts" open={open}><summary><span>{summary}</span><i className="btn small">Change</i></summary>{children}</details>;
}

const list = (a: number, b: number, step: number) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);

/** What the picked game can be told, apart from the drawing game. */
export function GameOptions({ owner }: { owner: boolean }) {
  const g = useGame();
  const s = g.state!, { dash, housie, chit } = s.setup;
  const set = <K extends keyof Setup>(k: K, p: Partial<Setup[K]>) => g.send({ t: 'setup', s: { [k]: p } });
  if (s.game === 'dash') {
    return owner ? <Options summary={`${dash.rounds} rounds · ${dash.time} seconds each`}><div className="setgrid">
      <Choice label="Rounds" value={dash.rounds} opts={list(3, 10, 1)} set={(rounds) => set('dash', { rounds })} />
      <Choice label="Writing time" value={dash.time} opts={list(30, 120, 15)} show={(n) => `${n} sec`} set={(time) => set('dash', { time })} />
      <label className="field">First to finish<select value={dash.rush ? 'y' : ''} onChange={(e) => set('dash', { rush: !!e.target.value })}><option value="">Waits for the others</option><option value="y">Leaves them 10 seconds</option></select></label>
    </div></Options> : <dl className="rules"><div><dt>Rounds</dt><dd>{dash.rounds}</dd></div><div><dt>Writing time</dt><dd>{dash.time} sec</dd></div></dl>;
  }
  if (s.game === 'housie') {
    const pace = (n: number) => (n ? `Every ${n} seconds` : owner ? 'When I tap' : `When ${ownerName(s)} taps`);
    return owner ? <Options summary={`New number: ${pace(housie.pace).toLowerCase().replace(' i ', ' I ')}`}><div className="setgrid"><Choice label="New number" value={housie.pace} opts={[4, 6, 8, 10, 0].sort()} show={pace} set={(n) => set('housie', { pace: n })} /></div></Options>
      : <dl className="rules"><div><dt>New number</dt><dd>{pace(housie.pace)}</dd></div></dl>;
  }
  if (s.game !== 'chit') return null;
  return owner ? <>
    <KindList kind={chit.kind} set={(kind) => set('chit', { kind })} />
    <Options key={chit.kind} summary={chitSummary(chit)}><ChitOptions c={chit} set={(p) => set('chit', p)} words={(w) => g.send({ t: 'settings', settings: {}, customWords: w })} /></Options>
  </> : <><KindList kind={chit.kind} /><p className="note">{chitSummary(chit)}</p></>;
}

/** Who can't play, or will only watch. */
export function Notes() {
  const s = useGame().state!, { old, able, max } = readiness(s);
  return <>
    {old.length > 0 && <p className="note warn">{old.map((p) => p.name).join(', ')} {old.length > 1 ? 'need' : 'needs'} the new Blotties for this game. They can still chat, and play Draw and Guess.</p>}
    {able > max && <p className="note">At most {max} can play. {able - max} will watch.</p>}
  </>;
}
