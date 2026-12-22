// Renders public/icon.svg into the desktop and Android icon files.
import { chromium } from 'playwright-core';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
const svg = readFileSync('public/icon.svg', 'utf8');
const bare = svg.replace(/<rect[^>]*\/>/, '');
const browser = await chromium.launch({ channel: process.env.BROWSER ?? 'msedge' });
const page = await browser.newPage();
async function draw(file, w, h, art, part, bg = 'transparent', round = false) {
  await page.setViewportSize({ width: w, height: h });
  const s = Math.round(Math.min(w, h) * part);
  await page.setContent(`<body style="margin:0;height:100vh;display:grid;place-items:center;background:${bg};${round ? 'clip-path:circle(50%)' : ''}"><div style="width:${s}px;height:${s}px">${art}</div>`);
  await page.screenshot({ path: file, omitBackground: true });
}
await draw('build/icon.png', 1024, 1024, svg, 0.9);
await draw('electron/icon.png', 256, 256, svg, 0.96);
const res = 'android/app/src/main/res';
if (existsSync(res)) {
  for (const [d, k] of Object.entries({ mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 })) {
    await draw(`${res}/mipmap-${d}/ic_launcher.png`, 48 * k, 48 * k, svg, 0.94);
    await draw(`${res}/mipmap-${d}/ic_launcher_round.png`, 48 * k, 48 * k, bare, 0.86, '#0f4a3f', true);
    await draw(`${res}/mipmap-${d}/ic_launcher_foreground.png`, 108 * k, 108 * k, bare, 0.72);
  }
  for (const dir of readdirSync(res).filter((d) => d.startsWith('drawable') && existsSync(`${res}/${d}/splash.png`))) {
    const b = readFileSync(`${res}/${dir}/splash.png`);
    await draw(`${res}/${dir}/splash.png`, b.readUInt32BE(16), b.readUInt32BE(20), bare, 0.42, '#0f4a3f');
  }
  writeFileSync(`${res}/values/ic_launcher_background.xml`, '<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#0F4A3F</color>\n</resources>\n');
}
await browser.close();
