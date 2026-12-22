import { useEffect, useState } from 'react';
import { useGame } from './game.ts';
import { Home } from './Home.tsx';
import { Lobby } from './Lobby.tsx';
import { Table } from './Table.tsx';
import { Dialog, Help, SettingsDialog } from './dialogs.tsx';
import { Blot } from './Blot.tsx';
import { isNative, keepAwake, listenNearby, onBackButton } from './platform.ts';

export type Panel = 'settings' | 'help' | 'leave' | null;

export function App() {
  const g = useGame();
  const [panel, setPanel] = useState<Panel>(null);

  useEffect(() => {
    let off = () => {}, gone = false;
    void onBackButton(() => {
      if (panel) { setPanel(null); return true; }
      if (g.screen === 'connecting') { g.leave(); return true; }
      if (g.screen === 'room') { setPanel('leave'); return true; }
      return false;
    }).then((f) => { if (gone) f(); else off = f; });
    return () => { gone = true; off(); };
  }, [panel, g]);

  useEffect(() => { if (isNative) void keepAwake(g.screen === 'room'); }, [g.screen]);
  // Friends can join a host at any time. Everyone else only needs this until they are in.
  const nearby = g.hosting || (g.screen === 'connecting' && !g.prefs.server);
  useEffect(() => { void listenNearby(nearby); }, [nearby]);
  useEffect(() => { if (g.screen !== 'room' && panel === 'leave') setPanel(null); }, [g.screen, panel]);

  return (
    <>
      {g.screen === 'home' && <Home open={setPanel} />}
      {g.screen === 'connecting' && (
        <main className="connecting">
          <Blot a={g.prefs.avatar} size={150} className="bob" />
          <p role="status">{g.connecting}…</p>
          <button className="btn ghost" onClick={() => g.leave()}>Cancel</button>
        </main>
      )}
      {g.screen === 'room' && g.state && (g.state.phase === 'lobby' ? <Lobby open={setPanel} /> : <Table open={setPanel} />)}
      {panel === 'settings' && <SettingsDialog close={() => setPanel(null)} />}
      {panel === 'help' && <Help close={() => setPanel(null)} />}
      {panel === 'leave' && (
        <Dialog title="Leave this room?" close={() => setPanel(null)}>
          <p>{g.hosting && (g.state?.players.length ?? 0) > 1 ? 'This room runs on your device, so it closes for everyone when you leave.' : 'You will lose your points in this game.'}</p>
          <div className="row end">
            <button className="btn quiet" onClick={() => setPanel(null)}>Stay</button>
            <button className="btn danger" onClick={() => { setPanel(null); g.leave(); }}>Leave room</button>
          </div>
        </Dialog>
      )}
    </>
  );
}
