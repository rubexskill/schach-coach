// Brillante Züge erklärt + Rätsel-Zeitraum/Tagesrunde
import { launch, BASE } from './e2e-lib.mjs';
import { ACCURACY_VERSION as ACC } from '../js/analysis.js';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓', m); else { fails++; console.log('  ✗ FEHLER:', m); } };
const L = await launch();
const { page } = L;
await page.goto(BASE);
await page.waitForFunction(() => document.querySelectorAll('.game .acc').length >= 11, null, { timeout: 240000 });
await page.waitForSelector('#status', { state: 'hidden', timeout: 20000 }).catch(() => {});
const dbAll = (s) => page.evaluate((s) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); }; }), s);
const dbMod = (s, fn) => page.evaluate(([s, src]) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const t = r.result.transaction(s, 'readwrite'); const st = t.objectStore(s); const q = st.getAll(); q.onsuccess = () => { eval(src)(q.result, st); }; t.oncomplete = res; }; }), [s, `(${fn.toString()})`]);

console.log('\n1. Brillanter Zug: Erklärung in Partie-Ansicht und Trophäen-Seite');
// Einen eigenen Zug als „brillant“ markieren (Bewertungen bleiben echt)
const games = (await dbAll('games')).filter((g) => g.status === 'done');
const g0 = games[0]; const a0 = (await dbAll('analyses')).find((a) => a.id === g0.id);
const ply = g0.color === 'w' ? 9 : 10; // eigener Zug
await page.evaluate((id) => { window.__gid = id; }, g0.id);
await page.evaluate((p) => { window.__ply = p; }, ply);
await dbMod('analyses', (all, st) => { const a = all.find((x) => x.id === window.__gid); a.moves[window.__ply - 1].cls = 'brilliant'; st.put(a); });
await dbMod('games', (all, st) => { const g = all.find((x) => x.id === window.__gid); g.trophies = [{ ply: window.__ply, type: 'brilliant' }]; st.put(g); });
await page.reload();
await page.waitForSelector('.game');
await page.locator('#tabs button[data-tab=trophies]').click();
await page.waitForSelector('.trophy');
ok(/geopfert|Läufer|Springer|Turm|Dame|Bauern?/.test(await page.locator('.trophy .why-short').first().innerText()), 'Trophäen-Karte zeigt Kurz-Erklärung: „' + await page.locator('.trophy .why-short').first().innerText() + '“');
await page.locator('.trophy').first().click();
await page.waitForSelector('#why-brilliant');
const txt = await page.locator('#why-brilliant p').innerText();
console.log('   Erklärung:', txt);
ok(/geopfert|anbieten|bietest/.test(txt) && /Gewinnchance/.test(txt) && txt.length > 80, 'Verständliche Erklärung mit Opfer und Gewinnchance');
ok((await page.locator('#why-brilliant .why-facts').innerText()).includes('→'), 'Bewertung vorher → nachher angezeigt');
await page.waitForTimeout(500);
const geo = await page.evaluate(() => { const p = document.querySelector('#overlay .page'); const bs = [...document.querySelectorAll('#why-brilliant button')].map((b) => b.getBoundingClientRect()); return { ox: p.scrollWidth > p.clientWidth + 1, small: bs.filter((r) => r.height < 44 || r.width < 44).length, n: bs.length }; });
if (geo.ox || geo.small) console.log('    DEBUG', JSON.stringify(geo), await page.evaluate(() => [...document.querySelectorAll('#why-brilliant button')].map((b) => { const r = b.getBoundingClientRect(); return b.textContent.slice(0, 12) + ':' + Math.round(r.width) + 'x' + Math.round(r.height); }).join(' | ')));
ok(!geo.ox && geo.small === 0, `Erklärungs-Box: kein Überlaufen, ${geo.n} Knöpfe alle ≥ 44 px`);
const fenBefore = await page.evaluate(() => document.querySelector('#overlay .board').innerHTML.length);
await page.locator('#btn-play-brilliant').click();
await page.waitForSelector('#btn-exit-var', { timeout: 5000 });
await page.waitForTimeout(2200);
ok(await page.locator('#overlay .line-moves button.cur').count() >= 1, 'Variante lässt sich abspielen (Zug wird markiert)');
await page.locator('#btn-exit-var').click();
await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
await page.locator('#btn-claude-brilliant').click();
await page.waitForTimeout(400);
const clip = await page.evaluate(() => navigator.clipboard.readText());
ok(/Stellung vor dem Zug \(FEN\)/.test(clip) && /Brillanter Zug/.test(clip) && /Beste Fortsetzung/.test(clip) && /Meine Frage/.test(clip), '„Mehr Erklärung von Claude“ kopiert FEN, Zug und Variante');
await page.locator('#btn-back').click();

console.log('\n2. Rätsel: Zeitraum-Filter, Tagesrunde, Zähler');
const now = Math.floor(Date.now() / 1000);
let puz = await dbAll('puzzles');
ok(puz.length >= 8, `${puz.length} Rätsel vorhanden`);
// Alter verteilen: 1/3 jünger als 5 Tage, 1/3 ca. 20 Tage, Rest 90 Tage; ein altes Rätsel war schon falsch gelöst
await dbMod('puzzles', (all, st) => { all.forEach((p, i) => { p.date = Math.floor(Date.now() / 1000) - [2, 20, 90][i % 3] * 86400; if (i === 2) { p.attempts = 1; p.streak = 0; p.due = 0; } st.put(p); }); });
await dbMod('meta', (all, st) => { st.delete('daily'); st.delete('settings'); });
puz = await dbAll('puzzles');
const total = puz.length;
const within = (d) => puz.filter((p) => p.date >= now - d * 86400 || (p.attempts > 0 && p.streak === 0)).length;
await page.reload(); await page.waitForSelector('.game');
await page.locator('#tabs button[data-tab=puzzles]').click();
await page.waitForSelector('#range-chips');
const active = () => page.locator('#range-chips .chip.active').getAttribute('data-days');
const inRangeTile = async () => +(await page.locator('.tile-row .tile b').nth(2).innerText());
ok((await active()) === '14', 'Standard-Zeitraum: 14 Tage');
ok((await inRangeTile()) === within(14), `14 Tage: ${await inRangeTile()} von ${total} Rätseln sichtbar (erwartet ${within(14)}, falsch gelöste ältere zählen mit)`);
const hiddenNote = await page.locator('#hidden-note').innerText().catch(() => '');
ok(/ausgeblendet/.test(hiddenNote), 'Hinweis auf ausgeblendete ältere Rätsel: „' + hiddenNote + '“');
for (const d of [7, 30, 0]) {
  await page.locator(`#range-chips [data-days="${d}"]`).click(); await page.waitForTimeout(250);
  const expect = d === 0 ? total : within(d);
  ok((await inRangeTile()) === expect, `${d || 'Alle'}: ${await inRangeTile()} Rätsel (erwartet ${expect})`);
}
ok((await dbAll('puzzles')).length === total, 'Ältere Rätsel wurden nicht gelöscht');
await page.locator('#range-chips [data-days="30"]').click(); await page.waitForTimeout(400);
await page.reload(); await page.waitForSelector('.game');
await page.locator('#tabs button[data-tab=puzzles]').click(); await page.waitForSelector('#range-chips');
ok((await active()) === '30', 'Auswahl „30 Tage“ bleibt nach Neustart gespeichert');

// Tagesrunde
await page.locator('#range-chips [data-days="0"]').click(); await page.waitForTimeout(250);
await page.selectOption('#sel-daily', '5'); await page.waitForTimeout(300);
const plan = (await dbAll('meta')).find((m) => m.k === 'daily').v;
const byId = new Map((await dbAll('puzzles')).map((p) => [p.id, p]));
ok(plan.open.length <= 5 && plan.open.length > 0, `Tagesrunde mit ${plan.open.length} Rätseln (eingestellt: 5)`);
const clsRank = (id) => (byId.get(id).attempts > 0 && byId.get(id).streak === 0 ? 3 : byId.get(id).myCls === 'blunder' ? 2 : 1);
ok(plan.open.every((id, i) => i === 0 || clsRank(plan.open[i - 1]) >= clsRank(id)), 'Reihenfolge: Wiederholungen/Patzer vor Fehlern');
const pl = plan.open.map((id) => byId.get(id));
ok(pl.every((p, i) => pl.every((q, j) => i >= j || !(p.gameId === q.gameId && Math.abs(p.ply - q.ply) <= 6) && p.fen.split(' ')[0] !== q.fen.split(' ')[0])), 'Keine ähnlichen Stellungen doppelt');
ok(+(await page.locator('#tile-open').innerText()) === plan.open.length, 'Kachel „Heute offen“ = Tagesrunde');
const badge = +(await page.locator('#tabs button[data-tab=puzzles] .dot').innerText());
ok(badge === plan.open.length && badge < total, `Roter Zähler zeigt nur die Tagesrunde (${badge} statt ${total})`);
ok((await page.locator('#btn-practice').innerText()).includes(String(plan.open.length)), 'Knopf „Tagesrunde starten“ nennt die Anzahl');
// eine Runde lösen (Lösung zeigen) -> Zähler sinkt
await page.locator('#btn-practice').click(); await page.waitForSelector('.board[data-puzzle]');
await page.locator('#btn-solution').click(); await page.waitForSelector('#btn-next');
await page.locator('#btn-next').click();
await page.waitForSelector('.board[data-puzzle], #btn-pz-done');
await page.locator('#btn-pz-close, #btn-pz-done').first().click();
await page.waitForTimeout(2200); // Zähler wird gebündelt (alle 1,5 s) aktualisiert
const badge2 = await page.locator('#tabs button[data-tab=puzzles] .dot').innerText().catch(() => '0');
ok(+badge2 < badge, `Zähler sinkt nach erledigten Rätseln (${badge} → ${badge2})`);
ok((await page.evaluate(() => document.querySelector('#overlay').hidden)), 'Runde geschlossen');

console.log('\n2b. Neu-Klassifizierung alter Analysen (Version 2 → 3)');
{
  const gs = await dbAll('games'); const base = gs.find((g) => g.status === 'done');
  const pgn = '[SetUp "1"]\n[FEN "8/8/8/8/8/6K1/R7/4k3 w - - 98 100"]\n\n1. Re2+ Kxe2 1/2-1/2';
  const fake = { ...base, id: 'fake-kr', pgn, color: 'w', status: 'done', trophies: [{ ply: 1, type: 'brilliant' }], end: base.end + 1 };
  const evals = [{ s: 0, m: null, b: 'a2e2', pv: ['a2e2'] }, { s: 0, m: null, b: 'e1e2', pv: ['e1e2'] }, { s: 0, m: null, b: null, pv: [] }];
  const oldA = { id: 'fake-kr', v: 2, depth: 12, evals, moves: [{ cls: 'brilliant', loss: 0, acc: 100, ph: 2 }, { cls: 'best', loss: 0, acc: 100, ph: 2 }], counts: { w: { brilliant: 1 }, b: {} }, acc: { w: 100, b: 100 } };
  await page.evaluate(([f, a]) => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const t = r.result.transaction(['games', 'analyses'], 'readwrite'); t.objectStore('games').put(f); t.objectStore('analyses').put(a); t.oncomplete = res; }; }), [fake, oldA]);
  // eine normale Partie: alte Version, erfundene Brillant-Markierung muss verschwinden
  const norm = gs.find((g) => g.status === 'done' && g.id !== 'fake-kr');
  await page.evaluate((id) => { window.__norm = id; }, norm.id);
  await dbMod('analyses', (all, st) => { const a = all.find((x) => x.id === window.__norm); a.v = 2; a.moves[3].cls = 'brilliant'; st.put(a); });
  await page.reload();
  const t0 = Date.now(); let doneFake = null;
  while (Date.now() - t0 < 60000) { doneFake = (await dbAll('analyses')).find((a) => a.id === 'fake-kr' && a.v === ACC); if (doneFake) break; await page.waitForTimeout(500); }
  ok(!!doneFake, 'Partie mit hohem Halbzugzähler wurde automatisch neu analysiert (v3)');
  ok(doneFake && doneFake.moves[0].cls === 'blunder', `Te2+ ist jetzt „${doneFake?.moves[0].cls}“ statt „brillant“`);
  const gf = (await dbAll('games')).find((g) => g.id === 'fake-kr');
  ok(gf && gf.status === 'done' && (gf.trophies || []).length === 0, 'Trophäe der falschen Brillant-Markierung ist weg');
  const an2 = (await dbAll('analyses')).find((a) => a.id === norm.id);
  ok(an2.v === ACC && an2.moves[3].cls !== 'brilliant', 'Normale Partie: ohne Engine neu klassifiziert, falsche Markierung entfernt');
  const stalePz = (await dbAll('puzzles')).filter((p) => p.gameId === 'fake-kr' && p.myCls !== 'blunder' && p.myCls !== 'mistake');
  ok(stalePz.length === 0, 'Keine Rätsel aus nicht mehr gültigen Fehlern');
}

console.log('\n3. Layout-Testseite');
await page.locator('#tabs button[data-tab=more]').click(); await page.waitForSelector('#btn-layout-test');
await page.locator('#btn-layout-test').click(); await page.waitForSelector('#layout-test');
ok((await page.locator('.lt-row').count()) >= 8, 'Testseite zeigt gemessene Werte');
ok(/iOS-Version/.test(await page.locator('#layout-test').innerText()) && /Statusleisten-Meta/.test(await page.locator('#layout-test').innerText()), 'Testseite zeigt iOS-Version und Statusleisten-Stil');
const safeTxt = await page.locator('.lt-row', { hasText: 'Safe-Area' }).innerText();
ok(/px/.test(safeTxt), 'Safe-Area-Zeile ist nicht leer: ' + safeTxt.replace(/\n/g, ' '));
await page.locator('#lt-close').click();
ok((await page.locator('#layout-test').count()) === 0, 'Testseite lässt sich schließen');
ok(L.logs.filter((l) => !l.includes('Service Worker')).length === 0, 'keine Konsolenfehler' + L.logs.filter((l) => !l.includes('Service Worker')).slice(0, 2).join(' | '));
await L.browser.close();
console.log(fails ? `\n${fails} FEHLER` : '\nV5-TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
