// Empfehlung: Was soll ich in dieser Stellung spielen? Stockfish (mehrere Varianten) + Buchzug + „passt zum System / leicht zu merken“.
import { Chess } from '../../vendor/chess.js';
import { winPct, normFen } from '../analysis.js';
import { fmtSan } from '../util.js';
import { db } from '../db.js';
import { bookMove, fen4 } from './book.js';

export const REC_DEPTH = 12;
const MATE = 10000;
const lineWin = (l) => (l.mate != null ? (l.mate > 0 ? 100 : 0) : winPct(l.cp ?? 0));
const NAME = { N: 'Springer', B: 'Läufer', R: 'Turm', Q: 'Dame', K: 'König' };
const SYS_SANS = {
  london: new Set(['d4', 'Bf4', 'e3', 'Nf3', 'c3', 'Bd3', 'Nbd2', 'Nd2', 'Ngf3', 'h3', 'Bg3', 'Bh2', 'O-O', 'Be2', 'Bxd6', 'Bxb8']),
  caro: new Set(['c6', 'd5', 'Bf5', 'e6', 'Nf6', 'Nd7', 'Bg6', 'Bh7', 'h6', 'Be7', 'Nbd7', 'Bd6', 'Nc6', 'O-O', 'c5', 'Bg4', 'Ne7', 'Qb6', 'Bxd3', 'Qxd3', 'dxe4', 'cxd5', 'Qxd6']),
};

/** Wie gut passt ein Zug zum gewählten System und ist er leicht zu merken? (höher = besser) */
export function fitScore(san, ply, systemId) {
  let s = 0;
  if (systemId && SYS_SANS[systemId]?.has(san.replace(/[+#]/, ''))) s += 3;
  if (/^O-O/.test(san)) s += 1;
  if (/^[NB]/.test(san) && ply < 14) s += 1; // Figur entwickeln
  if (/^Q/.test(san) && ply < 12) s -= 2; // frühe Damenzüge sind schwerer zu spielen
  if (/^[ah][3-6]$/.test(san) && ply < 10 && !(systemId === 'london' && san === 'h3')) s -= 1;
  if (/^K/.test(san) && !/^O-O/.test(san)) s -= 2;
  return s;
}

/** Stockfish-Linien für die Stellung (mit Zwischenspeicher): [{ uci, san, win, cp, mate, pv[] }] – Sicht des Ziehenden */
export async function engineLines(fen, engine, { depth = REC_DEPTH, multipv = 3, cache = true } = {}) {
  const key = `rec|${fen4(fen)}|${depth}|${multipv}`;
  if (cache) { const hit = (await db.get('cache', key))?.v; if (hit) return hit; }
  const raw = await engine.analyze(fen, { depth, multipv });
  const lines = raw.map((l) => {
    const c = new Chess(fen);
    let san;
    try { const m = c.move({ from: l.pv[0].slice(0, 2), to: l.pv[0].slice(2, 4), promotion: l.pv[0][4] }); san = m.san; } catch { return null; }
    return { uci: l.pv[0], san, win: lineWin(l), cp: l.cp, mate: l.mate, pv: l.pv.slice(0, 5) };
  }).filter(Boolean);
  if (cache && lines.length) await db.put('cache', { k: key, v: lines });
  return lines;
}

/** Bewertung eines bestimmten Zugs (Gewinnchance des Ziehenden), falls er nicht unter den Linien ist */
async function evalMove(fen, uci, engine, depth, cache = true) {
  const c = new Chess(fen);
  const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  if (c.isCheckmate()) return { san: m.san, win: 100, cp: MATE, mate: 1 };
  if (c.isDraw() || c.isStalemate()) return { san: m.san, win: 50, cp: 0, mate: null };
  const after = await engineLines(c.fen(), engine, { depth, multipv: 1, cache });
  return { san: m.san, win: after[0] ? 100 - after[0].win : 50, cp: after[0]?.cp != null ? -after[0].cp : null, mate: after[0]?.mate != null ? -after[0].mate : null };
}

/**
 * Empfehlung für den Spieler am Zug.
 * Auswahl: Buchzug (wenn höchstens 7 Punkte Gewinnchance schlechter als der beste) → sonst unter den Zügen
 * mit höchstens 4 Punkten Verlust der, der am besten zum System passt → sonst der beste Engine-Zug.
 * @returns {{ fen4, color, best, pick:{uci,san,win,source,note}, alts:[{uci,san,win}], cands }}
 */
export async function recommend(fen, { engine, systemId = null, ply = 0, depth = REC_DEPTH, cache = true } = {}) {
  const color = fen.split(' ')[1];
  const cands = await engineLines(fen, engine, { depth, multipv: 3, cache });
  if (!cands.length) return null;
  const best = cands[0];
  let pick = null;
  const book = systemId ? bookMove(fen, color) : null;
  if (book) {
    let bc = cands.find((c) => c.uci === book.uci);
    if (!bc) { try { const e = await evalMove(fen, book.uci, engine, depth, cache); bc = { uci: book.uci, ...e, pv: [] }; cands.push(bc); } catch {} }
    if (bc && best.win - bc.win <= 7) pick = { ...bc, source: 'book', note: book.note };
  }
  if (!pick) {
    const good = cands.filter((c) => best.win - c.win <= 4);
    good.sort((a, b) => (fitScore(b.san, ply, systemId) - fitScore(a.san, ply, systemId)) || (b.win - a.win));
    const c = good[0] || best;
    pick = { ...c, source: c === best ? 'engine' : 'fit', note: '' };
  }
  const alts = cands.filter((c) => c.uci !== pick.uci && best.win - c.win <= 6).slice(0, 2).map(({ uci, san, win }) => ({ uci, san, win }));
  return { fen4: fen4(fen), color, best: { uci: best.uci, san: best.san, win: best.win }, pick, alts, cands };
}

/** Kurze Erklärung für einen Zug (Idee), falls kein Buchtext da ist */
export function ideaText(fen, uci) {
  const c = new Chess(fen);
  let m;
  try { m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return ''; }
  const homeRank = m.color === 'w' ? '1' : '8';
  const parts = [];
  if (m.captured) parts.push(`Schlägt ${m.captured === 'p' ? 'einen Bauern' : 'den ' + NAME[m.captured.toUpperCase()]}.`);
  if (/^O-O/.test(m.san)) parts.push('Rochade: Der König kommt in Sicherheit und der Turm ins Spiel.');
  else if (m.piece === 'n' || m.piece === 'b') {
    if (m.from[1] === homeRank) parts.push(`Entwickelt den ${NAME[m.piece.toUpperCase()]} – Figuren früh ins Spiel zu bringen ist das wichtigste Ziel in der Eröffnung.`);
    else parts.push(`Bringt den ${NAME[m.piece.toUpperCase()]} auf ein besseres Feld.`);
  } else if (m.piece === 'p') {
    if ('de'.includes(m.to[0]) && !m.captured) parts.push('Ein Zentrumsbauer: Er nimmt Raum in der Mitte und öffnet Wege für die Figuren.');
    else if (!m.captured) parts.push('Ein ruhiger Bauernzug, der die Stellung stützt.');
  } else if (m.piece === 'q') parts.push('Die Dame greift an oder sichert etwas – spiele sie in der Eröffnung nicht zu früh heraus.');
  else if (m.piece === 'r') parts.push('Der Turm geht auf eine bessere Linie.');
  else if (m.piece === 'k') parts.push('Der König zieht – nur gut, wenn es einen klaren Grund gibt.');
  if (/\+/.test(m.san)) parts.push('Mit Schach.');
  return parts.join(' ');
}

export function evalWords(win) {
  if (win >= 70) return 'Du stehst nach diesem Zug klar besser.';
  if (win >= 57) return 'Du stehst nach diesem Zug etwas besser.';
  if (win >= 43) return 'Die Stellung bleibt ausgeglichen – genau richtig für die Eröffnung.';
  if (win >= 30) return 'Die Stellung ist etwas schwieriger, aber gut zu halten.';
  return 'Hier musst du aufpassen – die Stellung ist schwierig.';
}

/** Vollständige Begründung (deutsch, einfach): Buchtext oder Idee + Bewertung + Alternativen */
export function explainRec(fen, rec, german = true) {
  const p = rec.pick;
  const parts = [];
  parts.push(p.note || ideaText(fen, p.uci));
  parts.push(evalWords(p.win));
  if (p.source === 'book') parts.push('Das ist ein Zug aus deinem Repertoire (Stockfish findet ihn ebenfalls gut).');
  else if (p.source === 'fit') parts.push(`Stockfish würde ${fmtSan(rec.best.san, german)} minimal bevorzugen, aber dieser Zug passt besser zu deinem System und ist leichter zu merken.`);
  if (rec.alts.length) parts.push(`Fast gleich gut: ${rec.alts.map((a) => fmtSan(a.san, german)).join(', ')}.`);
  return parts.filter(Boolean).join(' ');
}
