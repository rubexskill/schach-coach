// Test: Service Worker legt alles ab, die App startet danach ohne Netz (inkl. Engine-Dateien).
import fs from 'node:fs';
import { chromium, devices } from './pw.mjs';
import { BASE, SCRATCH } from './e2e-lib.mjs';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓', m); else { fails++; console.log('  ✗ FEHLER:', m); } };
const browser = await chromium.launch();
const context = await browser.newContext({ ...devices['iPhone 13'], locale: 'de-DE', serviceWorkers: 'allow' });
const games = JSON.parse(fs.readFileSync(`${SCRATCH}/fixture.json`)).games.slice(0, 3);
await context.route('https://api.chess.com/**', (route) => {
  const url = route.request().url(); const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
  if (url.endsWith('/archives')) return route.fulfill({ headers: h, body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/rmhz70/games/2026/12'] }) });
  return route.fulfill({ headers: h, body: JSON.stringify({ games }) });
});
const page = await context.newPage();
const errs = []; page.on('pageerror', (e) => errs.push(e.message));
await page.goto(BASE);
await page.waitForSelector('.game');
await page.evaluate(() => navigator.serviceWorker.ready);
await page.waitForFunction(async () => (await caches.keys()).length > 0 && (await (await caches.open((await caches.keys())[0])).keys()).length > 20, null, { timeout: 20000 });
const cached = await page.evaluate(async () => (await (await caches.open((await caches.keys())[0])).keys()).map((r) => new URL(r.url).pathname));
ok(cached.some((p) => p.endsWith('stockfish-19-lite-single.wasm')), 'Engine (wasm) ist im Offline-Speicher');
ok(cached.some((p) => p.endsWith('js/app.js')) && cached.some((p) => p.endsWith('vendor/pieces/wK.svg')), 'App-Code und Figuren im Offline-Speicher');
await page.waitForFunction(() => document.querySelectorAll('.game .acc').length >= 3, null, { timeout: 120000 });
// Offline gehen und neu laden
await context.setOffline(true);
await page.reload();
await page.waitForSelector('.game', { timeout: 15000 });
ok((await page.locator('.game').count()) === 3, 'Offline: App startet und zeigt die gespeicherten Partien');
await page.locator('.game').first().click();
await page.waitForSelector('.board .piece');
ok((await page.locator('.board .piece').count()) === 32, 'Offline: Partie mit Brett und Figuren öffnet sich');
// Engine offline starten (neue Analyse einer Stellung im Worker)
const res = await page.evaluate(async () => { const { Engine } = await import('./js/engine.js'); const e = new Engine(); const r = await e.analyze('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', { depth: 6 }); return r[0].pv[0]; });
ok(/^[a-h][1-8][a-h][1-8]/.test(res), `Offline: Stockfish läuft im Worker (Zug ${res})`);
ok(errs.length === 0, 'keine Seitenfehler');
await browser.close();
console.log(fails ? `${fails} FEHLER` : 'OFFLINE-TEST BESTANDEN');
process.exit(fails ? 1 : 0);
