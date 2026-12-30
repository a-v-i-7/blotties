// The browser the tests run in: Edge, another one named in BROWSER, or with ENGINE=webkit the engine of Safari.
// WebKit has to be downloaded once: PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright-core install webkit
import { chromium, webkit } from 'playwright-core';
export const isWebKit = process.env.ENGINE === 'webkit';
export const launch = () => (isWebKit ? webkit.launch() : chromium.launch({ channel: process.env.BROWSER ?? 'msedge' }));
/** Safari mentions a layout hint in the page that only Android uses. It is harmless. */
export const harmless = (m) => /interactive-widget/.test(m.text());
