// Schach-Coach: Start, Tab-Leiste, Statusleiste, Hintergrund-Laden und -Analyse
import { $, h, bus, clear } from './util.js';
import { ICON } from './icons.js';
import { db, getSettings, getMeta } from './db.js';
import { syncGames } from './chesscom.js';
import { runQueue } from './queue.js';
import { renderGames } from './views/games.js';
import { renderPuzzles } from './views/puzzles.js';
import { renderTrophies, unseenTrophyCount } from './views/trophies.js';
import { renderProgress } from './views/progress.js';
import { renderSettings } from './views/settings.js';

const TABS = [
  { id: 'games', label: 'Partien', icon: ICON.games, render: renderGames },
  { id: 'puzzles', label: 'Rätsel', icon: ICON.puzzle, render: renderPuzzles },
  { id: 'trophies', label: 'Trophäen', icon: ICON.trophy, render: renderTrophies },
  { id: 'progress', label: 'Fortschritt', icon: ICON.chart, render: renderProgress },
  { id: 'more', label: 'Mehr', icon: ICON.more, render: renderSettings },
];

let current = 'games';
const scrollPos = {};

export async function go(tab) {
  const view = $('#view');
  scrollPos[current] = view.scrollTop;
  current = tab;
  $('#tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.tab === current));
  await renderTab();
  view.scrollTop = scrollPos[tab] || 0;
}

// Die neue Ansicht wird erst fertig aufgebaut und dann in einem Schritt eingesetzt (kein Flackern).
let renderToken = 0;
async function renderTab() {
  const token = ++renderToken;
  const view = $('#view');
  $('#tabs').querySelectorAll('button').forEach((b) => b.classList.toggle('active', b.dataset.tab === current));
  const box = h('div', { class: 'tabview' });
  await TABS.find((t) => t.id === current).render(box);
  if (token !== renderToken) return;
  view.replaceChildren(box);
}
export const rerender = async () => { const v = $('#view'); const top = v.scrollTop; await renderTab(); v.scrollTop = top; };

async function updateBadge() {
  const puzzles = await db.getAll('puzzles');
  const due = puzzles.filter((p) => p.streak < 3 && p.due <= Date.now()).length;
  const mark = (tab, n, cls = '') => {
    const btn = $(`#tabs button[data-tab=${tab}]`);
    btn.querySelector('.dot')?.remove();
    if (n) btn.append(h('span', { class: 'dot ' + cls }, n > 99 ? '99+' : n));
  };
  mark('puzzles', due);
  mark('trophies', await unseenTrophyCount(), 'gold');
}

function buildTabs() {
  const nav = $('#tabs');
  TABS.forEach((t) => nav.append(h('button', { dataset: { tab: t.id }, onclick: () => go(t.id), html: t.icon + `<span>${t.label}</span>` })));
}

// Statusleiste oben: Laden + Analyse-Fortschritt
function setupStatus() {
  const el = $('#status');
  let sync = null; let prog = null; let doneTimer;
  const draw = () => {
    clearTimeout(doneTimer);
    const parts = [];
    if (sync && sync.state !== 'done') {
      parts.push(h('div', { class: 'row' }, h('span', {}, h('span', { class: 'spin' }), 'Lade Partien von chess.com …'), h('span', {}, sync.label ? `Monat ${sync.label}` : '')));
      parts.push(h('div', { class: 'bar' }, h('i', { style: { width: sync.n ? `${((sync.i - 1) / sync.n) * 100}%` : '5%' } })));
    }
    if (prog?.running) {
      const frac = prog.posTotal ? prog.pos / prog.posTotal : 0;
      const total = prog.gameTotal || 1;
      parts.push(h('div', { class: 'row' },
        h('span', {}, h('span', { class: 'spin' }), 'Analysiere ', h('b', {}, `Partie ${prog.gameIndex} von ${prog.gameTotal}`)),
        h('span', {}, prog.posTotal ? `Zug ${prog.pos}/${prog.posTotal}` : '')));
      parts.push(h('div', { class: 'bar' }, h('i', { style: { width: `${(((prog.gameIndex - 1) + frac) / total) * 100}%` } })));
    }
    clear(el);
    parts.forEach((p) => el.append(p));
    el.hidden = parts.length === 0;
    $('#app').classList.toggle('has-status', parts.length > 0);
  };
  bus.on('sync', (s) => { sync = s; draw(); });
  bus.on('progress', (p) => { prog = p; draw(); if (!p.running) updateBadge(); });
  bus.on('puzzles-changed', updateBadge);
  bus.on('trophies-seen', updateBadge);
  bus.on('games-changed', updateBadge);
}

let syncing = false;
export async function syncAndAnalyze({ manual = false } = {}) {
  if (syncing) return;
  syncing = true;
  try {
    const res = await syncGames();
    if (res.errors?.length) bus.emit('toast', `Nicht alle Monate geladen (${res.errors[0]})`);
  } catch (e) {
    console.warn('Sync fehlgeschlagen', e);
    bus.emit('sync', { state: 'done', added: 0, errors: [String(e.message || e)] });
    bus.emit('toast', navigator.onLine ? 'chess.com ist gerade nicht erreichbar.' : 'Du bist offline. Gespeicherte Partien kannst du trotzdem ansehen.');
  } finally { syncing = false; }
  runQueue();
}
window.__syncAndAnalyze = syncAndAnalyze;

async function boot() {
  buildTabs();
  setupStatus();
  bus.on('games-changed', () => { if (current === 'games' && !$('#overlay').firstChild) rerender(); });
  bus.on('toast', async (m) => (await import('./util.js')).toast(m, 3500));
  await getSettings();
  renderTab();
  updateBadge();
  try { navigator.storage?.persist?.(); } catch {}
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }
  syncAndAnalyze();
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    const last = await getMeta('lastSync', 0);
    if (Date.now() - last > 10 * 60 * 1000) syncAndAnalyze();
    else runQueue();
  });
}
boot();
