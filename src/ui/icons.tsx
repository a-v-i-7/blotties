const P = {
  brush: 'M20 3c-5 2-10 7-12 11l2 2c4-2 9-7 11-12ZM7 15c-3 0-3 3-5 5 3 1 7 0 7-3Z',
  erase: 'm14 4 7 7-9 9H7l-4-4Zm-6 6 7 7M12 20h9',
  fill: 'm10 3 9 9-7 7a2 2 0 0 1-3 0l-6-6a2 2 0 0 1 0-3l7-7ZM3 12h15M20 15c1 2 2 3 2 4a2 2 0 0 1-4 0c0-1 1-2 2-4Z',
  undo: 'M8 5 3 10l5 5M3 10h11a6 6 0 0 1 0 12h-3',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
  swap: 'M7 4 3 8l4 4M3 8h14M17 12l4 4-4 4M21 16H7',
  gear: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4v6M8 14v6',
  exit: 'M10 4H4v16h6M15 8l4 4-4 4M19 12H9',
  help: 'M8.500 9a3.500 3.500 0 1 1 5 3c-1 .7-1.500 1.200-1.500 2.500M12 18.500v.1',
  dice: 'M4 4h16v16H4ZM8.500 8.500v.1M15.500 15.500v.1M12 12v.1M15.500 8.500v.1M8.500 15.500v.1',
  left: 'm14 6-6 6 6 6', right: 'm10 6 6 6-6 6',
  up: 'M7 21V10l5-8c2 0 3 2 2 5l-1 3h7l-2 11ZM3 10h4v11H3Z',
  down: 'M7 3v11l5 8c2 0 3-2 2-5l-1-3h7L18 3ZM3 3h4v11H3Z',
  close: 'M5 5l14 14M19 5 5 19', send: 'M3 11 21 3l-7 18-3-8Z', save: 'M12 3v12M7 11l5 5 5-5M4 20h16',
  copy: 'M9 9h11v11H9ZM5 15H4V4h11v1', check: 'm4 12 6 6L20 6',
  star: 'm12 3 2.7 5.6 6.1.8-4.5 4.2 1.2 6-5.5-3-5.5 3 1.2-6L3.200 9.400l6.100-.8Z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c-5 5-5 13 0 18M12 3c5 5 5 13 0 18',
  bot: 'M5 9h14v10H5ZM12 9V4M9 13.500v1M15 13.500v1M2 13v3M22 13v3',
  phone: 'M7 2.500h10v19H7ZM11 18h2',
  chat: 'M4 5h16v11H10l-5 4v-4H4Z',
} as const;
export type IconName = keyof typeof P;
export const Icon = ({ n, size = 22 }: { n: IconName; size?: number }) => (
  <svg className="icon" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.200" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[n]} /></svg>
);
