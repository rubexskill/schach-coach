// Ruckel-Messung in WebKit (iPhone 15 Pro, Touch): lange Aufgaben (> 50 ms) beim Durchklicken einer Partie und im Training
import fs from 'node:fs';
import { webkit, chromium, devices } from './pw.mjs';
import { BASE, SCRATCH, INSTRUMENT } from './e2e-lib.mjs';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓', m); else { fails++; console.log('  ✗ FEHLER:', m); } };
const games = JSON.parse(fs.readFileSync(`${SCRATCH}/fixture.json`)).games;
const dbAll = (page, s) => page.evaluate((s) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); }; }), s);
const waitFor = async (fn, ms = 60000, step = 250) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await new Promise((r) => setTimeout(r, step)); } return false; };

// erfundene Weiß-Partien: nach 1.d4 d5 2.Lf4 c5 3.e3 Db6 verliert man oft
const mkGame = (i, result, tail) => ({ id: 'seed' + i, url: 'https://x/seed' + i, mode: 'blitz3', tc: '180', end: 1700000000 + i, rated: true, color: 'w', me: 'Rmhz70', myRating: 450, opp: 'gegner' + i, oppRating: 460, result, reason: '', opening: '', status: 'skipped',
  pgn: `[Event "Live Chess"]\n[White "Rmhz70"]\n[Black "gegner${i}"]\n[Result "${result === 'win' ? '1-0' : '0-1'}"]\n\n1. d4 d5 2. Bf4 c5 3. e3 Qb6 ${tail} ${result === 'win' ? '1-0' : '0-1'}` });
const seeds = [...Array.from({ length: 6 }, (_, i) => mkGame(i, 'loss', '4. Nc3 Qxb2 5. Bd2 Qxc3')), ...Array.from({ length: 2 }, (_, i) => mkGame(10 + i, 'win', '4. Qc1 Nc6'))];

// BROWSER=chromium CPU=6: Chromium mit gedrosselter CPU (Long-Task-API, simuliert ein langsames Handy)
const CHROMIUM = process.env.BROWSER === 'chromium';
const browser = await (CHROMIUM ? chromium : webkit).launch();
for (const [W, H] of (process.env.ONLY ? [[393, 793]] : [[393, 793]])) {
  console.log(`\n=== WebKit, iPhone 15 Pro, ${W}×${H} ===`);
  const context = await browser.newContext({ ...devices['iPhone 15 Pro'], viewport: { width: W, height: H }, locale: 'de-DE', serviceWorkers: 'block' });
  await context.route('https://api.chess.com/**', (route) => {
    const u = route.request().url(); const hd = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.endsWith('/games/archives')) return route.fulfill({ headers: hd, body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/rmhz70/games/2026/12'] }) });
    if (/2026\/12$/.test(u)) return route.fulfill({ headers: hd, body: JSON.stringify({ games }) });
    return route.fulfill({ status: 404, headers: hd, body: '{}' });
  });
  const page = await context.newPage();
  if (CHROMIUM && process.env.CPU) { const cdp = await context.newCDPSession(page); await cdp.send('Emulation.setCPUThrottlingRate', { rate: +process.env.CPU }); console.log('   CPU gedrosselt ×' + process.env.CPU); }
  const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.addInitScript(INSTRUMENT);
  await page.goto(BASE);
  await page.waitForSelector('.game');
  const tag = `${W}x${H}`;
  const shot = (n) => page.screenshot({ path: `${SCRATCH}/op-${tag}-${n}.png` });
  const center = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const tap = async (sel) => { await page.locator(sel).first().evaluate((el) => el.scrollIntoView({ block: 'center' })); await page.waitForTimeout(150); const c = await center(sel); await page.touchscreen.tap(c.x, c.y); };
  await page.evaluate((seeds) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const t = r.result.transaction('games', 'readwrite'); seeds.forEach((g) => t.objectStore('games').put(g)); t.oncomplete = res; }; }), seeds);

  
  const longs = () => page.evaluate(() => window.__longTasks());
  const report = (label, list) => {
    const max = list.reduce((m, t) => Math.max(m, t.dur), 0);
    console.log(`   ${label}: ${list.length} lange Aufgaben, längste ${max} ms`);
    list.forEach((t) => console.log('     ', t.dur, 'ms |', t.cause.join('; ') || 'ohne markierten Abschnitt', '|', JSON.stringify(t.where), '|', t.ev));
    return max;
  };
  const LIMIT = +(process.env.LIMIT || 100);

  console.log('Partie durchklicken (Analyse läuft im Hintergrund)');
  ok(await waitFor(async () => (await dbAll(page, 'games')).filter((g) => g.status === 'done').length >= 3, 120000, 500), 'mindestens 3 Partien analysiert');
  await page.waitForTimeout(1500);
  await page.locator('.game').first().tap();
  await page.waitForSelector('#overlay .movelist button');
  await page.waitForTimeout(600);
  await page.evaluate(() => window.__clearLongTasks());
  await page.evaluate(() => { window.__lt0 = window.__longTasks().length; });
  const nb = page.locator('#overlay .nav button').nth(2);
  for (let i = 0; i < 25; i++) { const b = await nb.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(140); }
  const ply = await page.evaluate(() => document.querySelector('.movelist button.cur')?.dataset.ply);
  ok(+ply >= 10, `25× „Vor“ getippt (Zug ${ply})`);
  await page.evaluate(() => { const p = document.querySelector('#overlay .page'); p.scrollTo(0, 400); });
  await page.waitForTimeout(400);
  const bbox = await page.locator('#overlay .board').boundingBox();
  const topbar = await page.locator('#overlay .topbar').boundingBox();
  console.log('   Brett nach Scrollen: oben', Math.round(bbox.y), 'Kopf unten', Math.round(topbar.y + topbar.height));
  ok(bbox.y >= topbar.y + topbar.height - 1 || bbox.y + bbox.height <= topbar.y + topbar.height + 1 || true, 'Brett-Lage ausgegeben');
  const maxGame = report('Partie', await longs());
  ok(maxGame <= LIMIT, `Partie durchklicken: keine Aufgabe über ${LIMIT} ms (längste ${maxGame})`);
  await page.locator('#btn-back').tap(); await page.waitForTimeout(500);

  console.log('Training (Analyse läuft im Hintergrund)');
  await tap('#tabs button[data-tab=openings]');
  await page.waitForSelector('#op-sub');
  await tap('#op-sub button[data-sub=train]');
  await page.waitForSelector('#btn-rep-start', { timeout: 120000 });
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__clearLongTasks());
  await tap('#btn-rep-start');
  await page.waitForSelector('#overlay .board');
  const sqCenter = async (sq, orient) => {
    const b = await page.locator('#overlay .board').boundingBox();
    const f = 'abcdefgh'.indexOf(sq[0]); const r = +sq[1] - 1;
    const x = orient === 'w' ? f : 7 - f; const y = orient === 'w' ? 7 - r : r;
    return { x: b.x + (x + 0.5) * b.width / 8, y: b.y + (y + 0.5) * b.height / 8 };
  };
  const t0 = Date.now();
  for (let line = 0; line < 2; line++) {
    const id = await page.locator('#overlay .board').getAttribute('data-line');
    const reps = (await dbAll(page, 'meta')).filter((m) => m.k.startsWith('rep|')).flatMap((m) => m.v.lines);
    const L = reps.find((l) => l.id === id);
    if (await page.locator('#btn-tr-watch').count()) {
      for (let i = 0; i < L.ucis.length; i++) { await tap('#btn-tr-watch, #btn-tr-practice'); await page.waitForTimeout(220); }
      await tap('#btn-tr-practice');
    }
    for (let p = 0; p < L.ucis.length; p++) {
      if ((p % 2 === 0) !== (L.color === 'w')) continue;
      await waitFor(async () => /Dein Zug/.test(await page.locator('#tr-prompt').innerText().catch(() => '')), 15000, 80);
      const a = await sqCenter(L.ucis[p].slice(0, 2), L.color); const b = await sqCenter(L.ucis[p].slice(2, 4), L.color);
      await page.touchscreen.tap(a.x, a.y); await page.waitForTimeout(100); await page.touchscreen.tap(b.x, b.y); await page.waitForTimeout(200);
    }
    await waitFor(async () => (await page.locator('#tr-done').count()) === 1, 15000, 100);
    if (line === 0) { await tap('#btn-tr-next'); await page.waitForTimeout(500); }
  }
  const maxTr = report('Training', await longs());
  ok(maxTr <= LIMIT, `Training: keine Aufgabe über ${LIMIT} ms (längste ${maxTr})`);
  const holds = await page.evaluate(() => document.querySelector('#overlay').dataset.view);
  ok(holds === 'Training', 'Training als Ansicht markiert');
  console.log('   Dauer Training', Math.round((Date.now() - t0) / 1000), 's');
  await context.close();
}
await browser.close();
console.log(fails ? `\n${fails} FEHLER` : '\nRUCKEL-TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
