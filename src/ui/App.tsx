import { useEffect, useState } from 'react';
import { PROTO } from '../shared/types.ts';
import { useGame } from './game.ts';
import { Home } from './Home.tsx';
import { Lobby } from './Lobby.tsx';
import { Table } from './Table.tsx';
import { Dialog, Help, SettingsDialog } from './dialogs.tsx';
import { Blot } from './Blot.tsx';
import { Chit } from './Chit.tsx';
import { Dash } from './Dash.tsx';
import { Housie } from './Housie.tsx';
import { Local } from './Local.tsx';
import type { LocalStart } from './Local.tsx';
import { isNative, keepAwake, listenNearby, onBackButton } from './platform.ts';

export type Panel = 'settings' | 'help' | 'leave' | null;

function Room({ open, local }: { open: (p: Panel) => void; local: (l: LocalStart) => void }) {
  const s = useGame().state!;
  if (s.phase === 'lobby') return <Lobby open={open} local={local} />;
  if (s.phase !== 'play') return <Table open={open} />;
  switch (s.play?.game) {
    case 'dash': return <Dash v={s.play} open={open} />;
    case 'housie': return <Housie v={s.play} open={open} />;
    case 'chit': return <Chit v={s.play} open={open} />;
  }
  // Whoever runs the room has a newer app, with a game this one has never heard of.
  return <main className="connecting"><p role="status">This game needs a newer Blotties. Update to play.</p><button className="btn ghost" onClick={() => open('leave')}>Leave room</button></main>;
}

export function App() {
  const g = useGame();
  const [panel, setPanel] = useState<Panel>(null);
  /** One phone passed around. It has nothing to do with any room that may be open behind it. */
  const [local, setLocal] = useState<LocalStart | null>(null);
  const [passing, setPassing] = useState(false);
  const [ending, setEnding] = useState(false);
  const closeLocal = () => { setLocal(null); setPassing(false); setEnding(false); };

  useEffect(() => {
    let off = () => {}, gone = false;
    void onBackButton(() => {
      // Whatever sheet is on top closes first, wherever it was opened.
      const top = [...document.querySelectorAll('dialog[open]')].at(-1);
      if (top) { top.dispatchEvent(new Event('cancel', { cancelable: true })); return true; }
      if (local) { if (passing) setEnding(true); else closeLocal(); return true; }
      if (g.screen === 'connecting') { g.leave(); return true; }
      if (g.screen === 'room') { setPanel('leave'); return true; }
      return false;
    }).then((f) => { if (gone) f(); else off = f; });
    return () => { gone = true; off(); };
  }, [g, local, passing]);

  useEffect(() => { if (isNative) void keepAwake(g.screen === 'room' || passing); }, [g.screen, passing]);
  // Friends can join a host at any time. Everyone else only needs this until they are in.
  const nearby = g.hosting || (g.screen === 'connecting' && !g.prefs.server);
  useEffect(() => { void listenNearby(nearby); }, [nearby]);
  useEffect(() => { if (g.screen !== 'room' && panel === 'leave') setPanel(null); }, [g.screen, panel]);

  const s = g.state;
  const canEnd = !!s && s.phase !== 'lobby' && !s.isPublic && s.v >= PROTO && s.players.some((p) => p.id === s.you && p.owner);
  return (
    <>
      {ending && (
        <Dialog title="End this game?" close={() => setEnding(false)}>
          <p>The chits and the points are gone after this.</p>
          <div className="row end"><button className="btn quiet" onClick={() => setEnding(false)}>Keep playing</button><button className="btn danger" onClick={closeLocal}>End game</button></div>
        </Dialog>
      )}
      {local && <Local start={local} leave={closeLocal} quit={() => setEnding(true)} playing={setPassing} />}
      {!local && g.screen === 'home' && <Home open={setPanel} local={() => setLocal({ names: [], chit: null })} />}
      {!local && g.screen === 'connecting' && (
        <main className="connecting">
          <Blot a={g.prefs.avatar} size={150} className="bob" />
          <p role="status">{g.connecting}…</p>
          <button className="btn ghost" onClick={() => g.leave()}>Cancel</button>
        </main>
      )}
      {!local && g.screen === 'room' && g.state && <Room open={setPanel} local={setLocal} />}
      {panel === 'settings' && <SettingsDialog close={() => setPanel(null)} />}
      {panel === 'help' && <Help close={() => setPanel(null)} />}
      {panel === 'leave' && (
        <Dialog title="Leave this room?" close={() => setPanel(null)}>
          <p>{g.hosting && (g.state?.players.length ?? 0) > 1 ? 'This room runs on your device, so it closes for everyone when you leave.' : s?.phase === 'lobby' ? 'You can come back with the same code.' : 'You will miss the rest of this game.'}{canEnd && ' Ending the game takes everyone back to the list of games.'}</p>
          <div className="row end">
            <button className="btn quiet" onClick={() => setPanel(null)}>Stay</button>
            {canEnd && <button className="btn" onClick={() => { setPanel(null); g.send({ t: 'stop' }); }}>End this game</button>}
            <button className="btn danger" onClick={() => { setPanel(null); g.leave(); }}>Leave room</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
