import { h, bus, fmtDay, MODE_LABEL, MODES, clear } from '../util.js';
import { db } from '../db.js';
import { ICON } from '../icons.js';
import { openGame } from './game.js';
import { progress, enqueue } from '../queue.js';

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
    root.append(h('div', { class: 'empty' }, h('b', {}, 'Noch keine Partien'), 'Die App lädt gerade deine Partien von chess.com. Wenn nichts passiert, tippe oben auf „Neu laden“.'));
    return;
  }
  if (!list.length) { root.append(h('div', { class: 'empty' }, 'In dieser Spielart gibt es noch keine Partien.')); return; }

  const wins = list.filter((g) => g.result === 'win').length; const losses = list.filter((g) => g.result === 'loss').length;
  const accs = list.filter((g) => g.accMe != null).map((g) => g.accMe);
  const avg = accs.length ? Math.round(accs.reduce((a, b) => a + b, 0) / accs.length) : null;
  root.append(h('div', { class: 'tile-row' },
    h('div', { class: 'tile' }, h('b', {}, `${wins}/${list.length - wins - losses}/${losses}`), h('span', { class: 'nw', title: 'Siege / Remis / Niederlagen' }, 'S / R / N')),
    h('div', { class: 'tile' }, h('b', {}, list.length ? Math.round((wins / list.length) * 100) + ' %' : '–'), h('span', {}, 'Siegquote')),
    h('div', { class: 'tile' }, h('b', {}, avg != null ? avg + ' %' : '–'), h('span', {}, 'Ø Genauigkeit'))));

  const pending = games.filter((g) => g.status === 'skipped').length;
  if (pending) {
    root.append(h('div', { class: 'card' }, h('div', { style: { fontWeight: 700, marginBottom: '4px' } }, `${pending} ältere Partien sind noch nicht analysiert`),
      h('div', { class: 'muted', style: { fontSize: '14px', marginBottom: '10px' } }, 'Das kostet Akku und dauert. Du kannst es jetzt starten oder einzelne Partien antippen.'),
      h('button', { class: 'btn small primary', id: 'btn-analyze-all', onclick: async () => { await enqueue((g) => g.status === 'skipped'); } }, 'Alle analysieren')));
  }

  let lastDay = '';
  list.slice(0, shown).forEach((g) => {
    const day = fmtDay(g.end);
    if (day !== lastDay) { root.append(h('div', { class: 'day' }, day)); lastDay = day; }
    root.append(gameRow(g));
  });
  if (list.length > shown) root.append(h('button', { class: 'btn block', onclick: () => { shown += 80; renderGames(root); } }, `Mehr anzeigen (${list.length - shown})`));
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
