import { useEffect, useState } from 'react';
import type { ButtonHTMLAttributes } from 'react';
import { play } from './sound.ts';

/** Whole seconds until the deadline, kept up to date. */
export function useSeconds(deadline: number | null): number {
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 200); return () => clearInterval(t); }, []);
  return deadline === null ? 0 : Math.max(0, Math.ceil((deadline - performance.now()) / 1000));
}

/** The timer, drawn as a desk ruler. With hurry, the last ten seconds turn red and tick. */
export function Ruler({ deadline, total, hurry: may }: { deadline: number | null; total: number; hurry?: boolean }) {
  const secs = useSeconds(deadline);
  const left = deadline === null || !total ? 0 : Math.max(0, Math.min(1, (deadline - performance.now()) / total));
  const hurry = !!may && deadline !== null && secs <= 10;
  useEffect(() => { if (hurry && secs > 0) play('tick'); }, [hurry, secs]);
  return (
    <div className={`ruler ${hurry ? 'hurry' : ''}`} role="timer" aria-label={`${secs} seconds left`}>
      <div className="fillbar" style={{ transform: `scaleX(${left})` }} /><div className="ticks" /><b>{secs}</b>
    </div>
  );
}

/** Moves everyone on, so a double tap must not count twice. Give it a key that changes with each step. It looks the same while it waits. */
export function Soon({ onClick, disabled, ...rest }: ButtonHTMLAttributes<HTMLButtonElement>) {
  const [ready, setReady] = useState(false);
  useEffect(() => { const t = setTimeout(() => setReady(true), 500); return () => clearTimeout(t); }, []);
  return <button {...rest} disabled={disabled} aria-disabled={disabled || !ready} onClick={ready ? onClick : undefined} />;
}
