// Eröffnungen: Auswertung (Baum, Probleme, Empfehlung, Einschätzung) und Training (Repertoire, Linien üben)
import { Chess } from '../../vendor/chess.js';
import { h, $, clear, toast, bus, sleep, fmtSan, MODE_LABEL, MODES } from '../util.js';
import { getSettings } from '../db.js';
import { Board, checkSquare } from '../board.js';
import { ICON } from '../icons.js';
import { emptyState } from '../ui.js';
import { playSound } from '../sound.js';
import { engine } from '../engine.js';
import { setHold } from '../queue.js';
import { closeOverlay, openOverlay } from './game.js';
import { syncOpeningRecords } from '../openings/records.js';
import { buildTree, children, findProblems, systemTable, assess, scoreOf, accOf, pathTextFrom, MAX_PLY } from '../openings/tree.js';
import { SYSTEMS } from '../openings/book.js';
import { recommend, explainRec } from '../openings/recommend.js';
import {
  buildRepertoire, getRepertoire, getSrs, getSystems, setSystem, systemName, status, STATUS_LABEL, counts, recordResult,
  getRepDaily, markRepDone, REP_SIZES, setRepSize, MASTER, isDueRec, MAX_ENGINE_POSITIONS,
} from '../openings/repertoire.js';

const ui = { sub: 'eval', color: 'w', mode: 'all', path: { w: [], b: [] }, showLines: { w: false, b: false } };
const pct = (x) => Math.round(x * 100);
const COLOR_NAME = { w: 'Weiß', b: 'Schwarz' };
let building = null; // laufende Repertoire-Berechnung { color, text }

export async function renderOpenings(target) {
  const { records, pending } = await syncOpeningRecords({ budget: 80 });
  // erst abseits aufbauen und in einem Schritt einsetzen: die Bildlauf-Position bleibt erhalten
  const root = document.createElement('div');
  const again = () => renderOpenings(target);
  try { await buildView(root, records, pending, again); } finally {
    const v = document.getElementById('view'); const top = v ? v.scrollTop : 0;
    target.replaceChildren(...root.childNodes);
    if (v && v.contains(target)) v.scrollTop = top;
  }
}

async function buildView(root, records, pending, again) {
  root.append(h('div', { class: 'page-title' }, 'Eröffnung'));
  root.append(h('div', { class: 'seg', id: 'op-sub' },
    ...[['eval', 'Auswertung'], ['train', 'Training']].map(([k, label]) =>
      h('button', { class: ui.sub === k ? 'active' : '', dataset: { sub: k }, onclick: () => { ui.sub = k; again(); } }, label))));
  if (pending) root.append(h('div', { class: 'card', id: 'op-pending' }, h('span', { class: 'spin' }), `Eröffnungen werden noch ausgewertet (${pending} Partien) …`));
  if (!records.length) {
    root.append(emptyState({ icon: ICON.book, title: 'Noch keine Partien', text: 'Sobald Partien geladen sind, siehst du hier deine Eröffnungen.' }));
    return;
  }
  if (ui.sub === 'train') await renderTrain(root, records, again);
  else await renderEval(root, records, again);
}

// ---------------------------------------------------------------- Auswertung
const wdl = (n) => h('div', { class: 'wdl', title: `${n.w} Siege, ${n.d} Remis, ${n.l} Niederlagen` },
  h('i', { class: 'w', style: { width: (n.n ? (n.w / n.n) * 100 : 0) + '%' } }), h('i', { class: 'd', style: { width: (n.n ? (n.d / n.n) * 100 : 0) + '%' } }), h('i', { class: 'l', style: { width: (n.n ? (n.l / n.n) * 100 : 0) + '%' } }));

async function systemFor(color) {
  const id = (await getSystems())[color];
  return SYSTEMS[id]?.color === color ? id : null;
}

async function renderEval(root, records, again) {
  const settings = await getSettings();
  const san = (s) => fmtSan(s, settings.german);
  const { color, mode } = ui;
  const cnt = (c) => records.filter((r) => r.ok && r.color === c).length;
  root.append(h('div', { class: 'chips', id: 'op-color' }, ...['w', 'b'].map((c) =>
    h('button', { class: 'chip' + (color === c ? ' active' : ''), dataset: { color: c }, onclick: () => { ui.color = c; again(); } }, `${COLOR_NAME[c]} · ${cnt(c)}`))));
  root.append(h('div', { class: 'chips', id: 'op-mode' }, ...[['all', 'Alle'], ...MODES.map((m) => [m, MODE_LABEL[m]])].map(([k, label]) =>
    h('button', { class: 'chip' + (mode === k ? ' active' : ''), dataset: { mode: k }, onclick: () => { ui.mode = k; again(); } }, label))));

  const tree = buildTree(records, { color, mode });
  if (!tree.n) { root.append(emptyState({ icon: ICON.book, title: 'Keine Partien', text: 'In dieser Auswahl gibt es noch keine.' })); return; }
  const acc = accOf(tree);
  root.append(h('div', { class: 'tile-row' },
    h('div', { class: 'tile' }, h('b', {}, tree.n), h('span', {}, 'Partien')),
    h('div', { class: 'tile' }, h('b', {}, pct(scoreOf(tree)) + ' %'), h('span', {}, 'Punkte')),
    h('div', { class: 'tile' }, h('b', {}, acc != null ? Math.round(acc) + ' %' : '–'), h('span', { class: 'nw' }, 'Ø Eröffnung'))));

  // ---- Gesamteinschätzung ----
  const sysId = await systemFor(color);
  const table = systemTable(records, { color, mode });
  const sysRow = SYSTEMS[sysId];
  const card = h('div', { class: 'card', id: 'op-assess' }, h('h3', {}, 'Lohnt sich deine Eröffnung?'));
  table.rows.slice(0, 6).forEach((r) => card.append(h('div', { class: 'srow' + (r.id === sysId ? ' me' : '') },
    h('div', { class: 'nm' }, r.name), h('div', { class: 'sub' }, `${r.n} Partien · ${pct(r.score)} % Punkte${r.acc != null ? ` · Ø ${Math.round(r.acc)} %` : ''}`), wdl(r))));
  if (sysRow) {
    const a = assess(table, sysId, sysRow.name);
    card.append(h('p', { class: 'verdict ' + a.level, id: 'op-verdict' }, a.text));
  } else {
    const top = table.rows.filter((r) => r.n >= 5).sort((a, b) => b.score - a.score)[0];
    card.append(h('p', { class: 'verdict', id: 'op-verdict' }, top ? `Bisher am besten: ${top.name} (${pct(top.score)} % aus ${top.n} Partien).` : 'Noch zu wenige Partien für eine Einschätzung.'));
  }
  card.append(h('p', { class: 'muted small' }, 'Punkte: Sieg = 1, Remis = ½, Niederlage = 0. Bei wenigen Partien ist Zufall groß – die Zahlen sind ein Hinweis, kein Urteil.'));
  root.append(card);

  // ---- Probleme ----
  const probs = findProblems(tree, color);
  const pcard = h('div', { class: 'card', id: 'op-problems' }, h('h3', {}, 'Deine häufigsten Probleme'));
  if (!probs.length) pcard.append(h('p', { class: 'muted', style: { margin: 0 } }, 'Noch keine klaren Problem-Stellungen (dafür braucht es mindestens 3 Partien in derselben Stellung). Das ist erstmal ein gutes Zeichen.'));
  const recSlots = [];
  probs.forEach((p, i) => {
    const sans = sansPath(tree, p.path);
    const slot = h('p', { class: 'prob-better muted' }, h('span', { class: 'spin' }), 'Stockfish sucht eine Empfehlung …');
    recSlots.push({ p, slot });
    const why = p.kind === 'loss'
      ? `Hier holst du nur ${pct(p.score)} % der Punkte (${p.w} S / ${p.d} R / ${p.l} N).`
      : `Hier machst du in ${p.errN} von ${p.n} Partien den ersten Fehler${p.worstMove ? ` (meist ${san(p.worstMove.san)})` : ''}.`;
    pcard.append(h('div', { class: 'prob', dataset: { i } },
      h('div', { class: 'prob-t' }, h('b', {}, 'Nach '), pathTextFrom(sans.map(san), 0, false)),
      h('p', {}, `${p.n} Partien. ${why}`),
      p.mostPlayed ? h('p', {}, `Du spielst hier meist `, h('b', {}, san(p.mostPlayed.san)), ` (${p.mostPlayed.n}×).`) : null,
      slot,
      h('button', { class: 'btn small', onclick: () => { ui.path[color] = p.path; again().then(() => $('#op-tree')?.scrollIntoView({ block: 'start' })); } }, 'In Baum ansehen')));
  });
  root.append(pcard);
  fillProblemRecs(root, recSlots, color, sysId, san);

  // ---- Baum ----
  await renderTreeCard(root, tree, color, sysId, san, again);
}

/** Zugfolge (SAN) zu einem UCI-Pfad im Baum */
function sansPath(tree, path) {
  const out = []; let n = tree;
  for (const u of path) { n = n.ch.get(u); if (!n) break; out.push(n.san); }
  return out;
}
const fenOf = (ucis) => {
  const c = new Chess();
  for (const u of ucis) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
  return c;
};

let recBusy = Promise.resolve();
/** Empfehlung berechnen (nacheinander, ohne die Hintergrund-Analyse zu stören) */
function getRec(fen, ply, systemId) {
  const run = async () => {
    setHold(true, 'openings');
    try { return await recommend(fen, { engine, systemId, ply }); } finally { setHold(false, 'openings'); }
  };
  recBusy = recBusy.then(run, run);
  return recBusy;
}

async function fillProblemRecs(root, slots, color, sysId, san) {
  await sleep(250);
  for (const { p, slot } of slots) {
    if (!slot.isConnected) return;
    try {
      const fen = fenOf(p.path).fen();
      const rec = await getRec(fen, p.path.length, sysId);
      if (!slot.isConnected) return;
      clear(slot); slot.classList.remove('muted');
      if (!rec) { slot.textContent = ''; continue; }
      slot.append('Besser: ', h('b', {}, san(rec.pick.san)), ` – ${explainRec(fen, rec, settingsGerman).split('. ')[0].replace(/\.$/, '')}.`);
      if (p.mostPlayed && p.mostPlayed.uci === rec.pick.uci) { clear(slot); slot.classList.add('muted'); slot.append(`Dein Zug ${san(rec.pick.san)} ist hier gut – der Fehler passiert eher später in der Partie.`); }
    } catch (e) { clear(slot); slot.classList.add('muted'); slot.textContent = ''; }
  }
}
let settingsGerman = true;
getSettings().then((s) => { settingsGerman = s.german; });

async function renderTreeCard(root, tree, color, sysId, san, again) {
  // Pfad prüfen
  let path = ui.path[color]; let node = tree; const ok = [];
  for (const u of path) { const nx = node.ch.get(u); if (!nx) break; node = nx; ok.push(u); }
  path = ui.path[color] = ok;
  const sans = sansPath(tree, path);
  const game = fenOf(path);
  const card = h('div', { class: 'card', id: 'op-tree' }, h('h3', {}, 'Eröffnungsbaum'));
  const board = new Board({ orientation: color, coords: false });
  board.setFen(game.fen(), { animate: false });
  if (path.length) board.setState({ last: [path[path.length - 1].slice(0, 2), path[path.length - 1].slice(2, 4)] });
  card.append(h('div', { class: 'ob-board' }, board.el));
  card.append(h('div', { class: 'crumb', id: 'op-crumb' }, sans.length ? pathTextFrom(sans.map(san), 0, false) : 'Grundstellung'));
  card.append(h('div', { class: 'row2' },
    h('button', { class: 'btn small', id: 'btn-tree-up', disabled: !path.length, onclick: () => { ui.path[color] = path.slice(0, -1); again(); } }, '◀ Zurück'),
    h('button', { class: 'btn small', id: 'btn-tree-root', disabled: !path.length, onclick: () => { ui.path[color] = []; again(); } }, 'Zum Anfang')));
  const acc = accOf(node);
  if (path.length) {
    card.append(h('p', { class: 'node-info', id: 'op-node-info' }, h('b', {}, `${node.n} Partien`), ` · ${node.w} S / ${node.d} R / ${node.l} N · ${pct(scoreOf(node))} % Punkte${acc != null ? ` · Ø Genauigkeit ${Math.round(acc)} %` : ''}`));
  }
  const turn = game.turn();
  const mine = turn === color;
  if (node.errN) {
    const worst = Object.entries(node.errs).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([s, n]) => `${san(s)} (${n}×)`).join(', ');
    card.append(h('p', { class: 'node-err' }, `Erster Fehler in dieser Stellung: ${worst}.`));
  }
  const kids = children(node).slice(0, 8);
  card.append(h('div', { class: 'who' }, mine ? 'Du bist am Zug – das hast du gespielt:' : 'Gegner am Zug – das haben deine Gegner gespielt:'));
  if (!kids.length) card.append(h('p', { class: 'muted', style: { margin: '6px 0' } }, path.length >= MAX_PLY ? 'Hier endet die Auswertung (12 Züge).' : 'Hier endet die Auswertung – in deinen Partien geht es danach nicht weiter.'));
  kids.forEach((k) => {
    const label = `${k.ply % 2 === 0 ? `${k.ply / 2 + 1}.` : `${(k.ply + 1) / 2}…`}${san(k.san)}`;
    const a = accOf(k);
    card.append(h('button', { class: 'orow', dataset: { uci: k.uci }, onclick: () => { ui.path[color] = [...path, k.uci]; again(); } },
      h('div', { class: 'top' }, h('b', {}, label), h('span', { class: 'cnt' }, `${k.n}× · ${pct(k.n / node.n)} %`), h('span', { class: 'sc' }, `${pct(scoreOf(k))} %`)),
      wdl(k),
      h('div', { class: 'sub' }, `${k.w} S / ${k.d} R / ${k.l} N${a != null ? ` · Ø Genauigkeit ${Math.round(a)} %` : ''}${k.errN ? ` · erster Fehler ${k.errN}×` : ''}`)));
  });
  // Empfehlung (nur wenn ich am Zug bin)
  if (mine && game.moves().length) {
    const box = h('div', { id: 'rec-box', class: 'rec' });
    card.append(h('button', { class: 'btn primary block', id: 'btn-recommend', style: { marginTop: '12px' }, onclick: async (e) => {
      const btn = e.currentTarget; btn.disabled = true; clear(box).append(h('span', { class: 'spin' }), 'Stockfish rechnet …');
      try {
        const rec = await getRec(game.fen(), path.length, sysId);
        clear(box);
        if (!rec) { box.append('Keine Empfehlung möglich.'); return; }
        const top = kids[0];
        box.append(h('b', { class: 'rec-t' }, `Empfehlung: ${san(rec.pick.san)}`), h('p', {}, explainRec(game.fen(), rec, settingsGerman)),
          top ? h('p', { class: 'muted' }, `Du hast hier meist ${san(top.san)} gespielt (${top.n}× von ${node.n}).`) : null);
        board.setState({ arrows: [{ from: rec.pick.uci.slice(0, 2), to: rec.pick.uci.slice(2, 4), color: '#81b64c' }] });
      } catch { clear(box).append('Die Engine antwortet gerade nicht. Versuch es gleich nochmal.'); }
      btn.disabled = false;
    } }, 'Was soll ich hier spielen?'), box);
  }
  root.append(card);
}

// ---------------------------------------------------------------- Training
async function renderTrain(root, records, again) {
  const settings = await getSettings();
  const systems = await getSystems();
  const srs = await getSrs();
  // Erster Besuch: Repertoire sofort aus Buch + deinen Partien bauen (ohne Engine, geht in Sekundenbruchteilen)
  for (const c of ['w', 'b']) {
    if (!(await getRepertoire(c)) && records.some((r) => r.ok && r.color === c)) {
      const sid = SYSTEMS[systems[c]]?.color === c ? systems[c] : null;
      await buildRepertoire({ color: c, systemId: sid, records, engine: null, maxEngine: 0 });
    }
  }
  const plan = await getRepDaily();
  const left = plan.lines.length; const done = plan.done.length;
  const dcard = h('div', { class: 'card', id: 'op-daily' }, h('h3', {}, 'Tagesrunde'));
  dcard.append(h('div', { class: 'tile-row' },
    h('div', { class: 'tile' }, h('b', { id: 'tile-rep-open' }, left), h('span', {}, 'Heute offen')),
    h('div', { class: 'tile' }, h('b', {}, done), h('span', {}, 'Heute geübt')),
    h('div', { class: 'tile' }, h('b', {}, plan.all.length), h('span', {}, 'Linien gesamt'))));
  dcard.append(h('button', { class: 'btn primary block', id: 'btn-rep-start', disabled: !left, onclick: () => openTraining(plan.lines) },
    left ? `Tagesrunde starten (${left} Linien)` : done ? `Tagesrunde geschafft (${done} geübt)` : 'Heute ist nichts fällig'));
  dcard.append(h('label', { class: 'f', for: 'sel-rep-daily', style: { marginTop: '12px' } }, 'Linien pro Tag'),
    selectEl('sel-rep-daily', REP_SIZES.map((n) => [n, `${n} Linien`]), plan.size, async (v) => { await setRepSize(+v); bus.emit('rep-changed'); again(); }));
  dcard.append(h('p', { class: 'muted small' }, 'Zuerst Linien, die du falsch gespielt hast, dann fällige Wiederholungen, dann neue (häufigste zuerst). Neue Linien lernst du mit Pfeil-Hilfe.'));
  root.append(dcard);

  for (const c of ['w', 'b']) {
    const rep = await getRepertoire(c);
    const lines = rep?.lines || [];
    const cn = counts(lines, srs);
    const sel = SYSTEMS[systems[c]]?.color === c ? systems[c] : 'free';
    const card = h('div', { class: 'card', id: `op-rep-${c}` }, h('h3', {}, `Repertoire ${COLOR_NAME[c]}`));
    const opts = Object.values(SYSTEMS).filter((s) => s.color === c).map((s) => [s.id, s.name]).concat([['free', 'Eigene Auswahl (nur Stockfish)']]);
    card.append(h('label', { class: 'f', for: `sel-sys-${c}` }, 'Dein System'),
      selectEl(`sel-sys-${c}`, opts, sel, async (v) => {
        await setSystem(c, v);
        await buildRepertoire({ color: c, systemId: SYSTEMS[v] ? v : null, records, engine: null, maxEngine: 0 });
        bus.emit('rep-changed'); toast('Repertoire neu gebaut.'); again();
      }));
    card.append(h('div', { class: 'tile-row', style: { marginTop: '12px' } },
      h('div', { class: 'tile' }, h('b', {}, cn.new), h('span', {}, 'Neu')),
      h('div', { class: 'tile' }, h('b', {}, cn.learning), h('span', {}, 'Gelernt')),
      h('div', { class: 'tile' }, h('b', { style: { color: 'var(--green)' } }, cn.mastered), h('span', {}, 'Sicher'))));
    if (lines.length) card.append(h('div', { class: 'bar' }, h('i', { style: { width: `${cn.total ? (cn.mastered / cn.total) * 100 : 0}%` } })));
    const stale = rep && records.filter((r) => r.ok && r.color === c).length - (rep.games || 0) >= 10;
    card.append(h('p', { class: 'muted small' }, lines.length
      ? `${lines.length} Linien aus ${rep.games} deiner Partien${rep.full ? ' (mit Stockfish-Empfehlungen)' : ' (Buch + deine Partien; Stockfish-Empfehlungen noch nicht berechnet)'}.${stale ? ' Es gibt neue Partien – aktualisiere das Repertoire.' : ''}`
      : 'Noch keine Linien – es fehlen Partien in dieser Farbe. Das eingebaute Buch kannst du trotzdem üben.'));
    const prog = h('div', { class: 'muted small', id: `rep-prog-${c}` });
    if (building?.color === c) prog.append(h('span', { class: 'spin' }), building.text);
    card.append(prog);
    card.append(h('button', { class: 'btn block', id: `btn-build-${c}`, disabled: !!building, style: { marginTop: '8px' }, onclick: () => build(c, records, systems[c], root, again) },
      rep?.full ? 'Repertoire aktualisieren' : 'Mit Stockfish erweitern (ca. 1–2 Min)'));
    if (lines.length) {
      card.append(h('button', { class: 'btn block', id: `btn-lines-${c}`, style: { marginTop: '8px' }, onclick: () => { ui.showLines[c] = !ui.showLines[c]; again(); } }, ui.showLines[c] ? 'Linien ausblenden' : `Alle Linien ansehen (${lines.length})`));
      if (ui.showLines[c]) lines.forEach((l, i) => {
        const st = status(srs[l.id]);
        card.append(h('button', { class: 'orow', dataset: { line: i }, onclick: () => openTraining([l]) },
          h('div', { class: 'top' }, h('b', {}, l.name), h('span', { class: 'chipst ' + st }, STATUS_LABEL[st])),
          h('div', { class: 'sub' }, `${l.sans.length} Halbzüge${l.n ? ` · kam in ${l.n} deiner Partien vor` : ' · aus dem Buch'}${isDueRec(srs[l.id]) && st !== 'new' ? ' · fällig' : ''}`)));
      });
    }
    root.append(card);
  }
}

async function build(color, records, systemSel, root, again) {
  if (building) return;
  const sid = SYSTEMS[systemSel]?.color === color ? systemSel : null;
  building = { color, text: 'Starte …' };
  setHold(true, 'openings');
  again();
  let lastDraw = 0;
  try {
    await buildRepertoire({ color, systemId: sid, records, engine, maxEngine: MAX_ENGINE_POSITIONS, onProgress: (i, n, label) => {
      building.text = `${label} … ${i} von höchstens ${n}`;
      const el = document.getElementById(`rep-prog-${color}`);
      if (el && Date.now() - lastDraw > 300) { lastDraw = Date.now(); clear(el).append(h('span', { class: 'spin' }), building.text); }
    } });
    toast('Repertoire fertig.');
  } catch (e) { console.warn('Repertoire', e); toast('Die Engine antwortet nicht – Repertoire ohne Stockfish-Teil gespeichert.'); }
  finally { building = null; setHold(false, 'openings'); bus.emit('rep-changed'); again(); }
}

function selectEl(id, opts, value, onChange) {
  const el = h('select', { id }, ...opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

// ---------------------------------------------------------------- Übungs-Fenster
const stripNote = (t) => t || '';

/** Linien üben wie bei Chessable: Gegner zieht, du spielst den Repertoire-Zug */
export async function openTraining(list) {
  if (!list.length) return;
  const settings = await getSettings();
  const san = (s) => fmtSan(s, settings.german);
  const srs0 = await getSrs();
  const ov = openOverlay('Training');
  const queue = list.map((l) => ({ line: l, learn: status(srs0[l.id]) === 'new' }));
  const total = list.length; const results = []; const requeued = new Set();
  let idx = 0; let alive = true;
  const close = () => { alive = false; ov._cleanup = null; closeOverlay(); bus.emit('rep-changed'); };
  ov._cleanup = () => { alive = false; };

  function showLine() {
    const item = queue[idx];
    if (!item) return summary();
    clear(ov);
    const { line, learn } = item;
    const color = line.color;
    const chess = new Chess();
    const st = { ply: 0, wrongHere: 0, hints: 0, failed: false, busy: false, done: false, sel: null, waiting: false, stage: 0, helped: false, watch: learn };
    let board = null;
    const thisRun = {}; // Hintergrund-Schritte einer alten Linie dürfen die neue nicht verändern
    const live = () => alive && ov._run === thisRun;
    ov._run = thisRun;
    const prog = h('div', { class: 'prog' }, ...Array.from({ length: Math.max(total, idx + 1) }, (_, i) => h('i', { class: i < results.length ? (results[i] === 'ok' ? 'done' : 'fail') : i === idx ? 'cur' : '' })));
    const feedback = h('div', { id: 'feedback' });
    const actions = h('div', { class: 'row2', id: 'actions' });
    const prompt = h('div', { class: 'pz-prompt', id: 'tr-prompt' }, '');
    const sub = h('div', { class: 'pz-sub', id: 'tr-sub' }, '');
    board = new Board({ orientation: color, onTap: (sq) => tap(sq), onDragStart: (sq) => live() && !st.watch && st.waiting && !st.busy && !st.done && chess.get(sq)?.color === color });
    board.el.dataset.line = line.id;
    const thisBoard = board;
    const myMoves = line.ucis.filter((_, i) => i % 2 === (color === 'w' ? 0 : 1)).length;
    ov.append(
      h('div', { class: 'topbar' },
        h('button', { class: 'icon-btn', id: 'btn-tr-close', 'aria-label': 'Beenden', html: ICON.x, onclick: close }),
        h('div', { class: 'ttl' }, `Linie ${Math.min(idx + 1, total)} von ${total}`, h('small', {}, line.name)),
        h('div', { style: { width: '44px' } })),
      h('div', { class: 'page' }, prog,
        h('div', { class: 'pz-head' }, h('span', { class: 'tag ' + (learn ? 'defense' : 'attack') }, learn ? '📖 Neu lernen' : '🔁 Wiederholen'), h('span', { class: 'muted', style: { fontSize: '13px' } }, `Du spielst ${COLOR_NAME[color]} · ${myMoves} Züge`)),
        prompt, sub,
        h('div', { class: 'board-wrap' }, board.el), feedback, actions));
    board.setFen(chess.fen(), { animate: false });

    const hintBtn = h('button', { class: 'btn', id: 'btn-tr-hint', html: ICON.bulb + '<span>Hinweis</span>', onclick: () => hint() });
    const showBtn = h('button', { class: 'btn', id: 'btn-tr-show', onclick: () => hint(true) }, 'Zug zeigen');
    const watchBtn = h('button', { class: 'btn primary', id: 'btn-tr-watch', style: { gridColumn: '1 / -1' }, onclick: () => watchStep() }, 'Weiter');
    actions.append(learn ? watchBtn : hintBtn, ...(learn ? [] : [showBtn]));

    const expected = () => line.ucis[st.ply];
    const legal = (sq) => chess.moves({ square: sq, verbose: true });
    const playUci = (u) => chess.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    const firstSentence = (t) => { const x = stripNote(t || '').replace(/\s+/g, ' ').trim(); const m = x.match(/^.*?[.!?](\s|$)/); return (m ? m[0] : x).trim(); };

    // ---- Phase 1 (nur neue Linien): Linie ansehen, Zug für Zug, antippen = weiter ----
    function watchStep() {
      if (!live() || !st.watch || st.busy) return;
      if (st.ply >= line.ucis.length) { startPractice(); return; }
      const mine = chess.turn() === color;
      const u = expected();
      const sanTxt = san(line.sans[st.ply]);
      const m = playUci(u);
      board.setFen(chess.fen(), { animate: true });
      board.setState({ last: [m.from, m.to], check: checkSquare(chess.fen()), arrows: [], badge: null, selected: null, dots: [] });
      const why = mine ? firstSentence(line.notes[st.ply]) : '';
      prompt.textContent = `${Math.floor(st.ply / 2) + 1}${st.ply % 2 ? '…' : '.'} ${sanTxt}`;
      sub.textContent = mine ? (why || 'Das ist dein Zug im Repertoire.') : 'Der Gegner antwortet so.';
      st.ply++;
      if (st.ply >= line.ucis.length) { watchBtn.textContent = 'Jetzt du!'; watchBtn.id = 'btn-tr-practice'; }
    }
    function startPractice() {
      st.watch = false; st.ply = 0;
      chess.reset();
      board.setFen(chess.fen(), { animate: false });
      board.setState({ last: null, check: null, arrows: [], badge: null, selected: null, dots: [] });
      clear(actions).append(hintBtn, showBtn);
      clear(feedback);
      next();
    }

    // ---- Hilfe nur auf Wunsch, gestuft: 1× Figur leuchtet, 2× (oder „Zug zeigen“) Pfeil ----
    function hint(direct = false) {
      if (!st.waiting || st.busy || st.done) return;
      const u = expected();
      st.helped = true; st.hints++;
      if (!direct && st.stage === 0) {
        st.stage = 1;
        board.setState({ glow: u.slice(0, 2) });
        sub.textContent = 'Diese Figur musst du ziehen.';
        return;
      }
      st.stage = 2;
      board.setState({ glow: null, arrows: [{ from: u.slice(0, 2), to: u.slice(2, 4), color: '#e8902c' }] });
      sub.textContent = 'Der orange Pfeil zeigt den Zug. Spiel ihn selbst.';
      hintBtn.disabled = true; showBtn.disabled = true;
    }

    async function next() {
      if (st.watch) { prompt.textContent = 'Linie ansehen'; sub.textContent = 'Tippe auf „Weiter“ – Zug für Zug mit kurzer Erklärung.'; return; }
      while (live() && st.ply < line.ucis.length) {
        const isMine = chess.turn() === color;
        if (!isMine) {
          st.busy = true;
          prompt.textContent = 'Der Gegner zieht …'; sub.textContent = '';
          await sleep(st.ply === 0 ? 350 : 650);
          if (!live() || board !== thisBoard) return;
          const m = playUci(expected());
          board.setFen(chess.fen(), { animate: true });
          board.setState({ last: [m.from, m.to], check: checkSquare(chess.fen()), arrows: [], badge: null, selected: null, dots: [] });
          st.ply++; st.busy = false;
          continue;
        }
        // ich bin dran
        st.waiting = true; st.sel = null;
        st.wrongHere = 0; st.stage = 0; st.helped = false;
        hintBtn.disabled = false; showBtn.disabled = false;
        board.setState({ glow: null, arrows: [] });
        prompt.textContent = 'Dein Zug!';
        sub.textContent = learn ? 'Jetzt ohne Hilfe. Hinweis gibt es nur auf Wunsch.' : 'Welchen Zug spielst du in deinem Repertoire?';
        const ok = await new Promise((res) => { st.resolve = res; });
        if (!live() || board !== thisBoard) return;
        st.waiting = false;
        if (ok === 'stop') return;
      }
      if (live()) finish();
    }

    function tap(sq) {
      if (live() && st.watch) { watchStep(); return; }
      if (!live() || !st.waiting || st.busy || st.done) return;
      const piece = chess.get(sq);
      if (st.sel) {
        const target = legal(st.sel).filter((m) => m.to === sq);
        if (target.length) { attempt(st.sel, sq, target[0]); return; }
      }
      if (piece && piece.color === color) { st.sel = sq; board.setState({ selected: sq, dots: legal(sq).map((m) => ({ sq: m.to, capture: !!m.captured })) }); }
      else { st.sel = null; board.setState({ selected: null, dots: [] }); }
    }

    async function attempt(from, to, mv) {
      const promotion = mv.promotion ? 'q' : undefined;
      const uci = from + to + (promotion || '');
      st.busy = true; st.sel = null;
      board.setState({ selected: null, dots: [], arrows: [], glow: null });
      if (uci === expected()) {
        const m = playUci(uci);
        board.setFen(chess.fen(), { animate: true });
        board.setState({ last: [m.from, m.to], check: checkSquare(chess.fen()), badge: { sq: m.to, cls: 'best' } });
        showWhy(line.notes[st.ply] || '', true);
        st.ply++; st.busy = false;
        st.resolve?.('ok');
        return;
      }
      // falscher Zug
      const test = new Chess(chess.fen()); test.move({ from, to, promotion });
      const altSan = test.history({ verbose: true }).pop()?.san;
      const isAlt = altSan && (line.alts[st.ply] || []).includes(altSan);
      board.setFen(test.fen(), { animate: true });
      board.setState({ last: [from, to], badge: { sq: to, cls: isAlt ? 'good' : 'mistake' }, wrong: isAlt ? null : to });
      board.pieces.get(to)?.el.classList.add('shake');
      playSound('bad');
      st.wrongHere++; st.failed = true;
      const second = st.wrongHere >= 2;
      clear(feedback).append(h('div', { class: 'feedback bad' }, h('b', {}, isAlt ? 'Auch spielbar – aber nicht dein Repertoire-Zug.' : 'Nicht ganz.'),
        h('p', {}, second ? 'Zweiter Fehlversuch – ich zeige dir den Zug.' : 'Versuch es nochmal.')));
      await sleep(second ? 700 : 600);
      if (!live() || board !== thisBoard) return;
      board.setFen(chess.fen(), { animate: true, silent: true });
      board.setState({ last: null, badge: null, wrong: null, check: checkSquare(chess.fen()) });
      st.busy = false;
      if (second) reveal();
    }

    function showWhy(text, good) {
      clear(feedback);
      if (!text) { feedback.append(h('div', { class: 'feedback ok' }, h('b', {}, good ? 'Richtig!' : ''))); return; }
      feedback.append(h('div', { class: 'feedback ok', id: 'tr-why' }, h('b', {}, `Richtig: ${san(line.sans[st.ply])}`), h('p', {}, stripNote(text))));
    }

    async function reveal() {
      if (!st.waiting || st.done) return;
      st.waiting = false; st.failed = true; st.busy = true;
      board.setState({ glow: null });
      const u = expected();
      const m = playUci(u);
      board.setState({ selected: null, dots: [], arrows: [] });
      board.setFen(chess.fen(), { animate: true });
      board.setState({ last: [m.from, m.to], badge: { sq: m.to, cls: 'best' }, check: checkSquare(chess.fen()) });
      clear(feedback).append(h('div', { class: 'feedback bad', id: 'tr-reveal' }, h('b', {}, `Dein Zug hier: ${san(line.sans[st.ply])}`), h('p', {}, line.notes[st.ply] || 'Das ist der Zug aus deinem Repertoire.')));
      await sleep(700);
      if (!live() || board !== thisBoard) return;
      st.ply++; st.busy = false;
      st.resolve?.('ok');
    }

    async function finish() {
      st.done = true; st.waiting = false;
      const clean = !st.failed && st.hints === 0;
      // Neue Linie: nur „gelernt“, wenn ich sie danach ohne Hilfe gespielt habe – sonst zählt sie als nicht gekonnt
      const rec = await recordResult(line.id, { clean, learn: learn && clean });
      await markRepDone(line.id);
      results.push(clean ? 'ok' : 'fail');
      playSound(clean ? 'good' : 'bad');
      if (!clean && !requeued.has(line.id)) { requeued.add(line.id); queue.push({ line, learn: false }); }
      bus.emit('rep-changed');
      const last = idx >= queue.length - 1;
      clear(actions); clear(feedback);
      prompt.textContent = clean ? (learn ? 'Linie gelernt!' : 'Linie geschafft!') : 'Diese Linie üben wir nochmal.';
      sub.textContent = '';
      const mine = line.ucis.map((_, i) => i).filter((i) => i % 2 === (color === 'w' ? 0 : 1));
      const stt = status(rec);
      feedback.append(h('div', { class: 'feedback ' + (clean ? 'ok' : 'bad'), id: 'tr-done' },
        h('b', {}, learn && clean ? 'Ohne Hilfe gespielt – wir fragen dich später ab.' : clean ? (stt === 'mastered' ? 'Sicher! Diese Linie sitzt.' : 'Richtig – ohne Fehler.') : 'Mit Hilfe oder Fehlern – zählt als nicht gekonnt, kommt bald wieder.'),
        h('p', { class: 'muted' }, stt === 'mastered' ? `${MASTER}-mal in Folge richtig. Wiederholung in zwei Wochen.` : learn && clean ? 'Wiederholung in etwa 10 Minuten.' : clean ? `Noch ${MASTER - rec.streak}-mal fehlerfrei, dann gilt sie als sicher.` : 'Wiederholung in etwa 10 Minuten.'),
        h('p', {}, h('b', {}, 'Deine Züge: '), mine.map((i) => `${Math.floor(i / 2) + 1}${i % 2 ? '…' : '.'}${san(line.sans[i])}`).join('  '))));
      actions.append(h('button', { class: 'btn primary', id: 'btn-tr-next', style: { gridColumn: '1 / -1' }, onclick: () => { idx++; showLine(); } }, last ? 'Fertig' : 'Weiter'));
      actions.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }

    next();
  }

  function summary() {
    clear(ov);
    const ok = results.filter((r) => r === 'ok').length;
    ov.append(
      h('div', { class: 'topbar' }, h('button', { class: 'icon-btn', 'aria-label': 'Schließen', html: ICON.x, onclick: close }), h('div', { class: 'ttl' }, 'Geschafft'), h('div', { style: { width: '44px' } })),
      h('div', { class: 'page' }, h('div', { class: 'card', style: { textAlign: 'center', padding: '28px 16px' } },
        h('div', { style: { fontSize: '44px', fontWeight: 800, color: 'var(--green)' } }, `${ok} / ${results.length}`),
        h('p', {}, 'Linien ohne Hilfe gespielt'),
        results.length - ok ? h('p', { class: 'muted' }, `${results.length - ok} Linien kommen bald nochmal – genau dafür ist das Training da.`) : h('p', { class: 'muted' }, 'Sehr gut!')),
        h('button', { class: 'btn primary block', id: 'btn-tr-done', onclick: close }, 'Fertig')));
  }

  showLine();
}
