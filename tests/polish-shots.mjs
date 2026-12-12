// Bildschirmfotos aller wichtigen Ansichten (WebKit, iPhone 15 Pro). Aufruf: node tests/polish-shots.mjs <vorher|nachher> [ONLY=1 für nur 393×793]
import fs from 'node:fs';
import { webkit, devices } from './pw.mjs';
import { BASE, SCRATCH, INSTRUMENT } from './e2e-lib.mjs';

const tag = process.argv[2] || 'nachher';
const OUT = process.env.OUT || new URL('../docs/polish/', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const games = JSON.parse(fs.readFileSync(`${SCRATCH}/fixture.json`)).games;
const dbAll = (page, s) => page.evaluate((s) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); }; }), s);
const waitFor = async (fn, ms = 120000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, 400)); } return false; };
const mkGame = (i, result, tail) => ({ id: 'seed' + i, url: 'https://x/seed' + i, mode: 'blitz3', tc: '180', end: 1700000000 + i, rated: true, color: 'w', me: 'Rmhz70', myRating: 450, opp: 'gegner' + i, oppRating: 460, result, reason: '', opening: '', status: 'skipped',
  pgn: `[Event "Live Chess"]\n[White "Rmhz70"]\n[Black "gegner${i}"]\n[Result "${result === 'win' ? '1-0' : '0-1'}"]\n\n1. d4 d5 2. Bf4 c5 3. e3 Qb6 ${tail} ${result === 'win' ? '1-0' : '0-1'}` });
const seeds = [...Array.from({ length: 6 }, (_, i) => mkGame(i, 'loss', '4. Nc3 Qxb2 5. Bd2 Qxc3')), ...Array.from({ length: 2 }, (_, i) => mkGame(10 + i, 'win', '4. Qc1 Nc6'))];

const browser = await webkit.launch();
for (const [W, H] of (process.env.ONLY ? [[393, 793]] : [[393, 852], [393, 793]])) {
  const context = await browser.newContext({ ...devices['iPhone 15 Pro'], viewport: { width: W, height: H }, deviceScaleFactor: 2, locale: 'de-DE', serviceWorkers: 'block' });
  await context.route('https://api.chess.com/**', (route) => {
    const u = route.request().url(); const hd = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.endsWith('/games/archives')) return route.fulfill({ headers: hd, body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/rmhz70/games/2026/12'] }) });
    if (/2026\/12$/.test(u)) return route.fulfill({ headers: hd, body: JSON.stringify({ games }) });
    return route.fulfill({ status: 404, headers: hd, body: '{}' });
  });
  const page = await context.newPage();
  await page.addInitScript(INSTRUMENT);
  await page.goto(BASE);
  await page.waitForSelector('.game');
  const shot = (n) => page.screenshot({ path: `${OUT}/${tag}-${W}x${H}-${n}.png` });
  const tapEl = async (sel) => { const el = page.locator(sel).first(); await el.evaluate((e) => e.scrollIntoView({ block: 'center' })); await page.waitForTimeout(120); const b = await el.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); };
  await waitFor(async () => (await dbAll(page, 'games')).filter((g) => g.status === 'done').length >= 4);
  await page.evaluate((seeds) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const t = r.result.transaction(['games', 'meta'], 'readwrite'); seeds.forEach((g) => t.objectStore('games').put(g)); t.objectStore('meta').put({ k: 'paused', v: true }); t.oncomplete = res; }; }), seeds);
  await page.waitForTimeout(800);
  await shot('01-partien');
  // Partie-Review
  const doneId = (await dbAll(page, 'games')).filter((g) => g.status === 'done').sort((a, b) => b.end - a.end)[0].id;
  await page.evaluate(() => document.querySelector('#view').scrollTo(0, 0));
  const games0 = await page.locator('.game').count();
  for (let i = 0; i < games0; i++) { const t = await page.locator('.game').nth(i).innerText(); if (/%/.test(t)) { const b = await page.locator('.game').nth(i).boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); break; } }
  await page.waitForSelector('#overlay .board'); await page.waitForTimeout(700);
  // zu einem Fehlerzug springen (Taste), sonst Zug 12
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(700);
  await shot('02-review');
  await page.locator('#overlay .page').evaluate((p) => p.scrollTo(0, 700)); await page.waitForTimeout(400);
  await shot('03-review-unten');
  await page.evaluate(() => document.querySelector('#btn-back').click()); await page.waitForTimeout(500);
  // Rätsel
  await tapEl('#tabs button[data-tab=puzzles]'); await page.waitForTimeout(700);
  await shot('04-raetsel');
  if (await page.locator('#btn-practice:not([disabled])').count()) {
    await tapEl('#btn-practice'); await page.waitForSelector('#overlay .board'); await page.waitForTimeout(800);
    await shot('05-raetsel-brett');
    await page.evaluate(() => document.querySelector('#btn-pz-close').click()); await page.waitForTimeout(500);
  }
  // Eröffnung
  await tapEl('#tabs button[data-tab=openings]'); await page.waitForSelector('#op-assess'); await page.waitForTimeout(1500);
  await shot('06-eroeffnung-auswertung');
  await page.locator('#op-tree').evaluate((e) => e.scrollIntoView({ block: 'start' })); await page.waitForTimeout(400);
  await shot('07-eroeffnung-baum');
  await tapEl('#op-sub button[data-sub=train]'); await page.waitForSelector('#op-daily'); await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('#view').scrollTo(0, 0));
  await shot('08-eroeffnung-training');
  await tapEl('#btn-rep-start'); await page.waitForSelector('#overlay .board'); await page.waitForTimeout(1200);
  await shot('09-training-brett');
  await page.evaluate(() => document.querySelector('#btn-tr-close').click()); await page.waitForTimeout(500);
  // Trophäen, Fortschritt, Mehr
  for (const [t, n] of [['trophies', '10-trophaeen'], ['progress', '11-fortschritt'], ['more', '12-mehr']]) {
    await tapEl(`#tabs button[data-tab=${t}]`); await page.waitForTimeout(900); await page.evaluate(() => document.querySelector('#view').scrollTo(0, 0)); await page.waitForTimeout(200);
    await shot(n);
  }
  await context.close();
}
await browser.close();
console.log('FERTIG', tag);
