import { useEffect, useState } from 'react';
import { AVATAR_LIMITS } from '../shared/types.ts';
import type { Avatar } from '../shared/types.ts';
import { CODE_LENGTH, cleanCode } from '../net/session.ts';
import { useGame } from './game.ts';
import { randomAvatar } from './prefs.ts';
import { Blot } from './Blot.tsx';
import { Icon } from './icons.tsx';
import { Dialog } from './dialogs.tsx';
import { takeLinkedRoom } from './platform.ts';
import type { Panel } from './App.tsx';

const PARTS: { key: keyof Avatar; label: string }[] = [
  { key: 'color', label: 'Ink' }, { key: 'shape', label: 'Body' }, { key: 'eyes', label: 'Eyes' }, { key: 'mouth', label: 'Mouth' }, { key: 'extra', label: 'Extra' },
];
const CREW: Avatar[] = [
  { shape: 1, color: 0, eyes: 1, mouth: 1, extra: 5 }, { shape: 4, color: 2, eyes: 4, mouth: 3, extra: 0 },
  { shape: 6, color: 1, eyes: 5, mouth: 4, extra: 1 }, { shape: 3, color: 3, eyes: 2, mouth: 0, extra: 2 }, { shape: 7, color: 4, eyes: 7, mouth: 6, extra: 8 },
];

export function Home({ open, local }: { open: (p: Panel) => void; local: () => void }) {
  const g = useGame();
  const { prefs } = g;
  const [code, setCode] = useState(takeLinkedRoom);
  const [making, setMaking] = useState(false);
  // A link opened while the game is already on this screen changes the address, but doesn't load the page again.
  useEffect(() => {
    const linked = () => { const c = takeLinkedRoom(); if (c) setCode(c); };
    addEventListener('hashchange', linked);
    return () => removeEventListener('hashchange', linked);
  }, []);
  const ready = code.length === CODE_LENGTH;
  const step = (k: keyof Avatar, by: number) =>
    g.setPrefs({ avatar: { ...prefs.avatar, [k]: (prefs.avatar[k] + by + AVATAR_LIMITS[k]) % AVATAR_LIMITS[k] } });

  return (
    <main className="home">
      <header className="brand">
        <h1>Blotties</h1>
        <p>Party games for the whole room.</p>
        <div className="crew">{CREW.map((a, i) => <Blot key={i} a={a} />)}</div>
      </header>

      <section className="paper card" aria-label="Play">
        <div className="me">
          <button className="mug" aria-label="Change your character" onClick={() => setMaking(true)}><Blot a={prefs.avatar} /><i><Icon n="brush" size={16} /></i></button>
          <label className="field">Your name
            <input id="name" value={prefs.name} maxLength={20} placeholder="Any name" autoComplete="off" onChange={(e) => g.setPrefs({ name: e.target.value })} />
          </label>
        </div>

        {g.error && <p className="alert" role="alert">{g.error}<button className="iconbtn" aria-label="Dismiss" onClick={() => g.clearError()}><Icon n="close" size={16} /></button></p>}

        <button className={`btn big ${ready ? '' : 'primary'}`} onClick={() => g.enter({ mode: 'create', lang: prefs.lang })}>Create a private room</button>
        <form className="joining" onSubmit={(e) => { e.preventDefault(); if (ready) void g.enter({ mode: 'join', code }); }}>
          <input id="code" aria-label="Room code" className="codein" placeholder="Room code" value={code} autoCapitalize="characters" autoComplete="off" spellCheck={false} onChange={(e) => setCode(cleanCode(e.target.value))} />
          <button className={`btn ${ready ? 'primary' : ''}`} disabled={!ready}>Join</button>
        </form>
        <div className="ways">
          <button onClick={() => g.enter({ mode: 'quick', lang: prefs.lang })}><Icon n="globe" size={26} /><b>Play</b> <small>with anyone</small></button>
          <button onClick={() => g.practice()}><Icon n="bot" size={26} /><b>Practice</b> <small>with bots</small></button>
          <button onClick={local}><Icon n="phone" size={26} /><b>Chit Box</b> <small>on one phone</small></button>
        </div>
      </section>
      {making && <Dialog title="Your character" close={() => setMaking(false)}>
        <div className="maker">
          <div className="portrait">
            <Blot a={prefs.avatar} />
            <button className="btn quiet small" onClick={() => g.setPrefs({ avatar: randomAvatar() })}><Icon n="dice" size={18} />Shuffle</button>
          </div>
          <div className="parts">
            {PARTS.map((p) => (
              <div className="part" key={p.key}>
                <button className="iconbtn" aria-label={`Previous ${p.label.toLowerCase()}`} onClick={() => step(p.key, -1)}><Icon n="left" /></button>
                <span>{p.label}</span>
                <button className="iconbtn" aria-label={`Next ${p.label.toLowerCase()}`} onClick={() => step(p.key, 1)}><Icon n="right" /></button>
              </div>
            ))}
          </div>
        </div>
        <button className="btn primary" onClick={() => setMaking(false)}>Done</button>
      </Dialog>}

      <nav className="homenav">
        <button className="btn ghost small" onClick={() => open('help')}><Icon n="help" size={18} /><span>How to play</span></button>
        <button className="btn ghost small" onClick={() => open('settings')}><Icon n="gear" size={18} /><span>Settings</span></button>
      </nav>
    </main>
  );
}
