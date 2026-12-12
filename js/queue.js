// Hintergrund-Analyse. Ausgelegt für Unterbrechungen (iOS pausiert Apps, Bildschirmsperre, Speichermangel):
//  - Jede fertige Partie wird sofort gespeichert (Analyse, Rätsel und Partie in EINER Transaktion).
//  - Auch jede einzelne Stellung landet im Cache: nach einem Abbruch wird nichts doppelt gerechnet.
//  - Arbeit in Paketen zu BATCH Partien; dazwischen wird der Engine-Worker neu gestartet (gibt Speicher frei).
//  - Geht die App in den Hintergrund, pausiert die Analyse sauber und läuft danach von selbst weiter.
//  - Manuelle Pause bleibt auch nach dem Neustart bestehen.
import { db, getSettings, getMeta, setMeta, evalCache } from './db.js';
import { engine, EngineError } from './engine.js';
import { parseGame } from './chesscom.js';
import { analyzeGame, buildPuzzles, findTrophies, summarize, ACCURACY_VERSION } from './analysis.js';
import { bus, sleep } from './util.js';

const BATCH = 10;
let running = false;
let stopFlag = false;
let resumeWanted = false; // wegen Hintergrund unterbrochen -> später automatisch weiter
let wakeLock = null;
export const progress = { running: false, paused: false, done: 0, total: 0, queued: 0, pos: 0, posTotal: 0, label: '', error: null };

const emit = () => bus.emit('progress', { ...progress });

// „Halten“: Solange der Nutzer eine Partie/ein Rätsel offen hat, rechnet die Analyse nicht weiter (flüssige Bedienung)
let held = false; let holdWaiters = []; const holds = new Set();
/** Mehrere Gründe können die Analyse anhalten (z. B. offene Ansicht, Eröffnungs-Berechnung); sie läuft erst weiter, wenn alle weg sind */
export function setHold(v, tag = 'overlay') {
  if (v) holds.add(tag); else holds.delete(tag);
  held = holds.size > 0; progress.held = held; emit();
  if (!held) { const w = holdWaiters; holdWaiters = []; w.forEach((f) => f()); }
}
export const isHeld = () => held;
export const getHolds = () => [...holds];
/** Wartet, bis nichts mehr gehalten wird (Training, Partie, Rätsel offen) */
export const waitFree = () => (held ? new Promise((r) => holdWaiters.push(r)) : Promise.resolve());
const waitHold = () => (held ? new Promise((r) => holdWaiters.push(r)) : Promise.resolve());
/** Engine-Wrapper für den Hintergrund: wartet vor jeder Stellung, solange gehalten wird */
const bgEngine = { analyze: async (...a) => { await waitHold(); return engine.analyze(...a); } };

async function lock() { try { if ('wakeLock' in navigator && !wakeLock && !document.hidden) wakeLock = await navigator.wakeLock.request('screen'); } catch {} }
async function unlock() { try { await wakeLock?.release(); } catch {} wakeLock = null; }

export const isRunning = () => running;

/** Zähler aus der Datenbank laden (auch beim Start, damit die Leiste „pausiert“ zeigen kann) */
export async function loadProgress() {
  const all = await db.getAll('games');
  progress.done = all.filter((g) => g.status === 'done').length;
  progress.queued = all.filter((g) => g.status === 'queued').length;
  progress.total = progress.done + progress.queued + all.filter((g) => g.status === 'error').length;
  progress.paused = !!(await getMeta('paused', false));
  emit();
}

/** Eine Partie analysieren und atomar speichern. */
export async function analyzeOne(game, { onProgress, urgent = false } = {}) {
  const eng = urgent ? engine : bgEngine;
  const settings = await getSettings();
  const parsed = parseGame(game.pgn);
  const analysis = await analyzeGame(parsed, eng, {
    depth: settings.depth, cache: evalCache, shouldStop: () => stopFlag, onProgress,
  });
  analysis.id = game.id;
  const puzzles = await buildPuzzles(game, parsed, analysis, eng, { depth: settings.depth });
  const old = new Map((await db.getAll('puzzles')).filter((p) => p.gameId === game.id).map((p) => [p.id, p]));
  const keep = (p) => { const o = old.get(p.id); return o ? { ...p, box: o.box, due: o.due, streak: o.streak, attempts: o.attempts, solved: o.solved, last: o.last } : p; };
  const done = gameSummary(game, parsed, analysis);
  const fresh = new Set(puzzles.map((p) => p.id));
  const stale = [...old.keys()].filter((id) => !fresh.has(id)); // Rätsel, die nach der neuen Bewertung keine Fehler mehr sind
  await db.multiPut({ analyses: [analysis], puzzles: puzzles.map(keep), games: [done] }, { puzzles: stale });
  return done;
}

/** Kennzahlen, die in der Partieliste/Fortschritt gebraucht werden */
function gameSummary(game, parsed, analysis) {
  const me = game.color;
  const phases = [0, 1, 2].map(() => ({ n: 0, bad: 0 }));
  analysis.moves.forEach((m, i) => {
    if (parsed.moves[i].color !== me) return;
    phases[m.ph].n++;
    if (m.cls === 'mistake' || m.cls === 'blunder') phases[m.ph].bad++;
  });
  return {
    ...game, status: 'done', phases, trophies: findTrophies(analysis, me),
    accMe: analysis.acc[me], accOpp: analysis.acc[me === 'w' ? 'b' : 'w'],
    counts: analysis.counts[me], plies: parsed.moves.length, error: null,
  };
}

const isQuota = (e) => e?.name === 'QuotaExceededError' || /quota/i.test(String(e?.message));

export async function runQueue() {
  if (running) return;
  if (await getMeta('paused', false)) { await loadProgress(); return; }
  running = true; stopFlag = false; progress.error = null;
  await lock();
  try {
    let failures = 0;
    while (!stopFlag) {
      await loadProgress();
      const queue = (await db.getAll('games')).filter((g) => g.status === 'queued').sort((a, b) => b.end - a.end).slice(0, BATCH);
      if (!queue.length) break;
      progress.running = true;
      for (const g of queue) {
        if (stopFlag) break;
        progress.label = `${g.me} – ${g.opp}`; progress.pos = 0; progress.posTotal = 0; emit();
        try {
          await analyzeOne(g, { onProgress: (i, n) => { progress.pos = i; progress.posTotal = n; emit(); } });
          failures = 0; progress.done++; progress.queued = Math.max(0, progress.queued - 1);
        } catch (e) {
          if (stopFlag) break;
          console.error('Analyse fehlgeschlagen', g.id, e);
          if (e instanceof EngineError) {
            // Engine hat nicht geantwortet: Partie bleibt in der Warteschlange, Engine wird neu gestartet
            engine.restart();
            if (++failures >= 3) { progress.error = 'Die Engine antwortet nicht. Die Analyse ist angehalten. Tippe auf „Fortsetzen“, um es nochmal zu versuchen.'; stopFlag = true; await setMeta('paused', true); }
            break; // neues Paket mit frischem Worker
          }
          if (isQuota(e)) { progress.error = 'Der Speicher auf dem Gerät ist voll. Die Analyse ist angehalten. Gib Speicher frei und tippe auf „Fortsetzen“.'; stopFlag = true; await setMeta('paused', true); break; }
          await db.put('games', { ...g, status: 'error', error: String(e.message || e) }).catch(() => {});
          progress.error = String(e.message || e);
        }
        emit();
        bus.emit('games-changed'); bus.emit('puzzles-changed');
      }
      // Paket fertig: Engine-Worker neu starten (Speicher freigeben)
      engine.restart();
      await sleep(30);
    }
  } finally {
    running = false; progress.running = false; stopFlag = false;
    await unlock();
    await loadProgress();
    bus.emit('games-changed');
    if (resumeWanted && !document.hidden) { resumeWanted = false; setTimeout(runQueue, 150); }
  }
}

/** Pause (bleibt auch nach Neustart bestehen) / Fortsetzen */
export async function pauseAnalysis() { await setMeta('paused', true); stopFlag = true; progress.paused = true; emit(); }
export async function resumeAnalysis() { await setMeta('paused', false); progress.paused = false; progress.error = null; emit(); runQueue(); }
export const stopAnalysis = pauseAnalysis;

/** Alle übersprungenen/fehlerhaften Partien in die Warteschlange legen. */
export async function enqueue(filterFn = (g) => g.status === 'skipped' || g.status === 'error') {
  const all = await db.getAll('games');
  const upd = all.filter(filterFn).map((g) => ({ ...g, status: 'queued' }));
  if (upd.length) await db.putMany('games', upd);
  await setMeta('paused', false);
  bus.emit('games-changed');
  runQueue();
  return upd.length;
}

/**
 * Ältere Analysen (andere Genauigkeits-Formel) ohne Engine neu berechnen:
 * Die Stellungsbewertungen sind gespeichert, daraus werden Genauigkeit, Zähler und Trophäen neu abgeleitet.
 */
export async function migrateAnalyses() {
  let changed = 0; let requeued = 0; let seen = 0;
  const games = (await db.getAll('games')).filter((g) => g.status === 'done');
  const allPuzzles = await db.getAll('puzzles');
  for (const g of games) {
    const a = await db.get('analyses', g.id);
    if (!a || (a.v || 1) >= ACCURACY_VERSION) continue;
    try {
      const parsed = parseGame(g.pgn);
      // Lange Partien ohne Bauernzug/Schlag: Die alten Bewertungen wurden mit dem 50-Züge-Zähler gerechnet
      // (Stockfish sieht dann Remis) – diese Partien werden neu analysiert, alle anderen nur neu klassifiziert.
      const maxClock = Math.max(0, ...parsed.fens.map((f) => parseInt(f.split(' ')[4], 10) || 0));
      if (maxClock >= 40) {
        // Alte (falsche) Analyse, Trophäen und Rätsel sofort entfernen – sonst bleiben z. B. falsche Brillante sichtbar,
        // bis die Partie neu analysiert ist.
        const oldPuzzles = allPuzzles.filter((p) => p.gameId === g.id).map((p) => p.id);
        await db.multiPut({ games: [{ ...g, status: 'queued', trophies: [], counts: null, accMe: null, accOpp: null }] }, { analyses: [g.id], puzzles: oldPuzzles });
        requeued++; continue;
      }
      const sum = summarize(parsed, a.evals);
      const analysis = { ...a, ...sum, v: ACCURACY_VERSION };
      const stale = allPuzzles.filter((p) => p.gameId === g.id && !['mistake', 'blunder'].includes(analysis.moves[p.ply]?.cls)).map((p) => p.id);
      await db.multiPut({ analyses: [analysis], games: [gameSummary(g, parsed, analysis)] }, { puzzles: stale });
      changed++;
    } catch (e) { console.warn('Neuberechnung übersprungen', g.id, e); }
    if (++seen % 4 === 0) await sleep(0); // in kleinen Häppchen, damit die Oberfläche flüssig bleibt
  }
  if (changed || requeued) { await loadProgress(); bus.emit('games-changed'); bus.emit('puzzles-changed'); }
  return changed + requeued;
}

// Hintergrund/Bildschirmsperre: sauber anhalten und danach von selbst weitermachen
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (running) { resumeWanted = true; stopFlag = true; }
  } else if (resumeWanted && !running) { resumeWanted = false; runQueue(); }
  else if (!document.hidden && !running) { runQueue(); }
});
window.addEventListener('pagehide', () => { if (running) { resumeWanted = true; stopFlag = true; } });
