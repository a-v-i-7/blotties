import type { ReactNode } from 'react';
import { CHIT_KINDS, LIMITS } from '../shared/types.ts';
import type { ChitKind, GameId, Setup, StateView } from '../shared/types.ts';
import { GAMES } from '../shared/games/index.ts';
import { CHIT_LIMITS } from '../shared/games/chit.ts';
import { useGame } from './game.ts';
import { GameIcon, KindArt } from './art.tsx';
import { Icon } from './icons.tsx';
import { Dialog } from './dialogs.tsx';
import { ownerName } from './Scores.tsx';
import { Choice, ChitOptions, KINDS, chitSummary } from './ChitSetup.tsx';

const ABOUT: Record<GameId, string> = {
  draw: 'One draws. The rest guess.', dash: 'Name, place, animal, thing.', housie: 'Tambola on your phones.', chit: 'Raja Mantri, Charades, Find the Spy and more.',
};
const PLAIN = ['draw', 'dash', 'housie'] as const;

/** Players who can join in, how many are missing, and what the game is called. */
export function readiness(s: StateView) {
  const [min, max] = GAMES[s.game].limits(s.setup), old = s.game === 'draw' ? [] : s.players.filter((p) => p.old);
  const able = s.players.length - old.length, kind = KINDS[s.setup.chit.kind];
  return { min, max, old, able, missing: Math.max(0, min - able), name: s.game === 'chit' ? kind.name : GAMES[s.game].name, about: s.game === 'chit' ? kind.about : ABOUT[s.game] };
}

function Row({ art, name, about, on, pick }: { art: ReactNode; name: string; about: string; on?: boolean; pick: () => void }) {
  return <li><button className="pick" aria-pressed={on} onClick={pick}>{art}<span><b>{name}</b><small>{about}</small></span>{on && <Icon n="check" />}</button></li>;
}

/** The chit games, one tap each. people is how many are here, if that is known. */
export function KindRows({ kind, people, pick }: { kind?: ChitKind; people?: number; pick: (k: ChitKind) => void }) {
  return <ul className="picks">{CHIT_KINDS.map((k) => <Row key={k} art={<KindArt n={k} />} name={KINDS[k].name} about={people !== undefined && people < CHIT_LIMITS[k][0] ? `Needs ${CHIT_LIMITS[k][0]} players` : KINDS[k].about} on={k === kind} pick={() => pick(k)} />)}</ul>;
}

/** Every game in one list. The owner picks, and anyone else can ask. */
export function Picker({ owner, solo, close }: { owner: boolean; solo: boolean; close: () => void }) {
  const g = useGame();
  const s = g.state!, me = s.players.find((p) => p.id === s.you);
  const go = (id: GameId, kind?: ChitKind) => {
    if (id !== s.game || !owner) g.send({ t: 'game', id });
    if (kind) g.send({ t: 'setup', s: { chit: { kind } } });
    close();
  };
  const row = (id: GameId) => <Row key={id} art={<GameIcon n={id} />} name={id === 'chit' ? 'A chit game' : GAMES[id].name} about={ABOUT[id]} on={owner ? s.game === id : me?.ask === id} pick={() => go(id)} />;
  if (!owner) return <Dialog title="Ask for a game" close={close}><ul className="picks">{[...PLAIN, 'chit' as const].filter((id) => id !== s.game).map(row)}</ul></Dialog>;
  return (
    <Dialog title="Pick a game" close={close} wide={!solo}>
      <div className={solo ? '' : 'shelves'}>
        <section>{!solo && <h3>On your phones</h3>}<ul className="picks">{PLAIN.map(row)}</ul></section>
        {!solo && <section><h3>Secret chits, played out loud</h3><KindRows kind={s.game === 'chit' ? s.setup.chit.kind : undefined} people={s.players.filter((p) => !p.old).length} pick={(k) => go('chit', k)} /></section>}
      </div>
    </Dialog>
  );
}

const list = (a: number, b: number, step: number) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
const pace = (n: number, tap: string) => (n ? `Every ${n} seconds` : tap);

/** The picked game's options in a few words. */
export function summary(s: StateView): string {
  const { dash, housie, chit } = s.setup;
  if (s.game === 'dash') return `${dash.rounds} rounds · ${dash.time} seconds each`;
  if (s.game === 'housie') return housie.pace ? `A new number every ${housie.pace} seconds` : `${ownerName(s)} calls each number`;
  if (s.game === 'chit') return chitSummary(chit);
  return `${s.settings.rounds} rounds · ${s.settings.drawTime} seconds to draw`;
}

/** What the picked game can be told, apart from the drawing game. */
export function GameOptions() {
  const g = useGame();
  const s = g.state!, { dash, housie, chit } = s.setup;
  const set = <K extends keyof Setup>(k: K, p: Partial<Setup[K]>) => g.send({ t: 'setup', s: { [k]: p } });
  return <>
    {s.game === 'dash' && <div className="setgrid">
      <Choice label="Rounds" value={dash.rounds} opts={list(3, 10, 1)} set={(rounds) => set('dash', { rounds })} />
      <Choice label="Writing time" value={dash.time} opts={list(30, 120, 15)} show={(n) => `${n} sec`} set={(time) => set('dash', { time })} />
      <label className="field wide">First to finish<select value={dash.rush ? 'y' : ''} onChange={(e) => set('dash', { rush: !!e.target.value })}><option value="">Waits for the others</option><option value="y">Leaves them 10 seconds</option></select></label>
    </div>}
    {s.game === 'housie' && <div className="setgrid"><Choice label="New number" value={housie.pace} opts={[0, 4, 6, 8, 10]} show={(n) => pace(n, 'When I tap')} set={(n) => set('housie', { pace: n })} /></div>}
    {s.game === 'chit' && <ChitOptions key={chit.kind} c={chit} set={(p) => set('chit', p)} words={(w) => g.send({ t: 'settings', settings: {}, customWords: w })} />}
    {s.code !== 'BOTS' && <div className="setgrid"><Choice label="Most players" value={s.settings.maxPlayers} opts={list(...LIMITS.maxPlayers, 1)} set={(maxPlayers) => g.send({ t: 'settings', settings: { maxPlayers } })} /></div>}
  </>;
}

/** Who can't play, or will only watch. */
export function Notes() {
  const s = useGame().state!, { old, able, max } = readiness(s);
  return <>
    {old.length > 0 && <p className="note warn">{old.map((p) => p.name).join(', ')} {old.length > 1 ? 'need' : 'needs'} the new Blotties for this game. They can still chat, and play Draw and Guess.</p>}
    {able > max && <p className="note">At most {max} can play. {able - max} will watch.</p>}
  </>;
}
