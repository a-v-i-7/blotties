import { useCallback, useEffect, useRef, useState } from 'react';
import type { PointerEvent as PE } from 'react';
import { BOARD_H, BOARD_W, MAX_BRUSH, MIN_BRUSH, PALETTE } from '../shared/types.ts';
import type { DrawOp } from '../shared/types.ts';
import { game, useGame } from './game.ts';
import { Easel } from './paint.ts';
import { Icon } from './icons.tsx';
import { ACTIONS } from './prefs.ts';
import type { Action } from './prefs.ts';

export type Tool = 'brush' | 'erase' | 'fill';
export interface Pen { tool: Tool; a: number; b: number; size: number }
export const SIZES = [4, 10, 20, 34, 54];
const FLUSH_MS = 40;

export function Canvas({ pen, active }: { pen: Pen; active: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const out = useRef<DrawOp[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cur = useRef<{ pointer: number; id: number; c: number; w: number; x: number; y: number } | null>(null);

  useEffect(() => {
    const easel = new Easel(ref.current!, () => game.ops);
    game.board = { op: (o) => easel.op(o), redraw: () => easel.redraw() };
    return () => { game.board = null; easel.stop(); };
  }, []);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (out.current.length) game.send({ t: 'ops', ops: out.current });
    out.current = [];
  }, []);

  const emit = useCallback((op: DrawOp) => {
    game.localOp(op);
    const last = out.current[out.current.length - 1];
    if (op.t === 's' && last?.t === 's' && last.id === op.id && last.w === op.w && last.p.length < 600) last.p.push(...op.p);
    else out.current.push(op.t === 's' ? { ...op, p: [...op.p] } : op);
    if (op.t !== 's') flush();
    else timer.current ??= setTimeout(flush, FLUSH_MS);
  }, [flush]);

  // A turn can end mid-stroke.
  useEffect(() => { if (!active) { cur.current = null; out.current = []; } }, [active]);

  const at = (e: { clientX: number; clientY: number }) => {
    const r = ref.current!.getBoundingClientRect();
    return [Math.round(((e.clientX - r.left) / r.width) * BOARD_W * 10) / 10, Math.round(((e.clientY - r.top) / r.height) * BOARD_H * 10) / 10];
  };
  const width = (e: PointerEvent, base: number) =>
    e.pointerType === 'pen' && e.pressure > 0 ? Math.max(MIN_BRUSH, Math.round((base * (0.35 + 0.9 * e.pressure)) / 2) * 2) : base;

  const down = (e: PE) => {
    if (!active || cur.current || (e.button !== 0 && e.button !== 2)) return;
    e.preventDefault();
    const [x, y] = at(e);
    const c = pen.tool === 'erase' ? 0 : e.button === 2 ? pen.b : pen.a;
    const id = game.nextOpId();
    if (pen.tool === 'fill') return emit({ t: 'f', id, c, x: Math.floor(x), y: Math.floor(y) });
    ref.current!.setPointerCapture(e.pointerId);
    cur.current = { pointer: e.pointerId, id, c, w: pen.size, x, y };
    emit({ t: 's', id, c, w: width(e.nativeEvent, pen.size), p: [x, y] });
  };
  const move = (e: PE) => {
    const dot = ring.current;
    if (dot && ref.current) {
      const r = ref.current.getBoundingClientRect(), d = (pen.size / BOARD_W) * r.width;
      dot.style.cssText = `width:${d}px;height:${d}px;transform:translate(${e.clientX - r.left - d / 2}px,${e.clientY - r.top - d / 2}px);opacity:${e.pointerType === 'mouse' && active && pen.tool !== 'fill' ? 1 : 0}`;
    }
    const k = cur.current;
    if (!k || k.pointer !== e.pointerId) return;
    const events = e.nativeEvent.getCoalescedEvents?.() ?? [];
    for (const ev of events.length ? events : [e.nativeEvent]) {
      const [x, y] = at(ev);
      if (Math.hypot(x - k.x, y - k.y) < 1) continue;
      k.x = x; k.y = y;
      emit({ t: 's', id: k.id, c: k.c, w: width(ev, k.w), p: [x, y] });
    }
  };
  const up = (e: PE) => {
    const k = cur.current;
    if (!k || k.pointer !== e.pointerId) return;
    cur.current = null;
    // Repeating the last point carries the smoothed line all the way to it.
    emit({ t: 's', id: k.id, c: k.c, w: k.w, p: [k.x, k.y] });
    flush();
  };

  return (
    <div className={`canvas ${active ? `on ${pen.tool}` : ''}`}>
      <canvas ref={ref} aria-label="Drawing" role="img" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        onPointerLeave={() => { if (ring.current) ring.current.style.opacity = '0'; }} onContextMenu={(e) => e.preventDefault()} />
      <div ref={ring} className="ring" />
    </div>
  );
}

export function Tools({ pen, setPen }: { pen: Pen; setPen: (p: Pen) => void }) {
  const g = useGame();
  const { keys } = g.prefs;
  const [lastClear, setLastClear] = useState(0);
  const clear = () => {
    if (!g.ops.length || Date.now() - lastClear < 300) return;
    setLastClear(Date.now());
    const op: DrawOp = { t: 'c', id: g.nextOpId() };
    g.localOp(op);
    g.send({ t: 'ops', ops: [op] });
  };
  const run = (a: Action) => {
    if (a === 'brush' || a === 'erase' || a === 'fill') setPen({ ...pen, tool: a });
    else if (a === 'undo') g.undo();
    else if (a === 'clear') clear();
    else if (a === 'swap') setPen({ ...pen, a: pen.b, b: pen.a });
    else {
      const next = a === 'bigger' ? SIZES.find((s) => s > pen.size) ?? pen.size + 4 : [...SIZES].reverse().find((s) => s < pen.size) ?? pen.size - 1;
      setPen({ ...pen, size: Math.min(MAX_BRUSH, Math.max(MIN_BRUSH, next)) });
    }
  };
  const latest = useRef(run);
  latest.current = run;
  const penRef = useRef(pen);
  penRef.current = pen;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest?.('input, textarea, select, dialog') || document.querySelector('dialog[open]')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); return latest.current('undo'); }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (/^[1-5]$/.test(e.key)) return setPen({ ...penRef.current, size: SIZES[Number(e.key) - 1] });
      const hit = (Object.keys(keys) as Action[]).find((a) => keys[a] === e.key.toLowerCase());
      if (hit) { e.preventDefault(); latest.current(hit); }
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [keys, setPen]);

  const tip = (a: Action) => ({ title: `${ACTIONS[a]} (${keys[a].toUpperCase()})`, 'aria-label': ACTIONS[a] });
  const pick = (i: number, second: boolean) => setPen({ ...pen, [second ? 'b' : 'a']: i, tool: pen.tool === 'erase' ? 'brush' : pen.tool });

  return (
    <section className="tools paper" aria-label="Drawing tools">
      <button className="pair" {...tip('swap')} onClick={() => run('swap')}>
        <i style={{ background: PALETTE[pen.b].hex }} /><i style={{ background: PALETTE[pen.a].hex }} />
      </button>
      <div className="swatches" role="group" aria-label="Colours">
        {PALETTE.map((c, i) => (
          <button key={c.hex} style={{ background: c.hex }} title={c.name} aria-label={c.name} aria-pressed={pen.a === i} onClick={() => pick(i, false)} onContextMenu={(e) => { e.preventDefault(); pick(i, true); }} />
        ))}
      </div>
      <div className="group" role="group" aria-label="Tools">
        {(['brush', 'erase', 'fill'] as const).map((t) => <button key={t} className="tool" {...tip(t)} aria-pressed={pen.tool === t} onClick={() => run(t)}><Icon n={t} /></button>)}
      </div>
      <div className="group sizes" role="group" aria-label="Brush size">
        {SIZES.map((s, i) => <button key={s} className="tool" title={`Size ${i + 1} (${i + 1})`} aria-label={`Brush size ${i + 1}`} aria-pressed={pen.size === s} onClick={() => setPen({ ...pen, size: s, tool: pen.tool === 'fill' ? 'brush' : pen.tool })}><i style={{ width: 5 + i * 5, height: 5 + i * 5 }} /></button>)}
      </div>
      <div className="group">
        <button className="tool" {...tip('undo')} onClick={() => run('undo')}><Icon n="undo" /></button>
        <button className="tool" {...tip('clear')} onClick={() => run('clear')}><Icon n="trash" /></button>
      </div>
    </section>
  );
}
