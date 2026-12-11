// Trophäen: alle brillanten (und optional großartigen) Züge aus analysierten Partien
import { h, clear, fmtDate, fmtSan, MODE_LABEL, bus } from '../util.js';
import { db, getSettings, getMeta, setMeta } from '../db.js';
import { parseGame } from '../chesscom.js';
import { findTrophies } from '../analysis.js';
import { Board } from '../board.js';
import { openGame } from './game.js';
import { explainBrilliant } from '../explain.js';

let withGreat = false;
const idOf = (g, t) => `${g.id}:${t.ply}`;

/** Ältere Analysen ohne Trophäen-Feld einmalig nachrechnen und speichern */
async function ensureTrophies(games) {
  for (const g of games) {
    if (g.status === 'done' && !g.trophies) {
      const a = await db.get('analyses', g.id);
      g.trophies = a ? findTrophies(a, g.color) : [];
      await db.put('games', g);
    }
  }
  return games;
}

export async function unseenTrophyCount() {
  const seen = new Set(await getMeta('seenTrophies', []));
  let n = 0;
  for (const g of await db.getAll('games')) for (const t of g.trophies || []) if (t.type === 'brilliant' && !seen.has(idOf(g, t))) n++;
  return n;
}

export async function renderTrophies(root) {
  const settings = await getSettings();
  const games = await ensureTrophies((await db.getAll('games')).sort((a, b) => b.end - a.end));
  const seen = new Set(await getMeta('seenTrophies', []));
  const all = [];
  for (const g of games) for (const t of g.trophies || []) all.push({ g, t });
  all.sort((a, b) => b.g.end - a.g.end || b.t.ply - a.t.ply);
  const brill = all.filter((x) => x.t.type === 'brilliant');
  const great = all.filter((x) => x.t.type === 'great');
  const list = withGreat ? all : brill;

  clear(root);
  root.append(h('div', { class: 'page-title' }, 'Trophäen'));
  root.append(h('div', { class: 'trophy-head' },
    h('div', { class: 'trophy-count' }, h('b', { id: 'trophy-count' }, brill.length), h('span', {}, brill.length === 1 ? ' brillanter Zug' : ' brillante Züge')),
    h('div', { class: 'muted', style: { fontSize: '14px' } }, withGreat ? `+ ${great.length} großartige` : 'Deine besten Momente aus allen analysierten Partien')));
  root.append(h('label', { class: 'switch', id: 'sw-great' },
    h('input', { type: 'checkbox', checked: withGreat, onchange: (e) => { withGreat = e.target.checked; renderTrophies(root); } }),
    h('span', { class: 'sw-ui' }), h('span', {}, 'Auch „Großartige“ Züge zeigen'),
    h('small', {}, 'Bester Zug, nach dem die Stellung deutlich besser bewertet wird (Taktik oder Gegenangriff).')));

  if (!list.length) {
    root.append(h('div', { class: 'empty' }, h('b', {}, 'Noch keine Trophäe'),
      'Ein brillanter Zug ist ein starkes Opfer, das sich lohnt. Die sind selten. Sobald dir einer gelingt und die Partie analysiert ist, erscheint er hier.'));
    return;
  }

  const grid = h('div', { class: 'trophy-grid' });
  const analyses = new Map();
  const fresh = [];
  for (const { g, t } of list) {
    const id = idOf(g, t);
    const isNew = !seen.has(id);
    if (isNew) fresh.push(id);
    let parsed; try { parsed = parseGame(g.pgn); } catch { continue; }
    const mv = parsed.moves[t.ply - 1];
    if (!mv) continue;
    let why = null;
    if (t.type === 'brilliant') {
      if (!analyses.has(g.id)) analyses.set(g.id, await db.get('analyses', g.id));
      const an = analyses.get(g.id);
      try { if (an) why = explainBrilliant({ fens: parsed.fens, moves: parsed.moves, analysis: an, i: t.ply - 1, mine: true }); } catch {}
    }
    const mini = new Board({ orientation: g.color, coords: false });
    mini.setFen(parsed.fens[t.ply - 1], { animate: false });
    mini.setState({ arrows: [{ from: mv.from, to: mv.to, color: t.type === 'brilliant' ? '#1bb5ab' : '#5aa7e0' }] });
    const num = Math.floor((t.ply - 1) / 2) + 1 + (mv.color === 'w' ? '.' : '...');
    const kind = t.type === 'brilliant' ? 'brilliant' : 'great';
    const card = h('button', { class: `trophy ${kind}${isNew ? ' new' : ''}`, dataset: { id }, onclick: () => openGame(g.id, { ply: t.ply }) },
      h('div', { class: 'mini' }, mini.el, h('span', { class: 'tbadge ' + kind }, kind === 'brilliant' ? '!!' : '!'), isNew ? h('span', { class: 'newtag' }, 'NEU') : null),
      h('div', { class: 'tinfo' },
        h('b', {}, `${num} ${fmtSan(mv.san, settings.german)}`),
        h('span', {}, kind === 'brilliant' ? 'Brillant' : 'Großartig'),
        h('small', {}, `${fmtDate(g.end, true)} · ${g.opp}`),
        h('small', {}, MODE_LABEL[g.mode]),
        why ? h('p', { class: 'why-short' }, why.short) : null));
    grid.append(card);
  }
  root.append(grid);

  // erst nach dem Zeichnen als gesehen markieren: beim nächsten Besuch ohne Animation
  const brilliantFresh = fresh.filter((id) => brill.some((x) => idOf(x.g, x.t) === id));
  if (fresh.length) {
    await setMeta('seenTrophies', [...seen, ...fresh]);
    if (brilliantFresh.length) bus.emit('trophies-seen');
  }
}
