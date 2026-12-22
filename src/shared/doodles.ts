import type { DrawOp, Lang } from './types.ts';

// Simple pictures the practice bots know how to draw. Colours are indexes into PALETTE.
const WHITE = 0, BLACK = 1, SILVER = 2, SLATE = 3, RED = 4, ORANGE = 6, YELLOW = 8, LIME = 10, GREEN = 11, SKY = 14, BLUE = 15, NAVY = 16, LILAC = 17, VIOLET = 18, PINK = 19, PEACH = 21, TAN = 22, BROWN = 23;

type Mark = { c: number; w: number; p: number[] } | { c: number; x: number; y: number };

/** Straight lines through the given corners, sampled closely so corners stay crisp. */
const L = (c: number, w: number, ...pts: number[]): Mark => {
  const p = [pts[0], pts[1]];
  for (let i = 2; i < pts.length; i += 2) {
    const [x0, y0, x1, y1] = [pts[i - 2], pts[i - 1], pts[i], pts[i + 1]];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 10));
    for (let k = 1; k <= n; k++) p.push(x0 + ((x1 - x0) * k) / n, y0 + ((y1 - y0) * k) / n);
  }
  return { c, w, p };
};
/** Part of an ellipse. Angles are in turns: 0 is right, 0.25 is down. */
const E = (c: number, w: number, x: number, y: number, rx: number, ry = rx, from = 0, to = 1): Mark => {
  const n = Math.max(8, Math.ceil((Math.max(rx, ry) * 6.3 * Math.abs(to - from)) / 10)), p: number[] = [];
  for (let k = 0; k <= n; k++) { const a = (from + ((to - from) * k) / n) * Math.PI * 2; p.push(x + rx * Math.cos(a), y + ry * Math.sin(a)); }
  return { c, w, p };
};
const F = (c: number, x: number, y: number): Mark => ({ c, x, y });
const dot = (c: number, w: number, x: number, y: number): Mark => ({ c, w, p: [x, y] });

export interface Doodle { words: Record<Lang, string>; marks: Mark[] }
const d = (en: string, es: string, fr: string, de: string, pt: string, it: string, marks: Mark[]): Doodle => ({ words: { en, es, fr, de, pt, it }, marks });

export const DOODLES: Doodle[] = [
  d('snowman', 'muñeco de nieve', 'bonhomme de neige', 'Schneemann', 'boneco de neve', 'pupazzo di neve', [
    E(BLACK, 8, 400, 420, 120, 110), E(BLACK, 8, 400, 240, 78, 74), L(SKY, 12, 90, 535, 710, 535), dot(BLACK, 18, 375, 222), dot(BLACK, 18, 425, 222),
    L(ORANGE, 14, 400, 245, 455, 258), dot(BLACK, 16, 400, 365), dot(BLACK, 16, 400, 410), dot(BLACK, 16, 400, 455), L(BROWN, 9, 290, 380, 190, 310), L(BROWN, 9, 510, 380, 610, 310),
    L(BLACK, 10, 320, 172, 480, 172), L(BLACK, 10, 350, 172, 350, 90, 450, 90, 450, 172), F(BLACK, 400, 130)]),
  d('umbrella', 'paraguas', 'parapluie', 'Regenschirm', 'guarda-chuva', 'ombrello', [
    E(BLACK, 8, 400, 290, 220, 190, 0.5, 1), E(BLACK, 8, 253, 290, 73, 30, 0.5, 1), E(BLACK, 8, 400, 290, 73, 30, 0.5, 1), E(BLACK, 8, 547, 290, 73, 30, 0.5, 1),
    F(RED, 400, 180), L(BROWN, 12, 400, 268, 400, 480), E(BROWN, 12, 365, 480, 35, 40, 0, 0.5), L(SKY, 6, 120, 90, 105, 130), L(SKY, 6, 690, 110, 675, 150), L(SKY, 6, 90, 380, 75, 420), L(SKY, 6, 710, 400, 695, 440)]),
  d('ice cream', 'helado', 'glace', 'Eis', 'sorvete', 'gelato', [
    L(BLACK, 8, 300, 300, 400, 550, 500, 300, 300, 300), F(TAN, 400, 400), L(BROWN, 4, 345, 312, 425, 480), L(BROWN, 4, 455, 312, 375, 480),
    E(BLACK, 8, 400, 300, 100, 122, 0.5, 1), F(PINK, 400, 240), E(BLACK, 7, 400, 160, 22), F(RED, 400, 160), L(YELLOW, 7, 350, 240, 365, 225), L(SKY, 7, 430, 230, 448, 245), L(LIME, 7, 395, 262, 412, 270)]),
  d('rainbow', 'arcoíris', 'arc-en-ciel', 'Regenbogen', 'arco-íris', 'arcobaleno', [
    ...[RED, ORANGE, YELLOW, GREEN, BLUE, VIOLET].map((c, i) => E(c, 27, 400, 450, 290 - i * 25, 290 - i * 25, 0.5, 1)),
    E(SILVER, 40, 170, 460, 60, 24), E(SILVER, 40, 630, 460, 60, 24)]),
  d('cactus', 'cactus', 'cactus', 'Kaktus', 'cacto', 'cactus', [
    L(GREEN, 58, 400, 170, 400, 420), L(GREEN, 40, 400, 340, 280, 340, 280, 240), L(GREEN, 40, 400, 290, 520, 290, 520, 190),
    L(BROWN, 9, 310, 440, 490, 440, 465, 545, 335, 545, 310, 440), F(ORANGE, 400, 500), ...[[385, 200], [415, 250], [385, 300], [415, 370], [280, 270], [520, 220]].map(([x, y]) => L(WHITE, 4, x - 7, y - 5, x + 7, y + 5)), dot(PINK, 34, 400, 138)]),
  d('hot air balloon', 'globo', 'ballon', 'Heißluftballon', 'balão', 'mongolfiera', [
    E(BLACK, 8, 400, 210, 150, 150), L(BLACK, 6, 300, 322, 360, 450), L(BLACK, 6, 500, 322, 440, 450), L(BLACK, 8, 350, 450, 450, 450, 440, 520, 360, 520, 350, 450), F(TAN, 400, 485),
    E(BLACK, 6, 400, 210, 60, 150), F(YELLOW, 400, 210), F(RED, 280, 210), F(RED, 520, 210), E(SKY, 10, 130, 140, 50, 18), E(SKY, 10, 680, 330, 50, 18)]),
  d('ladder', 'escalera', 'échelle', 'Leiter', 'escada', 'scala', [
    L(BROWN, 18, 310, 70, 270, 540), L(BROWN, 18, 490, 70, 530, 540), ...[130, 210, 290, 370, 450].map((y) => L(TAN, 14, 310 - (y - 70) * 0.085, y, 490 + (y - 70) * 0.085, y))]),
  d('sailboat', 'barco', 'bateau', 'Schiff', 'barco', 'barca', [
    L(BLACK, 8, 210, 400, 590, 400, 530, 480, 270, 480, 210, 400), F(BROWN, 400, 440), L(BLACK, 10, 400, 400, 400, 90), L(BLACK, 8, 415, 110, 415, 370, 570, 370, 415, 110), F(RED, 450, 310),
    L(BLACK, 8, 385, 160, 385, 370, 270, 370, 385, 160), F(YELLOW, 350, 320), ...[130, 260, 390, 520, 650].map((x) => E(BLUE, 12, x, 505, 65, 26, 0, 0.5))]),
  d('mushroom', 'seta', 'champignon', 'Pilz', 'cogumelo', 'fungo', [
    E(BLACK, 8, 400, 300, 210, 180, 0.5, 1), L(BLACK, 8, 190, 300, 610, 300), F(RED, 400, 200), L(BLACK, 8, 340, 300, 325, 500, 475, 500, 460, 300), F(PEACH, 400, 420),
    dot(WHITE, 54, 310, 220), dot(WHITE, 60, 430, 180), dot(WHITE, 44, 520, 250), L(GREEN, 12, 170, 508, 630, 508)]),
  d('glasses', 'gafas', 'lunettes', 'Brille', 'óculos', 'occhiali', [
    E(BLACK, 14, 280, 300, 100, 90), E(BLACK, 14, 520, 300, 100, 90), E(BLACK, 14, 400, 290, 24, 26, 0.5, 1), L(BLACK, 14, 180, 280, 100, 230), L(BLACK, 14, 620, 280, 700, 230),
    F(SKY, 280, 300), F(SKY, 520, 300), L(WHITE, 9, 240, 310, 285, 250), L(WHITE, 9, 480, 310, 525, 250)]),
  d('moon', 'luna', 'lune', 'Mond', 'lua', 'luna', [
    E(BLACK, 7, 400, 300, 180, 180, 0.13, 0.87), E(BLACK, 7, 527, 300, 132, 132, 0.25, 0.75), L(BLACK, 7, 527, 168, 523, 169), F(YELLOW, 270, 300), F(NAVY, 60, 60),
    ...[[130, 130], [640, 110], [690, 420], [560, 300], [120, 470], [470, 60]].map(([x, y]) => dot(WHITE, 12, x, y))]),
  d('castle', 'castillo', 'château', 'Burg', 'castelo', 'castello', [
    L(BLACK, 8, 190, 500, 190, 200, 290, 200, 290, 290, 510, 290, 510, 200, 610, 200, 610, 500, 190, 500), F(SILVER, 400, 400), L(BLACK, 8, 175, 200, 240, 100, 305, 200, 175, 200), F(RED, 240, 160),
    L(BLACK, 8, 495, 200, 560, 100, 625, 200, 495, 200), F(RED, 560, 160), E(BLACK, 8, 400, 430, 45, 60, 0.5, 1), L(BLACK, 8, 355, 430, 355, 498), L(BLACK, 8, 445, 430, 445, 498), F(BROWN, 400, 450), dot(BLACK, 26, 240, 270), dot(BLACK, 26, 560, 270)]),
  d('candle', 'vela', 'bougie', 'Kerze', 'vela', 'candela', [
    L(BLACK, 8, 340, 260, 460, 260, 460, 490, 340, 490, 340, 260), F(LILAC, 400, 380), L(BLACK, 7, 400, 260, 400, 220), L(BLACK, 6, 400, 100, 432, 170, 425, 205, 400, 218, 375, 205, 368, 170, 400, 100), F(ORANGE, 400, 180), dot(YELLOW, 24, 400, 192),
    E(BLACK, 8, 400, 500, 130, 26), F(SLATE, 400, 512)]),
  d('pizza', 'pizza', 'pizza', 'Pizza', 'pizza', 'pizza', [
    L(BLACK, 8, 210, 170, 400, 530, 590, 170), E(BLACK, 8, 400, 170, 190, 50, 0.5, 1), E(BLACK, 8, 400, 178, 180, 34, 0.5, 1), F(YELLOW, 400, 300), F(TAN, 400, 132), dot(RED, 56, 340, 230), dot(RED, 56, 455, 240), dot(RED, 50, 395, 350), dot(GREEN, 16, 400, 200), dot(GREEN, 16, 370, 290), dot(GREEN, 16, 420, 430)]),
  d('spider', 'araña', 'araignée', 'Spinne', 'aranha', 'ragno', [
    L(SILVER, 5, 400, 0, 400, 220), E(BLACK, 10, 400, 300, 85, 80), F(BLACK, 400, 300),
    ...[-1, 1].flatMap((s) => [[250, 190, 330], [280, 250, 380], [320, 300, 440], [350, 340, 500]].map(([y, my, ey], i) => L(BLACK, 9, 400 + s * 70, y + 10, 400 + s * (160 + i * 6), my - 30, 400 + s * (220 - i * 14), ey))),
    dot(WHITE, 40, 372, 280), dot(WHITE, 40, 428, 280), dot(BLACK, 16, 376, 284), dot(BLACK, 16, 424, 284), E(WHITE, 6, 400, 320, 24, 14, 0, 0.5)]),
  d('volcano', 'volcán', 'volcan', 'Vulkan', 'vulcão', 'vulcano', [
    L(BLACK, 8, 130, 520, 320, 230, 480, 230, 670, 520, 130, 520), F(BROWN, 400, 420), L(RED, 26, 350, 236, 335, 330), L(ORANGE, 26, 400, 236, 405, 390), L(RED, 26, 448, 236, 470, 310),
    L(RED, 14, 380, 215, 340, 110), L(ORANGE, 14, 400, 215, 400, 80), L(RED, 14, 420, 215, 465, 110), dot(ORANGE, 24, 300, 130), dot(RED, 24, 510, 150), E(SILVER, 34, 400, 45, 90, 14)]),
  d('rocket', 'cohete', 'fusée', 'Rakete', 'foguete', 'razzo', [
    L(BLACK, 8, 340, 420, 340, 220, 400, 90, 460, 220, 460, 420, 340, 420), F(SILVER, 400, 370), L(BLACK, 8, 340, 330, 275, 440, 340, 420), F(RED, 320, 400), L(BLACK, 8, 460, 330, 525, 440, 460, 420), F(RED, 480, 400),
    E(BLACK, 8, 400, 250, 32), F(SKY, 400, 250), L(ORANGE, 24, 370, 440, 380, 510), L(YELLOW, 24, 400, 440, 400, 550), L(ORANGE, 24, 430, 440, 420, 510)]),
  d('ghost', 'fantasma', 'fantôme', 'Gespenst', 'fantasma', 'fantasma', [
    E(BLACK, 9, 400, 260, 130, 160, 0.5, 1), L(BLACK, 9, 270, 260, 270, 490, 313, 440, 357, 490, 400, 440, 443, 490, 487, 440, 530, 490, 530, 260), E(BLACK, 6, 355, 240, 17, 26), F(BLACK, 355, 240), E(BLACK, 6, 445, 240, 17, 26), F(BLACK, 445, 240), E(BLACK, 6, 400, 320, 24, 30), F(BLACK, 400, 320), F(NAVY, 60, 60)]),
  d('sunflower', 'girasol', 'tournesol', 'Sonnenblume', 'girassol', 'girasole', [
    L(GREEN, 16, 400, 280, 400, 560), ...Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return L(YELLOW, 40, 400 + 80 * Math.cos(a), 210 + 80 * Math.sin(a), 400 + 130 * Math.cos(a), 210 + 130 * Math.sin(a)); }),
    E(BROWN, 14, 400, 210, 66), F(BROWN, 400, 210), E(GREEN, 12, 460, 450, 55, 22), F(LIME, 460, 450), E(GREEN, 12, 340, 490, 55, 22), F(LIME, 340, 490)]),
  d('snail', 'caracol', 'escargot', 'Schnecke', 'caracol', 'chiocciola', [
    L(TAN, 46, 180, 470, 560, 470, 610, 380), E(BLACK, 9, 370, 330, 125, 120), F(ORANGE, 370, 330), ...[88, 54, 22].map((r) => E(BROWN, 9, 370, 330, r, r * 0.96)), L(TAN, 9, 605, 360, 590, 290), L(TAN, 9, 620, 360, 645, 295), dot(BLACK, 20, 590, 285), dot(BLACK, 20, 647, 290), dot(BLACK, 9, 622, 388)]),
  d('kite', 'cometa', 'cerf-volant', 'Drachen', 'pipa', 'aquilone', [
    L(BLACK, 8, 450, 70, 570, 220, 450, 400, 330, 220, 450, 70), L(BLACK, 6, 450, 70, 450, 400), L(BLACK, 6, 330, 220, 570, 220), F(RED, 420, 170), F(YELLOW, 480, 170), F(BLUE, 420, 280), F(LIME, 480, 280),
    L(BLACK, 5, 450, 400, 410, 450, 440, 490, 380, 530, 300, 560), L(PINK, 12, 395, 440, 428, 462), L(PINK, 12, 425, 505, 400, 535)]),
  d('padlock', 'candado', 'cadenas', 'Vorhängeschloss', 'cadeado', 'lucchetto', [
    L(BLACK, 8, 270, 290, 530, 290, 530, 520, 270, 520, 270, 290), F(YELLOW, 300, 400), L(SLATE, 26, 320, 280, 320, 200), L(SLATE, 26, 480, 280, 480, 200), E(SLATE, 26, 400, 200, 80, 90, 0.5, 1), dot(BLACK, 46, 400, 385), L(BLACK, 18, 400, 395, 400, 455)]),
  d('traffic light', 'semáforo', 'feu tricolore', 'Ampel', 'semáforo', 'semaforo', [
    L(BLACK, 8, 320, 60, 480, 60, 480, 440, 320, 440, 320, 60), F(SLATE, 340, 80), ...([[RED, 125], [YELLOW, 250], [GREEN, 375]] as const).flatMap(([c, y]) => [E(BLACK, 7, 400, y, 46), F(c, 400, y)]), L(BLACK, 26, 400, 450, 400, 580)]),
  d('pyramid', 'pirámide', 'pyramide', 'Pyramide', 'pirâmide', 'piramide', [
    L(BLACK, 8, 400, 130, 170, 480, 520, 480, 400, 130), F(YELLOW, 370, 380), L(BLACK, 8, 400, 130, 640, 440, 520, 480), F(TAN, 530, 400), L(TAN, 10, 60, 490, 740, 490), E(ORANGE, 10, 660, 110, 45), F(ORANGE, 660, 110), L(BROWN, 4, 285, 320, 455, 320), L(BROWN, 4, 230, 400, 482, 400)]),
];

export const doodleWords = (lang: Lang) => DOODLES.map((x) => x.words[lang]);

/** The drawing for a word, broken into small pieces to be drawn one after another. */
export function doodleOps(word: string, lang: Lang, random: () => number = Math.random): DrawOp[] {
  const doodle = DOODLES.find((x) => x.words[lang] === word);
  if (!doodle) return [];
  // Each bot drawing is a little bigger, smaller or off-centre, but its parts still line up.
  const k = 0.9 + random() * 0.1, dx = 400 - 400 * k + (random() - 0.5) * 30, dy = 300 - 300 * k + (random() - 0.5) * 20;
  const X = (x: number) => Math.round((x * k + dx) * 10) / 10, Y = (y: number) => Math.round((y * k + dy) * 10) / 10;
  const ops: DrawOp[] = [];
  doodle.marks.forEach((m, id) => {
    if ('x' in m) return ops.push({ t: 'f', id, c: m.c, x: Math.round(X(m.x)), y: Math.round(Y(m.y)) });
    const p = m.p.map((v, i) => (i % 2 ? Y(v) : X(v)));
    if (p.length > 2) p.push(p[p.length - 2], p[p.length - 1]);
    const w = Math.max(2, Math.round(m.w * k));
    for (let i = 0; i < p.length; i += 6) ops.push({ t: 's', id, c: m.c, w, p: p.slice(i, i + 6) });
  });
  return ops;
}
