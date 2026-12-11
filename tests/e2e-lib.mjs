// Gemeinsame Test-Helfer: Browser in iPhone-Größe, chess.com-API aus Testdatei
import fs from 'node:fs';
import { chromium, devices } from './pw.mjs';

export const SCRATCH = process.env.SCRATCH || '/tmp/claude-0/s/932980305989/scratchpad';
export const BASE = process.env.BASE || 'http://localhost:8123/';

export async function launch({ fixture = `${SCRATCH}/fixture.json`, offline = false } = {}) {
  const browser = await chromium.launch();
  const phone = devices['iPhone 13'];
  const context = await browser.newContext({ ...phone, locale: 'de-DE', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  const games = JSON.parse(fs.readFileSync(fixture)).games;
  const hits = { archives: 0, month: 0 };
  await context.route('https://api.chess.com/**', (route) => {
    const url = route.request().url();
    const cors = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.endsWith('/games/archives')) { hits.archives++; return route.fulfill({ headers: cors, body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/rmhz70/games/2026/12'] }) }); }
    if (/games\/2026\/12$/.test(url)) { hits.month++; return route.fulfill({ headers: cors, body: JSON.stringify({ games }) }); }
    return route.fulfill({ status: 404, headers: cors, body: '{}' });
  });
  const page = await context.newPage();
  const logs = [];
  page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) logs.push(`[${m.type()}] ${m.text()}`); });
  page.on('pageerror', (e) => logs.push(`[pageerror] ${e.message}`));
  return { browser, context, page, logs, hits };
}
export const shot = (page, name) => page.screenshot({ path: `${SCRATCH}/${name}.png` });
