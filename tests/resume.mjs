// Robustheit der Analyse: Abbruch, Neustart, Pause, Hintergrund, Engine-Absturz, voller Speicher, Neuberechnung
import fs from 'node:fs';
import { ACCURACY_VERSION } from '../js/analysis.js';
import os from 'node:os';
import path from 'node:path';
import { chromium, devices } from './pw.mjs';
import { BASE, SCRATCH, dbAll, dbRun, INSTRUMENT } from './e2e-lib.mjs';

let fails = 0;
const ok = (c, m) => { if (c) console.log('  ✓', m); else { fails++; console.log('  ✗ FEHLER:', m); } };
const section = (t) => console.log('\n' + t);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sc-profile-'));
const games = JSON.parse(fs.readFileSync(`${SCRATCH}/fixture.json`)).games;
const fen4 = (f) => f.split(' ').slice(0, 4).join(' ');

async function open() {
  const context = await chromium.launchPersistentContext(dir, { ...devices['iPhone 13'], locale: 'de-DE', serviceWorkers: 'block', permissions: ['clipboard-read', 'clipboard-write'] });
  await context.route('https://api.chess.com/**', (route) => {
    const url = route.request().url(); const h = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (url.endsWith('/games/archives')) return route.fulfill({ headers: h, body: JSON.stringify({ archives: ['https://api.chess.com/pub/player/rmhz70/games/2026/12'] }) });
    if (/games\/2026\/12$/.test(url)) return route.fulfill({ headers: h, body: JSON.stringify({ games }) });
    return route.fulfill({ status: 404, headers: h, body: '{}' });
  });
  const page = context.pages()[0] || await context.newPage();
  const errs = []; page.on('pageerror', (e) => errs.push(e.message));
  await page.addInitScript(INSTRUMENT);
  return { context, page, errs };
}
const counts = (page) => dbAll(page, 'games').then((g) => ({ done: g.filter((x) => x.status === 'done').length, queued: g.filter((x) => x.status === 'queued').length, error: g.filter((x) => x.status === 'error').length, n: g.length }));
const stText = (page) => page.locator('#status').innerText().catch(() => '');
const waitDone = async (page, n, t = 150000) => { const end = Date.now() + t; while (Date.now() < end) { if ((await counts(page)).done >= n) return; await page.waitForTimeout(500); } throw new Error('Zeitüberschreitung: ' + n + ' fertige Partien nicht erreicht'); };

// -------------------------------------------------------------------------------------------
section('1. Anzeige „X von N analysiert“, Abbruch mitten in einer Partie (App wird hart beendet)');
let { context, page, errs } = await open();
await page.goto(BASE);
await page.waitForSelector('#st-count', { timeout: 20000 });
ok(/\d+ von 11 analysiert/.test(await page.locator('#st-count').innerText()), 'Oben steht „X von 11 analysiert“');
ok(await page.locator('#btn-pause').isVisible(), 'Pause-Knopf sichtbar');
await waitDone(page, 3);
await page.waitForFunction(() => /Zug \d+\/\d+/.test(document.querySelector('#status')?.innerText || '') , null, { timeout: 20000 }).catch(() => {});
const before = await counts(page);
const cacheKeys = new Set((await dbAll(page, 'cache')).map((r) => r.k));
console.log(`   Stand beim Abbruch: ${before.done} fertig, ${before.queued} offen, ${cacheKeys.size} Stellungen im Cache`);
await context.close(); // „App wird beendet“

section('2. Neustart: macht automatisch weiter, nichts doppelt');
({ context, page, errs } = await open());
await page.goto(BASE);
await page.waitForSelector('#st-count', { timeout: 20000 });
const resumedAt = await counts(page);
ok(resumedAt.done >= before.done, `Fertige Partien sind noch da (${resumedAt.done} ≥ ${before.done})`);
await waitDone(page, 11);
const after = await counts(page);
ok(after.done === 11 && after.error === 0, 'Nach dem Neustart wurden alle 11 Partien fertig, ohne Fehler');
const go = await page.evaluate(() => window.__go);
const dup = go.filter((g) => g.mpv === 1 && g.fen && cacheKeys.has(`${fen4(g.fen)}|12`));
ok(dup.length === 0, `Keine bereits gerechnete Stellung erneut analysiert (${go.length} Engine-Aufrufe, davon doppelt: ${dup.length})`);
await page.waitForSelector('#status', { state: 'hidden', timeout: 15000 }).catch(() => {});
ok(!(await page.locator('#status').isVisible()), 'Statusleiste verschwindet, wenn alles fertig ist');

section('3. Pakete zu 10 und Engine-Neustart zwischendurch');
await dbRun(page, (t) => { const gs = t.objectStore('games'); const q = gs.getAll(); q.onsuccess = () => q.result.forEach((g) => { g.status = 'queued'; gs.put(g); }); });
await page.reload(); await page.waitForSelector('#st-count', { timeout: 15000 });
await waitDone(page, 11, 60000);
const wk = await page.evaluate(() => window.__workers);
ok(wk >= 2, `Engine-Worker wurde zwischen den Paketen neu gestartet (${wk} Starts für 11 Partien)`);

section('4. Pause bleibt nach Neustart bestehen, Fortsetzen geht');
await dbRun(page, (t) => { t.objectStore('cache').clear(); const gs = t.objectStore('games'); const q = gs.getAll(); q.onsuccess = () => q.result.forEach((g, i) => { g.status = i < 4 ? 'queued' : 'done'; gs.put(g); }); t.objectStore('meta').put({ k: 'paused', v: true }); });
await page.reload();
await page.waitForSelector('#btn-resume', { timeout: 15000 });
ok(/pausiert/.test(await stText(page)) && /7 von 11 analysiert/.test(await stText(page)), 'Nach dem Neustart steht „Analyse pausiert · 7 von 11 analysiert“');
await page.waitForTimeout(2500);
ok((await page.evaluate(() => window.__go.length)) === 0 && (await counts(page)).done === 7, 'Während der Pause läuft keine Analyse');
await page.locator('#btn-resume').click();
await page.waitForSelector('#btn-pause');
ok(true, 'Fortsetzen startet die Analyse (Knopf wechselt zu „Pause“)');
await page.locator('#btn-pause').click();
await page.waitForSelector('#btn-resume');
const paused = (await counts(page)).done;
await page.waitForTimeout(3000);
ok((await counts(page)).done - paused <= 1, 'Pause hält die Analyse an (höchstens die laufende Partie wird noch fertig)');
await page.locator('#btn-resume').click();
await waitDone(page, 11, 90000);
ok((await counts(page)).done === 11, 'Nach „Fortsetzen“ sind alle 11 Partien fertig');

section('5. Hintergrund / Bildschirmsperre: pausiert sauber und läuft danach von selbst weiter');
const requeue4 = () => dbRun(page, (t) => { t.objectStore('cache').clear(); const gs = t.objectStore('games'); const q = gs.getAll(); q.onsuccess = () => q.result.forEach((g, i) => { g.status = i < 4 ? 'queued' : 'done'; gs.put(g); }); t.objectStore('meta').delete('paused'); });
await requeue4(); await page.reload();
await page.waitForSelector('#btn-pause', { timeout: 15000 });
const setHidden = (h) => page.evaluate((h) => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (h ? 'hidden' : 'visible') }); document.dispatchEvent(new Event('visibilitychange')); }, h);
await setHidden(true);
await page.waitForTimeout(1800);
const d1 = (await counts(page)).done; const g1 = await page.evaluate(() => window.__go.length);
await page.waitForTimeout(2500);
const d2 = (await counts(page)).done; const g2 = await page.evaluate(() => window.__go.length);
ok(d2 === d1 && g2 === g1, `Im Hintergrund rechnet die Engine nicht weiter (${d1} fertig, ${g2 - g1} neue Aufrufe)`);
ok((await counts(page)).done < 11, 'Es war noch Arbeit offen, als der Hintergrund-Test lief');
await setHidden(false);
await waitDone(page, 11, 90000);
ok((await counts(page)).done === 11, 'Nach der Rückkehr läuft die Analyse von selbst weiter und wird fertig');

section('6. Engine stürzt ab / antwortet nicht: Neustart und Wiederholung, Partie bleibt erhalten');
await requeue4(); await page.reload();
await page.waitForSelector('#btn-pause', { timeout: 15000 });
await page.evaluate(async () => { const { engine } = await import('./js/engine.js'); engine.timeout = 2500; await new Promise((r) => setTimeout(r, 600)); engine.worker?.terminate(); });
await waitDone(page, 11, 120000);
const c6 = await counts(page);
ok(c6.done === 11 && c6.error === 0, 'Trotz abgestürzter Engine werden alle Partien fertig (keine als „Fehler“ markiert)');

section('7. Speicher voll (QuotaExceededError): Analyse hält an, zeigt Hinweis, setzt danach fort');
await requeue4(); await page.evaluate(() => { window.__quota = true; const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (window.__quota && this.name === 'analyses') throw new DOMException('voll', 'QuotaExceededError'); return put.apply(this, a); }; });
await page.reload();
await page.evaluate(() => { window.__quota = true; const put = IDBObjectStore.prototype.put; IDBObjectStore.prototype.put = function (...a) { if (window.__quota && this.name === 'analyses') throw new DOMException('voll', 'QuotaExceededError'); return put.apply(this, a); }; });
await page.waitForSelector('.st-err', { timeout: 40000 });
ok(/Speicher/.test(await page.locator('.st-err').innerText()) && await page.locator('#btn-resume').isVisible(), 'Hinweis „Speicher voll“ und Knopf „Fortsetzen“ erscheinen');
const q7 = await counts(page);
ok(q7.error === 0 && q7.queued > 0, 'Betroffene Partie bleibt in der Warteschlange (nicht als Fehler markiert)');
await page.evaluate(() => { window.__quota = false; });
await page.locator('#btn-resume').click();
await waitDone(page, 11, 90000);
ok((await counts(page)).done === 11, 'Nach „Fortsetzen“ werden alle Partien fertig');

section('8. Genauigkeit neu berechnen, ohne Engine');
const g0 = (await dbAll(page, 'games'))[0];
const accNew = g0.accMe;
await dbRun(page, (t) => { const as = t.objectStore('analyses'); const q = as.getAll(); q.onsuccess = () => q.result.forEach((a) => { a.v = 1; a.acc = { w: 99, b: 99 }; as.put(a); }); const gs = t.objectStore('games'); const q2 = gs.getAll(); q2.onsuccess = () => q2.result.forEach((g) => { g.accMe = 99; g.accOpp = 99; gs.put(g); }); });
await page.evaluate(() => { window.__go = []; });
await page.reload();
await page.waitForFunction(() => [...document.querySelectorAll('.game .acc')].every((e) => !e.textContent.startsWith('99')) && document.querySelectorAll('.game .acc').length === 11, null, { timeout: 20000 });
const g1b = (await dbAll(page, 'games')).find((g) => g.id === g0.id);
ok(Math.abs(g1b.accMe - accNew) < 0.11, `Alte Werte (99 %) wurden neu berechnet: ${g1b.accMe} % (vorher ${accNew} %)`);
ok((await dbAll(page, 'analyses')).every((a) => a.v === ACCURACY_VERSION), 'Alle Analysen tragen die neue Formel-Version');
ok((await page.evaluate(() => window.__go.length)) === 0, 'Dabei lief die Engine nicht');
const accs = (await dbAll(page, 'games')).map((g) => g.accMe);
console.log(`   Genauigkeit der Test-Partien: Ø ${(accs.reduce((a, b) => a + b, 0) / accs.length).toFixed(1)} %, Spanne ${Math.min(...accs).toFixed(0)}–${Math.max(...accs).toFixed(0)} %`);

ok(errs.length === 0, 'keine Seitenfehler' + (errs.length ? ': ' + errs[0] : ''));
await context.close();
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `\n${fails} FEHLER` : '\nRESUME-TESTS BESTANDEN');
process.exit(fails ? 1 : 0);
