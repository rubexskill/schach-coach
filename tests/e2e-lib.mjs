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

/** Lesen/Schreiben der App-Datenbank aus dem Test heraus */
export const dbAll = (page, store) => page.evaluate((s) => new Promise((res, rej) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); q.onerror = rej; }; r.onerror = rej; }), store);
export const dbRun = (page, fn) => page.evaluate(async (src) => new Promise((res, rej) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const db = r.result; const t = db.transaction(['games', 'meta', 'cache', 'analyses', 'puzzles'], 'readwrite'); eval(src)(t); t.oncomplete = res; t.onerror = rej; }; }), `(${fn.toString()})`);

/** Zählt Engine-Aufrufe und Worker-Starts (Test-Instrumentierung, wird vor der App geladen) */
export const INSTRUMENT = () => {
  window.__go = []; window.__workers = 0;
  const W = window.Worker;
  window.Worker = class extends W {
    constructor(...a) {
      super(...a); window.__workers++;
      const pm = this.postMessage.bind(this); let mpv = 1; let fen = null;
      this.postMessage = (m) => {
        if (typeof m === 'string') {
          const mm = m.match(/MultiPV value (\d+)/); if (mm) mpv = +mm[1];
          const f = m.match(/^position fen (.*)$/); if (f) fen = f[1];
          if (m.startsWith('go ')) window.__go.push({ fen, mpv });
        }
        return pm(m);
      };
    }
  };
};
