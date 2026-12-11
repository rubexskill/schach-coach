// Partien von der öffentlichen chess.com-API holen
import { Chess } from '../vendor/chess.js';
import { db, getSettings, getMeta, setMeta } from './db.js';
import { bus } from './util.js';

const API = 'https://api.chess.com/pub/player/';

async function getJson(url, tries = 3) {
  let lastErr;
  for (let i = 0; i < tries; i++) {
    try {
      const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (r.status === 429) { await new Promise((s) => setTimeout(s, 1500 * (i + 1))); continue; }
      if (!r.ok) throw new Error(`chess.com antwortet mit Status ${r.status}`);
      return await r.json();
    } catch (e) {
      lastErr = e;
      await new Promise((s) => setTimeout(s, 600 * (i + 1)));
    }
  }
  throw lastErr;
}

/** Spielart bestimmen: nur Bullet 1 Min, Blitz 3, Blitz 5 */
export function modeOf(raw) {
  if (raw.rules !== 'chess') return null;
  const base = parseInt(String(raw.time_control).split('+')[0], 10);
  if (raw.time_class === 'bullet' && base === 60) return 'bullet';
  if (raw.time_class === 'blitz' && base === 180) return 'blitz3';
  if (raw.time_class === 'blitz' && base === 300) return 'blitz5';
  return null;
}

const LOSS_CODES = new Set(['checkmated', 'timeout', 'resigned', 'abandoned', 'lose', 'kingofthehill', 'threecheck', 'bughousepartnerlose']);
const REASON = {
  checkmated: 'Matt', timeout: 'Zeit', resigned: 'Aufgabe', abandoned: 'Verlassen',
  agreed: 'Remis', repetition: 'Remis (Wiederholung)', stalemate: 'Patt', insufficient: 'Remis (Material)',
  '50move': 'Remis (50 Züge)', timevsinsufficient: 'Remis (Zeit/Material)',
};

const WORDS = [[/Defense/g, 'Verteidigung'], [/Opening/g, 'Eröffnung'], [/Variation/g, 'Variante'], [/Attack/g, 'Angriff'],
  [/Game/g, 'Partie'], [/Kings/g, 'Königs'], [/Queens/g, 'Damen'], [/Pawn/g, 'Bauern'], [/Knight/g, 'Springer'], [/Bishop/g, 'Läufer'],
  [/Gambit/g, 'Gambit'], [/Accepted/g, 'angenommen'], [/Declined/g, 'abgelehnt']];
export function openingName(url) {
  if (!url) return '';
  let slug = decodeURIComponent(url.split('/').pop());
  const parts = slug.split('-');
  const cut = parts.findIndex((p) => /^\d+\.{0,3}/.test(p) && /\d/.test(p));
  let name = (cut > 0 ? parts.slice(0, cut) : parts).join(' ');
  for (const [re, to] of WORDS) name = name.replace(re, to);
  return name.trim();
}

export function normalizeGame(raw, user) {
  const mode = modeOf(raw);
  if (!mode || !raw.pgn) return null;
  const me = user.toLowerCase();
  const isWhite = raw.white.username.toLowerCase() === me;
  const isBlack = raw.black.username.toLowerCase() === me;
  if (!isWhite && !isBlack) return null;
  const mine = isWhite ? raw.white : raw.black;
  const opp = isWhite ? raw.black : raw.white;
  let result;
  if (mine.result === 'win') result = 'win';
  else if (LOSS_CODES.has(mine.result)) result = 'loss';
  else result = 'draw';
  const reason = result === 'win' ? REASON[opp.result] || '' : result === 'loss' ? REASON[mine.result] || '' : REASON[mine.result] || 'Remis';
  const id = String(raw.url).split('/').pop();
  return {
    id, url: raw.url, mode, tc: raw.time_control, end: raw.end_time, rated: !!raw.rated,
    color: isWhite ? 'w' : 'b',
    me: mine.username, myRating: mine.rating,
    opp: opp.username, oppRating: opp.rating,
    result, reason,
    opening: openingName(raw.eco),
    pgn: raw.pgn,
    status: 'new', // wird beim Speichern gesetzt: queued | skipped | done | error
  };
}

/** Prüft, ob die PGN lesbar ist, und liefert Züge + Stellungen */
export function parseGame(pgn) {
  const chess = new Chess();
  chess.loadPgn(pgn);
  const hist = chess.history({ verbose: true });
  const fens = [chess.header().FEN || new Chess().fen()];
  const moves = hist.map((m) => {
    fens.push(m.after);
    return { san: m.san, uci: m.from + m.to + (m.promotion || ''), from: m.from, to: m.to, color: m.color, piece: m.piece, captured: m.captured || null, promotion: m.promotion || null };
  });
  const clocks = [...pgn.matchAll(/\[%clk (\d+):(\d+):([\d.]+)\]/g)].map((m) => +m[1] * 3600 + +m[2] * 60 + parseFloat(m[3]));
  return { fens, moves, clocks, final: chess };
}

const monthKey = (url) => url.split('/').slice(-2).join('/'); // "2026/12"

/**
 * Neue Partien laden.
 * - erster Start: die letzten `months` Monate
 * - danach: ab dem zuletzt geladenen Monat
 */
export async function syncGames({ months = 3 } = {}) {
  const settings = await getSettings();
  const user = settings.user.trim();
  bus.emit('sync', { state: 'start' });
  const archives = (await getJson(`${API}${user.toLowerCase()}/games/archives`)).archives || [];
  if (!archives.length) { bus.emit('sync', { state: 'done', added: 0 }); return { added: 0, errors: [] }; }
  const lastMonth = await getMeta('lastMonth');
  const first = !lastMonth;
  let todo = first ? archives.slice(-months) : archives.filter((u) => monthKey(u) >= lastMonth);
  if (!todo.length) todo = archives.slice(-1);
  if (first) await setMeta('oldestMonth', monthKey(todo[0]));

  const known = new Set((await db.getAll('games')).map((g) => g.id));
  const fresh = [];
  const errors = [];
  let i = 0;
  for (const url of todo) {
    bus.emit('sync', { state: 'month', label: monthKey(url), i: ++i, n: todo.length });
    try {
      const { games = [] } = await getJson(url);
      for (const raw of games) {
        const g = normalizeGame(raw, user);
        if (g && !known.has(g.id)) { known.add(g.id); fresh.push(g); }
      }
    } catch (e) {
      errors.push(`${monthKey(url)}: ${e.message}`);
    }
  }
  fresh.sort((a, b) => b.end - a.end);
  fresh.forEach((g, idx) => { g.status = first && idx >= settings.autoLimit ? 'skipped' : 'queued'; });
  if (fresh.length) await db.putMany('games', fresh);
  if (!errors.length) await setMeta('lastMonth', monthKey(archives[archives.length - 1]));
  await setMeta('lastSync', Date.now());
  bus.emit('sync', { state: 'done', added: fresh.length, errors });
  bus.emit('games-changed');
  return { added: fresh.length, errors };
}

/** Ältere Monate nachladen (Knopf „Ältere Partien laden“) */
export async function loadOlder(count = 3) {
  const settings = await getSettings();
  const user = settings.user.trim();
  const archives = (await getJson(`${API}${user.toLowerCase()}/games/archives`)).archives || [];
  let oldest = await getMeta('oldestMonth');
  const idx = oldest ? archives.findIndex((u) => monthKey(u) === oldest) : archives.length;
  const end = idx < 0 ? archives.length : idx;
  const todo = archives.slice(Math.max(0, end - count), end);
  if (!todo.length) return { added: 0, errors: [], done: true };
  bus.emit('sync', { state: 'start' });
  const known = new Set((await db.getAll('games')).map((g) => g.id));
  const fresh = []; const errors = [];
  for (const url of todo.reverse()) {
    bus.emit('sync', { state: 'month', label: monthKey(url), i: 1, n: todo.length });
    try {
      const { games = [] } = await getJson(url);
      for (const raw of games) {
        const g = normalizeGame(raw, user);
        if (g && !known.has(g.id)) { known.add(g.id); g.status = 'skipped'; fresh.push(g); }
      }
    } catch (e) { errors.push(`${monthKey(url)}: ${e.message}`); }
  }
  if (fresh.length) await db.putMany('games', fresh);
  if (!errors.length) await setMeta('oldestMonth', monthKey(archives[Math.max(0, end - count)]));
  bus.emit('sync', { state: 'done', added: fresh.length, errors });
  bus.emit('games-changed');
  return { added: fresh.length, errors, done: end - count <= 0 };
}
