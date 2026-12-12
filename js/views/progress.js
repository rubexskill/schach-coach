// Fortschritt: Elo-Verlauf und Fehlerarten als Grafik (eigene SVG-Diagramme)
import { h, clear, fmtDate, MODE_LABEL, MODES } from '../util.js';
import { db } from '../db.js';
import { CLASSES, CLASS_LABEL } from '../analysis.js';
import { emptyState } from '../ui.js';
import { ICON } from '../icons.js';

let mode = null;

export async function renderProgress(root) {
  const games = (await db.getAll('games')).sort((a, b) => a.end - b.end);
  const puzzles = await db.getAll('puzzles');
  clear(root);
  root.append(h('div', { class: 'page-title' }, 'Fortschritt'));
  if (!games.length) { root.append(emptyState({ icon: ICON.chart, title: 'Noch keine Daten', text: 'Dein Elo-Verlauf erscheint, sobald Partien geladen sind.' })); return; }
  if (!mode || !MODES.includes(mode)) mode = MODES.map((m) => [m, games.filter((g) => g.mode === m).length]).sort((a, b) => b[1] - a[1])[0][0];

  const chips = h('div', { class: 'chips' });
  MODES.forEach((m) => chips.append(h('button', { class: 'chip' + (mode === m ? ' active' : ''), dataset: { mode: m }, onclick: () => { mode = m; renderProgress(root); } }, `${MODE_LABEL[m]} · ${games.filter((g) => g.mode === m).length}`)));
  root.append(chips);

  const mg = games.filter((g) => g.mode === mode);
  const analyzed = mg.filter((g) => g.status === 'done');

  // ---- Elo ----
  const card = h('div', { class: 'card', id: 'elo-card' }, h('h3', {}, `Elo-Verlauf · ${MODE_LABEL[mode]}`));
  if (mg.length < 2) card.append(h('p', { class: 'muted', style: { margin: 0 } }, 'Für den Verlauf braucht es mindestens zwei Partien in dieser Spielart.'));
  else {
    const first = mg[0].myRating; const lastR = mg[mg.length - 1].myRating;
    const best = Math.max(...mg.map((g) => g.myRating));
    const diff = lastR - first;
    card.append(h('div', { class: 'tile-row', style: { marginBottom: '10px' } },
      h('div', { class: 'tile' }, h('b', {}, lastR), h('span', {}, 'Aktuell')),
      h('div', { class: 'tile' }, h('b', {}, best), h('span', {}, 'Höchster Wert')),
      h('div', { class: 'tile' }, h('b', { style: { color: diff >= 0 ? 'var(--green)' : 'var(--c-blunder)' } }, (diff >= 0 ? '+' : '−') + Math.abs(diff)), h('span', {}, `seit ${fmtDate(mg[0].end)}`))));
    card.append(eloChart(mg));
  }
  root.append(card);

  // ---- Fehlerarten ----
  const err = h('div', { class: 'card', id: 'err-card' }, h('h3', {}, `Wie oft welche Zugart · ${MODE_LABEL[mode]}`));
  if (!analyzed.length) err.append(h('p', { class: 'muted', style: { margin: 0 } }, 'Noch keine analysierte Partie in dieser Spielart. Die Analyse läuft im Hintergrund, solange die App offen ist.'));
  else {
    const tot = Object.fromEntries(CLASSES.map((c) => [c, 0]));
    analyzed.forEach((g) => CLASSES.forEach((c) => { tot[c] += g.counts?.[c] || 0; }));
    const moves = Object.values(tot).reduce((a, b) => a + b, 0);
    const max = Math.max(...Object.values(tot), 1);
    CLASSES.forEach((c) => err.append(hbar(CLASS_LABEL[c], tot[c], max, `var(--c-${c})`, `${tot[c]}`)));
    err.append(h('p', { class: 'muted', style: { margin: '10px 0 0', fontSize: '13px' } }, `Aus ${analyzed.length} analysierten Partien (${moves} eigene Züge). Pro Partie: ${(tot.mistake / analyzed.length).toFixed(1).replace('.', ',')} Fehler, ${(tot.blunder / analyzed.length).toFixed(1).replace('.', ',')} Patzer.`));
  }
  root.append(err);

  // ---- Spielphase ----
  const ph = h('div', { class: 'card', id: 'phase-card' }, h('h3', {}, 'Wann passieren Fehler und Patzer?'));
  const withPh = analyzed.filter((g) => g.phases);
  if (!withPh.length) ph.append(h('p', { class: 'muted', style: { margin: 0 } }, 'Noch keine Daten.'));
  else {
    const names = ['Eröffnung', 'Mittelspiel', 'Endspiel'];
    const rates = [0, 1, 2].map((i) => { const n = withPh.reduce((a, g) => a + g.phases[i].n, 0); const b = withPh.reduce((a, g) => a + g.phases[i].bad, 0); return { n, b, r: n ? (b / n) * 100 : 0 }; });
    const max = Math.max(...rates.map((r) => r.r), 1);
    rates.forEach((r, i) => ph.append(hbar(names[i], r.r, max, 'var(--c-mistake)', r.n ? r.r.toFixed(0) + ' %' : '–')));
    ph.append(h('p', { class: 'muted', style: { margin: '10px 0 0', fontSize: '13px' } }, 'Anteil deiner Züge, die ein Fehler oder Patzer waren.'));
  }
  root.append(ph);

  // ---- Angriff/Verteidigung ----
  const modeIds = new Set(mg.map((g) => g.id));
  const pz = puzzles.filter((p) => modeIds.has(p.gameId));
  if (pz.length) {
    const a = pz.filter((p) => p.type === 'attack').length; const d = pz.length - a;
    const c = h('div', { class: 'card', id: 'type-card' }, h('h3', {}, 'Was verpasse ich?'),
      hbar('Chance verpasst', a, Math.max(a, d, 1), '#7fe0a0', `${a}`),
      hbar('Drohung übersehen', d, Math.max(a, d, 1), '#ffb36b', `${d}`),
      h('p', { class: 'muted', style: { margin: '10px 0 0', fontSize: '13px' } }, 'Aus deinen Rätseln: Hier hättest du entweder selbst zuschlagen oder eine Drohung des Gegners abwehren können.'));
    root.append(c);
  }
}

function hbar(label, v, max, color, txt) {
  const fill = h('i', { style: { background: color } });
  requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = Math.max(v > 0 ? 3 : 0, (v / max) * 100) + '%'; }));
  return h('div', { class: 'hbar' }, h('span', {}, label), h('div', { class: 'track' }, fill), h('span', { class: 'v' }, txt));
}

function eloChart(mg) {
  const W = 340, H = 190, L = 38, R = 12, T = 14, B = 24;
  const xs = mg.map((g) => g.end); const ys = mg.map((g) => g.myRating);
  const x0 = xs[0], x1 = xs[xs.length - 1] || x0 + 1;
  let lo = Math.min(...ys), hi = Math.max(...ys);
  const pad = Math.max(10, (hi - lo) * 0.12);
  const raw = (hi - lo + 2 * pad) / 3;
  const step = [10, 20, 25, 50, 100, 200, 500].find((s) => s >= raw) || 1000;
  lo = Math.floor((lo - pad) / step) * step; hi = lo + step * 3;
  while (hi < Math.max(...ys) + pad / 2) hi += step;
  const ticks = []; for (let v = lo; v <= hi; v += step) ticks.push(v);
  const short = x1 - x0 < 3 * 86400;
  const lbl = (t) => (short ? new Date(t * 1000).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : fmtDate(t));
  const X = (t) => L + ((t - x0) / Math.max(1, x1 - x0)) * (W - L - R);
  const Y = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const svg = h('svg:svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Elo-Verlauf' });
  const defs = h('svg:defs', {}, h('svg:linearGradient', { id: 'eg', x1: 0, y1: 0, x2: 0, y2: 1 }, h('svg:stop', { offset: '0%', 'stop-color': '#81b64c', 'stop-opacity': '.45' }), h('svg:stop', { offset: '100%', 'stop-color': '#81b64c', 'stop-opacity': '0' })));
  svg.append(defs);
  for (const v of ticks) {
    const y = Y(v);
    svg.append(h('svg:line', { x1: L, x2: W - R, y1: y, y2: y, stroke: '#46433e', 'stroke-width': 0.6 }), h('svg:text', { x: L - 6, y: y + 4, 'text-anchor': 'end' }, Math.round(v)));
  }
  for (let i = 0; i < 4; i++) {
    const t = x0 + ((x1 - x0) * i) / 3;
    svg.append(h('svg:text', { x: Math.min(W - R - 14, Math.max(L, X(t))), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === 3 ? 'end' : 'middle' }, lbl(t)));
  }
  const pts = mg.map((g) => [X(g.end), Y(g.myRating)]);
  const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  svg.append(h('svg:path', { d: `${d} L${pts[pts.length - 1][0]} ${H - B} L${pts[0][0]} ${H - B} Z`, fill: 'url(#eg)' }),
    h('svg:path', { d, fill: 'none', stroke: '#81b64c', 'stroke-width': 2.2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }));
  const lp = pts[pts.length - 1];
  svg.append(h('svg:circle', { cx: lp[0], cy: lp[1], r: 4, fill: '#81b64c', stroke: '#fff', 'stroke-width': 1.5 }));
  const cur = h('svg:g', { opacity: 0 }, h('svg:line', { y1: T, y2: H - B, stroke: '#aaa', 'stroke-width': 0.8 }), h('svg:circle', { r: 4.5, fill: '#fff' }));
  const tip = h('svg:text', { y: T + 10, 'font-size': 12, style: 'fill:#fff;font-weight:700' });
  cur.append(tip); svg.append(cur);
  const pick = (e) => {
    const r = svg.getBoundingClientRect(); const px = ((e.clientX - r.left) / r.width) * W;
    let bi = 0; pts.forEach((p, i) => { if (Math.abs(p[0] - px) < Math.abs(pts[bi][0] - px)) bi = i; });
    const [x, y] = pts[bi];
    cur.setAttribute('opacity', 1);
    cur.firstChild.setAttribute('x1', x); cur.firstChild.setAttribute('x2', x);
    cur.children[1].setAttribute('cx', x); cur.children[1].setAttribute('cy', y);
    tip.textContent = `${mg[bi].myRating} · ${short ? lbl(mg[bi].end) : fmtDate(mg[bi].end)}`;
    tip.setAttribute('x', Math.min(Math.max(x, L + 40), W - R - 40)); tip.setAttribute('text-anchor', 'middle');
  };
  let down = false;
  svg.addEventListener('pointerdown', (e) => { down = true; svg.setPointerCapture(e.pointerId); pick(e); });
  svg.addEventListener('pointermove', (e) => { if (down || e.pointerType === 'mouse') pick(e); });
  svg.addEventListener('pointerup', () => { down = false; });
  return svg;
}
