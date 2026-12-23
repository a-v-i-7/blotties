import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useGame } from './game.ts';
import { ACTIONS, DEFAULT_KEYS } from './prefs.ts';
import type { Action } from './prefs.ts';
import type { Check } from '../net/p2p.ts';
import { Icon } from './icons.tsx';
import { play } from './sound.ts';

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className="paper dialog" aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onPointerDown={(e) => { if (e.target === ref.current) close(); }}>
      <div className="dialogbody">
        <header><h2>{title}</h2><button className="iconbtn" aria-label="Close" onClick={close}><Icon n="close" /></button></header>
        {children}
      </div>
    </dialog>
  );
}

export function Help({ close }: { close: () => void }) {
  return (
    <Dialog title="How to play" close={close}>
      <ul className="help">
        <li><b>Drawing.</b> When it's your turn, pick a word and draw it. No letters or numbers.</li>
        <li><b>Guessing.</b> Type guesses in the chat. A right guess earns 60 points, up to 240 more for speed, and 50, 30 or 15 for being 1st, 2nd or 3rd. Wrong guesses cost nothing.</li>
        <li><b>Scoring.</b> The artist earns a bit more than the average guesser, and misses count as 0. If everyone gets it, the artist earns 50 more. With two players you are a team and earn the same.</li>
        <li><b>Hints.</b> Letters appear above the drawing as time runs down.</li>
        <li><b>After you guess.</b> Your chat is only seen by others who know the word, so you can't spoil it.</li>
        <li><b>Trouble.</b> Tap a player to mute them or vote to kick them out.</li>
      </ul>
    </Dialog>
  );
}

const ROUTES = {
  host: 'This device is running the room.', direct: 'Connected directly to the host.', relay: 'Connected to the host through the encrypted relay.',
  server: 'Connected to your game server.', offline: 'Playing offline.',
};

function ConnectionCheck() {
  const [r, setR] = useState<Check | 'busy' | null>(null);
  const run = async () => { setR('busy'); setR(await (await import('../net/p2p.ts')).checkConnection()); };
  const line = (ok: boolean, what: string) => <li className={ok ? 'yes' : 'no'}>{what}: <b>{ok ? 'working' : 'blocked'}</b></li>;
  return (
    <div className="check">
      <button className="btn small" type="button" disabled={r === 'busy'} onClick={() => void run()}>{r === 'busy' ? 'Checking' : 'Check my connection'}</button>
      {r && r !== 'busy' && <div role="status">
        <ul>{line(r.matchmaking, 'Finding rooms')}{line(r.direct, 'Direct connections')}{r.relays.map((ok, i) => <Fragment key={i}>{line(ok, `Backup relay ${i + 1}`)}</Fragment>)}</ul>
        <p>{!r.matchmaking ? "Rooms can't be opened or found on this network." : r.relays.some(Boolean) ? 'You can host and join from here.' : r.direct ? 'You can only play with people whose networks allow direct connections.' : 'This network is blocking Blotties. Try another one, or turn off any VPN or ad blocker.'}</p>
      </div>}
    </div>
  );
}

export function SettingsDialog({ close }: { close: () => void }) {
  const g = useGame();
  const { prefs } = g;
  const [server, setServer] = useState(prefs.server);
  const [listening, setListening] = useState<Action | null>(null);
  const url = server.trim();
  const bad = url !== '' && !/^(wss:\/\/[^\s/]+|ws:\/\/(localhost|127\.0\.0\.1)(:|\/|$))/.test(url);

  useEffect(() => {
    if (!listening) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') return setListening(null);
      if (e.key.length !== 1 || /[\s1-5]/.test(e.key)) return;
      const key = e.key.toLowerCase(), keys = { ...prefs.keys };
      // Taking a key that is in use swaps the two actions.
      for (const a of Object.keys(keys) as Action[]) if (keys[a] === key) keys[a] = keys[listening];
      keys[listening] = key;
      g.setPrefs({ keys });
      setListening(null);
    };
    addEventListener('keydown', onKey, true);
    return () => removeEventListener('keydown', onKey, true);
  }, [listening, prefs.keys, g]);

  return (
    <Dialog title="Settings" close={close}>
      {g.route && <p>{ROUTES[g.route]}</p>}
      <ConnectionCheck />
      <label className="field">Sound volume
        <input id="volume" type="range" min="0" max="1" step="0.05" value={prefs.volume} onChange={(e) => g.setPrefs({ volume: Number(e.target.value) })} onPointerUp={() => play('correct')} />
      </label>
      <fieldset className="keys">
        <legend>Keyboard shortcuts</legend>
        <div className="keygrid">
          {(Object.keys(ACTIONS) as Action[]).map((a) => (
            <div key={a}><span>{ACTIONS[a]}</span>
              <button className={`keycap ${listening === a ? 'on' : ''}`} aria-label={`Change the key for ${ACTIONS[a]}`} onClick={() => setListening(a)}>{listening === a ? 'press…' : prefs.keys[a].toUpperCase()}</button>
            </div>
          ))}
        </div>
        <button className="btn quiet small" onClick={() => g.setPrefs({ keys: DEFAULT_KEYS })}>Reset shortcuts</button>
      </fieldset>
      <label className="field">Game server (optional)
        <input id="server" value={server} placeholder="wss://your-server.example" spellCheck={false} autoComplete="off" aria-invalid={bad} disabled={g.screen !== 'home'}
          onChange={(e) => { setServer(e.target.value); const v = e.target.value.trim(); if (v === '' || /^wss?:\/\/[^\s/]+/.test(v)) g.setPrefs({ server: v }); }} />
        <small>{bad ? 'The address must start with wss:// or ws://' : url
          ? 'Everyone you play with needs this same server address.'
          : 'Empty means players connect to whoever opened the room, directly if possible, which shares your IP address with the host. If that is blocked, an encrypted public relay is used.'}</small>
      </label>
    </Dialog>
  );
}
