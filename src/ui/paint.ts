import { BOARD_H, BOARD_W, PALETTE } from '../shared/types.ts';
import type { DrawOp } from '../shared/types.ts';

const TOLERANCE = 48;

/** Draws ops onto a canvas. The same ops in the same order always give the same picture. */
export class Painter {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private scale: number;
  private stroke: { id: number; lx: number; ly: number; mx: number; my: number } | null = null;

  constructor(canvas: HTMLCanvasElement, scale = 1.5) {
    this.canvas = canvas;
    this.scale = scale;
    canvas.width = BOARD_W * scale;
    canvas.height = BOARD_H * scale;
    this.ctx = canvas.getContext('2d', { willReadFrequently: true, alpha: false })!;
    this.reset();
  }

  reset() {
    this.stroke = null;
    this.ctx.setTransform(1, 0, 0, 1, 0, 0);
    this.ctx.fillStyle = PALETTE[0].hex;
    this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.ctx.setTransform(this.scale, 0, 0, this.scale, 0, 0);
    this.ctx.lineCap = this.ctx.lineJoin = 'round';
  }

  redraw(ops: DrawOp[]) {
    this.reset();
    const from = ops.findLastIndex((o) => o.t === 'c');
    for (let i = from + 1; i < ops.length; i++) this.apply(ops[i]);
  }

  apply(op: DrawOp) {
    if (op.t === 'c') return this.reset();
    if (op.t === 'f') { this.stroke = null; return this.fill(op.x, op.y, PALETTE[op.c].hex); }
    const { ctx } = this;
    ctx.strokeStyle = ctx.fillStyle = PALETTE[op.c].hex;
    ctx.lineWidth = op.w;
    let i = 0;
    if (this.stroke?.id !== op.id) {
      const [x, y] = op.p;
      ctx.beginPath();
      ctx.arc(x, y, op.w / 2, 0, Math.PI * 2);
      ctx.fill();
      this.stroke = { id: op.id, lx: x, ly: y, mx: x, my: y };
      i = 2;
    }
    const s = this.stroke!;
    for (; i < op.p.length; i += 2) {
      const x = op.p[i], y = op.p[i + 1], nx = (s.lx + x) / 2, ny = (s.ly + y) / 2;
      ctx.beginPath();
      ctx.moveTo(s.mx, s.my);
      ctx.quadraticCurveTo(s.lx, s.ly, nx, ny);
      ctx.stroke();
      s.lx = x; s.ly = y; s.mx = nx; s.my = ny;
    }
  }

  private fill(bx: number, by: number, hex: string) {
    const W = this.canvas.width, H = this.canvas.height;
    const img = this.ctx.getImageData(0, 0, W, H), d = img.data;
    const sx = Math.min(W - 1, Math.floor(bx * this.scale)), sy = Math.min(H - 1, Math.floor(by * this.scale));
    const at = (sy * W + sx) * 4, r0 = d[at], g0 = d[at + 1], b0 = d[at + 2];
    const n = parseInt(hex.slice(1), 16), r = n >> 16, g = (n >> 8) & 255, b = n & 255;
    if (r0 === r && g0 === g && b0 === b) return;
    const seen = new Uint8Array(W * H);
    const same = (p: number) => {
      if (seen[p]) return false;
      const k = p * 4;
      return Math.abs(d[k] - r0) <= TOLERANCE && Math.abs(d[k + 1] - g0) <= TOLERANCE && Math.abs(d[k + 2] - b0) <= TOLERANCE;
    };
    const stack = [sx, sy];
    while (stack.length) {
      const y = stack.pop()!, x = stack.pop()!;
      const row = y * W;
      if (!same(row + x)) continue;
      let a = x, z = x;
      while (a > 0 && same(row + a - 1)) a--;
      while (z < W - 1 && same(row + z + 1)) z++;
      for (let i = a; i <= z; i++) seen[row + i] = 1;
      for (const ny of [y - 1, y + 1]) {
        if (ny < 0 || ny >= H) continue;
        let open = false;
        for (let i = a; i <= z; i++) {
          const ok = same(ny * W + i);
          if (ok && !open) stack.push(i, ny);
          open = ok;
        }
      }
    }
    // Paint one extra pixel around the area so soft stroke edges leave no pale outline.
    const put = (p: number) => { const k = p * 4; d[k] = r; d[k + 1] = g; d[k + 2] = b; };
    for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < W; x++, p++) {
      if (seen[p] || (x > 0 && seen[p - 1]) || (x < W - 1 && seen[p + 1]) || (y > 0 && seen[p - W]) || (y < H - 1 && seen[p + W])) put(p);
    }
    this.ctx.putImageData(img, 0, 0);
  }
}

/** Shows a drawing without ever holding up the app: heavy ones are painted a little at a time. */
export class Easel {
  private p: Painter;
  private queue: DrawOp[] = [];
  private stale = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private all: () => DrawOp[];
  constructor(canvas: HTMLCanvasElement, all: () => DrawOp[]) { this.p = new Painter(canvas); this.all = all; this.redraw(); }

  op(o: DrawOp) {
    if (this.stale) return; // the coming redraw includes it
    if (!this.queue.length && o.t !== 'f') return this.p.apply(o);
    this.queue.push(o);
    this.timer ??= setTimeout(() => this.work(), 0);
  }

  redraw() { this.stale = true; this.timer ??= setTimeout(() => this.work(), 0); }
  stop() { clearTimeout(this.timer); }

  private work() {
    const start = performance.now();
    if (this.stale) {
      const ops = this.all();
      this.stale = false;
      this.p.reset();
      this.queue = ops.slice(ops.findLastIndex((o) => o.t === 'c') + 1);
      // The newest stroke may still be growing, and its new pieces arrive separately.
      const last = this.queue.at(-1);
      if (last?.t === 's') this.queue[this.queue.length - 1] = { ...last, p: [...last.p] };
    }
    let i = 0;
    while (i < this.queue.length && performance.now() - start < 24) this.p.apply(this.queue[i++]);
    this.queue = this.queue.slice(i);
    this.timer = this.queue.length ? setTimeout(() => this.work(), Math.min(60, performance.now() - start)) : undefined;
  }
}

export function renderToImage(ops: DrawOp[], scale: number): string {
  const p = new Painter(document.createElement('canvas'), scale);
  p.redraw(ops);
  return p.canvas.toDataURL('image/png');
}
