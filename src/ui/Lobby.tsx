import { useState } from 'react';
import { FILM_PACKS, LIMITS, MIN_CUSTOM_ONLY, PROTO } from '../shared/types.ts';
import type { FilmPack, GameId, Lang, Settings, WordMode } from '../shared/types.ts';
import { LANG_NAMES } from '../shared/words/index.ts';
import { useGame } from './game.ts';
import { Blot } from './Blot.tsx';
import { Chat } from './Chat.tsx';
import { Icon } from './icons.tsx';
import { PlayerDialog } from './Players.tsx';
import { useSeconds } from './Ruler.tsx';
import { Banner } from './art.tsx';
import { ChatButton } from './Frame.tsx';
import { Dialog } from './dialogs.tsx';
import { GAMES } from '../shared/games/index.ts';
import { GameOptions, Notes, Picker, readiness, summary } from './Chooser.tsx';
import { CustomWords, packName } from './ChitSetup.tsx';
import { TableDialog, ownerName } from './Scores.tsx';
import type { LocalStart } from './Local.tsx';
import { isIOS, isNative, shareCode } from './platform.ts';
import type { Panel } from './App.tsx';

const MODES: Record<WordMode, { name: string; about: string }> = {
  normal: { name: 'Normal', about: 'Guessers see a blank for each letter.' },
  hidden: { name: 'Hidden', about: 'No blanks and no hints. The drawing is all you get.' },
  combo: { name: 'Combination', about: 'Two words at once. Guess both together.' },
};
const range = ([a, b]: readonly [number, number], step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
const NUMS: { k: keyof typeof LIMITS; label: string; opts: number[]; show?: (n: number) => string }[] = [
  { k: 'rounds', label: 'Rounds', opts: range(LIMITS.rounds) },
  { k: 'drawTime', label: 'Drawing time', opts: [15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 150, 180, 210, 240], show: (n) => `${n} sec` },
  { k: 'maxPlayers', label: 'Most players', opts: range(LIMITS.maxPlayers) },
  { k: 'wordCount', label: 'Words to pick from', opts: range(LIMITS.wordCount) },
  { k: 'hints', label: 'Letter hints', opts: range(LIMITS.hints), show: (n) => (n ? String(n) : 'Off') },
];

/** The few things people change, then everything else. */
function DrawOptions({ solo }: { solo: boolean }) {
  const g = useGame();
  const s = g.state!.settings, count = g.state!.customCount;
  const set = (p: Partial<Settings>) => g.send({ t: 'settings', settings: p });
  const nums = (list: typeof NUMS) => list.filter((n) => !solo || n.k !== 'maxPlayers').map((n) => (
    <label className="field" key={n.k}>{n.label}
      <select id={n.k} value={s[n.k]} onChange={(e) => set({ [n.k]: Number(e.target.value) })}>
        {n.opts.map((o) => <option key={o} value={o}>{n.show?.(o) ?? o}</option>)}
      </select>
    </label>
  ));
  return <>
    <div className="setgrid">
      {nums(NUMS.slice(0, 3))}
      {g.state!.v >= PROTO && <label className="field">Words
        <select id="films" value={s.films} onChange={(e) => set({ films: e.target.value as FilmPack })}>{FILM_PACKS.map((f) => <option key={f} value={f}>{packName(f, 'Everyday words')}</option>)}</select>
      </label>}
    </div>
    <details className="more"><summary>More options<Icon n="right" size={18} /></summary>
      <div className="setgrid">
        {nums(NUMS.slice(3))}
        <label className="field">Word language
          <select id="roomlang" value={s.lang} onChange={(e) => { set({ lang: e.target.value as Lang }); g.setPrefs({ lang: e.target.value as Lang }); }}>
            {Object.entries(LANG_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <fieldset className="wide">
          <legend>Word mode</legend>
          <div className="seg">
            {(Object.keys(MODES) as WordMode[]).map((m) => (
              <label key={m}><input type="radio" name="mode" checked={s.wordMode === m} onChange={() => set({ wordMode: m })} /><span>{MODES[m].name}</span></label>
            ))}
          </div>
          <small>{MODES[s.wordMode].about}</small>
        </fieldset>
        <CustomWords send={(customWords) => g.send({ t: 'settings', settings: {}, customWords })} />
        <label className="check wide">
          <input id="only" type="checkbox" checked={s.customOnly} onChange={(e) => set({ customOnly: e.target.checked })} />
          <span>Use only my words{s.customOnly && count < MIN_CUSTOM_ONLY && <small> Add {MIN_CUSTOM_ONLY - count} more for this to take effect.</small>}</span>
        </label>
      </div>
    </details>
  </>;
}

/** What others asked for, one line for each game, so the owner can say yes with one tap. */
function Wishes({ owner, pick }: { owner: boolean; pick: () => void }) {
  const g = useGame();
  const s = g.state!, ids = [...new Set(s.players.map((p) => p.ask))].filter((id): id is GameId => !!id && id !== s.game);
  return <>{ids.map((id) => {
    const who = s.players.filter((p) => p.ask === id), names = who.map((p) => (p.id === s.you ? 'You' : p.name));
    return <p className="wish" key={id}><Blot a={who[0].avatar} size={34} /><span>{names.length > 2 ? `${names.length} players want` : `${names.join(' and ')} ${names.length > 1 || names[0] === 'You' ? 'want' : 'wants'}`} <b>{id === 'chit' ? 'a chit game' : GAMES[id].name}</b></span>
      {owner && <button className="btn small" onClick={() => (id === 'chit' ? pick() : g.send({ t: 'game', id }))}>{id === 'chit' ? 'Pick' : 'Switch'}</button>}</p>;
  })}</>;
}

export function Lobby({ open, local }: { open: (p: Panel) => void; local: (l: LocalStart) => void }) {
  const g = useGame();
  const s = g.state!;
  const owner = s.players.some((p) => p.id === s.you && p.owner), boss = ownerName(s);
  const secs = useSeconds(g.deadline);
  const solo = s.code === 'BOTS';
  /** The room runs on a device with an older Blotties, which only knows the drawing game. */
  const plain = s.v < PROTO;
  const [note, setNote] = useState('');
  const [who, setWho] = useState<string | null>(null);
  const [sheet, setSheet] = useState<'games' | 'options' | 'table' | null>(null);
  const picked = s.players.find((p) => p.id === who), shut = () => setSheet(null);
  const { missing, name, about } = readiness(s), blank = s.game === 'chit' && s.setup.chit.kind === 'own' && !s.setup.chit.lines.length;
  const share = async () => {
    const r = await shareCode(s.code, !g.prefs.server);
    setNote(r === 'copied' ? 'Copied' : r === 'failed' ? 'Copy it by hand' : '');
    setTimeout(() => setNote(''), 2000);
  };

  return (
    <main className="lobby">
      <header className="bar">
        <button className="btn ghost small" onClick={() => open('leave')}><Icon n="exit" size={18} />Leave</button>
        <span className="row">
          {s.table.length > 0 && <button className="iconbtn light" aria-label="Scores" onClick={() => setSheet('table')}><Icon n="star" /></button>}
          <ChatButton />
          <button className="iconbtn light" aria-label="Settings" onClick={() => open('settings')}><Icon n="gear" /></button>
        </span>
      </header>

      <div className="room">
        {s.isPublic ? <div className="invite"><h2>Public room</h2></div> : solo ? <div className="invite"><h2>Practice with bots</h2></div> : <div className="invite">
          <div><span>Room code</span><output>{s.code}</output></div>
          <button className="btn ghost" onClick={share}><Icon n="copy" size={18} />{note || 'Share code'}</button>
        </div>}

        <section className="paper stage-card" aria-label="Next game">
          <Banner game={s.game} kind={s.setup.chit.kind} />
          <div className="next">
            <h1>{name}</h1>
            <p>{about}</p>
            <p className="note">{summary(s)}</p>
          </div>
          {s.isPublic ? <p className="waiting" role="status">{s.msLeft === null ? 'Waiting for one more player' : `Starting in ${secs}`}</p>
            : owner ? <div className="acts">
              {blank && !missing ? <button className="btn primary big" onClick={() => setSheet('options')}>Write the chits</button> : <button className="btn primary big" disabled={missing > 0} onClick={() => g.send({ t: 'start' })}>{missing ? (solo ? 'No bots left' : `Needs ${missing} more ${missing > 1 ? 'players' : 'player'}`) : 'Start'}</button>}
              <div className="row even">
                {!plain && <button className="btn" onClick={() => setSheet('games')}>Change game</button>}
                <button className="btn" onClick={() => setSheet('options')}>Options</button>
              </div>
            </div> : <div className="acts">
              <p className="waiting" role="status">Waiting for {boss} to start</p>
              {!plain && <button className="btn" onClick={() => setSheet('games')}>Ask for another game</button>}
            </div>}
          {plain && <p className="note warn">{boss} has an older Blotties, so this room only has Draw and Guess. For more games, someone with the new one should open the room.</p>}
          {!s.isPublic && !plain && <Notes />}
        </section>
        {!s.isPublic && !plain && <Wishes owner={owner} pick={() => setSheet('games')} />}
      </div>

      <section className="gang" aria-label="Players">
        <h2>{s.players.length} of {s.settings.maxPlayers} players</h2>
        <ul>
          {s.players.map((p) => (
            <li key={p.id}><button disabled={p.id === s.you} onClick={() => setWho(p.id)}><Blot a={p.avatar} /><b>{p.name}</b><small>{p.id === s.you ? 'You' : p.bot ? 'Bot' : p.owner ? 'Owner' : ''}</small>{p.old && !plain && <span className="tag warn">Needs update</span>}</button></li>
          ))}
        </ul>
        {g.hosting && (isNative || isIOS) && <p className="hosting">{isIOS ? 'Keep Blotties open. The room runs on this device, so the game stops for everyone if you lock it or switch apps.' : 'Keep Blotties open while friends join. The room runs on this phone.'}</p>}
      </section>
      <Chat placeholder="Say hello" />
      {picked && <PlayerDialog p={picked} close={() => setWho(null)} />}
      {sheet === 'table' && <TableDialog close={shut} />}
      {sheet === 'games' && <Picker owner={owner} solo={solo} close={shut} />}
      {sheet === 'options' && owner && (
        <Dialog title={name} close={shut}>
          {s.game === 'draw' ? <DrawOptions solo={solo} /> : <GameOptions />}
          {s.game === 'chit' && <button className="btn quiet" onClick={() => local({ names: s.players.filter((p) => !p.bot).map((p) => p.name), chit: s.setup.chit })}>Pass one phone around instead</button>}
          <button className="btn primary" onClick={shut}>Done</button>
        </Dialog>
      )}
    </main>
  );
}
