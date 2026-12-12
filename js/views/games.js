import { h, bus, fmtDay, MODE_LABEL, MODES, clear } from '../util.js';
import { db } from '../db.js';
import { ICON } from '../icons.js';
import { openGame } from './game.js';
import { progress, enqueue } from '../queue.js';
import { emptyState } from '../ui.js';

let filter = 'all';
let shown = 80;

const RES = { win: ['+', 'Sieg'], loss: ['−', 'Niederlage'], draw: ['=', 'Remis'] };

export async function renderGames(root) {
  const games = (await db.getAll('games')).sort((a, b) => b.end - a.end);
  clear(root);
  root.append(h('div', { class: 'page-title' }, 'Partien',
    h('button', { class: 'btn small', id: 'btn-sync', 'aria-label': 'Partien neu laden', onclick: () => window.__syncAndAnalyze({ manual: true }), html: ICON.refresh + '<span>Neu laden</span>' })));

  const chips = h('div', { class: 'chips' });
  [['all', 'Alle'], ...MODES.map((m) => [m, MODE_LABEL[m]])].forEach(([k, label]) => {
    const n = k === 'all' ? games.length : games.filter((g) => g.mode === k).length;
    chips.append(h('button', { class: 'chip' + (filter === k ? ' active' : ''), dataset: { filter: k }, onclick: () => { filter = k; shown = 80; renderGames(root); } }, `${label} · ${n}`));
  });
  root.append(chips);

  const list = games.filter((g) => filter === 'all' || g.mode === filter);
  if (!games.length) {
    root.append(emptyState({ icon: ICON.games, title: 'Noch keine Partien', text: 'Deine Partien werden von chess.com geladen.', action: { label: 'Neu laden', id: 'btn-empty-sync', onclick: () => window.__syncAndAnalyze({ manual: true }) } }));
    return;
  }
  if (!list.length) { root.append(emptyState({ icon: ICON.games, title: 'Keine Partien', text: 'In dieser Spielart gibt es noch keine.' })); return; }

  const wins = list.filter((g) => g.result === 'win').length; const losses = list.filter((g) => g.result === 'loss').length;
  const accs = list.filter((g) => g.accMe != null).map((g) => g.accMe);
  const avg = accs.length ? Math.round(accs.reduce((a, b) => a + b, 0) / accs.length) : null;
  root.append(h('div', { class: 'tile-row' },
    h('div', { class: 'tile' }, h('b', {}, `${wins}/${list.length - wins - losses}/${losses}`), h('span', { class: 'nw', title: 'Siege / Remis / Niederlagen' }, 'S / R / N')),
    h('div', { class: 'tile' }, h('b', {}, list.length ? Math.round((wins / list.length) * 100) + ' %' : '–'), h('span', {}, 'Siegquote')),
    h('div', { class: 'tile' }, h('b', {}, avg != null ? avg + ' %' : '–'), h('span', {}, 'Ø Genauigkeit'))));

  const pending = games.filter((g) => g.status === 'skipped').length;
  if (pending) {
    root.append(h('div', { class: 'card row-card' }, h('div', {}, h('b', {}, `${pending} Partien nicht analysiert`), h('div', { class: 'muted small' }, 'Kostet Akku')),
      h('button', { class: 'btn small primary', id: 'btn-analyze-all', onclick: async () => { await enqueue((g) => g.status === 'skipped'); } }, 'Analysieren')));
  }

  let lastDay = '';
  list.slice(0, shown).forEach((g) => {
    const day = fmtDay(g.end);
    if (day !== lastDay) { root.append(h('div', { class: 'day' }, day)); lastDay = day; }
    root.append(cachedRow(g));
  });
  if (list.length > shown) root.append(h('button', { class: 'btn block', onclick: () => { shown += 80; renderGames(root); } }, `Mehr anzeigen (${list.length - shown})`));
}

// Zeilen nur neu bauen, wenn sich etwas geändert hat (kein Flackern, weniger Arbeit beim Aktualisieren)
const rowCache = new Map();
function cachedRow(g) {
  const sig = [g.status, g.result, g.accMe, g.opp, g.oppRating, g.reason, g.opening].join('|');
  const hit = rowCache.get(g.id);
  if (hit && hit.sig === sig) return hit.el;
  const el = gameRow(g); rowCache.set(g.id, { sig, el });
  return el;
}

function gameRow(g) {
  const [sym] = RES[g.result];
  const analyzing = progress.running && g.status === 'queued';
  let right;
  if (g.status === 'done') right = h('div', { class: 'acc' }, g.accMe != null ? Math.round(g.accMe) + '%' : '–', h('small', {}, 'Genauigkeit'));
  else if (g.status === 'queued') right = h('div', { class: 'state' }, h('span', { class: 'spin' }), 'wartet');
  else if (g.status === 'error') right = h('div', { class: 'state' }, 'Fehler');
  else right = h('div', { class: 'state' }, 'nicht analysiert');
  return h('button', { class: 'game', dataset: { id: g.id }, onclick: () => openGame(g.id) },
    h('div', { class: 'res ' + g.result }, sym),
    h('div', { class: 'mid' },
      h('div', { class: 't1' }, h('span', { class: 'pc ' + g.color }), g.opp, h('span', { class: 'muted', style: { fontWeight: 500 } }, `(${g.oppRating})`)),
      h('div', { class: 't2' }, `${MODE_LABEL[g.mode]} · ${g.reason || RES[g.result][1]}${g.opening ? ' · ' + g.opening : ''}`)),
    right);
}
