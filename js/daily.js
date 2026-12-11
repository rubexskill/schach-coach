// Tagesrunde der Rätsel: Zeitraum-Filter, Auswahl nach Schwere/Häufigkeit, ohne ähnliche Stellungen.
import { db, getSettings, getMeta, setMeta, saveSettings } from './db.js';

export const MASTER = 3;
export const RANGES = [[7, '7 Tage'], [14, '14 Tage'], [30, '30 Tage'], [0, 'Alle']];
export const DAILY_SIZES = [5, 10, 15, 20, 30];
export const isMastered = (p) => (p.streak || 0) >= MASTER;
export const isDue = (p) => !isMastered(p) && p.due <= Date.now();
/** Schon einmal falsch gelöst und noch nicht wieder sauber: kommt unabhängig vom Alter wieder */
export const isRetry = (p) => !isMastered(p) && (p.attempts || 0) > 0 && (p.streak || 0) === 0;

const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export async function getRange() { return (await getSettings()).puzzleDays ?? 14; }
export async function setRange(days) { await saveSettings({ puzzleDays: days }); }
export async function getDailySize() { return (await getSettings()).dailyCount ?? 10; }
export async function setDailySize(n) { await saveSettings({ dailyCount: n }); }

/** im gewählten Zeitraum (Rätsel nach Datum der Partie) oder ein Wiederholungs-Rätsel */
export function inRange(p, days, now = Date.now()) {
  if (!days) return true;
  return p.date * 1000 >= now - days * 86400000 || isRetry(p);
}

/** Fehlerart: Angriff/Verteidigung + Phase der Partie */
export function kindOf(p) {
  const board = p.fen.split(' ')[0];
  const pieces = [...board].filter((c) => /[nbrqNBRQ]/.test(c)).length;
  const phase = p.ply < 20 && pieces >= 12 ? 'o' : pieces <= 6 ? 'e' : 'm';
  return `${p.type}|${phase}`;
}

const sameSpot = (a, b) => (a.gameId === b.gameId && Math.abs(a.ply - b.ply) <= 6) || a.fen.split(' ')[0] === b.fen.split(' ')[0];

/** Beste Rätsel zuerst: Wiederholungen, dann Patzer vor Fehlern, dann häufige Fehlerarten, dann größerer Verlust. Ähnliche nur einmal. */
export function pickBest(cands, n, pool = cands) {
  const freq = new Map();
  for (const p of pool) freq.set(kindOf(p), (freq.get(kindOf(p)) || 0) + 1);
  const score = (p) => (isRetry(p) ? 100000 : 0) + (p.myCls === 'blunder' ? 10000 : 0) + (freq.get(kindOf(p)) || 0) * 10 + Math.min(9, (p.loss || 0) / 10);
  const sorted = [...cands].sort((a, b) => score(b) - score(a) || b.date - a.date);
  const out = [];
  for (const p of sorted) {
    if (out.length >= n) break;
    if (out.some((q) => sameSpot(p, q))) continue;
    out.push(p);
  }
  // reichen die „verschiedenen“ nicht, mit dem Rest auffüllen
  for (const p of sorted) { if (out.length >= n) break; if (!out.includes(p)) out.push(p); }
  return out;
}

/**
 * Tagesplan: { day, open: [ids], done: [ids] } – bleibt über den Tag stabil, wird bei Bedarf aufgefüllt.
 * Gibt zusätzlich die Rätsel selbst zurück.
 */
export async function getDailyPlan() {
  const [all, size, days] = [await db.getAll('puzzles'), await getDailySize(), await getRange()];
  const byId = new Map(all.map((p) => [p.id, p]));
  const today = dayKey();
  let plan = await getMeta('daily', null);
  if (!plan || plan.day !== today) plan = { day: today, open: [], done: [] };
  const valid = (p) => p && !isMastered(p) && !plan.done.includes(p.id);
  let open = plan.open.filter((id) => valid(byId.get(id)));
  const want = Math.max(0, size - plan.done.length);
  open = open.slice(0, want);
  if (open.length < want) {
    const cands = all.filter((p) => valid(p) && !open.includes(p.id) && isDue(p) && inRange(p, days));
    const chosen = open.map((id) => byId.get(id));
    for (const p of pickBest(cands.filter((c) => !chosen.some((q) => sameSpot(c, q))), want - open.length, cands)) open.push(p.id);
  }
  const next = { day: today, open, done: plan.done };
  if (JSON.stringify(next) !== JSON.stringify(plan) || !(await getMeta('daily', null))) await setMeta('daily', next);
  return { ...next, puzzles: open.map((id) => byId.get(id)).filter(Boolean), all, size, days };
}

/** Rätsel für heute als erledigt markieren (egal ob richtig oder falsch – falsche kommen später wieder) */
export async function markDone(id) {
  const plan = await getMeta('daily', null);
  if (!plan || plan.day !== dayKey()) return;
  if (!plan.done.includes(id)) plan.done.push(id);
  plan.open = plan.open.filter((x) => x !== id);
  await setMeta('daily', plan);
}

export async function openDailyCount() { return (await getDailyPlan()).puzzles.length; }
