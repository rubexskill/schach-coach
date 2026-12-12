// Eröffnungsbaum aus den eigenen Partien (reine Rechenfunktionen, ohne Oberfläche – gut testbar).
// Je Partie wird EINMAL ein kleiner Datensatz gespeichert (Store „openings“): die ersten Züge, Ergebnis und die Genauigkeit.
// Der Baum wird daraus in Millisekunden gebaut, auch bei 900+ Partien.
import { Chess } from '../../vendor/chess.js';
import { fmtSan } from '../util.js';

export const MAX_PLY = 24; // 12 Züge je Seite
export const REC_VERSION = 1;

/** Erste Züge direkt aus der PGN lesen (ohne die ganze Partie zu parsen – schnell) */
export function openingMoves(pgn, maxPlies = MAX_PLY) {
  if (/\[FEN\s+"/.test(pgn) || /\[Variant\s+"(?!Standard|Chess")/i.test(pgn)) return { ucis: [], sans: [], ok: false };
  let body = pgn.replace(/\[[^\]]*\]\s*/g, ' ').replace(/\{[^}]*\}/g, ' ').replace(/\([^)]*\)/g, ' ').replace(/\$\d+/g, ' ');
  const tokens = body.split(/\s+/).map((t) => t.replace(/^\d+\.+/, '')).filter((t) => t && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t) && !/^\d+\.+$/.test(t));
  const c = new Chess();
  const ucis = []; const sans = [];
  for (const t of tokens) {
    if (ucis.length >= maxPlies) break;
    try {
      const m = c.move(t);
      ucis.push(m.from + m.to + (m.promotion || '')); sans.push(m.san);
    } catch { return { ucis, sans, ok: ucis.length > 0 }; }
  }
  return { ucis, sans, ok: ucis.length > 0 };
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

/**
 * Datensatz für eine Partie (analysis optional).
 * acc: Genauigkeit meiner Züge in den ersten Zügen, firstErr: erster eigener Fehler/Patzer (Halbzug-Nr.) oder -1
 */
export function makeRecord(game, analysis = null) {
  const om = openingMoves(game.pgn);
  const me = game.color;
  const rec = {
    id: game.id, ok: om.ok, color: me, mode: game.mode, result: game.result, end: game.end, opp: game.opp,
    ucis: om.ucis, sans: om.sans, an: false, v: REC_VERSION, oacc: null, firstErr: -1, errCls: null, loss: 0,
  };
  if (analysis?.moves?.length) {
    rec.an = true; rec.av = analysis.v;
    const accs = [];
    for (let i = 0; i < Math.min(om.ucis.length, analysis.moves.length); i++) {
      const isMine = (i % 2 === 0) === (me === 'w');
      if (!isMine) continue;
      const m = analysis.moves[i];
      if (m.cls !== 'forced') accs.push(m.acc);
      if (rec.firstErr < 0 && (m.cls === 'mistake' || m.cls === 'blunder')) { rec.firstErr = i; rec.errCls = m.cls; rec.loss = m.loss; }
    }
    rec.oacc = accs.length ? +mean(accs).toFixed(1) : null;
  }
  return rec;
}

const newNode = (uci = null, san = null, ply = -1) => ({ uci, san, ply, n: 0, w: 0, d: 0, l: 0, accSum: 0, accN: 0, errN: 0, errs: {}, ch: new Map() });

/** Punkte: Sieg 1, Remis ½, Niederlage 0 (in Prozent der Partien) */
export const scoreOf = (n) => (n.n ? (n.w + n.d / 2) / n.n : 0);
export const accOf = (n) => (n.accN ? n.accSum / n.accN : null);

/** Eröffnungsbaum für eine Farbe (und optional eine Spielart) */
export function buildTree(records, { color, mode = 'all' } = {}) {
  const root = newNode();
  root.color = color;
  for (const r of records) {
    if (!r.ok || r.color !== color || (mode !== 'all' && r.mode !== mode)) continue;
    let node = root;
    root.n++; tally(root, r);
    for (let p = 0; p < r.ucis.length; p++) {
      if (p === r.firstErr) { node.errN++; const s = r.sans[p]; node.errs[s] = (node.errs[s] || 0) + 1; }
      let ch = node.ch.get(r.ucis[p]);
      if (!ch) { ch = newNode(r.ucis[p], r.sans[p], p); node.ch.set(r.ucis[p], ch); }
      ch.n++; tally(ch, r);
      node = ch;
    }
  }
  return root;
}
function tally(node, r) {
  if (r.result === 'win') node.w++; else if (r.result === 'loss') node.l++; else node.d++;
  if (r.oacc != null) { node.accSum += r.oacc; node.accN++; }
}

/** Kinder eines Knotens, häufigste zuerst */
export const children = (node) => [...node.ch.values()].sort((a, b) => b.n - a.n || a.uci.localeCompare(b.uci));
/** Wer zieht NACH diesem Knoten? (Wurzel = Weiß) */
export const turnAfter = (node) => (node.ply + 1) % 2 === 0 ? 'w' : 'b';
const isMyTurnAfter = (node, color) => turnAfter(node) === color;

/** Zugfolge als Text: „1.e4 c6 2.d4 d5“ */
export const pathText = (sans, german = true) => pathTextFrom(sans, 0, german);
/** Beginnt die Folge mit einem Schwarz-Zug (z. B. wenn man in der Mitte einsteigt)? */
export function pathTextFrom(sans, startPly = 0, german = true) {
  const out = [];
  sans.forEach((s, i) => {
    const ply = startPly + i; const mv = fmtSan(s, german);
    if (ply % 2 === 0) out.push(`${ply / 2 + 1}.${mv}`);
    else out.push(i === 0 ? `${(ply + 1) / 2}…${mv}` : mv);
  });
  return out.join(' ');
}

export function sansOf(root, uciPath) {
  const out = []; let node = root;
  for (const u of uciPath) { node = node.ch.get(u); if (!node) break; out.push(node.san); }
  return out;
}

/**
 * „Deine häufigsten Probleme“: Stellungen, in denen DU am Zug bist (der Gegner hat gerade gezogen),
 * die oft vorkommen und in denen du schlecht abschneidest oder oft den ersten Fehler machst.
 * Es wird jeweils die kürzeste (allgemeinste) Stellung eines Zweigs genommen.
 */
export function findProblems(root, color, { minGames = 3, max = 6 } = {}) {
  const found = [];
  const judge = (n) => {
    if (n.n < minGames) return null;
    const score = scoreOf(n); const errRate = n.errN / n.n;
    const lossy = score <= 0.4 && n.l >= 2; const errs = n.errN >= 2 && errRate >= 0.3;
    return lossy || errs ? { lossy, errs, score, errRate } : null;
  };
  /** so weit verfeinern, wie fast alle dieser Partien denselben Weg gehen und es dort immer noch schlecht läuft */
  const refine = (node, path) => {
    let cur = node; let p = path; let j = judge(cur);
    for (;;) {
      if (cur.errN >= 2 && cur.errRate >= 0.3) break; // der Fehler passiert genau hier
      if (cur.ply >= MAX_PLY - 3) break;
      let bestKid = null; let bestPath = null;
      for (const m of children(cur)) for (const o of children(m)) {
        if (o.n >= Math.max(minGames, Math.ceil(cur.n * 0.6)) && judge(o) && (!bestKid || o.n > bestKid.n)) { bestKid = o; bestPath = [...p, m.uci, o.uci]; }
      }
      if (!bestKid) break;
      cur = bestKid; p = bestPath; j = judge(cur);
    }
    return { cur, p, j };
  };
  const walk = (node, path) => {
    for (const ch of children(node)) {
      const p = [...path, ch.uci];
      if (isMyTurnAfter(ch, color) && judge(ch)) {
        const r = refine(ch, p);
        const n = r.cur;
        const my = children(n);
        const worst = Object.entries(n.errs).sort((a, b) => b[1] - a[1])[0] || null;
        found.push({ path: r.p, node: n, n: n.n, w: n.w, d: n.d, l: n.l, score: r.j.score, errN: n.errN, errRate: r.j.errRate, kind: r.j.errs && !r.j.lossy ? 'err' : r.j.lossy ? 'loss' : 'err', mostPlayed: my[0] || null, worstMove: worst ? { san: worst[0], n: worst[1] } : null, ply: n.ply, damage: n.n * (0.5 - r.j.score) + n.errN });
        continue; // dieser Zweig ist abgehakt
      }
      if (ch.ply < MAX_PLY - 2 && ch.n >= minGames) walk(ch, p);
    }
  };
  walk(root, []);
  // gleiche Stellung nicht doppelt
  const seen = new Set();
  return found.sort((a, b) => b.damage - a.damage).filter((f) => { const k = f.path.join(','); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, max);
}

// ---- System-Vergleich (lohnt sich London / Caro-Kann?) ----
/** Name der Eröffnung, die ICH gespielt habe (gruppiert nach meinen ersten Zügen) */
export function systemOf(r) {
  const s = r.sans; if (!s.length) return null;
  if (r.color === 'w') {
    const mine = s.filter((_, i) => i % 2 === 0).slice(0, 5);
    if (mine[0] === 'd4' && mine.includes('Bf4')) return { id: 'london', name: 'London-System' };
    if (mine[0] === 'd4') return { id: 'd4', name: '1.d4 (ohne London)' };
    if (mine[0] === 'e4') return { id: 'e4', name: '1.e4' };
    if (mine[0] === 'Nf3') return { id: 'nf3', name: '1.Sf3' };
    if (mine[0] === 'c4') return { id: 'c4', name: 'Englisch (1.c4)' };
    return { id: 'other', name: 'Andere' };
  }
  const first = s[0]; const reply = s[1];
  if (first === 'e4') {
    if (reply === 'c6') return { id: 'caro', name: 'Caro-Kann (gegen 1.e4)' };
    if (reply === 'e5') return { id: 'e5', name: '1…e5 (gegen 1.e4)' };
    if (reply === 'e6') return { id: 'fr', name: 'Französisch (1…e6)' };
    if (reply === 'c5') return { id: 'sic', name: 'Sizilianisch (1…c5)' };
    return { id: 'e4o', name: 'Andere gegen 1.e4' };
  }
  if (first === 'd4') {
    if (reply === 'd5') return { id: 'd4d5', name: '1…d5 (gegen 1.d4)' };
    if (reply === 'Nf6') return { id: 'd4nf6', name: '1…Sf6 (gegen 1.d4)' };
    return { id: 'd4o', name: 'Andere gegen 1.d4' };
  }
  return { id: 'o', name: 'Andere (gegen 1.' + fmtSan(first, true) + ')' };
}

/** Tabelle: je System Partien, Ergebnis, Punkte, Genauigkeit */
export function systemTable(records, { color, mode = 'all' } = {}) {
  const map = new Map();
  for (const r of records) {
    if (!r.ok || r.color !== color || (mode !== 'all' && r.mode !== mode)) continue;
    const s = systemOf(r); if (!s) continue;
    const e = map.get(s.id) || { ...s, n: 0, w: 0, d: 0, l: 0, accSum: 0, accN: 0 };
    e.n++; tally(e, r); map.set(s.id, e);
  }
  const all = [...map.values()].map((e) => ({ ...e, score: scoreOf(e), acc: accOf(e) })).sort((a, b) => b.n - a.n);
  const total = all.reduce((a, e) => ({ n: a.n + e.n, pts: a.pts + e.w + e.d / 2 }), { n: 0, pts: 0 });
  return { rows: all, total: total.n, avg: total.n ? total.pts / total.n : 0 };
}

/**
 * Ehrliche Einschätzung für mein System (London bzw. Caro-Kann) aus meinen Ergebnissen.
 * Gibt Text-Bausteine zurück; Fazit nur bei genug Partien (sonst ausdrücklich „zu wenig Daten“).
 */
export function assess(table, systemId, systemName) {
  const mine = table.rows.find((r) => r.id === systemId);
  const pct = (x) => Math.round(x * 100);
  if (!mine || mine.n < 1) return { level: 'none', text: `Mit dem ${systemName} gibt es noch keine Partien in dieser Auswahl.`, better: null };
  const others = table.rows.filter((r) => r.id !== systemId && r.n >= 8 && r.score >= mine.score + 0.10).sort((a, b) => b.score - a.score);
  const better = others[0] || null;
  const small = mine.n < 20;
  let level; let text;
  if (mine.score >= 0.52) { level = 'good'; text = `${systemName}: ${pct(mine.score)} % der möglichen Punkte aus ${mine.n} Partien – das läuft gut. Weiter so.`; }
  else if (mine.score >= 0.45) { level = 'ok'; text = `${systemName}: ${pct(mine.score)} % der Punkte aus ${mine.n} Partien – im Rahmen. Der Gegner ist auf deinem Niveau, da ist ca. 50 % normal.`; }
  else { level = 'weak'; text = `${systemName}: nur ${pct(mine.score)} % der Punkte aus ${mine.n} Partien. Das liegt eher an Fehlern in den Linien als am System selbst – übe die häufigsten Linien im Training.`; }
  if (small) text += ' Das sind noch wenige Partien – das Ergebnis kann Zufall sein.';
  if (better) text += ` Auffällig: ${better.name} lief bei dir besser (${pct(better.score)} % aus ${better.n} Partien). Du entscheidest, ob du es ausprobierst.`;
  return { level, text, better, mine };
}
