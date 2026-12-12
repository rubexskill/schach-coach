// Schach-Coach: Start, Tab-Leiste, Statusleiste, Hintergrund-Laden und -Analyse
import { startPerf, setPerfContext } from './perf.js';
startPerf();
import { $, h, bus, clear } from './util.js';
import { ICON } from './icons.js';
import { db, getSettings, getMeta } from './db.js';
import { syncGames } from './chesscom.js';
import { runQueue, loadProgress, migrateAnalyses, pauseAnalysis, resumeAnalysis, setHold, getHolds, progress as qProgress } from './queue.js';
import { renderGames } from './views/games.js';
import { renderPuzzles } from './views/puzzles.js';
import { renderOpenings } from './views/openings.js';
import { openRepCount } from './openings/repertoire.js';
import { syncOpeningRecords, isSyncing } from './openings/records.js';
import { openDailyCount } from './daily.js';
import { renderTrophies, unseenTrophyCount } from './views/trophies.js';
import { renderProgress } from './views/progress.js';
import { renderSettings } from './views/settings.js';
import { installViewportFix } from './viewportfix.js';
import { setSoundEnabled } from './sound.js';
import { skeleton } from './ui.js';

const TABS = [
  { id: 'games', label: 'Partien', icon: ICON.games, render: renderGames },
  { id: 'puzzles', label: 'Rätsel', icon: ICON.puzzle, render: renderPuzzles },
  { id: 'openings', label: 'Eröffnung', icon: ICON.book, render: renderOpenings },
  { id: 'trophies', label: 'Trophäen', icon: ICON.trophy, render: renderTrophies },
  { id: 'progress', label: 'Fortschritt', icon: ICON.chart, render: renderProgress },
  { id: 'more', label: 'Mehr', icon: ICON.more, render: renderSettings },
];

let current = 'games';
setPerfContext(() => {
  const ov = document.querySelector('#overlay');
  return { Tab: current, Ansicht: ov && !ov.hidden ? (ov.dataset.view || 'Overlay') : '–', 'Analyse läuft': qProgress.running ? 'ja' : 'nein', Pausen: getHolds().join(',') || '–', 'Eröffnungs-Aufbau': isSyncing() ? 'läuft' : 'nein' };
});
const progressRunning = () => !!document.querySelector('#btn-pause');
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
  if (!view.firstChild) view.replaceChildren(skeleton()); // erster Start: Platzhalter statt leerer Fläche
  await TABS.find((t) => t.id === current).render(box);
  if (token !== renderToken) return;
  view.replaceChildren(box);
}
export const rerender = async () => { const v = $('#view'); const top = v.scrollTop; await renderTab(); v.scrollTop = top; };

let badgeTimer = null;
/** Zähler an den Tabs: höchstens alle 1,5 s neu berechnen (die Analyse meldet nach jeder Partie) */
function updateBadge() {
  if (badgeTimer) return;
  badgeTimer = setTimeout(() => { badgeTimer = null; updateBadgeNow(); }, 1500);
}
async function updateBadgeNow() {
  const due = await openDailyCount();
  const mark = (tab, n, cls = '') => {
    const btn = $(`#tabs button[data-tab=${tab}]`);
    btn.querySelector('.dot')?.remove();
    if (n) btn.append(h('span', { class: 'dot ' + cls }, n > 99 ? '99+' : n));
  };
  mark('puzzles', due);
  mark('openings', await openRepCount());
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
    const showAnalysis = prog && (prog.running || (prog.paused && prog.queued > 0) || prog.error);
    if (showAnalysis) {
      const frac = prog.running && prog.posTotal ? prog.pos / prog.posTotal : 0;
      const pct = prog.total ? ((prog.done + frac) / prog.total) * 100 : 0;
      const title = prog.paused ? h('span', {}, 'Analyse pausiert') : !prog.running && prog.error ? h('span', {}, 'Analyse: Problem') : prog.held ? h('span', {}, 'Analyse wartet – du bist gerade beschäftigt') : h('span', {}, h('span', { class: 'spin' }), 'Analysiere …');
      const btn = prog.paused
        ? h('button', { class: 'st-btn', id: 'btn-resume', onclick: () => resumeAnalysis() }, 'Fortsetzen')
        : h('button', { class: 'st-btn', id: 'btn-pause', onclick: () => pauseAnalysis() }, 'Pause');
      parts.push(h('div', { class: 'row' }, h('div', { class: 'st-text' }, title, h('b', { id: 'st-count' }, `${prog.done} von ${prog.total} analysiert`), prog.running && prog.posTotal ? h('span', { class: 'st-sub' }, `Aktuelle Partie: Zug ${prog.pos}/${prog.posTotal}`) : null), btn));
      parts.push(h('div', { class: 'bar' }, h('i', { style: { width: `${pct}%` } })));
      if (prog.error) parts.push(h('div', { class: 'st-err' }, prog.error));
    }
    clear(el);
    parts.forEach((p) => el.append(p));
    el.hidden = parts.length === 0;
    $('#app').classList.toggle('has-status', parts.length > 0);
  };
  bus.on('sync', (s) => { sync = s; draw(); });
  // Fortschritt kommt nach jeder Stellung – die Leiste höchstens alle 0,7 s neu zeichnen (flüssige Bedienung)
  let drawTimer = null; let lastKey = '';
  const drawSoon = () => { if (!drawTimer) drawTimer = setTimeout(() => { drawTimer = null; draw(); }, 700); };
  bus.on('progress', (p) => {
    prog = p;
    const key = `${p.running}|${p.paused}|${p.held}|${p.done}|${p.total}|${p.error}`;
    if (key !== lastKey) { lastKey = key; clearTimeout(drawTimer); drawTimer = null; draw(); } else drawSoon();
    if (!p.running) updateBadge();
  });
  loadProgress();
  bus.on('puzzles-changed', updateBadge);
  bus.on('rep-changed', updateBadge);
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
  try { if (localStorage.getItem('fullTest')) document.documentElement.classList.add('full-test'); } catch {}
  installViewportFix();
  buildTabs();
  setupStatus();
  // Partieliste nicht bei jedem Analyse-Fortschritt neu bauen: höchstens alle 5 s und nie, während gescrollt/getippt wird
  let listTimer = null; let lastTouch = 0;
  const touched = () => { lastTouch = Date.now(); };
  $('#view').addEventListener('scroll', touched, { passive: true });
  $('#view').addEventListener('touchstart', touched, { passive: true });
  const refreshList = () => {
    listTimer = null;
    if (current !== 'games' || $('#overlay').firstChild) return;
    if (Date.now() - lastTouch < 2000) { listTimer = setTimeout(refreshList, 1500); return; }
    rerender();
  };
  bus.on('games-changed', () => { if (!listTimer && current === 'games') listTimer = setTimeout(refreshList, 5000); });
  // Solange eine Partie oder ein Rätsel offen ist, ruht die Hintergrund-Analyse (der Hauptthread bleibt flüssig)
  const ov = $('#overlay');
  new MutationObserver(() => setHold(!ov.hidden)).observe(ov, { attributes: true, attributeFilter: ['hidden'] });
  // Eröffnungs-Datensätze im Hintergrund pflegen (nur neue/neu analysierte Partien) und die Ansicht danach auffrischen
  let warmTimer = null;
  const warm = () => { clearTimeout(warmTimer); warmTimer = setTimeout(() => syncOpeningRecords({ budget: 0 }).catch((e) => console.warn('Eröffnungen', e)), 3000); };
  bus.on('progress', (p) => { if (!p.running) warm(); });
  bus.on('games-changed', () => { if (!progressRunning()) warm(); });
  let opTimer = null;
  bus.on('openings-changed', () => { if (current !== 'openings' || $('#overlay').firstChild || opTimer) return; opTimer = setTimeout(() => { opTimer = null; if (!$('#overlay').firstChild) rerender(); }, 1500); });
  warm();
  bus.on('toast', async (m) => (await import('./util.js')).toast(m, 3500));
  setSoundEnabled((await getSettings()).sound !== false);
  renderTab();
  updateBadge();
  try { navigator.storage?.persist?.(); } catch {}
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    // Neue Version: sw.js nie aus dem Browser-Cache, beim Öffnen nach Updates suchen, danach einmal neu laden
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((reg) => {
      reg?.update?.().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg?.update?.().catch(() => {}); });
    }).catch((e) => console.warn('SW', e));
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (!hadController || reloaded || $('#overlay').firstChild) return;
      reloaded = true; location.reload();
    });
  }
  await migrateAnalyses().catch((e) => console.warn('Neuberechnung', e));
  syncAndAnalyze();
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible') return;
    const last = await getMeta('lastSync', 0);
    if (Date.now() - last > 10 * 60 * 1000) syncAndAnalyze();
  });
}
boot();
