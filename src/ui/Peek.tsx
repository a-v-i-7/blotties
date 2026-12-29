import { useEffect, useRef, useState } from 'react';
import type { ChitView } from '../shared/types.ts';
import { Thumb } from './art.tsx';

const HOLD_MS = 300, MOST_MS = 10000;
type Chit = NonNullable<ChitView['chit']>;

/**
 * A folded chit that shows its words only while it is held down. The words are not in the page at any other time.
 * Every chit looks the same apart from its words, so a glance from across the room gives nothing away.
 */
export function Peek({ read, lead, seen, prompt = 'Hold here to look' }: { read: () => Chit | null; lead: (c: Chit) => string; seen: () => void; prompt?: string }) {
  const [held, setHeld] = useState(false);
  const [chit, setChit] = useState<Chit | null>(null);
  const wait = useRef<ReturnType<typeof setTimeout>>(undefined), most = useRef<ReturnType<typeof setTimeout>>(undefined), open = useRef(false);
  const latest = useRef({ read, seen });
  latest.current = { read, seen };

  const up = useRef(() => {
    clearTimeout(wait.current);
    clearTimeout(most.current);
    setHeld(false);
    if (!open.current) return;
    open.current = false;
    setChit(null);
    latest.current.seen();
  }).current;
  const down = () => {
    if (open.current) return;
    clearTimeout(wait.current);
    setHeld(true);
    wait.current = setTimeout(() => {
      const c = latest.current.read();
      if (!c) return;
      open.current = true;
      setChit(c);
      most.current = setTimeout(up, MOST_MS);
    }, HOLD_MS);
  };
  useEffect(() => {
    const hidden = () => { if (document.hidden) up(); };
    addEventListener('blur', up);
    document.addEventListener('visibilitychange', hidden);
    return () => { up(); removeEventListener('blur', up); document.removeEventListener('visibilitychange', hidden); };
  }, [up]);

  return (
    <button className={`chit ${chit ? 'open' : ''} ${held ? 'holding' : ''}`} aria-label={chit ? undefined : `Your chit. ${prompt}.`} type="button"
      onPointerDown={(e) => { if (e.button) return; e.currentTarget.setPointerCapture(e.pointerId); down(); }} onPointerUp={up} onPointerCancel={up} onLostPointerCapture={up} onBlur={up}
      onKeyDown={(e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); if (!e.repeat) down(); } }} onKeyUp={(e) => { if (e.key === ' ' || e.key === 'Enter') up(); }}
      onContextMenu={(e) => e.preventDefault()}>
      {chit
        ? <><span className="t1">{lead(chit)}</span><span className="t2">{chit.title}</span><span className="t3">{chit.note}</span>{chit.pts !== null && <span className="t4">{chit.pts} points</span>}</>
        : <><span className="fold" /><Thumb /><span className="hint">{prompt}</span></>}
    </button>
  );
}
