import { memo } from 'react';
import type { Avatar } from '../shared/types.ts';

export const BLOT_COLORS = ['#ff6a4d', '#ffc21a', '#3fb8f0', '#ff8fbf', '#9d7bff', '#35c98e', '#f2f0e6', '#4a5bd4', '#c96f3b', '#4b5a5e'];
const DARK = ['#d9442b', '#dc9800', '#1b8fc9', '#e0609a', '#7450dd', '#1a9f6b', '#cfccba', '#3041ad', '#9c4e21', '#2f3b3e'];

// Every body is a circle pushed in and out by a few waves: [waves, depth, turn].
const SHAPES: [number, number, number][][] = [
  [[3, 1.4, 0.4], [5, 0.9, 1]], [[6, 3, 0.2]], [[2, 4, 1.57], [3, 1.6, 0]], [[9, 2.2, 0]],
  [[4, 3.2, 0.78], [7, 0.8, 2]], [[2, 4.2, 0], [5, 1, 0.6]], [[3, 4, 1.57]], [[5, 3.4, 0.31], [2, 1, 0]],
];
const PATHS = SHAPES.map((waves) => {
  const N = 56;
  const pts = Array.from({ length: N }, (_, i) => {
    const a = (i / N) * Math.PI * 2;
    const r = 32 + waves.reduce((s, [n, d, t]) => s + d * Math.cos(n * a + t), 0);
    return [50 + r * Math.cos(a) * 1.04, 58 + r * Math.sin(a) * 0.98];
  });
  const mid = (i: number) => { const p = pts[i % N], q = pts[(i + 1) % N]; return `${((p[0] + q[0]) / 2).toFixed(1)} ${((p[1] + q[1]) / 2).toFixed(1)}`; };
  return `M${mid(N - 1)}${pts.map((p, i) => `Q${p[0].toFixed(1)} ${p[1].toFixed(1)} ${mid(i)}`).join('')}Z`;
});

const INK = '#10241f';
const line = { fill: 'none', stroke: INK, strokeWidth: 3.6, strokeLinecap: 'round', strokeLinejoin: 'round' } as const;

const EYES = [
  <><circle cx="39" cy="54" r="4.2" /><circle cx="61" cy="54" r="4.2" /></>,
  <><g fill="#fff"><circle cx="38" cy="53" r="8.5" /><circle cx="62" cy="53" r="8.5" /></g><circle cx="40" cy="54" r="4" /><circle cx="60" cy="54" r="4" /></>,
  <g {...line}><path d="M32 54q6 5 12 0M56 54q6 5 12 0" /></g>,
  <><circle cx="39" cy="54" r="4.6" /><path {...line} d="M55 55q6-6 12 0" /></>,
  <><circle cx="50" cy="51" r="12" fill="#fff" /><circle cx="51" cy="53" r="6" /><circle cx="53" cy="50" r="2" fill="#fff" /></>,
  <><circle cx="38" cy="54" r="6.8" /><circle cx="62" cy="54" r="6.8" /><g fill="#fff"><circle cx="40.4" cy="51.4" r="2.4" /><circle cx="64.4" cy="51.4" r="2.4" /></g></>,
  <><g fill="#fff"><ellipse cx="39" cy="53" rx="8" ry="6.5" /><ellipse cx="61" cy="53" rx="8" ry="6.5" /></g><circle cx="43.5" cy="53" r="3.6" /><circle cx="65.5" cy="53" r="3.6" /></>,
  <><circle cx="39" cy="56" r="4.2" /><circle cx="61" cy="56" r="4.2" /><path {...line} d="M31 46l12 4M69 46l-12 4" /></>,
];

const MOUTHS = [
  <path {...line} d="M41 67q9 8 18 0" />,
  <><path d="M38 65h24q-2 13-12 13T38 65Z" /><path d="M44 75q6-5 12 0-3 3-6 3t-6-3Z" fill="#ff8f8f" /></>,
  <path {...line} d="M42 70h16" />,
  <ellipse cx="50" cy="71" rx="4.6" ry="5.6" />,
  <><path {...line} d="M40 67h20" /><path d="M50 67h9v5a4.500 4.500 0 0 1-9 0Z" fill="#ff7d8c" /></>,
  <path {...line} d="M38 70q4-5 8 0t8 0 8 0" />,
  <><path {...line} d="M40 67q10 5 20 0" /><path d="M43 68.500l6 1.300-3.500 6Z" fill="#fff" /></>,
  <path {...line} d="M43 71q10 2 16-6" />,
];

const EXTRAS = [
  null,
  <><path d="M50 27V13" fill="none" stroke="#2c7a34" strokeWidth="3.500" strokeLinecap="round" /><path d="M50 15Q38 14 35 3q14 0 15 12Z" fill="#63c23c" /><path d="M50 18Q61 18 66 8 53 6 50 18Z" fill="#3f9e33" /></>,
  <><path d="M22 29Q24 11 52 11q27 0 28 14 0 7-14 7-28 3-44-3Z" fill="#c8264a" /><path d="M52 12q-1-6 4-8" fill="none" stroke="#c8264a" strokeWidth="4" strokeLinecap="round" /><path d="M24 29q22 6 54-1-3 4-12 4-28 3-42-3Z" fill="#8f1531" /></>,
  <><path d="M18 56Q15 20 50 20t32 36" fill="none" stroke="#22323a" strokeWidth="5" /><rect x="11" y="48" width="12" height="21" rx="6" fill="#ffd91f" /><rect x="77" y="48" width="12" height="21" rx="6" fill="#ffd91f" /></>,
  <><path d="M50 25 32 14v21Zm0 0 18-11v21Z" fill="#f2539b" /><circle cx="50" cy="25" r="5.500" fill="#b52468" /></>,
  <g transform="rotate(-32 74 34)"><rect x="70" y="10" width="7" height="32" rx="2" fill="#e8b04a" /><rect x="69.500" y="6" width="8" height="8" fill="#a9b4b8" /><path d="M69.500 7Q69 0 73.500-6q4.500 6 4 13Z" fill="#1c5fd6" /></g>,
  <><path d="M33 31 52 1l16 30q-17 6-35 0Z" fill="#3a7bf0" /><path d="m41 19 21 1 4 7-29-1Z" fill="#ffd91f" /><circle cx="52" cy="3" r="5" fill="#ff6a4d" /></>,
  <><path d="M29 31q2-17 21-17t21 17q-20 5-42 0Z" fill="#2fa866" /><path d="M50 14V8" stroke="#22323a" strokeWidth="3" /><path d="M50 8Q36 1 31 8q5 5 19 0Zm0 0q14-7 19 0-5 5-19 0Z" fill="#ff6a4d" /></>,
  <><path d="M20 22h60L69 35H31Z" fill="#fff" /><path d="M50 4 34 22h32Z" fill="#e4e9ea" /><path d="M50 4v18h16Z" fill="#c4cdd0" /><path d="m31 35 4-6h30l4 6Z" fill="#d5dcde" /></>,
];

export const Blot = memo(function Blot({ a, size, className }: { a: Avatar; size?: number; className?: string }) {
  const body = PATHS[a.shape] ?? PATHS[0];
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} aria-hidden="true">
      <path d={body} fill={DARK[a.color] ?? DARK[0]} />
      <path d={body} fill={BLOT_COLORS[a.color] ?? BLOT_COLORS[0]} transform="translate(2 1) scale(.95 .93)" />
      <ellipse cx="33" cy="38" rx="6" ry="3.600" fill="#fff" opacity=".55" transform="rotate(-38 33 38)" />
      <g fill={INK}>{EYES[a.eyes] ?? EYES[0]}{MOUTHS[a.mouth] ?? MOUTHS[0]}</g>
      {EXTRAS[a.extra]}
    </svg>
  );
});
