import { useEffect, useRef, useState } from 'react';
import { CHIT_KINDS, FILM_PACKS, SETUP_LIMITS } from '../shared/types.ts';
import type { ChitKind, FilmPack, Setup } from '../shared/types.ts';
import { ACCUSE, CHIT_LIMITS } from '../shared/games/chit.ts';
import { parseCustomWords } from '../shared/text.ts';
import { useGame } from './game.ts';
import { KindArt } from './art.tsx';

type ChitOpts = Setup['chit'];
export const KINDS: Record<ChitKind, { name: string; about: string }> = {
  raja: { name: 'Raja Mantri Chor Sipahi', about: 'The Mantri must find the Chor.' },
  thirudan: { name: 'Thirudan Police', about: 'The Police must find the Thirudan.' },
  charades: { name: 'Dumb Charades', about: 'Act out a film. No words. Two teams.' },
  spy: { name: 'Find the Spy', about: 'One of you does not know the place.' },
  own: { name: 'Make your own', about: 'Type your own roles or dares.' },
};
export const packName = (f: FilmPack, none: string) => (f === '' ? none : f === 'all' ? 'All Indian films' : `${f} films`);
export const span = ([a, b]: readonly [number, number]) => `${a} to ${b} players`;

export function KindList({ kind, set }: { kind: ChitKind; set?: (k: ChitKind) => void }) {
  return (
    <ul className="kinds">{CHIT_KINDS.filter((k) => set || k === kind).map((k) => (
      <li key={k}><button aria-pressed={k === kind} disabled={!set} onClick={() => set?.(k)}><KindArt n={k} /><span><b>{KINDS[k].name}</b><small>{KINDS[k].about}</small></span><em>{CHIT_LIMITS[k].join(' to ')}</em></button></li>
    ))}</ul>
  );
}

/** Tells the room about typing once it pauses, and right away when the box is left. */
function useLater(send: (text: string) => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined), waiting = useRef<string | null>(null), latest = useRef(send);
  latest.current = send;
  const flush = useRef(() => { clearTimeout(timer.current); if (waiting.current !== null) latest.current(waiting.current); waiting.current = null; }).current;
  useEffect(() => flush, [flush]);
  return { flush, later: (text: string) => { waiting.current = text; clearTimeout(timer.current); timer.current = setTimeout(flush, 300); } };
}

function Points({ role, value, set }: { role: string; value: number; set: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  const { flush, later } = useLater((t) => set(Math.max(0, Math.min(SETUP_LIMITS.points[1], Math.round(Number(t)) || 0))));
  return <label className="field">{role}<input inputMode="numeric" value={text} maxLength={4} onChange={(e) => { const t = e.target.value.replace(/\D/g, ''); setText(t); later(t); }} onBlur={() => { flush(); setText((t) => String(Number(t) || 0)); }} /></label>;
}

/** The owner's own words, shared by the drawing game and charades. */
export function CustomWords({ send }: { send: (words: string) => void }) {
  const g = useGame();
  const [words, setWords] = useState(g.prefs.customWords);
  const latest = useRef(send);
  latest.current = send;
  const sent = useRef('');
  useEffect(() => {
    const t = setTimeout(() => {
      if (words === sent.current) return;
      sent.current = words;
      g.setPrefs({ customWords: words });
      latest.current(words);
    }, 300);
    return () => clearTimeout(t);
  }, [words, g]);
  return <label className="field wide">Your own words<textarea id="custom" rows={2} value={words} placeholder="Separate words with commas" maxLength={20000} onChange={(e) => setWords(e.target.value)} /><small>{parseCustomWords(words).length} words</small></label>;
}

const choice = (label: string, value: number, opts: number[], show: (n: number) => string, set: (n: number) => void) => (
  <label className="field">{label}<select value={value} onChange={(e) => set(Number(e.target.value))}>{[...new Set([...opts, value])].sort((a, b) => a - b).map((o) => <option key={o} value={o}>{show(o)}</option>)}</select></label>
);
export const Choice = ({ label, value, opts, show = String, set }: { label: string; value: number; opts: number[]; show?: (n: number) => string; set: (n: number) => void }) => choice(label, value, opts, show, set);

export function ChitOptions({ c, set, words }: { c: ChitOpts; set: (p: Partial<ChitOpts>) => void; words: (w: string) => void }) {
  const [title, setTitle] = useState(c.title), [lines, setLines] = useState(() => c.lines.join('\n'));
  const asLines = (t: string) => t.split('\n').map((l) => l.trim()).filter(Boolean).slice(0, SETUP_LIMITS.lines);
  const sendLines = useLater((t) => set({ lines: asLines(t) })), sendTitle = useLater((t) => set({ title: t }));
  const pts = c.kind === 'raja' ? 'rajaPts' : 'thiruPts';
  if (c.kind === 'own') return (
    <div className="setgrid">
      <label className="field wide">Name of your game<input value={title} maxLength={SETUP_LIMITS.title} placeholder="Your own chits" onChange={(e) => { setTitle(e.target.value); sendTitle.later(e.target.value); }} onBlur={sendTitle.flush} /></label>
      <label className="field wide">Chits, one on each line<textarea id="lines" rows={5} value={lines} placeholder={'Sing a song\nTell a secret\nDance for 10 seconds'} onChange={(e) => { setLines(e.target.value); sendLines.later(e.target.value); }} onBlur={sendLines.flush} /><small>{asLines(lines).length} of {SETUP_LIMITS.lines}. Anyone left over gets a plain chit.</small></label>
    </div>
  );
  return (
    <div className="setgrid">
      <Choice label={c.kind === 'charades' ? 'Turns for each team' : 'Deals'} value={c.deals} opts={[1, 2, 3, 5, 7, 10, 15, 20]} set={(deals) => set({ deals })} />
      {c.kind === 'charades' && <>
        <Choice label="Time to act" value={c.actTime} opts={[30, 60, 90, 120, 180]} show={(n) => `${n} sec`} set={(actTime) => set({ actTime })} />
        <label className="field">Films<select value={c.films} onChange={(e) => set({ films: e.target.value as FilmPack })}>{[...FILM_PACKS.slice(1), '' as const].map((f) => <option key={f} value={f}>{packName(f, 'My own words')}</option>)}</select></label>
        {c.films === '' && <CustomWords send={words} />}
      </>}
      {c.kind === 'spy' && <Choice label="Time to talk" value={c.talkTime} opts={[120, 180, 300, 420, 600]} show={(n) => `${n / 60} min`} set={(talkTime) => set({ talkTime })} />}
      {(c.kind === 'raja' || c.kind === 'thirudan') && <fieldset className="wide"><legend>Points</legend><div className="points">
        {ACCUSE[c.kind].roles.map((r, i) => <Points key={`${c.kind}${i}`} role={r.name} value={c[pts][i]} set={(n) => set({ [pts]: c[pts].map((p, k) => (k === i ? n : p)) })} />)}
      </div></fieldset>}
    </div>
  );
}

export function chitSummary(c: ChitOpts): string {
  if (c.kind === 'own') return `${c.lines.length} ${c.lines.length === 1 ? 'chit' : 'chits'} written`;
  if (c.kind === 'charades') return `${c.deals} ${c.deals === 1 ? 'turn' : 'turns'} each · ${c.actTime} sec · ${packName(c.films, 'Own words')}`;
  const deals = `${c.deals} ${c.deals === 1 ? 'deal' : 'deals'}`;
  return c.kind === 'spy' ? `${deals} · ${c.talkTime / 60} min to talk` : deals;
}
