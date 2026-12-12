// Eröffnungs-Bereich in WebKit (iPhone-15-Pro-Emulation, Touch): Auswertung, Empfehlung, Training mit richtigem und falschem Zug
import fs from 'node:fs';
import { webkit, devices } from './pw.mjs';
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

const browser = await webkit.launch();
for (const [W, H] of (process.env.ONLY ? [[393, 793]] : [[393, 852], [393, 793]])) {
  console.log(`\n=== WebKit, iPhone 15 Pro, ${W}×${H} ===`);
  const context = await browser.newContext({ ...devices['iPhone 15 Pro'], viewport: { width: W, height: H }, locale: 'de-DE', serviceWorkers: 'block' });
  await context.route('https://api.chess.com/**', (route) => {
    const u = route.request().url(); const hd = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (u.endsWith('/games/archives')) return route.fulfill({ headers: hd, body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/rmhz70/games/2026/12'] }) });
    if (/2026\/12$/.test(u)) return route.fulfill({ headers: hd, body: JSON.stringify({ games }) });
    return route.fulfill({ status: 404, headers: hd, body: '{}' });
  });
  const page = await context.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  await page.addInitScript(INSTRUMENT);
  await page.goto(BASE);
  await page.waitForSelector('.game');
  const tag = `${W}x${H}`;
  const shot = (n) => page.screenshot({ path: `${SCRATCH}/op-${tag}-${n}.png` });
  const center = async (sel) => { const b = await page.locator(sel).first().boundingBox(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; };
  const tap = async (sel) => { await page.locator(sel).first().evaluate((el) => el.scrollIntoView({ block: 'center' })); await page.waitForTimeout(150); const c = await center(sel); await page.touchscreen.tap(c.x, c.y); };
  // Analyse-Hintergrund pausieren: der Test prüft nur die Eröffnungs-Funktionen
  await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const t = r.result.transaction('meta', 'readwrite'); t.objectStore('meta').put({ k: 'paused', v: true }); t.oncomplete = res; }; }));
  await page.evaluate((seeds) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const t = r.result.transaction('games', 'readwrite'); seeds.forEach((g) => t.objectStore('games').put(g)); t.oncomplete = res; }; }), seeds);

  console.log('Tab-Leiste');
  const tabs = await page.locator('#tabs button').evaluateAll((bs) => bs.map((b) => { const r = b.getBoundingClientRect(); const s = b.querySelector('span:not(.dot)'); const sr = s.getBoundingClientRect(); return { id: b.dataset.tab, w: r.width, h: r.height, label: s.textContent, labelFits: s.scrollWidth <= s.clientWidth + 1 && sr.width > 0 }; }));
  ok(tabs.length === 6, `6 Tabs (${tabs.map((t) => t.id).join(', ')})`);
  ok(tabs.every((t) => t.w >= 44 && t.h >= 44), 'alle Tabs ≥ 44 px');
  ok(tabs.every((t) => t.labelFits), `alle Beschriftungen passen: ${tabs.map((t) => t.label).join(' / ')}`);
  const b0 = await page.locator('#tabs button[data-tab=openings]').boundingBox();
  await page.touchscreen.tap(b0.x + 3, b0.y + 3);
  await page.waitForSelector('#op-sub');
  ok((await page.locator('#tabs button[data-tab=openings].active').count()) === 1, 'Tab „Eröffnung“ reagiert (Tipp am Rand)');

  console.log('Auswertung');
  await page.waitForSelector('#op-assess');
  ok(await page.locator('#op-color .chip.active').innerText().then((t) => /Weiß/.test(t)), 'Weiß ist vorgewählt');
  ok((await page.locator('#op-problems .prob').count()) >= 1, 'Probleme-Karte zeigt mindestens eine Stellung');
  const ptxt = await page.locator('#op-problems .prob').first().innerText();
  ok(/Nach 1\.d4 d5 2\.Lf4 c5 3\.e3 Db6/.test(ptxt), `Problem „Nach 1.d4 d5 2.Lf4 c5 3.e3 Db6 …“ gefunden (${ptxt.split('\n')[0]})`);
  ok(/6 Partien/.test(ptxt) || /8 Partien/.test(ptxt), 'Anzahl der Partien steht dabei');
  ok(await waitFor(async () => /Besser:/.test(await page.locator('#op-problems .prob-better').first().innerText()), 90000), 'Stockfish-Empfehlung erscheint beim Problem („Besser: …“)');
  console.log('   ', (await page.locator('#op-problems .prob-better').first().innerText()).slice(0, 140));
  await shot('1-auswertung');
  await page.locator('#op-problems').scrollIntoViewIfNeeded();
  await shot('2-probleme');
  // Baum
  await page.locator('#op-tree').scrollIntoViewIfNeeded();
  ok((await page.locator('#op-tree .orow').count()) >= 1, 'Baum zeigt Züge');
  await tap('#op-tree .orow'); // 1.d4
  await page.waitForTimeout(500);
  ok(/1\.d4/.test(await page.locator('#op-crumb').innerText()), 'Tipp auf den Zug geht eine Ebene tiefer (1.d4)');
  for (const u of ['d7d5', 'c1f4', 'c7c5', 'e2e3']) { await tap(`#op-tree .orow[data-uci=${u}]`); await page.waitForTimeout(350); }
  ok(/1\.d4 d5 2\.Lf4 c5 3\.e3/.test(await page.locator('#op-crumb').innerText()), 'durch den Baum navigiert');
  await tap('#op-tree .orow[data-uci=d8b6]'); await page.waitForTimeout(350);
  ok(await page.locator('#btn-recommend').count() === 1, 'Ich bin am Zug: Empfehlungs-Knopf da');
  const rb = await page.locator('#btn-recommend').boundingBox();
  ok(rb.height >= 44, `Empfehlungs-Knopf ≥ 44 px hoch (${rb.height})`);
  await tap('#btn-recommend');
  ok(await waitFor(async () => /Empfehlung: /.test(await page.locator('#rec-box').innerText().catch(() => '')), 90000), 'Empfehlung wird berechnet und angezeigt');
  const rt = await page.locator('#rec-box').innerText(); console.log('   ', rt.replace(/\n/g, ' ').slice(0, 220));
  await page.locator('#op-tree').scrollIntoViewIfNeeded();
  await shot('3-baum-empfehlung');
  const ov1 = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: innerWidth, vw: document.querySelector('#view').scrollWidth, vc: document.querySelector('#view').clientWidth }));
  ok(ov1.sw <= ov1.iw && ov1.vw <= ov1.vc, `kein Seitwärts-Scrollen (${ov1.vw}/${ov1.vc})`);
  // Schwarz + Spielart
  await page.locator('#view').evaluate((v) => { v.scrollTop = 0; });
  await tap('#op-color .chip[data-color=b]'); await page.waitForTimeout(500);
  ok(/Schwarz/.test(await page.locator('#op-color .chip.active').innerText()), 'Wechsel auf Schwarz');
  ok((await page.locator('#op-assess').innerText()).length > 20, 'Einschätzung für Schwarz vorhanden');
  await tap('#op-mode .chip[data-mode=bullet]'); await page.waitForTimeout(400);
  ok(/Bullet/.test(await page.locator('#op-mode .chip.active').innerText()), 'Spielart-Filter Bullet');
  await shot('4-schwarz-bullet');
  await tap('#op-color .chip[data-color=w]'); await page.waitForTimeout(300);
  await tap('#op-mode .chip[data-mode=all]'); await page.waitForTimeout(300);
  const small = await page.locator('.chip, .btn, .orow, select, .seg button').evaluateAll((els) => els.filter((e) => e.offsetParent && e.getBoundingClientRect().height < 44).map((e) => e.className + ':' + Math.round(e.getBoundingClientRect().height)));
  ok(small.length === 0, `alle Knöpfe/Zeilen ≥ 44 px hoch ${small.join(' ')}`);

  console.log('Training');
  await tap('#op-sub button[data-sub=train]');
  await page.waitForSelector('#op-daily');
  await page.waitForSelector('#op-rep-w');
  const openN = +(await page.locator('#tile-rep-open').innerText());
  ok(openN >= 5, `Tagesrunde hat ${openN} Linien`);
  ok((await page.locator('#op-rep-w .tile').count()) >= 3 && (await page.locator('#op-rep-b .tile').count()) >= 3, 'Repertoire Weiß und Schwarz zeigen Neu/Gelernt/Sicher');
  await shot('5-training');
  await tap('#btn-lines-w'); await page.waitForTimeout(400);
  ok((await page.locator('#op-rep-w .orow').count()) >= 5, 'Linienliste Weiß (≥ 5)');
  await shot('6-linien');
  const repW = (await dbAll(page, 'meta')).find((m) => m.k === 'rep|w').v;
  ok(repW.lines.length >= 5 && repW.system === 'london', `Repertoire Weiß gespeichert (${repW.lines.length} Linien, System ${repW.system})`);

  // Linien üben: 1. Linie falsch/richtig per Tippen
  const sqCenter = async (sq, orient) => {
    const b = await page.locator('#overlay .board').boundingBox();
    const f = 'abcdefgh'.indexOf(sq[0]); const r = +sq[1] - 1;
    const x = orient === 'w' ? f : 7 - f; const y = orient === 'w' ? 7 - r : r;
    return { x: b.x + (x + 0.5) * b.width / 8, y: b.y + (y + 0.5) * b.height / 8 };
  };
  const arrows = () => page.locator('#overlay .arrow').count();
  const watchLine = async (line) => {
    ok(/Neu lernen/.test(await page.locator('#overlay .pz-head').innerText()), 'neue Linie: „Neu lernen“');
    ok(await page.locator('#btn-tr-watch').count() === 1 && (await arrows()) === 0, 'neue Linie startet mit „Linie ansehen“, kein Pfeil');
    let seen = 0;
    for (let i = 0; i < line.ucis.length; i++) {
      await page.locator('#overlay .board').boundingBox();
      if (i === 1) await tap('#overlay .board'); else await tap('#btn-tr-watch, #btn-tr-practice');
      await page.waitForTimeout(260);
      seen++;
      if (i === 0) ok((await page.locator('#tr-prompt').innerText()).length > 2 && (await arrows()) === 0, 'Ansehen: Zug wird mit Text gezeigt, kein Pfeil');
    }
    ok(await page.locator('#btn-tr-practice').count() === 1, 'am Ende „Jetzt du!“');
    await tap('#btn-tr-practice');
    ok(await waitFor(async () => /Dein Zug|Gegner/.test(await page.locator('#tr-prompt').innerText().catch(() => '')), 5000, 100), 'danach selbst spielen');
  };
  const playLine = async (line, { wrongFirst = false, drag = false, hintTest = false, wrongTwice = false, watch = false } = {}) => {
    let first = true;
    if (watch) await watchLine(line);
    for (let p = 0; p < line.ucis.length; p++) {
      const mine = (p % 2 === 0) === (line.color === 'w');
      if (!mine) continue;
      ok(await waitFor(async () => /Dein Zug/.test(await page.locator('#tr-prompt').innerText().catch(() => '')), 15000, 100), `Zug ${p + 1}: bin am Zug`);
      const u = line.ucis[p];
      if (wrongFirst && first) {
        const wrong = line.color === 'w' ? ['a2', 'a3'] : ['a7', 'a6'];
        const a = await sqCenter(wrong[0], line.color); await page.touchscreen.tap(a.x, a.y);
        const b = await sqCenter(wrong[1], line.color); await page.touchscreen.tap(b.x, b.y);
        ok(await waitFor(async () => (await page.locator('#feedback .feedback.bad').count()) === 1, 3000, 100), 'falscher Zug: rote Rückmeldung');
        ok((await page.locator('.board .sq.wrong').count()) === 1, 'falsches Feld rot markiert');
        await shot('7-falsch');
        await page.waitForTimeout(1200);
        ok(await page.evaluate((w) => !!document.querySelector(`.board .piece`) && true, 0), 'Brett nach falschem Zug noch da');
        ok((await arrows()) === 0 && (await page.locator('.board .sq.wrong').count()) === 0, 'Figur zurück, wieder versuchen, kein Pfeil');
        if (wrongTwice) {
          const w2a = await sqCenter(wrong[0], line.color); await page.touchscreen.tap(w2a.x, w2a.y);
          const w2b = await sqCenter(wrong[1], line.color); await page.touchscreen.tap(w2b.x, w2b.y);
          ok(await waitFor(async () => (await page.locator('#tr-reveal').count()) === 1, 4000, 100), 'nach 2 Fehlversuchen: richtiger Zug + Erklärung');
          await page.waitForTimeout(1200);
          first = false;
          continue;
        }
      }
      if (hintTest && first) {
        ok((await arrows()) === 0, 'beim Üben kein automatischer Pfeil');
        await tap('#btn-tr-hint'); await page.waitForTimeout(200);
        ok((await page.locator('.board .sq.glow').count()) === 1 && (await arrows()) === 0, 'Hinweis 1×: Figur leuchtet, noch kein Pfeil');
        await tap('#btn-tr-hint'); await page.waitForTimeout(400);
        ok((await arrows()) === 1, 'Hinweis 2×: Pfeil');
      }
      first = false;
      const a = await sqCenter(u.slice(0, 2), line.color); const b = await sqCenter(u.slice(2, 4), line.color);
      if (drag) { await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move((a.x + b.x) / 2, (a.y + b.y) / 2, { steps: 4 }); await page.mouse.move(b.x, b.y, { steps: 4 }); await page.mouse.up(); }
      else { await page.touchscreen.tap(a.x, a.y); await page.waitForTimeout(120); await page.touchscreen.tap(b.x, b.y); }
      await page.waitForTimeout(250);
      if (p === line.ucis.length - 1 || p === 0) ok(await waitFor(async () => (await page.locator('#tr-why, #tr-done, #feedback .feedback.ok').count()) >= 1, 3000, 100), `Zug ${p + 1} richtig: grüne Rückmeldung mit Erklärung`);
    }
  };
  const lineOf = async () => {
    const id = await page.locator('#overlay .board').getAttribute('data-line');
    const reps = (await dbAll(page, 'meta')).filter((m) => m.k.startsWith('rep|')).flatMap((m) => m.v.lines);
    return reps.find((l) => l.id === id);
  };

  await page.evaluate(() => document.querySelector('#lt-clear')?.click());
  await tap('#btn-rep-start');
  await page.waitForSelector('#overlay .board');
  ok(await page.locator('#overlay:not([hidden])').count() === 1, 'Trainings-Fenster offen');
  await page.waitForTimeout(900);
  await shot('8-training-start');
  const l1 = await lineOf();
  console.log('   Linie 1:', l1.name, l1.color);
  ok(await page.locator('#overlay .board').evaluate((b, c) => { const first = b.querySelector('.coord.rank'); return !!first; }, l1.color), 'Brett mit Koordinaten');
  const orient = await page.evaluate(() => { const b = document.querySelector('#overlay .board'); const a1 = b.querySelector('[data-sq=a1]').getBoundingClientRect(); const bb = b.getBoundingClientRect(); return a1.top > bb.top + bb.height / 2 ? 'w' : 'b'; });
  ok(orient === l1.color, `Brett automatisch gedreht (Linie als ${l1.color === 'w' ? 'Weiß' : 'Schwarz'}, Brett unten ${orient === 'w' ? 'Weiß' : 'Schwarz'})`);
  ok((await page.locator('#overlay .btn').evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().height < 44).length)) === 0, 'Knöpfe im Training ≥ 44 px');
  // neue Linie = Lernen: erster falscher Zug darf nichts kosten
  await playLine(l1, { wrongFirst: true, watch: true });
  ok(await waitFor(async () => (await page.locator('#tr-done').count()) === 1, 15000, 150), 'Linie fertig (Zusammenfassung)');
  await shot('9-linie-fertig');
  const srs1 = (await dbAll(page, 'meta')).find((m) => m.k === 'repsrs')?.v || {};
  ok(srs1[l1.id]?.attempts === 1, 'Fortschritt gespeichert (Linie gelernt)');
  await tap('#btn-tr-next');
  await page.waitForTimeout(700);
  // zweite Linie: ziehen mit der Maus/Zeiger
  const l2 = await lineOf();
  ok(l2 && l2.id !== l1.id, `2. Linie: ${l2?.name}`);
  await playLine(l2, { drag: true, hintTest: true, watch: true });
  ok(await waitFor(async () => (await page.locator('#tr-done').count()) === 1, 15000, 150), 'Linie 2 per Ziehen gespielt und fertig');
  await tap('#btn-tr-next'); await page.waitForTimeout(600);
  // dritte Linie: wiederholen (nicht neu)? -> hier einfach beenden
  await tap('#btn-tr-close'); await page.waitForTimeout(500);
  ok(await page.locator('#overlay[hidden]').count() === 1, 'Fenster schließt');
  const srs2 = (await dbAll(page, 'meta')).find((m) => m.k === 'repsrs').v;
  ok(Object.keys(srs2).length >= 2, `Lernstand für ${Object.keys(srs2).length} Linien gespeichert`);

  // Wiederholung: Linie als „gelernt, fällig“ markieren und mit falschem Zug üben
  await page.evaluate((id) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const db = r.result; const t = db.transaction('meta', 'readwrite'); const s = t.objectStore('meta'); const q = s.get('repsrs'); q.onsuccess = () => { const v = q.result.v; v[id] = { attempts: 1, streak: 0, fails: 0, due: Date.now() - 1000 }; s.put({ k: 'repsrs', v }); }; t.oncomplete = res; }; }), l1.id);
  await tap('#tabs button[data-tab=games]'); await page.waitForTimeout(300);
  await tap('#tabs button[data-tab=openings]'); await page.waitForSelector('#op-sub');
  await tap('#op-sub button[data-sub=train]'); await page.waitForSelector('#op-daily');
  for (let k = 0; k < 3 && !(await page.locator(`#op-rep-${l1.color} .orow`).count()); k++) { await tap(`#btn-lines-${l1.color}`); await page.waitForTimeout(700); }
  await shot('dbg-lines');
  const idx = (await (async () => { const r = (await dbAll(page, 'meta')).find((m) => m.k === `rep|${l1.color}`).v; return r.lines.findIndex((l) => l.id === l1.id); })());
  await tap(`#op-rep-${l1.color} .orow[data-line="${idx}"]`);
  await page.waitForSelector('#overlay .board'); await page.waitForTimeout(900);
  ok(/Wiederholen/.test(await page.locator('#overlay .pz-head').innerText()), 'gelernte Linie wird als „Wiederholen“ abgefragt (ohne Pfeil)');
  ok((await page.locator('#overlay .arrow').count()) === 0, 'im Wiederholen-Modus kein Pfeil');
  await playLine(l1, { wrongFirst: true, wrongTwice: true });
  ok(await waitFor(async () => (await page.locator('#tr-done').count()) === 1, 15000, 150), 'Wiederholung fertig');
  const s3 = (await dbAll(page, 'meta')).find((m) => m.k === 'repsrs').v[l1.id];
  ok(s3.streak === 0 && s3.fails >= 1, `Fehler in der Wiederholung → Serie 0, Fehler gezählt (streak ${s3.streak}, fails ${s3.fails})`);
  await shot('10-wiederholung-fertig');
  await tap('#btn-tr-next'); await page.waitForTimeout(500);
  await page.evaluate(() => document.querySelector('#btn-tr-close, #btn-tr-done')?.click());
  await page.waitForTimeout(400);

  { const lt = await page.evaluate(() => window.__longTasks()); console.log('   Lange Aufgaben insgesamt:', lt.length); lt.forEach((t) => console.log('     ', t.dur, 'ms', t.src, '|', t.cause.join('; ') || '?', '|', JSON.stringify(t.where), '|', t.ev)); }
  ok(errs.length === 0, `keine Fehlermeldungen in der Konsole ${errs.slice(0, 2).join(' | ')}`);
  await context.close();
}
await browser.close();
console.log(fails ? `\n${fails} FEHLER` : '\nERÖFFNUNGS-UI-TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
