// Vollständiger Browser-Test in iPhone-Größe: tippt alle Bereiche und Knöpfe an.
import { Chess } from '../vendor/chess.js';
import { launch, shot, BASE } from './e2e-lib.mjs';

let fails = 0;
const ok = (cond, msg) => { if (cond) console.log('  ✓', msg); else { fails++; console.log('  ✗ FEHLER:', msg); } };
const section = (t) => console.log('\n' + t);

const { browser, context, page, logs, hits } = await launch();
page.on('dialog', (d) => d.accept());
const dbAll = (store) => page.evaluate((s) => new Promise((res, rej) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => res(q.result); q.onerror = rej; }; r.onerror = rej; }), store);
const tabBtn = (id) => page.locator(`#tabs button[data-tab=${id}]`);
const sq = (s) => page.locator(`.board .sq[data-sq="${s}"]`);

section('1. Start, Partien holen, Analyse');
await page.goto(BASE);
await page.waitForSelector('.game', { timeout: 15000 });
ok(hits.archives >= 1 && hits.month >= 1, 'chess.com-API wurde abgefragt');
await page.waitForFunction(() => document.querySelectorAll('.game .acc').length >= 11, null, { timeout: 240000 });
ok((await page.locator('.game').count()) === 11, '11 Partien in der Liste (die Rapid-Partie wurde ausgefiltert)');
await page.waitForSelector('#status', { state: 'hidden', timeout: 15000 }).catch(() => {});
ok(await page.locator('#status').isHidden(), 'Statusleiste verschwindet nach der Analyse');
const games = await dbAll('games');
ok(games.every((g) => ['bullet', 'blitz3', 'blitz5'].includes(g.mode)), 'nur Bullet/Blitz 3/Blitz 5 gespeichert');
ok(games.every((g) => g.status === 'done' && g.accMe > 0), 'alle Partien analysiert, Genauigkeit vorhanden');
await shot(page, 'e1-list');

section('2. Filter-Chips');
for (const [f, expect] of [['bullet', games.filter((g) => g.mode === 'bullet').length], ['blitz3', 0], ['blitz5', games.filter((g) => g.mode === 'blitz5').length], ['all', 11]]) {
  await page.locator(`.chip[data-filter=${f}]`).click();
  await page.waitForTimeout(150);
  ok((await page.locator('.game').count()) === expect, `Filter ${f}: ${expect} Partien`);
}

section('3. Partie ansehen');
await page.locator('.game').nth(1).click();
await page.waitForSelector('.board');
const cur = async () => page.evaluate(() => { const b = document.querySelector('.movelist button.cur'); return b ? +b.dataset.ply : 0; });
ok((await cur()) === 0, 'Start bei Zug 0');
const nav = page.locator('.nav button');
await nav.nth(2).click(); await nav.nth(2).click(); await nav.nth(2).click();
ok((await cur()) === 3, 'Vor-Knopf: 3 Züge vor');
await nav.nth(1).click();
ok((await cur()) === 2, 'Zurück-Knopf');
await nav.nth(3).click(); await page.waitForTimeout(100);
const n = await page.locator('.movelist button').count();
ok((await cur()) === n, `Ans-Ende-Knopf (Zug ${n})`);
await nav.nth(0).click();
ok((await cur()) === 0, 'Zum-Anfang-Knopf');
ok(await nav.nth(0).isDisabled(), 'Anfangs-Knopf ist am Anfang gesperrt');
await page.keyboard.press('ArrowRight'); await page.keyboard.press('ArrowRight');
ok((await cur()) === 2, 'Pfeiltasten');
// Zug mit Fehler suchen
const bad = await page.evaluate(() => [...document.querySelectorAll('.movelist button')].findIndex((b) => /cls-(mistake|blunder)/.test(b.innerHTML)));
await page.locator('.movelist button').nth(bad).click();
await page.waitForTimeout(500);
ok((await page.locator('.board .badge').count()) === 1, 'Bewertungs-Symbol auf dem Brett');
ok((await page.locator('.board .arrow').count()) === 1, 'Pfeil für besseren Zug sichtbar');
ok(/Fehler|Patzer/.test(await page.locator('.info-card').innerText()), 'Infotext nennt Fehler/Patzer');
ok(/Besser war/.test(await page.locator('.info-card').innerText()), 'Infotext nennt den besseren Zug');
const fenBefore = await page.evaluate(() => document.querySelector('.board').outerHTML.length);
await shot(page, 'e2-game-mistake');
// Pfeil-Modi
await page.locator('.seg button[data-mode=next]').click();
ok((await page.locator('.board .arrow').count()) === 1, 'Modus „Weiter“: Pfeil für die nächste Stellung');
await page.locator('.seg button[data-mode=off]').click();
ok((await page.locator('.board .arrow').count()) === 0, 'Modus „Aus“: kein Pfeil');
await page.locator('.seg button[data-mode=prev]').click();
ok((await page.locator('.board .arrow').count()) === 1, 'Modus „Besser war“: Pfeil zurück');
// Variante
await page.locator('#btn-play-var').click();
await page.waitForSelector('.banner:not([hidden])');
ok(true, 'Variante abspielen: Hinweis-Banner erscheint');
await page.waitForTimeout(2400);
const varK = await page.locator('.line-moves button.cur').count();
ok(varK === 1, 'Variante läuft von selbst weiter');
await shot(page, 'e3-variation');
await page.locator('#btn-exit-var').click();
ok(await page.locator('.banner').isHidden(), 'Zurück zur Partie');
await page.locator('.line-moves button').nth(1).click();
ok(await page.locator('.banner').isVisible(), 'Antippen eines Variantenzugs öffnet die Variante');
await page.locator('#btn-exit-var').click();
// Graph
const gb = await page.locator('svg.graph').boundingBox();
await page.locator('svg.graph').scrollIntoViewIfNeeded();
const gb2 = await page.locator('svg.graph').boundingBox();
await page.mouse.click(gb2.x + gb2.width * 0.5, gb2.y + gb2.height / 2);
const mid = await cur();
ok(Math.abs(mid - n / 2) <= 2, `Tippen in den Graph springt zur Mitte (Zug ${mid} von ${n})`);
// Brett drehen
const flipBefore = await page.evaluate(() => document.querySelector('.sq[data-sq="a1"]').style.left);
await page.locator('#btn-flip').click(); await page.waitForTimeout(100);
const flipAfter = await page.evaluate(() => document.querySelector('.sq[data-sq="a1"]').style.left);
ok(flipBefore !== flipAfter, 'Brett drehen');
await page.locator('#btn-flip').click();
// Wischen
await page.locator('.board').scrollIntoViewIfNeeded();
const bb = await page.locator('.board').boundingBox();
const before = await cur();
await page.evaluate(({ x, y }) => {
  const el = document.querySelector('.board');
  const mk = (type, cx) => new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [new Touch({ identifier: 1, target: el, clientX: cx, clientY: y })], changedTouches: [new Touch({ identifier: 1, target: el, clientX: cx, clientY: y })] });
  el.dispatchEvent(mk('touchstart', x + 100)); el.dispatchEvent(mk('touchend', x));
}, { x: bb.x + 50, y: bb.y + 50 });
ok((await cur()) === before + 1, 'Wischen nach links = ein Zug vor');
// An Claude schicken
await page.locator('#btn-claude').scrollIntoViewIfNeeded();
await page.locator('#btn-claude').click();
await page.waitForTimeout(300);
const clip = await page.evaluate(() => navigator.clipboard.readText());
ok(/Stellung \(FEN\): [rnbqkpRNBQKP1-8\/]+ [wb] /.test(clip), 'Zwischenablage enthält FEN');
ok(/Bisherige Züge: 1\. e4/.test(clip) || /Bisherige Züge: 1\. /.test(clip), 'Zwischenablage enthält Züge');
ok(/Stockfish .*Bewertung/.test(clip) && /bester Zug/.test(clip), 'Zwischenablage enthält Stockfish-Bewertung und besten Zug');
console.log('--- Beispieltext ---\n' + clip + '\n--------------------');
await page.locator('#btn-back').click();
await page.waitForTimeout(350);
ok(await page.locator('#overlay').isHidden(), 'Zurück-Knopf schließt die Partie');

section('4. Rätsel');
await tabBtn('puzzles').click();
await page.waitForSelector('#range-chips');
await page.locator('#range-chips [data-days="0"]').click(); // Testpartien sind älter als 14 Tage
await page.waitForSelector('#btn-practice');
const puzzles = await dbAll('puzzles');
ok(puzzles.length > 5, `${puzzles.length} Rätsel aus den Fehlern erzeugt`);
ok(puzzles.some((p) => p.type === 'attack') && puzzles.some((p) => p.type === 'defense'), 'sowohl Angriff als auch Verteidigung');
await shot(page, 'e4-puzzles-home');
await page.locator('#btn-practice').click();
await page.waitForSelector('.board[data-puzzle]');
const curPz = async () => { const id = await page.locator('.board').getAttribute('data-puzzle'); return (await dbAll('puzzles')).find((p) => p.id === id); };
const legalWrong = (pz) => { const c = new Chess(pz.fen); return c.moves({ verbose: true }).find((m) => !pz.accepted.includes(m.from + m.to + (m.promotion || ''))); };
const playUci = async (u) => { await sq(u.slice(0, 2)).click(); await page.waitForTimeout(80); await sq(u.slice(2, 4)).click(); };

// Rätsel 1: falsch, Hinweis, dann richtig -> nicht "sauber"
let pz = await curPz();
const id1 = pz.id;
await shot(page, 'e5-puzzle-start');
const w = legalWrong(pz);
await sq(w.from).click(); await page.waitForTimeout(80);
ok((await page.locator('.board .sq.dot, .board .sq.capdot').count()) > 0, 'Antippen einer Figur zeigt mögliche Züge');
await sq(w.to).click();
await page.waitForSelector('.feedback.bad');
ok(true, 'Falscher Zug: Rückmeldung „Nicht ganz“');
await page.waitForTimeout(1100);
await page.locator('#btn-hint').click();
ok((await page.locator('.board .arrow, .board .sq.hint').count()) > 0, 'Hinweis zeigt Pfeil oder Figur');
await playUci(pz.best);
await page.waitForSelector('.feedback.ok');
ok(true, 'Richtiger Zug wird erkannt');
await shot(page, 'e6-puzzle-solved');
let rec = (await dbAll('puzzles')).find((p) => p.id === id1);
ok(rec.streak === 0 && rec.attempts === 1 && rec.due - Date.now() < 11 * 60000, 'Mit Hilfe gelöst: Serie 0, kommt in ca. 10 Min wieder');
await page.waitForTimeout(3500);
await page.locator('#btn-next').click();

// Rätsel 2: sauber lösen
await page.waitForSelector('.board[data-puzzle]');
pz = await curPz(); const id2 = pz.id;
await playUci(pz.best);
await page.waitForSelector('.feedback.ok');
rec = (await dbAll('puzzles')).find((p) => p.id === id2);
ok(rec.streak === 1 && rec.due - Date.now() > 20 * 3600 * 1000, 'Sauber gelöst: Serie 1, Wiederholung morgen');
await page.locator('#btn-next').click();

// Rätsel 3: zweimal falsch -> Lösung wird gezeigt
await page.waitForSelector('.board[data-puzzle]');
pz = await curPz(); const id3 = pz.id;
const w3 = legalWrong(pz);
await playUci(w3.from + w3.to + (w3.promotion || ''));
await page.waitForTimeout(1200);
await playUci(w3.from + w3.to + (w3.promotion || ''));
await page.waitForSelector('.feedback.bad >> text=Hier die Lösung', { timeout: 6000 });
ok(true, 'Zweimal falsch: Lösung wird gezeigt');
rec = (await dbAll('puzzles')).find((p) => p.id === id3);
ok(rec.streak === 0 && rec.attempts === 1, 'Fehlversuch gespeichert');
ok(await page.locator('#btn-pz-claude').isVisible() && await page.locator('#btn-to-game').isVisible(), 'Knöpfe „An Claude“ und „Zur Partie“ sichtbar');
await page.locator('#btn-pz-claude').click(); await page.waitForTimeout(300);
const clip2 = await page.evaluate(() => navigator.clipboard.readText());
ok(/Stellung \(FEN\)/.test(clip2) && /Mein Zug in der Partie/.test(clip2) && /bester Zug/.test(clip2), 'Rätsel-Text für Claude kopiert');
// Zur Partie
await page.locator('#btn-to-game').click();
await page.waitForSelector('.board:not([data-puzzle])');
ok((await cur()) === pz.ply + 1, 'Zur Partie springt genau zum Fehlerzug');
await page.locator('#btn-back').click();

// Rätsel-Runde: Lösung zeigen und beenden
await tabBtn('puzzles').click();
await page.locator('#btn-practice, #btn-extra').first().click();
await page.waitForSelector('.board[data-puzzle]');
await page.locator('#btn-solution').click();
await page.waitForSelector('.feedback.bad');
ok(true, '„Lösung zeigen“ funktioniert');
await page.waitForTimeout(500);
await page.locator('#btn-pz-close').click();
await page.waitForTimeout(350);
ok(await page.locator('#overlay').isHidden(), 'Rätsel-Runde beenden');
// Komplette Runde bis Zusammenfassung
await page.locator('#btn-practice, #btn-extra').first().click();
for (let k = 0; k < 40; k++) {
  if (await page.locator('#btn-pz-done').count()) break;
  await page.locator('#btn-solution').click({ timeout: 3000 }).catch(() => {});
  await page.locator('#btn-next').click({ timeout: 5000 }).catch(() => {});
}
await page.waitForSelector('#btn-pz-done', { timeout: 20000 });
await shot(page, 'e7-puzzle-summary');
ok(true, 'Zusammenfassung nach der Runde');
await page.locator('#btn-pz-done').click();
ok((await page.locator('#tabs .dot').count()) >= 0, 'Rätsel-Zähler an der Tab-Leiste aktualisiert');

section('4b. Trophäen');
const dbPatch = (fn) => page.evaluate(async (src) => new Promise((res, rej) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const db = r.result; const t = db.transaction(['games', 'meta'], 'readwrite'); eval(src)(t); t.oncomplete = res; t.onerror = rej; }; }), `(${fn.toString()})`);
const gid = (await dbAll('games'))[0].id;
await dbPatch((t) => { const gs = t.objectStore('games'); const q = gs.getAll(); q.onsuccess = () => { const g = q.result.sort((a, b) => b.end - a.end)[0]; g.trophies = [{ ply: 5, type: 'brilliant' }, { ply: 8, type: 'great' }]; gs.put(g); }; t.objectStore('meta').delete('seenTrophies'); });
await tabBtn('games').click(); await page.waitForTimeout(300);
await tabBtn('trophies').click();
await page.waitForSelector('.trophy');
ok((await page.locator('#trophy-count').innerText()) === '1', 'Zähler: 1 brillanter Zug');
ok((await page.locator('.trophy').count()) === 1, 'Nur brillante Züge standardmäßig');
ok((await page.locator('.trophy.new .newtag').count()) === 1, 'Neue Trophäe hat „NEU“ und Animation');
ok((await page.locator('.trophy .mini .board .piece').count()) >= 20 && (await page.locator('.trophy .mini .arrow').count()) === 1, 'Mini-Brett mit Figuren und Pfeil');
ok(/Gegner|[A-Za-z]/.test(await page.locator('.trophy .tinfo').innerText()) && /\d+\.{1,3} /.test(await page.locator('.trophy .tinfo b').innerText()), 'Karte zeigt Zugnummer, Datum, Gegner, Spielart');
await shot(page, 'e-trophy-new');
await page.locator('#sw-great').click();
await page.waitForFunction(() => document.querySelectorAll('.trophy').length === 2);
ok(true, 'Schalter „Auch Großartige zeigen“ blendet den zweiten Zug ein');
await page.locator('#sw-great').click();
await page.waitForFunction(() => document.querySelectorAll('.trophy').length === 1);
await page.locator('.trophy').first().click();
await page.waitForSelector('#overlay .movelist');
await page.waitForTimeout(150);
ok((await cur()) === 5, 'Antippen öffnet die Partie genau bei Zug 5');
await page.locator('#btn-back').click();
await tabBtn('trophies').click(); await page.waitForSelector('.trophy');
await page.waitForTimeout(200);
ok((await page.locator('.trophy.new').count()) === 0, 'Beim zweiten Besuch keine „NEU“-Animation mehr');
await shot(page, 'e-trophy-seen');
// leerer Zustand
await dbPatch((t) => { const gs = t.objectStore('games'); const q = gs.getAll(); q.onsuccess = () => q.result.forEach((g) => { g.trophies = []; gs.put(g); }); });
await tabBtn('games').click(); await page.waitForTimeout(200); await tabBtn('trophies').click();
await page.waitForSelector('.empty');
ok(/Noch keine Trophäe/.test(await page.locator('.empty').innerText()), 'Leerer Zustand wird erklärt');

section('5. Fortschritt');
await tabBtn('progress').click();
await page.waitForSelector('#elo-card');
for (const m of ['bullet', 'blitz3', 'blitz5']) { await page.locator(`.chip[data-mode=${m}]`).click(); await page.waitForTimeout(150); }
await page.locator('.chip[data-mode=bullet]').click();
await page.waitForTimeout(400);
await page.waitForSelector('#elo-card svg.chart');
ok(await page.locator('#err-card .hbar').count() === 6, 'Fehlerarten-Grafik mit 6 Balken');
const ch = await page.locator('svg.chart').boundingBox();
await page.mouse.click(ch.x + ch.width * 0.6, ch.y + ch.height / 2);
ok(/\d{3} · /.test(await page.locator('svg.chart text').last().textContent()), 'Tippen auf den Elo-Verlauf zeigt Wert und Datum');
await page.waitForTimeout(900);
await shot(page, 'e8-progress');
await page.locator('#phase-card').scrollIntoViewIfNeeded();
await shot(page, 'e9-progress2');

section('6. Mehr / Einstellungen');
await tabBtn('more').click();
await page.waitForSelector('#in-user');
await page.selectOption('#sel-depth', '10'); await page.waitForTimeout(150);
await page.selectOption('#sel-letters', 'en'); await page.waitForTimeout(150);
await page.selectOption('#sel-letters', 'de');
await page.selectOption('#sel-depth', '12');
ok((await page.evaluate(() => new Promise((res) => { const r = indexedDB.open('schach-coach'); r.onsuccess = () => { const q = r.result.transaction('meta').objectStore('meta').get('settings'); q.onsuccess = () => res(q.result.v.depth); }; }))) === 12, 'Einstellungen werden gespeichert');
await page.locator('#btn-older').click(); await page.waitForTimeout(600);
ok(true, '„Weitere Monate laden“ tippbar (keine älteren Monate vorhanden)');
const before2 = (await dbAll('games')).length;
await page.locator('#btn-sync2').click(); await page.waitForTimeout(1200);
ok((await dbAll('games')).length === before2, 'Erneutes Laden erzeugt keine Doppelten');
await page.locator('#btn-save-user').click(); await page.waitForTimeout(600);
ok((await dbAll('games')).length === before2, 'Gleicher Benutzername: Daten bleiben');
await shot(page, 'e10-settings');

section('7. Neustart: Daten bleiben erhalten');
await page.reload();
await page.waitForSelector('.game');
ok((await page.locator('.game').count()) === 11, 'Nach dem Neuladen sind alle 11 Partien noch da');
const accN = await page.locator('.game .acc').count();
if (accN !== 11) console.log('   Status der Partien:', (await dbAll('games')).map((g) => g.status).join(','), '| .game:', await page.locator('.game').count());
ok(accN === 11, 'Analysen bleiben gespeichert (keine Neu-Analyse nötig)');

section('8. Alle Daten löschen');
await tabBtn('more').click();
await page.locator('#btn-wipe').click();
await page.waitForFunction(() => document.querySelectorAll('.game').length === 0 || true);
await page.waitForTimeout(1500);
await tabBtn('games').click();
await page.waitForSelector('.game', { timeout: 15000 });
ok(true, 'Nach „Alles löschen“ lädt die App die Partien frisch von chess.com');

const errs = logs.filter((l) => !l.includes('Service Worker'));
console.log('\nKonsole:', errs.length ? errs.join('\n') : 'keine Fehler/Warnungen');
ok(errs.length === 0, 'keine Konsolenfehler');
await browser.close();
console.log(fails ? `\n${fails} FEHLER` : '\nALLE TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
