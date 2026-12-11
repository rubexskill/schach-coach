// Analyse-Logik: unabhängig vom Browser (läuft auch in Node zum Testen).
// Eine "Engine" ist ein Objekt mit analyze(fen, {depth, multipv}) -> Promise<[{cp, mate, pv:[uci…]}]>
// (Werte aus Sicht des Spielers, der am Zug ist – so wie Stockfish sie liefert.)
import { Chess } from '../vendor/chess.js';

/** Version der Auswertung (Genauigkeits-Formel). Ältere gespeicherte Analysen werden ohne Engine neu berechnet. */
export const ACCURACY_VERSION = 2;

export const CLASSES = ['brilliant', 'best', 'good', 'inaccuracy', 'mistake', 'blunder'];
export const CLASS_LABEL = {
  brilliant: 'Brillant', best: 'Bester Zug', good: 'Gut',
  inaccuracy: 'Ungenauigkeit', mistake: 'Fehler', blunder: 'Patzer',
};
export const CLASS_SYMBOL = { brilliant: '!!', best: '★', good: '✓', inaccuracy: '?!', mistake: '?', blunder: '??' };

/** Gewinnchance in Prozent (0–100) aus Centipawns, Sicht des Spielers mit dem Wert */
export const winPct = (cp) => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);

const MATE = 10000;
const fen4 = (fen) => fen.split(' ').slice(0, 4).join(' ');
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9 };

export function material(fen) {
  let w = 0, b = 0;
  for (const c of fen.split(' ')[0]) {
    const v = VAL[c.toLowerCase()];
    if (!v) continue;
    if (c === c.toLowerCase()) b += v; else w += v;
  }
  return { w, b };
}
const pieceCount = (fen) => [...fen.split(' ')[0]].filter((c) => /[nbrqNBRQ]/.test(c)).length;

/** Engine-Zeile (Sicht Anziehender) -> Weiß-Sicht {s, m, b, pv} */
export function toWhite(line, turn) {
  const sign = turn === 'w' ? 1 : -1;
  const s = line.mate != null ? Math.sign(line.mate) * (MATE - Math.abs(line.mate)) : line.cp;
  return { s: s * sign, m: line.mate != null ? line.mate * sign : null, b: line.pv?.[0] || null, pv: (line.pv || []).slice(0, 8) };
}
const whiteWin = (ev) => winPct(ev.s); // Gewinnchance für Weiß

/** Ersetzt den Anzug (für "Gegner am Zug"-Test) */
export function swapTurn(fen) {
  const p = fen.split(' ');
  p[1] = p[1] === 'w' ? 'b' : 'w';
  p[3] = '-';
  return p.join(' ');
}

function playLine(fen, ucis, maxPlies) {
  const c = new Chess(fen);
  let n = 0;
  for (const u of ucis.slice(0, maxPlies)) {
    try { c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); n++; } catch { break; }
  }
  return { fen: c.fen(), plies: n };
}

export function lineToSan(fen, ucis, maxPlies = 8) {
  const c = new Chess(fen);
  const out = [];
  for (const u of ucis.slice(0, maxPlies)) {
    try { out.push(c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }).san); } catch { break; }
  }
  return out;
}

/** Stellungen bewerten (Position i = nach i Halbzügen). */
export async function evaluatePositions(parsed, engine, { depth = 12, cache, onProgress, shouldStop } = {}) {
  const { fens } = parsed;
  const evals = [];
  for (let i = 0; i < fens.length; i++) {
    if (shouldStop?.()) throw new Error('abgebrochen');
    const fen = fens[i];
    const turn = fen.split(' ')[1];
    let ev;
    if (i === fens.length - 1 && parsed.final) {
      const f = parsed.final;
      if (f.isCheckmate()) ev = { s: turn === 'w' ? -MATE : MATE, m: 0, b: null, pv: [] };
      else if (f.isDraw() || f.isStalemate()) ev = { s: 0, m: null, b: null, pv: [] };
    }
    if (!ev) {
      const key = `${fen4(fen)}|${depth}`;
      let line = cache ? await cache.get(key) : undefined;
      if (!line) {
        const res = await engine.analyze(fen, { depth, multipv: 1 });
        line = res[0];
        if (cache && line) await cache.put(key, line);
      }
      ev = toWhite(line, turn);
    }
    evals.push(ev);
    onProgress?.(i + 1, fens.length);
  }
  return evals;
}


// ---- Genauigkeit (öffentlich dokumentierte Lichess-Methode) ----
// Je Zug: Gewinnchance vorher/nachher aus Sicht des Ziehenden (Bewertung auf ±10 Bauern begrenzt).
//   Zug-Genauigkeit = 103,1668 · e^(−0,04354 · Verlust) − 3,1669 + 1 (Bonus), auf 0–100 begrenzt.
// Spiel: gewichtetes Mittel (Gewicht = Schwankung der Gewinnchance in einem Fenster, 0,5–12)
//   und harmonisches Mittel der Zug-Werte, davon der Durchschnitt.
const winAcc = (s) => winPct(Math.max(-1000, Math.min(1000, s)));
const clampN = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const stdev = (xs) => { const m = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / xs.length); };

export function moveAccuracy(before, after) {
  return clampN(103.1668 * Math.exp(-0.04354 * (before - after)) - 3.1669 + 1, 0, 100);
}

/** evals: Bewertungen aller Stellungen (Weiß-Sicht). Liefert Zug-Werte und Spiel-Genauigkeit je Farbe. */
export function gameAccuracy(evals) {
  const n = evals.length - 1;
  const wins = evals.map((e) => winAcc(e.s));
  const ws = clampN(Math.floor(n / 10), 2, 8);
  const padded = [...Array(Math.max(0, Math.min(ws, wins.length) - 2)).fill(wins[0]), ...wins];
  const weights = [];
  for (let i = 0; i + ws <= padded.length; i++) weights.push(clampN(stdev(padded.slice(i, i + ws)), 0.5, 12));
  const per = []; const byColor = { w: [], b: [] };
  for (let i = 0; i < n; i++) {
    const color = i % 2 === 0 ? 'w' : 'b';
    const before = color === 'w' ? wins[i] : 100 - wins[i];
    const after = color === 'w' ? wins[i + 1] : 100 - wins[i + 1];
    const a = moveAccuracy(before, after);
    per.push(a);
    byColor[color].push([a, weights[i] ?? 0.5]);
  }
  const mean = (xs) => {
    if (!xs.length) return null;
    const sw = xs.reduce((a, [, w]) => a + w, 0);
    const weighted = xs.reduce((a, [v, w]) => a + v * w, 0) / sw;
    const harmonic = xs.length / xs.reduce((a, [v]) => a + 1 / Math.max(v, 0.5), 0);
    return (weighted + harmonic) / 2;
  };
  return { per, w: mean(byColor.w), b: mean(byColor.b) };
}

/** Zugbewertungen, Genauigkeit usw. aus den Stellungsbewertungen */
export function summarize(parsed, evals) {
  const { fens, moves } = parsed;
  const out = [];
  const counts = { w: Object.fromEntries(CLASSES.map((c) => [c, 0])), b: Object.fromEntries(CLASSES.map((c) => [c, 0])) };
  const ga = gameAccuracy(evals);
  moves.forEach((mv, i) => {
    const color = mv.color; // 'w' | 'b'
    const before = evals[i]; const after = evals[i + 1];
    const wb = whiteWin(before); const wa = whiteWin(after);
    const moverBefore = color === 'w' ? wb : 100 - wb;
    const moverAfter = color === 'w' ? wa : 100 - wa;
    const isBest = before.b && mv.uci === before.b;
    let loss = isBest ? 0 : Math.max(0, moverBefore - moverAfter);
    let cls;
    if (isBest || loss <= 1) cls = 'best';
    else if (loss <= 5) cls = 'good';
    else if (loss <= 10) cls = 'inaccuracy';
    else if (loss <= 20) cls = 'mistake';
    else cls = 'blunder';
    if (cls === 'best' && isBrilliant(parsed, i, evals, moverBefore, moverAfter)) cls = 'brilliant';
    const acc = ga.per[i];
    const pc = pieceCount(fens[i + 1]);
    const ph = i < 20 && pc >= 12 ? 0 : pc <= 6 ? 2 : 1; // 0 Eröffnung, 1 Mittelspiel, 2 Endspiel
    out.push({ cls, loss: +loss.toFixed(1), acc: +acc.toFixed(1), ph });
    counts[color][cls]++;
  });
  return {
    moves: out,
    counts,
    acc: { w: ga.w != null ? +ga.w.toFixed(1) : null, b: ga.b != null ? +ga.b.toFixed(1) : null },
  };
}

/**
 * Brillant: bester (oder fast bester) Zug, der Material opfert, aber nicht verliert.
 * Opfer = nach Gegenantwort (und unserer Antwort) bleiben wir mindestens 2 Punkte im Minus
 * (ein reiner Tausch zählt nicht), die Stellung ist aber noch gut und war nicht schon gewonnen.
 */
function isBrilliant(parsed, i, evals, moverBefore, moverAfter) {
  if (moverBefore > 88 || moverAfter < 48) return false;
  const { fens, moves } = parsed;
  const color = moves[i].color;
  const pv = evals[i + 1].pv || [];
  const mine = (m) => (color === 'w' ? m.w - m.b : m.b - m.w);
  const start = mine(material(fens[i]));
  const deficitAt = (plies) => {
    if (pv.length < plies) return null;
    const r = playLine(fens[i + 1], pv, plies);
    return r.plies === plies ? start - mine(material(r.fen)) : null;
  };
  const d2 = deficitAt(2);
  if (d2 == null || d2 < 2) return false;
  const d4 = deficitAt(4);
  return d4 == null || d4 >= 2; // holen wir es gleich zurück, war es nur ein Tausch
}

/** Komplette Analyse einer Partie */
export async function analyzeGame(parsed, engine, opts = {}) {
  const evals = await evaluatePositions(parsed, engine, opts);
  const sum = summarize(parsed, evals);
  return { v: ACCURACY_VERSION, depth: opts.depth || 12, evals, ...sum };
}

/**
 * Rätsel aus meinen Fehlern. Für jeden Fehler/Patzer von mir:
 *  - Die drei besten Züge der Stellung vor dem Fehler (gleichwertige Züge zählen als richtig)
 *  - "Gegner am Zug"-Test: droht der Gegner etwas? -> Verteidigung, sonst Angriff
 */
export async function buildPuzzles(game, parsed, analysis, engine, { depth = 12, max = 6 } = {}) {
  const { fens, moves } = parsed;
  const cands = [];
  analysis.moves.forEach((m, i) => {
    if (moves[i].color !== game.color) return;
    if (m.cls !== 'mistake' && m.cls !== 'blunder') return;
    const wb = winPct(analysis.evals[i].s);
    const mine = game.color === 'w' ? wb : 100 - wb;
    if (mine < 20) return; // war vorher schon verloren – nichts zu finden
    cands.push({ i, loss: m.loss });
  });
  cands.sort((a, b) => b.loss - a.loss);
  const puzzles = [];
  for (const { i, loss } of cands.slice(0, max)) {
    const fen = fens[i];
    const lines = await engine.analyze(fen, { depth, multipv: 3 });
    if (!lines.length || !lines[0].pv?.length) continue;
    const val = (l) => winPct(l.mate != null ? Math.sign(l.mate) * (MATE - Math.abs(l.mate)) : l.cp);
    const bestW = val(lines[0]);
    const accepted = lines.filter((l) => l.pv?.length && val(l) >= bestW - 4).map((l) => l.pv[0]);
    if (accepted.includes(moves[i].uci)) continue; // eigener Zug war okay
    const best = lines[0];
    const chess = new Chess(fen);
    let type = 'attack'; let threat = null;
    if (chess.inCheck()) {
      type = 'defense';
    } else {
      const nf = swapTurn(fen);
      try {
        const nl = (await engine.analyze(nf, { depth, multipv: 1 }))[0];
        const oppW = val(nl); // aus Sicht des Gegners (er ist am Zug)
        const meAfter = 100 - oppW;
        const bestMates = best.mate != null && best.mate > 0;
        // gewinnt der beste Zug Material? (mein Zug, Antwort, mein Zug nachspielen)
        const r = playLine(fen, best.pv, 3);
        const m0 = material(fen); const m1 = material(r.fen);
        const gain = (side) => (side === 'w' ? (m1.w - m1.b) - (m0.w - m0.b) : (m1.b - m1.w) - (m0.b - m0.w));
        const winsMaterial = r.plies >= 1 && gain(game.color) >= 2;
        if (bestW - meAfter >= 12 && !bestMates && !winsMaterial) {
          type = 'defense';
          const t = nl.pv?.[0];
          if (t) {
            const tc = new Chess(nf);
            try { threat = { uci: t, san: tc.move({ from: t.slice(0, 2), to: t.slice(2, 4), promotion: t[4] }).san, mate: nl.mate != null && nl.mate > 0 ? nl.mate : null }; } catch {}
          }
        }
      } catch {}
    }
    puzzles.push({
      id: `${game.id}:${i}`,
      gameId: game.id, ply: i, fen,
      side: game.color, type, threat,
      best: best.pv[0], accepted,
      line: lineToSan(fen, best.pv, 6),
      mateIn: best.mate != null && best.mate > 0 ? best.mate : null,
      myMove: moves[i].san, myCls: analysis.moves[i].cls, loss,
      date: game.end, opp: game.opp,
      box: 0, due: 0, streak: 0, attempts: 0, solved: 0, last: null,
    });
  }
  return puzzles;
}

/**
 * Trophäen eines Spielers aus einer fertigen Analyse.
 * - brilliant: wie in der Zugbewertung (Opfer, bester Zug, steht danach gut)
 * - great ("Großartig"): bester Zug, bei dem man vorher höchstens leicht besser stand (≤ 55 %)
 *   und die Stellung danach deutlich besser bewertet wird (+10 Prozentpunkte). Das ist oft ein
 *   Zug, dessen Stärke man auf den ersten Blick nicht sieht (Taktik, Gegenangriff).
 * Der Partiebeginn ist immer die Grundstellung, daher zieht Weiß bei geraden Indizes.
 */
export function findTrophies(analysis, color) {
  const out = [];
  analysis.moves.forEach((m, i) => {
    if ((i % 2 === 0 ? 'w' : 'b') !== color) return;
    if (m.cls === 'brilliant') { out.push({ ply: i + 1, type: 'brilliant' }); return; }
    if (m.cls !== 'best') return;
    const wb = winPct(analysis.evals[i].s); const wa = winPct(analysis.evals[i + 1].s);
    const before = color === 'w' ? wb : 100 - wb; const after = color === 'w' ? wa : 100 - wa;
    if (before <= 55 && after - before >= 10) out.push({ ply: i + 1, type: 'great' });
  });
  return out;
}
