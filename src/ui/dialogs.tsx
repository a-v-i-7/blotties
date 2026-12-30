import { Fragment, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import type { Lang } from '../shared/types.ts';
import { LANG_NAMES } from '../shared/words/index.ts';
import { useGame } from './game.ts';
import { ACTIONS, DEFAULT_KEYS } from './prefs.ts';
import type { Action } from './prefs.ts';
import type { Check } from '../net/p2p.ts';
import { Icon } from './icons.tsx';
import { play } from './sound.ts';

export function Dialog({ title, close, wide, children }: { title: string; close: () => void; wide?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = ref.current!; d.showModal(); return () => d.close(); }, []);
  return (
    <dialog ref={ref} className={`paper dialog ${wide ? 'broad' : ''}`} aria-label={title} onCancel={(e) => { e.preventDefault(); close(); }} onPointerDown={(e) => { if (e.target === ref.current) close(); }}>
      <div className="dialogbody">
        <header><h2>{title}</h2><button className="iconbtn" aria-label="Close" onClick={close}><Icon n="close" /></button></header>
        {children}
      </div>
    </dialog>
  );
}

const Rules = ({ name, open, children }: { name: string; open?: boolean; children: ReactNode }) => <details className="howto" open={open} name="howto"><summary>{name}</summary><ul className="help">{children}</ul></details>;

export function Help({ close }: { close: () => void }) {
  return (
    <Dialog title="How to play" close={close}>
      <Rules name="Draw and Guess" open>
        <li><b>Drawing.</b> When it's your turn, pick a word and draw it. No letters or numbers.</li>
        <li><b>Guessing.</b> Type guesses in the chat. A right guess earns 60 points, up to 240 more for speed, and 50, 30 or 15 for being 1st, 2nd or 3rd. Wrong guesses cost nothing.</li>
        <li><b>Scoring.</b> The artist earns a bit more than the average guesser, and misses count as 0. If everyone gets it, the artist earns 50 more. With two players you are a team and earn the same.</li>
        <li><b>Hints.</b> Letters appear above the drawing as time runs down.</li>
        <li><b>After you guess.</b> Your chat is only seen by others who know the word, so you can't spoil it.</li>
      </Rules>
      <Rules name="Letter Dash">
        <li><b>Writing.</b> Everyone gets the same letter. Write a name, a place, an animal and a thing that start with it.</li>
        <li><b>Checking.</b> All answers are shown, one box at a time. Tap No if one is wrong. If more than half of the others say No, it is out.</li>
        <li><b>Scoring.</b> 10 points if nobody else wrote it, 5 if someone did, 0 for empty or wrong.</li>
      </Rules>
      <Rules name="Blot Housie">
        <li><b>Playing.</b> Numbers from 1 to 90 are called. Tap them on your ticket.</li>
        <li><b>Claiming.</b> Early five, each line, and full house win points. Claim before the next number is called. If two people claim together, they share.</li>
        <li><b>Wrong claims</b> cost nothing, but you have to wait for the next number to try again.</li>
      </Rules>
      <Rules name="Chit Box">
        <li><b>Chits.</b> The app deals the secret chits and you play out loud, in one room or on a call. Hold your chit to look, let go to hide it.</li>
        <li><b>Raja Mantri Chor Sipahi, Thirudan Police.</b> The Mantri or Police must say who the Chor or Thirudan is. A wrong guess gives that player's points away.</li>
        <li><b>Dumb Charades.</b> Act out the film for your own team. 10 points if they get it in time.</li>
        <li><b>Find the Spy.</b> Everyone but the spy knows the place. Ask questions, then vote. Catching the spy gives 10 points each. A spy who gets away earns 30.</li>
        <li><b>One phone.</b> Each chit opens only once. If the wrong person opened yours, ask for a new deal. If a screen reader is on, use earphones.</li>
      </Rules>
      <ul className="help"><li><b>Trouble?</b> Tap a player to mute them or vote to kick them out.</li>
      </ul>
    </Dialog>
  );
}

const ROUTES = {
  host: 'This device is running the room.', direct: 'Connected directly to the host.', relay: 'Connected to the host through the encrypted relay.',
  server: 'Connected to your game server.', offline: 'Playing offline.',
};

function verdict({ matchmaking, nat, relays }: Check): string {
  if (!matchmaking) return "Rooms can't be opened or found on this network.";
  if (!relays.some(Boolean)) {
    return nat === 'blocked' ? 'This network is blocking Blotties. Try another one, or turn off any VPN or ad blocker.' : 'You can only play with people whose networks allow direct connections.';
  }
  if (nat === 'steady') return 'Good host: most friends should be able to connect straight to you.';
  if (nat === 'unknown') return 'You can host and join from here.';
  return `Better to join than to host: this network ${nat === 'blocked' ? 'blocks direct connections' : 'often gets in the way of direct connections'}, so friends elsewhere may need the slower relay. If someone else's check says "Good host", let them open the room.`;
}

function ConnectionCheck() {
  const [r, setR] = useState<Check | 'busy' | null>(null);
  const run = async () => { setR('busy'); setR(await (await import('../net/p2p.ts')).checkConnection()); };
  const line = (ok: boolean, what: string, say = ok ? 'working' : 'blocked') => <li className={ok ? 'yes' : 'no'}>{what}: <b>{say}</b></li>;
  return (
    <div className="check">
      <button className="btn small" type="button" disabled={r === 'busy'} onClick={() => void run()}>{r === 'busy' ? 'Checking' : 'Check my connection'}</button>
      {r && r !== 'busy' && <div role="status">
        <ul>{line(r.matchmaking, 'Finding rooms')}{line(r.nat !== 'blocked' && r.nat !== 'changing', 'Direct connections', r.nat === 'changing' ? 'unreliable' : undefined)}{r.relays.map((ok, i) => <Fragment key={i}>{line(ok, `Backup relay ${i + 1}`)}</Fragment>)}</ul>
        <p>{verdict(r)}</p>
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
      {g.screen !== 'room' && <label className="field">Word language
        <select id="lang" value={prefs.lang} onChange={(e) => g.setPrefs({ lang: e.target.value as Lang })}>{Object.entries(LANG_NAMES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>}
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
