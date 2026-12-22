import { useEffect, useState } from 'react';
import { isLetter } from '../shared/text.ts';
import type { StateView } from '../shared/types.ts';
import { moves, ordinal, ranks, started } from '../shared/rank.ts';
import { useGame } from './game.ts';
import { Blot } from './Blot.tsx';
import { Canvas, Tools } from './Board.tsx';
import type { Pen } from './Board.tsx';
import { Chat } from './Chat.tsx';
import { Icon } from './icons.tsx';
import { Players } from './Players.tsx';
import { renderToImage } from './paint.ts';
import { saveImage } from './platform.ts';
import { play } from './sound.ts';
import type { Panel } from './App.tsx';

export function useSeconds(): number {
  const { deadline } = useGame();
  const read = () => (deadline === null ? 0 : Math.max(0, Math.ceil((deadline - performance.now()) / 1000)));
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 200); return () => clearInterval(t); }, []);
  return read();
}

const countLetters = (w: string) => w.split(' ').map((p) => [...p].filter((c) => c === '_' || isLetter(c)).length).join(' ');

function Word({ s }: { s: StateView }) {
  if (s.phase === 'gameover') return <div className="word"><span>Game over</span></div>;
  if (s.phase === 'choosing') return <div className="word"><span>{s.drawerId === s.you ? 'Your turn to draw' : 'Get ready'}</span></div>;
  if (s.word === null) return <div className="word"><span>{s.phase === 'reveal' ? 'Turn over' : 'Hidden word'}</span></div>;
  if (s.knowsWord) return <div className="word known">{s.phase === 'drawing' && <small>{s.drawerId === s.you ? 'Draw this' : 'You got it'}</small>}<span>{s.word.replace('+', ' + ')}</span></div>;
  return (
    <div className="word tiles" aria-label={`Word with ${s.word.split(/[ +]/).map((p) => p.length).join(' and ')} letters`}>
      {s.word.split(/(?=[ +])|(?<=[ +])/).map((part, i) => part === ' ' ? <i key={i} className="gap" /> : (
        <span key={i} className="chunk">{[...part].map((c, j) => c === '_' ? <b key={j} /> : <b key={j} className={isLetter(c) ? 'hint' : 'mark'}>{c}</b>)}</span>
      ))}
      <small>{countLetters(s.word.replace('+', ' '))}</small>
    </div>
  );
}

/** The turn timer, drawn as the desk ruler along the top of the page. */
function Ruler({ s }: { s: StateView }) {
  const { deadline } = useGame();
  const secs = useSeconds();
  const left = deadline === null || !s.msTotal ? 0 : Math.max(0, Math.min(1, (deadline - performance.now()) / s.msTotal));
  const hurry = s.phase === 'drawing' && secs <= 10;
  useEffect(() => { if (hurry && secs > 0) play('tick'); }, [hurry, secs]);
  return (
    <div className={`ruler ${hurry ? 'hurry' : ''}`} role="timer" aria-label={`${secs} seconds left`}>
      <div className="fillbar" style={{ transform: `scaleX(${left})` }} /><div className="ticks" /><b>{secs}</b>
    </div>
  );
}

function Overlay({ s }: { s: StateView }) {
  const g = useGame();
  const drawer = s.players.find((p) => p.id === s.drawerId);
  if (s.phase === 'choosing') {
    return (
      <div className="overlay">
        <p>Round {s.round} of {s.settings.rounds}</p>
        {s.choices ? <>
          <h2>Pick a word to draw</h2>
          <div className="choices">{s.choices.map((w, i) => <button key={w} className="btn primary big" onClick={() => g.send({ t: 'pick', i })}>{w.replace('+', ' + ')}</button>)}</div>
        </> : <>{drawer && <Blot a={drawer.avatar} size={110} className="bob" />}<h2>{drawer?.name} is choosing a word</h2></>}
      </div>
    );
  }
  if (s.phase === 'reveal') {
    const list = [...s.players].sort((a, b) => b.score - a.score || b.gained - a.gained);
    const places = ranks(s.players), moved = moves(s.players), scored = started(s.players);
    const last = g.gallery.find((x) => x.key === s.turn);
    return (
      <div className="overlay">
        <p>{s.endReason === 'all' ? 'Everyone guessed it!' : s.endReason === 'left' ? 'The artist left' : "Time's up"}</p>
        {s.word && <h2>{s.word.replace('+', ' + ')}</h2>}
        <ul className="gains">{list.map((p) => {
          const m = scored ? moved.get(p.id)! : 0;
          return (
            <li key={p.id} className={p.id === s.you ? 'me' : ''}>
              <em>{scored ? places.get(p.id) : '–'}</em><Blot a={p.avatar} size={30} /><span>{p.name}</span>
              {m !== 0 && <i className={m > 0 ? 'rose' : 'fell'} aria-label={`${m > 0 ? 'up' : 'down'} ${Math.abs(m)}`}>{m > 0 ? '▲' : '▼'}{Math.abs(m)}</i>}
              <b className={p.gained ? 'plus' : ''}>{p.gained ? `+${p.gained}` : '0'}</b><small>{p.score}</small>
            </li>
          );
        })}</ul>
        {last && <button className="btn small" onClick={() => saveImage(renderToImage(last.ops, 1.5), last.word)}><Icon n="save" size={18} />Save drawing</button>}
      </div>
    );
  }
  if (s.phase === 'gameover') {
    const list = [...s.players].sort((a, b) => b.score - a.score);
    const place = (score: number) => 1 + list.filter((p) => p.score > score).length;
    const top = list.slice(0, 3);
    return (
      <div className="overlay final">
        <h2>{list.filter((p) => p.score === list[0].score).map((p) => p.name).join(' and ')} {list[1]?.score === list[0].score ? 'win' : 'wins'}!</h2>
        <ol className="podium">{[top[1], top[0], top[2]].map((p) => p && <li key={p.id} className={`p${place(p.score)}`}><Blot a={p.avatar} /><b>{p.name}</b><span>{ordinal(place(p.score))}<small>{p.score}</small></span></li>)}</ol>
        {list.length > 3 && <ol className="rest">{list.slice(3).map((p) => <li key={p.id} className={p.id === s.you ? 'me' : ''}><em>{place(p.score)}</em><Blot a={p.avatar} size={26} /><span>{p.name}</span><small>{p.score}</small></li>)}</ol>}
        {g.gallery.length > 0 && <div className="gallery">{g.gallery.map((x) => (
          <button key={x.key} title="Save this drawing" onClick={() => saveImage(renderToImage(x.ops, 1.5), x.word)}><img src={x.img} alt={`${x.word}, drawn by ${x.by}`} /><b>{x.word}</b><small>by {x.by}</small></button>
        ))}</div>}
      </div>
    );
  }
  return null;
}

export function Table({ open }: { open: (p: Panel) => void }) {
  const g = useGame();
  const s = g.state!;
  const [pen, setPen] = useState<Pen>({ tool: 'brush', a: 1, b: 0, size: 10 });
  const mine = s.drawerId === s.you;
  const drawing = mine && s.phase === 'drawing';
  const me = s.players.find((p) => p.id === s.you);
  const hint = s.phase !== 'drawing' ? 'Chat' : mine || me?.guessed ? 'Chat with players who know the word' : 'Type your guess';
  const vote = (v: 1 | -1) => g.send({ t: 'rate', v });

  return (
    <main className={`table ${mine ? 'mine' : ''} ${drawing ? 'drawing' : ''}`}>
      <header className="top">
        <div className="round">{s.round > 0 && <span className="rnd">Round <b>{s.round}</b> of {s.settings.rounds}</span>}{started(s.players) && <span className="place" title={`You are ${ordinal(ranks(s.players).get(s.you)!)} of ${s.players.length}`}><span className="sr">You are </span>{ordinal(ranks(s.players).get(s.you)!)}</span>}</div>
        <Word s={s} />
        <div className="actions">
          <button className="iconbtn light" aria-label="Settings" onClick={() => open('settings')}><Icon n="gear" /></button>
          <button className="iconbtn light" aria-label="Leave room" onClick={() => open('leave')}><Icon n="exit" /></button>
        </div>
      </header>
      <Players />
      <div className="stage"><div className="sheet">
        <Ruler s={s} />
        <div className="page">
          <Canvas pen={pen} active={drawing} />
          {s.phase === 'drawing' && !mine && <div className="votes">
            <button aria-label={`Like this drawing (${s.likes})`} aria-pressed={s.myVote === 1} onClick={() => vote(1)}><Icon n="up" size={20} />{s.likes || ''}</button>
            <button aria-label={`Dislike this drawing (${s.dislikes})`} aria-pressed={s.myVote === -1} onClick={() => vote(-1)}><Icon n="down" size={20} />{s.dislikes || ''}</button>
          </div>}
          <Overlay s={s} />
        </div>
      </div></div>
      {drawing && <Tools pen={pen} setPen={setPen} />}
      <Chat placeholder={hint} disabled={mine && s.phase === 'choosing'} />
    </main>
  );
}
