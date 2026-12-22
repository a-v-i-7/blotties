// Draws every bot doodle on one sheet using the game's own painter.
import { createServer } from 'vite';
import { chromium } from 'playwright-core';
const v = await createServer({ server: { port: 3270 }, logLevel: 'error' }); await v.listen();
const b = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const p = await b.newPage({ viewport: { width: 1500, height: 100 } });
await p.goto('http://localhost:3270/icon.svg').catch(() => {});
await p.goto('http://localhost:3270/');
await p.evaluate(async () => {
  const [{ Painter }, { doodleOps, doodleWords }] = await Promise.all([import('/src/ui/paint.ts'), import('/src/shared/doodles.ts')]);
  document.body.innerHTML = ''; document.body.style.cssText = 'display:flex;flex-wrap:wrap;gap:8px;overflow:visible;height:auto;padding:8px';
  for (const w of doodleWords('en')) { const c = document.createElement('canvas'); new Painter(c, 1.5).redraw(doodleOps(w, 'en')); c.style.cssText = 'width:240px;height:180px'; document.body.append(c); }
});
await p.screenshot({ path: 'shots/doodles.png', fullPage: true });
await b.close(); await v.close();
