// Repertoire: wird automatisch aus Empfehlungen + den häufigsten Gegner-Antworten aus MEINEN Partien gebaut.
// Dazu: Lernfortschritt je Linie (neu / gelernt / sicher) mit Wiederholung und die Tagesrunde.
import { Chess } from '../../vendor/chess.js';
import { getMeta, setMeta, getSettings, saveSettings } from '../db.js';
import { buildTree, children, pathTextFrom } from './tree.js';
import { getBook, bookMove, bookReplies, fen4, SYSTEMS } from './book.js';
import { recommend, explainRec, ideaText } from './recommend.js';

export const MAX_LINE_PLY = 20; // bis zu 10 Züge je Seite
export const MAX_LINES = 60;
export const MAX_ENGINE_POSITIONS = 70;
export const REP_VERSION = 1;
export const REP_INTERVALS = [10 * 60e3, 1 * 864e5, 3 * 864e5, 7 * 864e5];
export const MASTER = 3;
const DAY = 864e5;

export const lineId = (color, ucis) => `${color}:${ucis.join('')}`;

// ---- Einstellung: welches System gehört zu welcher Farbe ----
export async function getSystems() {
  const s = await getSettings();
  return { w: s.repSystem?.w ?? 'london', b: s.repSystem?.b ?? 'caro' };
}
export async function setSystem(color, id) {
  const cur = await getSystems();
  await saveSettings({ repSystem: { ...cur, [color]: id } });
}
export const systemName = (id) => SYSTEMS[id]?.name || 'Eigene Auswahl (nur Stockfish)';

// ---- Repertoire bauen ----
/** o = { color, systemId|null, records, engine, onProgress(i,n,label), shouldStop(), cache, save } */
export async function buildRepertoire({ color, systemId, records, engine, onProgress, shouldStop, cache = true, save = true, maxEngine = MAX_ENGINE_POSITIONS }) {
  const tree = buildTree(records, { color, mode: 'all' });
  const total = tree.n;
  const minOpp = total < 40 ? 1 : 2;
  const book = getBook();
  const frontier = [{ fen: new Chess().fen(), node: tree.n ? tree : null, ucis: [], sans: [], notes: {}, alts: {}, w: total }];
  const leaves = [];
  let engineCalls = 0;
  const pickCache = new Map();
  const mineParity = color === 'w' ? 0 : 1;

  const leaf = (it) => {
    // eine Linie endet immer mit MEINEM Zug
    let { ucis, sans } = it;
    while (ucis.length && (ucis.length - 1) % 2 !== mineParity) { ucis = ucis.slice(0, -1); sans = sans.slice(0, -1); }
    if (ucis.length) leaves.push({ ...it, ucis, sans });
  };

  async function pick(fen, ply) {
    const key = fen4(fen);
    if (pickCache.has(key)) return pickCache.get(key);
    let res = null;
    const bk = systemId ? bookMove(fen, color) : null;
    if (bk && bk.system === systemId) res = { uci: bk.uci, san: bk.san, text: bk.note || ideaText(fen, bk.uci), alts: [], src: 'book' };
    else if (engine && engineCalls < maxEngine) {
      engineCalls++;
      onProgress?.(engineCalls, maxEngine, 'Stockfish berechnet Empfehlungen');
      const rec = await recommend(fen, { engine, systemId, ply, cache });
      if (rec) res = { uci: rec.pick.uci, san: rec.pick.san, text: explainRec(fen, rec, true), alts: rec.alts.map((a) => a.san), src: rec.pick.source };
    }
    pickCache.set(key, res);
    return res;
  }

  while (frontier.length) {
    if (shouldStop?.()) throw new Error('abgebrochen');
    frontier.sort((a, b) => b.w - a.w);
    const it = frontier.shift();
    const ply = it.ucis.length;
    if (ply >= MAX_LINE_PLY || leaves.length + frontier.length >= MAX_LINES) { leaf(it); continue; }
    const turn = it.fen.split(' ')[1];
    if (turn === color) {
      const p = await pick(it.fen, ply);
      if (!p) { leaf(it); continue; }
      const c = new Chess(it.fen);
      try { c.move({ from: p.uci.slice(0, 2), to: p.uci.slice(2, 4), promotion: p.uci[4] }); } catch { leaf(it); continue; }
      const nn = it.node?.ch.get(p.uci) || null;
      frontier.push({ fen: c.fen(), node: nn, ucis: [...it.ucis, p.uci], sans: [...it.sans, p.san], notes: { ...it.notes, [ply]: p.text }, alts: { ...it.alts, [ply]: p.alts }, w: nn?.n ?? it.w });
    } else {
      // Gegner: häufigste Antworten aus meinen Partien, sonst aus den Buch-Linien
      let replies = it.node ? children(it.node).filter((n) => n.n >= minOpp).slice(0, ply < 4 ? 4 : 3).map((n) => ({ uci: n.uci, w: n.n, node: n })) : [];
      if (!replies.length && systemId) replies = bookReplies(it.fen, color).map((u) => ({ uci: u, w: 0, node: null }));
      if (!replies.length) { leaf(it); continue; }
      for (const r of replies) {
        const c = new Chess(it.fen);
        let m; try { m = c.move({ from: r.uci.slice(0, 2), to: r.uci.slice(2, 4), promotion: r.uci[4] }); } catch { continue; }
        frontier.push({ fen: c.fen(), node: r.node, ucis: [...it.ucis, r.uci], sans: [...it.sans, m.san], notes: it.notes, alts: it.alts, w: r.w });
      }
    }
  }

  // Buch-Linien des Systems ergänzen (auch wenn noch keine Partien dazu da sind)
  if (systemId) {
    for (const ln of book.lines.filter((l) => l.system === systemId)) {
      let { ucis, sans } = ln;
      while (ucis.length && (ucis.length - 1) % 2 !== mineParity) { ucis = ucis.slice(0, -1); sans = sans.slice(0, -1); }
      leaves.push({ ucis, sans, notes: ln.notes, alts: {}, w: 0, bookName: ln.name });
    }
  }

  // Duplikate und Teil-Linien entfernen (längste zuerst)
  const kept = [];
  for (const l of leaves.sort((a, b) => b.ucis.length - a.ucis.length)) {
    const s = l.ucis.join(',');
    if (kept.some((k) => k.key === s || k.key.startsWith(s + ','))) continue;
    kept.push({ ...l, key: s });
  }
  const lines = kept.sort((a, b) => b.w - a.w || a.key.localeCompare(b.key)).slice(0, MAX_LINES + 10).map((l) => ({
    id: lineId(color, l.ucis), color, ucis: l.ucis, sans: l.sans, notes: l.notes, alts: l.alts, n: l.w,
    name: l.bookName || pathTextFrom(l.sans.slice(0, 6), 0, false),
  }));
  const rep = { v: REP_VERSION, color, system: systemId, built: Date.now(), games: total, lines, full: !!engine };
  if (save) await setMeta(`rep|${color}`, rep);
  return rep;
}
export const getRepertoire = (color) => getMeta(`rep|${color}`, null);

// ---- Lernfortschritt ----
export const getSrs = () => getMeta('repsrs', {});
export const status = (r) => (!r || !r.attempts ? 'new' : (r.streak || 0) >= MASTER ? 'mastered' : 'learning');
export const STATUS_LABEL = { new: 'Neu', learning: 'Gelernt', mastered: 'Sicher' };
export const isDueRec = (r, now = Date.now()) => !r || !r.attempts || (r.due || 0) <= now;

/** Ergebnis einer Linie eintragen (learn = erstes Kennenlernen mit Hilfe) */
export async function recordResult(id, { clean, learn }) {
  const srs = await getSrs();
  const r = srs[id] || { attempts: 0, streak: 0, fails: 0, due: 0 };
  r.attempts++; r.last = Date.now();
  if (learn) { r.streak = 0; r.due = Date.now() + REP_INTERVALS[0]; }
  else if (clean) { r.streak++; r.due = Date.now() + (r.streak >= MASTER ? 14 * DAY : REP_INTERVALS[Math.min(r.streak, 3)]); }
  else { r.streak = 0; r.fails++; r.due = Date.now() + REP_INTERVALS[0]; }
  srs[id] = r;
  await setMeta('repsrs', srs);
  return r;
}

export function counts(lines, srs) {
  const c = { new: 0, learning: 0, mastered: 0, due: 0, total: lines.length };
  for (const l of lines) { const st = status(srs[l.id]); c[st]++; if (isDueRec(srs[l.id]) && st !== 'mastered') c.due++; }
  return c;
}

// ---- Tagesrunde ----
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const REP_SIZES = [5, 10, 15, 20];
export async function getRepSize() { return (await getSettings()).repDaily ?? 10; }
export async function setRepSize(n) { await saveSettings({ repDaily: n }); }

/** Reihenfolge: falsch gespielte (Wiederholung) → fällige gelernte → neue (häufige zuerst); sichere nur, wenn sie wieder fällig sind */
export function rankLines(lines, srs, now = Date.now()) {
  const pri = (l) => {
    const r = srs[l.id]; const st = status(r);
    if (st === 'mastered') return (r.due || 0) <= now ? 1 : -1;
    if (st === 'learning') return (r.due || 0) <= now ? (r.streak === 0 ? 4 : 3) : -1;
    return 2;
  };
  return lines.map((l) => ({ l, p: pri(l) })).filter((x) => x.p > 0).sort((a, b) => b.p - a.p || b.l.n - a.l.n || a.l.id.localeCompare(b.l.id)).map((x) => x.l);
}

export async function getRepDaily() {
  const reps = (await Promise.all(['w', 'b'].map(getRepertoire))).filter(Boolean);
  const lines = reps.flatMap((r) => r.lines);
  const byId = new Map(lines.map((l) => [l.id, l]));
  const srs = await getSrs(); const size = await getRepSize();
  const today = dayKey();
  let plan = await getMeta('repdaily', null);
  const fresh = !plan;
  if (!plan || plan.day !== today) plan = { day: today, open: [], done: [] };
  const valid = (id) => byId.has(id) && !plan.done.includes(id) && (status(srs[id]) !== 'mastered' || isDueRec(srs[id]));
  let open = plan.open.filter(valid);
  const want = Math.max(0, size - plan.done.length);
  open = open.slice(0, want);
  if (open.length < want) {
    for (const l of rankLines(lines, srs)) { if (open.length >= want) break; if (!open.includes(l.id) && !plan.done.includes(l.id)) open.push(l.id); }
  }
  const next = { day: today, open, done: plan.done };
  if (fresh || JSON.stringify(next) !== JSON.stringify(plan)) await setMeta('repdaily', next);
  return { ...next, lines: open.map((id) => byId.get(id)), all: lines, srs, size };
}
export async function markRepDone(id) {
  const plan = await getMeta('repdaily', null);
  if (!plan || plan.day !== dayKey()) return;
  if (!plan.done.includes(id)) plan.done.push(id);
  plan.open = plan.open.filter((x) => x !== id);
  await setMeta('repdaily', plan);
}
export async function openRepCount() { try { return (await getRepDaily()).lines.length; } catch { return 0; } }
