import { useEffect, useRef, useState } from 'react';
import { useGame } from './game.ts';
import { Icon } from './icons.tsx';

export function Chat({ placeholder, disabled }: { placeholder: string; disabled?: boolean }) {
  const g = useGame();
  const [text, setText] = useState('');
  const list = useRef<HTMLOListElement>(null);
  const stick = useRef(true);
  useEffect(() => { const l = list.current; if (l && stick.current) l.scrollTop = l.scrollHeight; }, [g.chat]);
  useEffect(() => {
    const l = list.current!;
    const ro = new ResizeObserver(() => { if (stick.current) l.scrollTop = l.scrollHeight; });
    ro.observe(l);
    return () => ro.disconnect();
  }, []);

  return (
    <section className="chat paper" aria-label="Chat">
      <ol ref={list} role="log" onScroll={(e) => { const l = e.currentTarget; stick.current = l.scrollHeight - l.scrollTop - l.clientHeight < 40; }}>
        {g.chat.map((m) => <li key={m.key} className={`k-${m.kind}`}>{m.name && <b>{m.name} </b>}{m.text}</li>)}
      </ol>
      <form onSubmit={(e) => { e.preventDefault(); const t = text.trim(); if (t) { stick.current = true; g.send({ t: 'chat', text: t }); } setText(''); }}>
        <input id="chat" aria-label={placeholder} placeholder={placeholder} value={text} maxLength={100} disabled={disabled} autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="send" onChange={(e) => setText(e.target.value)} />
        {/* Keeping focus in the box stops phone keyboards from closing after every guess. */}
        <button className="btn primary send" aria-label="Send" disabled={disabled} onPointerDown={(e) => e.preventDefault()}><Icon n="send" size={20} /></button>
      </form>
    </section>
  );
}
