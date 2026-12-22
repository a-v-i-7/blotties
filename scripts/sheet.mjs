// Tiles screenshots into one image: node scripts/sheet.mjs out.png height a.png b.png ...
import { chromium } from 'playwright-core';
import { readFileSync } from 'node:fs';
const [out, h, ...files] = process.argv.slice(2);
const b = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const p = await b.newPage({ viewport: { width: 1600, height: 100 } });
await p.setContent(`<body style="margin:8px;background:#888;display:flex;flex-wrap:wrap;gap:8px">${files.map((f) => `<img height=${h} src="data:image/png;base64,${readFileSync(f, 'base64')}">`).join('')}`);
await p.screenshot({ path: out, fullPage: true });
await b.close();
