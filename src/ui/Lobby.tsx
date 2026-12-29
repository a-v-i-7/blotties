import { useState } from 'react';
import { FILM_PACKS, LIMITS, MIN_CUSTOM_ONLY, PROTO } from '../shared/types.ts';
import type { FilmPack, Lang, Settings, WordMode } from '../shared/types.ts';
import { LANG_NAMES } from '../shared/words/index.ts';
import { useGame } from './game.ts';
import { Blot } from './Blot.tsx';
import { Chat } from './Chat.tsx';
import { Icon } from './icons.tsx';
import { PlayerDialog } from './Players.tsx';
import { useSeconds } from './Ruler.tsx';
import { GameOptions, Notes, Options, Tiles, readiness } from './Chooser.tsx';
import { CustomWords, packName } from './ChitSetup.tsx';
import { TableDialog, ownerName } from './Scores.tsx';
import type { LocalStart } from './Local.tsx';
import { isNative, shareCode } from './platform.ts';
import type { Panel } from './App.tsx';

const MODES: Record<WordMode, { name: string; about: string }> = {
  normal: { name: 'Normal', about: 'Guessers see a blank for each letter.' },
  hidden: { name: 'Hidden', about: 'No blanks and no hints. The drawing is all you get.' },
  combo: { name: 'Combination', about: 'Two words at once. Guess both together.' },
};
const range = ([a, b]: readonly [number, number], step = 1) => Array.from({ length: Math.floor((b - a) / step) + 1 }, (_, i) => a + i * step);
const NUMS: { k: keyof typeof LIMITS; label: string; opts: number[]; show?: (n: number) => string }[] = [
  { k: 'maxPlayers', label: 'Most players', opts: range(LIMITS.maxPlayers) },
  { k: 'drawTime', label: 'Drawing time', opts: [15, 20, 30, 40, 50, 60, 70, 80, 90, 100, 120, 150, 180, 210, 240], show: (n) => `${n} sec` },
  { k: 'rounds', label: 'Rounds', opts: range(LIMITS.rounds) },
  { k: 'wordCount', label: 'Words to pick from', opts: range(LIMITS.wordCount) },
  { k: 'hints', label: 'Letter hints', opts: range(LIMITS.hints), show: (n) => (n ? String(n) : 'Off') },
];

function RoomSettings({ owner }: { owner: boolean }) {
  const g = useGame();
  const s = g.state!.settings;
  const set = (p: Partial<Settings>) => g.send({ t: 'settings', settings: p });
  const count = g.state!.customCount;
  if (!owner) {
    return (
      <dl className="rules">
        {NUMS.map((n) => <div key={n.k}><dt>{n.label}</dt><dd>{n.show?.(s[n.k]) ?? s[n.k]}</dd></div>)}
        <div><dt>Words</dt><dd>{s.customOnly && g.state!.customCount >= MIN_CUSTOM_ONLY ? `${g.state!.customCount} custom` : packName(s.films, LANG_NAMES[s.lang])}</dd></div>
        <div><dt>Word mode</dt><dd>{MODES[s.wordMode].name}</dd></div>
      </dl>
    );
  }
  return (
    <div className="setgrid">
      {NUMS.map((n) => (
        <label className="field" key={n.k}>{n.label}
          <select id={n.k} value={s[n.k]} onChange={(e) => set({ [n.k]: Number(e.target.value) })}>
            {n.opts.map((o) => <option key={o} value={o}>{n.show?.(o) ?? o}</option>)}
          </select>
        </label>
      ))}
      {!g.state!.isPublic && g.state!.v >= PROTO && <label className="field">Draw
        <select id="films" value={s.films} onChange={(e) => set({ films: e.target.value as FilmPack })}>{FILM_PACKS.map((f) => <option key={f} value={f}>{packName(f, 'Everyday words')}</option>)}</select>
      </label>}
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
  );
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
  const [table, setTable] = useState(false);
  const [one, setOne] = useState(false);
  const picked = s.players.find((p) => p.id === who);
  const { missing, name } = readiness(s), passing = one && owner && s.game === 'chit';
  const share = async () => {
    const r = await shareCode(s.code);
    setNote(r === 'copied' ? 'Copied' : r === 'failed' ? 'Copy it by hand' : '');
    setTimeout(() => setNote(''), 2000);
  };

  return (
    <main className="lobby">
      <header className="bar">
        <button className="btn ghost small" onClick={() => open('leave')}><Icon n="exit" size={18} />Leave</button>
        <span className="row">
          {!s.isPublic && !plain && <button className="btn ghost small" onClick={() => setTable(true)}><Icon n="star" size={18} />Scores</button>}
          <button className="btn ghost small" onClick={() => open('settings')}><Icon n="gear" size={18} />Settings</button>
        </span>
      </header>

      <section className="paper card setup">
        {s.isPublic ? <>
          <h2>Public room</h2>
          <p role="status">{s.msLeft === null ? 'Waiting for one more player. The game starts by itself.' : `Starting in ${secs}`}</p>
          <RoomSettings owner={false} />
        </> : <>
          {solo ? <div><h2>Practice with bots</h2><p>Works offline.{s.game === 'draw' && " Bots can't see what you draw. They guess from the letters, the hints and some luck."}</p></div> : <div className="invite">
            <div><span>Room code</span><output>{s.code}</output></div>
            <button className="btn" onClick={share}><Icon n="copy" size={18} />{note || 'Share code'}</button>
          </div>}
          {g.hosting && isNative && <p>Keep Blotties open while friends join. The room runs on this phone.</p>}
          {plain ? <p className="note warn">{boss} has an older Blotties, so this room only has Draw and Guess. For more games, someone with the new one should open the room.</p> : <>
            <div><h2>{owner ? 'Pick a game' : `${boss} picks the game`}</h2>{!owner && <p className="note">Want another one? Tap it to ask.</p>}</div>
            <Tiles owner={owner} solo={solo} />
          </>}
          {owner && s.game === 'chit' && <div className="seg two" role="radiogroup" aria-label="How to play">
            <label><input type="radio" name="phones" checked={!one} onChange={() => setOne(false)} /><span>Each on their own phone</span></label>
            <label><input type="radio" name="phones" checked={one} onChange={() => setOne(true)} /><span>Pass one phone</span></label>
          </div>}
          {s.game !== 'draw' ? <GameOptions owner={owner} /> : owner
            ? <Options summary={`${s.settings.rounds} rounds · ${s.settings.drawTime} seconds to draw${s.settings.films ? ` · ${packName(s.settings.films, '')}` : ''}`}><RoomSettings owner /></Options> : <RoomSettings owner={false} />}
          {passing ? <button className="btn primary big" onClick={() => local({ names: s.players.filter((p) => !p.bot).map((p) => p.name), chit: s.setup.chit })}>Next: check the names</button> : owner
            ? <button className="btn primary big" disabled={missing > 0} onClick={() => g.send({ t: 'start' })}>{missing ? (solo ? 'No bots left' : `${name} needs ${missing} more ${missing > 1 ? 'players' : 'player'}`) : `Start ${name}`}</button>
            : <p className="waiting" role="status">Waiting for {boss} to start {name}</p>}
          {!passing && <Notes />}
        </>}
      </section>

      <section className="gang" aria-label="Players">
        <h2>{s.players.length} of {s.settings.maxPlayers} players</h2>
        <ul>
          {s.players.map((p) => (
            <li key={p.id}><button disabled={p.id === s.you} onClick={() => setWho(p.id)}><Blot a={p.avatar} /><b>{p.name}</b><small>{p.id === s.you ? 'You' : p.bot ? 'Bot' : p.owner ? 'Room owner' : ''}</small>{p.old && !plain && <span className="tag warn">Needs update</span>}</button></li>
          ))}
        </ul>
      </section>
      <Chat placeholder="Say hello" />
      {picked && <PlayerDialog p={picked} close={() => setWho(null)} />}
      {table && <TableDialog close={() => setTable(false)} />}
    </main>
  );
}
