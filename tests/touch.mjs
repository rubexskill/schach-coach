// iPhone-Verhalten in WebKit (iPhone-15-Pro-Emulation, Touch): Tippen, Ziehen, Tab-Leiste, Partie-Knöpfe, Analyse-Pause, Screenshots
import fs from 'node:fs';
import { webkit, devices } from './pw.mjs';
import { BASE, SCRATCH, INSTRUMENT } from './e2e-lib.mjs';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓', m); else { fails++; console.log('  ✗ FEHLER:', m); } };
const games = JSON.parse(fs.readFileSync(`${SCRATCH}/fixture.json`)).games;
const dbAll = (page, s) => page.evaluate((s) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); }; }), s);

const browser = await webkit.launch();
for (const [W, H] of (process.env.ONLY ? [[393, 793]] : [[393, 852], [393, 793]])) {
  console.log(`\n=== WebKit, iPhone 15 Pro, ${W}×${H} ===`);
  const context = await browser.newContext({ ...devices['iPhone 15 Pro'], viewport: { width: W, height: H }, locale: 'de-DE', serviceWorkers: 'block' });
  await context.route('https://api.chess.com/**', (route) => {
    const u = route.request().url(); const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.endsWith('/games/archives')) return route.fulfill({ headers: h, body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/rmhz70/games/2026/12'] }) });
    if (/2026\/12$/.test(u)) return route.fulfill({ headers: h, body: JSON.stringify({ games }) });
    return route.fulfill({ status: 404, headers: h, body: '{}' });
  });
  const page = await context.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(INSTRUMENT);
  await page.goto(BASE);
  await page.waitForSelector('.game');
  const tag = `${W}x${H}`;
  const center = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const tap = async (sel) => { const c = await center(sel); await page.touchscreen.tap(c.x, c.y); };

  // ---- Tab-Leiste: Treffer auch am Rand der Fläche ----
  console.log('Tab-Leiste');
  for (const t of ['puzzles', 'trophies', 'progress', 'more', 'games']) {
    const b = await page.locator(`#tabs button[data-tab=${t}]`).boundingBox();
    await page.touchscreen.tap(b.x + 3, b.y + 3); // ganz am Rand der Fläche
    await page.waitForTimeout(250);
    ok((await page.locator(`#tabs button[data-tab=${t}].active`).count()) === 1, `Tab „${t}“ reagiert (Tipp am Rand der Fläche)`);
  }
  const geo = await page.evaluate(() => { const t = document.querySelector('#tabs').getBoundingClientRect(); return { bottom: t.bottom, innerH: innerHeight }; });
  ok(Math.abs(geo.bottom - geo.innerH) < 1, `Tab-Leiste endet am Fensterrand (${geo.bottom} von ${geo.innerH})`);

  // ---- Hintergrund-Analyse ruht, solange eine Partie offen ist ----
  console.log('Analyse ruht bei offener Partie');
  await page.locator('#tabs button[data-tab=games]').tap();
  const running = await page.locator('#status').isVisible();
  if (running) {
    await page.locator('.game').first().tap(); await page.waitForSelector('#overlay .movelist, #overlay #btn-analyze', { timeout: 5000 }).catch(() => {});
    await page.waitForTimeout(900);
    const g1 = await page.evaluate(() => window.__go.length); await page.waitForTimeout(2500); const g2 = await page.evaluate(() => window.__go.length);
    ok(g2 === g1, `Während die Partie offen ist, rechnet die Engine nicht (${g2 - g1} neue Aufrufe in 2,5 s)`);
    ok(/wartet/.test(await page.locator('#status').innerText()), 'Statusleiste sagt „Analyse wartet“');
    await page.locator('#btn-back').tap();
    await page.waitForTimeout(2500);
    const g3 = await page.evaluate(() => window.__go.length);
    ok(g3 > g2, 'Nach dem Schließen läuft die Analyse weiter');
  } else console.log('  (Analyse war schon fertig – Prüfung übersprungen)');

  // ---- warten bis Rätsel da sind ----
  await page.waitForFunction(() => document.querySelectorAll('.game .acc').length >= 11, null, { timeout: 240000 });
  await page.waitForSelector('#status', { state: 'hidden', timeout: 30000 }).catch(() => {});

  // ---- Partie-Ansicht: Knöpfe unten ----
  console.log('Partie-Ansicht');
  await page.locator('#tabs button[data-tab=games]').tap();
  await page.locator('.game').nth(1).tap(); await page.waitForSelector('#overlay .movelist'); await page.waitForTimeout(350);
  const cur = () => page.evaluate(() => document.querySelector('.movelist button.cur')?.dataset.ply || '0');
  const nb = page.locator('#overlay .nav button');
  for (let i = 0; i < 3; i++) { const b = await nb.nth(2).boundingBox(); await page.touchscreen.tap(b.x + b.width - 8, b.y + b.height - 8); await page.waitForTimeout(250); }
  ok((await cur()) === '3', `Vor-Knopf reagiert bei Tipp am Rand der Fläche (Zug ${await cur()})`);
  { const b = await nb.nth(1).boundingBox(); await page.touchscreen.tap(b.x + 8, b.y + 8); await page.waitForTimeout(250); }
  ok((await cur()) === '2', 'Zurück-Knopf reagiert');
  for (const [k, label] of [['prev', 'Besser war'], ['off', 'Aus'], ['next', 'Weiter']]) {
    const sb = page.locator(`#overlay .seg button[data-mode=${k}]`); await sb.scrollIntoViewIfNeeded(); await page.waitForTimeout(200); const b = await sb.boundingBox();
    await page.touchscreen.tap(b.x + 8, b.y + b.height - 8); await page.waitForTimeout(250);
    if (k !== 'prev') ok((await sb.evaluate((e) => e.classList.contains('active'))), `„${label}“ reagiert (Tipp am Rand)`); // „Besser war“ fällt bei guten Zügen auf „Weiter“ zurück
  }
  await page.screenshot({ path: `${SCRATCH}/wk-${tag}-partie.png` });
  await page.locator('#btn-back').tap();

  // ---- Rätsel: Tippen + Ziehen, beide Seiten ----
  console.log('Rätsel');
  await page.locator('#tabs button[data-tab=puzzles]').tap();
  await page.waitForSelector('#range-chips');
  await page.locator('#range-chips [data-days="0"]').tap();
  await page.waitForSelector('#btn-practice'); await page.waitForTimeout(300);
  await page.screenshot({ path: `${SCRATCH}/wk-${tag}-raetsel.png` });
  await page.locator('#btn-practice').tap();
  await page.waitForSelector('.board[data-puzzle]'); await page.waitForTimeout(350);
  const puzzles = await dbAll(page, 'puzzles');
  const sqXY = async (sq, side) => {
    const b = await page.locator('.board').first().boundingBox(); const f = 'abcdefgh'.indexOf(sq[0]); const r = +sq[1] - 1;
    const x = side === 'w' ? f : 7 - f; const y = side === 'w' ? 7 - r : r; const s = b.width / 8;
    return { x: b.x + (x + 0.5) * s, y: b.y + (y + 0.5) * s };
  };
  const synthDrag = (from, to) => page.evaluate(([a, b]) => {
    const el = document.querySelector('.board'); const mk = (t, p) => el.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'touch', isPrimary: true, bubbles: true, cancelable: true, clientX: p.x, clientY: p.y, buttons: t === 'pointerup' ? 0 : 1 }));
    mk('pointerdown', a); for (let i = 1; i <= 6; i++) mk('pointermove', { x: a.x + ((b.x - a.x) * i) / 6, y: a.y + ((b.y - a.y) * i) / 6 }); mk('pointerup', b);
  }, [from, to]);
  const done = { w: new Set(), b: new Set() };
  const methods = ['tippen', 'ziehen-maus', 'ziehen-touch'];
  let n = 0;
  for (let guard = 0; guard < 12; guard++) {
    if (!(await page.locator('.board[data-puzzle]').count())) break;
    const id = await page.locator('.board').first().getAttribute('data-puzzle');
    const pz = puzzles.find((p) => p.id === id); if (!pz) break;
    const method = methods[n % 3]; n++;
    await page.evaluate(() => { window.__ev = []; const b = document.querySelector('.board'); ['pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'lostpointercapture', 'gotpointercapture'].forEach((t) => b.addEventListener(t, (e) => window.__ev.push(t + ':' + Math.round(e.clientX) + ',' + Math.round(e.clientY)))); });
    const a = await sqXY(pz.best.slice(0, 2), pz.side); const b = await sqXY(pz.best.slice(2, 4), pz.side);
    if (method === 'tippen') { await page.touchscreen.tap(a.x, a.y); await page.waitForTimeout(120); ok((await page.locator('.board .sq.selected').count()) === 1, `Rätsel ${n} (${pz.side === 'w' ? 'Weiß' : 'Schwarz'} unten): Figur antippen markiert sie`); await page.touchscreen.tap(b.x, b.y); }
    else if (method === 'ziehen-maus') { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up(); }
    else await synthDrag(a, b);
    const good = await page.waitForSelector('#feedback .feedback.ok', { timeout: 4000 }).then(() => true).catch(() => false);
    if (!good) { console.log('    DEBUG:', JSON.stringify(await page.evaluate(() => ({ fb: document.querySelector('#feedback')?.innerText, sel: document.querySelectorAll('.board .sq.selected').length, dots: document.querySelectorAll('.board .sq.dot, .board .sq.capdot').length, ev: (window.__ev || []).join(' '), at: document.elementFromPoint(0, 0)?.className, sc: document.querySelector('#overlay .page').scrollTop }))), pz.fen, pz.side); await page.screenshot({ path: `${SCRATCH}/wk-fail.png` }); }
    ok(good, `Rätsel ${n}: ${method} (${pz.side === 'w' ? 'Weiß' : 'Schwarz'} unten, ${pz.best}) wird als richtig erkannt`);
    done[pz.side].add(method);
    if (n === 1) await page.screenshot({ path: `${SCRATCH}/wk-${tag}-loesung.png` });
    if (!good) { await page.locator('#btn-pz-close').tap(); break; }
    await page.locator('#btn-next').tap(); // sofort „Weiter“ – die Zugfolge des alten Rätsels darf das neue Brett nicht verändern
    await page.waitForTimeout(1800);
    const nid = await page.locator('.board').first().getAttribute('data-puzzle').catch(() => null);
    const npz = puzzles.find((p) => p.id === nid);
    if (npz) { const want = [...npz.fen.split(' ')[0]].filter((c) => /[a-zA-Z]/.test(c)).length; const have = await page.locator('.board .piece:not(.gone)').count(); ok(want === have, `Nach schnellem „Weiter“ zeigt das neue Rätsel seine eigene Stellung (${have} von ${want} Figuren)`); }
    if (done.w.size >= 2 && done.b.size >= 1 && n >= 4) break;
  }
  ok(done.w.size >= 1 && done.b.size >= 1, `Beide Brett-Ausrichtungen getestet (Weiß: ${[...done.w]}, Schwarz: ${[...done.b]})`);
  // ein Zug, der eine fremde Figur zieht, darf nichts auswählen
  await page.locator('#btn-pz-close, #btn-pz-done').first().tap().catch(() => {});

  // ---- Trophäen, Fortschritt, Mehr: Screenshots ----
  for (const t of ['trophies', 'progress', 'more']) { await page.locator(`#tabs button[data-tab=${t}]`).tap(); await page.waitForTimeout(500); await page.screenshot({ path: `${SCRATCH}/wk-${tag}-${t}.png` }); }
  ok(errs.length === 0, 'keine Seitenfehler' + (errs.length ? ': ' + errs[0] : ''));
  await context.close();
}
await browser.close();
console.log(fails ? `\n${fails} FEHLER` : '\nTOUCH-TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
