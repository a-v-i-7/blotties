import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { useGame } from './game.ts';
import { Chat } from './Chat.tsx';
import { Icon } from './icons.tsx';
import { Dialog } from './dialogs.tsx';
import { Players } from './Players.tsx';
import type { Panel } from './App.tsx';

/** Around every game except drawing: the bar on top, players, and chat, which phones open as a sheet to leave room for the game. */
export function Frame({ where, title, open, tall, children }: { where: ReactNode; title: string; open: (p: Panel) => void; tall?: boolean; children: ReactNode }) {
  const g = useGame();
  const [chatting, setChatting] = useState(false);
  const said = g.chat.findLast((m) => m.kind === 'chat')?.key ?? 0, read = useRef(said);
  useEffect(() => { if (chatting) read.current = said; }, [chatting, said]);
  const news = said > read.current && !chatting;
  return (
    <main className={`frame ${tall ? 'tall' : ''}`}>
      <header className="top">
        <div className="round"><span className="rnd">{where}</span></div>
        <h1 className="word">{title}</h1>
        <div className="actions">
          <button className={`iconbtn light chatbtn ${news ? 'news' : ''}`} aria-label={news ? 'Chat, new messages' : 'Chat'} onClick={() => setChatting(true)}><Icon n="chat" /></button>
          <button className="iconbtn light" aria-label="Settings" onClick={() => open('settings')}><Icon n="gear" /></button>
          <button className="iconbtn light" aria-label="Leave room" onClick={() => open('leave')}><Icon n="exit" /></button>
        </div>
      </header>
      <div className="gbody">{children}</div>
      <Players />
      <Chat placeholder="Chat" />
      {chatting && <Dialog title="Chat" close={() => setChatting(false)}><Chat placeholder="Say something" /></Dialog>}
    </main>
  );
}
