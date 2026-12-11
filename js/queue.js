// Hintergrund-Analyse: arbeitet alle Partien mit Status "queued" ab (neueste zuerst).
import { db, getSettings, evalCache } from './db.js';
import { engine } from './engine.js';
import { parseGame } from './chesscom.js';
import { analyzeGame, buildPuzzles, findTrophies } from './analysis.js';
import { bus } from './util.js';

let running = false;
let stopFlag = false;
let wakeLock = null;
export const progress = { running: false, gameIndex: 0, gameTotal: 0, pos: 0, posTotal: 0, label: '', error: null };

function emit() { bus.emit('progress', { ...progress }); }

async function lock() {
  try { if ('wakeLock' in navigator && !wakeLock) wakeLock = await navigator.wakeLock.request('screen'); } catch {}
}
async function unlock() { try { await wakeLock?.release(); } catch {} wakeLock = null; }

export function isRunning() { return running; }
export function stopAnalysis() { stopFlag = true; }

/** Eine Partie analysieren und speichern. */
export async function analyzeOne(game, { onProgress } = {}) {
  const settings = await getSettings();
  const parsed = parseGame(game.pgn);
  const analysis = await analyzeGame(parsed, engine, {
    depth: settings.depth, cache: evalCache,
    shouldStop: () => stopFlag,
    onProgress,
  });
  analysis.id = game.id;
  const puzzles = await buildPuzzles(game, parsed, analysis, engine, { depth: settings.depth });
  const old = new Map((await db.getAll('puzzles')).filter((p) => p.gameId === game.id).map((p) => [p.id, p]));
  await db.put('analyses', analysis);
  if (puzzles.length) await db.putMany('puzzles', puzzles.map((p) => ({ ...p, ...(old.get(p.id) ? { box: old.get(p.id).box, due: old.get(p.id).due, streak: old.get(p.id).streak, attempts: old.get(p.id).attempts, solved: old.get(p.id).solved, last: old.get(p.id).last } : {}) })));
  const me = game.color;
  const phases = [0, 1, 2].map(() => ({ n: 0, bad: 0 }));
  analysis.moves.forEach((m, i) => {
    if (parsed.moves[i].color !== me) return;
    phases[m.ph].n++;
    if (m.cls === 'mistake' || m.cls === 'blunder') phases[m.ph].bad++;
  });
  const done = {
    ...game, status: 'done', phases, trophies: findTrophies(analysis, me),
    accMe: analysis.acc[me], accOpp: analysis.acc[me === 'w' ? 'b' : 'w'],
    counts: analysis.counts[me], plies: parsed.moves.length, error: null,
  };
  await db.put('games', done);
  return done;
}

export async function runQueue() {
  if (running) return;
  running = true; stopFlag = false;
  progress.error = null;
  await lock();
  try {
    let batch = 0;
    while (!stopFlag) {
      const all = await db.getAll('games');
      const queue = all.filter((g) => g.status === 'queued').sort((a, b) => b.end - a.end);
      if (!queue.length) break;
      batch++;
      progress.running = true; progress.gameTotal = queue.length; progress.gameIndex = 0;
      emit();
      for (const g of queue) {
        if (stopFlag) break;
        progress.gameIndex++;
        progress.label = `${g.me} – ${g.opp}`;
        progress.pos = 0; progress.posTotal = 0;
        emit();
        try {
          await analyzeOne(g, { onProgress: (i, n) => { progress.pos = i; progress.posTotal = n; emit(); } });
        } catch (e) {
          if (stopFlag) break;
          console.error('Analyse fehlgeschlagen', g.id, e);
          await db.put('games', { ...g, status: 'error', error: String(e.message || e) });
          progress.error = String(e.message || e);
        }
        bus.emit('games-changed');
        bus.emit('puzzles-changed');
      }
    }
  } finally {
    running = false; progress.running = false; stopFlag = false;
    await unlock();
    emit();
    bus.emit('games-changed');
  }
}

/** Alle übersprungenen/fehlerhaften Partien (optional nur bestimmte) in die Warteschlange legen. */
export async function enqueue(filterFn = (g) => g.status === 'skipped' || g.status === 'error') {
  const all = await db.getAll('games');
  const upd = all.filter(filterFn).map((g) => ({ ...g, status: 'queued' }));
  if (upd.length) await db.putMany('games', upd);
  bus.emit('games-changed');
  runQueue();
  return upd.length;
}
