// Rätsel aus eigenen Fehlern (Angriff + Verteidigung) mit Wiederholung bis sicher gelöst
import { Chess } from '../../vendor/chess.js';
import { h, $, clear, fmtSan, fmtDate, MODE_LABEL, toast, bus, sleep } from '../util.js';
import { db, getSettings } from '../db.js';
import { Board, checkSquare } from '../board.js';
import { ICON } from '../icons.js';
import { CLASS_LABEL } from '../analysis.js';
import { buildPuzzleText, copyText } from '../share.js';
import { closeOverlay, openGame } from './game.js';
import { MASTER, RANGES, DAILY_SIZES, isMastered, isDue, inRange, pickBest, getDailyPlan, setRange, setDailySize, markDone } from '../daily.js';

const MIN = 60 * 1000; const DAY = 24 * 60 * MIN;
// Abstände bis zur nächsten Wiederholung nach 0,1,2 sauberen Lösungen in Folge
const INTERVALS = [10 * MIN, 1 * DAY, 3 * DAY, 60 * DAY];
const SESSION_SIZE = 10;
export { isMastered, isDue };

export async function renderPuzzles(root) {
  const plan = await getDailyPlan();
  const { all, days, size } = plan;
  clear(root);
  root.append(h('div', { class: 'page-title' }, 'Rätsel'));
  if (!all.length) {
    root.append(h('div', { class: 'empty' }, h('b', {}, 'Noch keine Rätsel'),
      'Sobald Partien analysiert sind, entstehen hier automatisch Rätsel aus deinen Fehlern. Das kann einen Moment dauern.'));
    return;
  }
  // Zeitraum-Filter (wird gespeichert)
  root.append(h('div', { class: 'chips', id: 'range-chips' }, ...RANGES.map(([d, label]) =>
    h('button', { class: 'chip' + (d === days ? ' active' : ''), dataset: { days: d }, onclick: async () => { await setRange(d); bus.emit('puzzles-changed'); renderPuzzles(root); } }, label))));
  const view = all.filter((p) => inRange(p, days));
  const hidden = all.length - view.length;
  const mastered = view.filter(isMastered);
  const open = view.filter((p) => !isMastered(p));
  const att = view.filter((p) => p.type === 'attack'); const def = view.filter((p) => p.type === 'defense');
  const left = plan.puzzles.length;
  root.append(h('div', { class: 'tile-row' },
    h('div', { class: 'tile' }, h('b', { id: 'tile-open' }, left), h('span', {}, 'Heute offen')),
    h('div', { class: 'tile' }, h('b', {}, `${mastered.length}`), h('span', {}, 'Sicher gelöst')),
    h('div', { class: 'tile' }, h('b', {}, view.length), h('span', {}, days ? 'Im Zeitraum' : 'Rätsel gesamt'))));
  const start = (list) => openPuzzleSession(list);
  const doneToday = plan.done.length;
  root.append(h('button', { class: 'btn primary block', id: 'btn-practice', disabled: !left, onclick: () => start(plan.puzzles) },
    left ? `Tagesrunde starten (${left} Rätsel)` : doneToday ? `Tagesrunde geschafft (${doneToday} gelöst)` : 'Heute ist nichts fällig'));
  if (!left && open.length) {
    root.append(h('button', { class: 'btn block', id: 'btn-extra', style: { marginTop: '8px' }, onclick: () => start(pickBest(open, SESSION_SIZE)) }, 'Trotzdem weiter üben'));
  }
  root.append(h('div', { class: 'card', style: { marginTop: '14px' } }, h('h3', {}, 'Tagesrunde'),
    h('label', { class: 'f', for: 'sel-daily' }, 'Rätsel pro Tag'),
    selectEl('sel-daily', DAILY_SIZES.map((n) => [n, `${n} Rätsel`]), size, async (v) => { await setDailySize(+v); bus.emit('puzzles-changed'); renderPuzzles(root); }),
    h('p', { class: 'muted', style: { margin: '10px 0 0', fontSize: '13px' } }, 'Zuerst Patzer, dann Fehler – bevorzugt die Fehlerarten, die bei dir oft vorkommen. Ähnliche Stellungen kommen nicht doppelt.')));
  const pct = (n) => (view.length ? Math.round((n / view.length) * 100) : 0);
  root.append(h('div', { class: 'card' }, h('h3', {}, 'Deine Rätsel'),
    bar('Angriff', att.length, view.length, '#7fe0a0', `${att.length}`),
    bar('Verteidigung', def.length, view.length, '#ffb36b', `${def.length}`),
    bar('Sicher gelöst', mastered.length, view.length, '#81b64c', `${pct(mastered.length)} %`),
    hidden ? h('p', { class: 'muted', id: 'hidden-note', style: { margin: '10px 0 0', fontSize: '13px' } }, `${hidden} ältere Rätsel sind ausgeblendet. Unter „Alle“ findest du sie weiter.`) : null));
  root.append(h('div', { class: 'card' }, h('h3', {}, 'So funktioniert es'),
    h('p', { style: { margin: '0 0 8px', fontSize: '14px' } }, h('b', {}, 'Angriff: '), 'Du hast eine starke Chance (Figur gewinnen, Matt) verpasst. Finde den besten Zug.'),
    h('p', { style: { margin: '0 0 8px', fontSize: '14px' } }, h('b', {}, 'Verteidigung: '), 'Der Gegner drohte etwas, und dein Zug hat es übersehen. Erkenne die Drohung und wehre sie ab.'),
    h('p', { class: 'muted', style: { margin: 0, fontSize: '14px' } }, `Falsch gelöste Rätsel kommen wieder (nach 10 Minuten, dann in den nächsten Tagesrunden), auch wenn sie älter werden. Wenn du ein Rätsel ${MASTER}-mal richtig und ohne Hinweis löst (heute, morgen, in ein paar Tagen), gilt es als sicher gelöst.`)));
}

function selectEl(id, opts, value, onChange) {
  const el = h('select', { id }, ...opts.map(([v, l]) => h('option', { value: v, selected: String(v) === String(value) }, l)));
  el.addEventListener('change', () => onChange(el.value));
  return el;
}

function bar(label, v, total, color, txt) {
  const fill = h('i', { style: { background: color } });
  requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = total ? (v / total) * 100 + '%' : '0'; }));
  return h('div', { class: 'hbar' }, h('span', {}, label), h('div', { class: 'track' }, fill), h('span', { class: 'v' }, txt));
}

/** Rätsel-Runde in einem Vollbild-Fenster */
export async function openPuzzleSession(list) {
  if (!list.length) return;
  const settings = await getSettings();
  const san = (s) => fmtSan(s, settings.german);
  const games = new Map((await db.getAll('games')).map((g) => [g.id, g]));
  const ov = $('#overlay'); clear(ov); ov.hidden = false;
  const queue = list.map((p) => ({ ...p }));
  const results = []; // 'ok' | 'fail'
  const total = list.length;
  let idx = 0; let requeued = new Set();
  let board; let timer;

  const close = () => { clearTimeout(timer); ov._cleanup = null; closeOverlay(); bus.emit('puzzles-changed'); bus.emit('games-changed'); };
  ov._cleanup = () => clearTimeout(timer);

  function showPuzzle() {
    const pz = queue[idx];
    if (!pz) return summary();
    const game = games.get(pz.gameId);
    const chess = new Chess(pz.fen);
    const st = { selected: null, wrong: 0, hints: 0, done: false, busy: false };
    clearTimeout(timer);
    clear(ov);
    board = new Board({ orientation: pz.side, onTap: (sq) => tap(sq), onDragStart: (sq) => !st.done && !st.busy && chess.get(sq)?.color === pz.side });
    board.el.dataset.puzzle = pz.id;
    const thisBoard = board; // Hintergrund-Animationen dürfen nie ein späteres Rätsel verändern
    const prog = h('div', { class: 'prog' }, ...Array.from({ length: Math.max(total, idx + 1) }, (_, i) => h('i', { class: i < results.length ? (results[i] === 'ok' ? 'done' : 'fail') : i === idx ? 'cur' : '' })));
    const feedback = h('div', { id: 'feedback' });
    const actions = h('div', { class: 'row2', id: 'actions' });
    const promptTxt = pz.type === 'attack'
      ? (pz.mateIn ? `Finde Matt in ${pz.mateIn}!` : 'Finde den stärksten Zug!')
      : (chess.inCheck() ? 'Du stehst im Schach – wie rettest du dich?' : 'Der Gegner droht etwas. Wie wehrst du es ab?');
    const sub = pz.type === 'attack' ? 'Hier hattest du in deiner Partie eine Chance. Was hättest du spielen sollen?' : 'Schau genau: Was will der Gegner als Nächstes tun?';
    ov.append(
      h('div', { class: 'topbar' },
        h('button', { class: 'icon-btn', id: 'btn-pz-close', 'aria-label': 'Beenden', html: ICON.x, onclick: close }),
        h('div', { class: 'ttl' }, `Rätsel ${Math.min(idx + 1, total)} von ${total}`, h('small', {}, `${fmtDate(pz.date)} · gegen ${pz.opp}`)),
        h('div', { style: { width: '44px' } })),
      h('div', { class: 'page' },
        prog,
        h('div', { class: 'pz-head' }, h('span', { class: 'tag ' + pz.type }, pz.type === 'attack' ? '⚔ Angriff' : '🛡 Verteidigung'), h('span', { class: 'muted', style: { fontSize: '13px' } }, `${pz.side === 'w' ? 'Weiß' : 'Schwarz'} am Zug`)),
        h('div', { class: 'pz-prompt', id: 'pz-prompt' }, promptTxt),
        h('div', { class: 'pz-sub', id: 'pz-sub' }, sub),
        h('div', { class: 'board-wrap' }, board.el),
        feedback, actions));
    board.setFen(pz.fen, { animate: false });
    board.setState({ check: checkSquare(pz.fen) });

    const hintBtn = h('button', { class: 'btn', id: 'btn-hint', html: ICON.bulb + '<span>Hinweis</span>', onclick: () => hint() });
    const solveBtn = h('button', { class: 'btn', id: 'btn-solution', onclick: () => reveal(false) }, 'Lösung zeigen');
    actions.append(hintBtn, solveBtn);

    function hint() {
      if (st.done || st.busy) return;
      st.hints++;
      if (pz.type === 'defense' && pz.threat && st.hints === 1) {
        board.setState({ arrows: [{ from: pz.threat.uci.slice(0, 2), to: pz.threat.uci.slice(2, 4), color: '#e8902c' }] });
        $('#pz-sub').textContent = `Hinweis: Der Gegner droht ${san(pz.threat.san)} (orange Pfeil). Wie verhinderst du das?`;
      } else {
        board.setState({ hint: pz.best.slice(0, 2), arrows: [] });
        $('#pz-sub').textContent = 'Hinweis: Mit dieser Figur (grün markiert) gibt es den besten Zug.';
        $('#btn-hint').disabled = true;
      }
    }

    function legal(sq) { return chess.moves({ square: sq, verbose: true }); }

    function tap(sq) {
      if (st.done || st.busy) return;
      const piece = chess.get(sq);
      if (st.selected) {
        const target = legal(st.selected).filter((m) => m.to === sq);
        if (target.length) { attempt(st.selected, sq, target[0]); return; }
      }
      if (piece && piece.color === pz.side) {
        st.selected = sq;
        board.setState({ selected: sq, hint: null, dots: legal(sq).map((m) => ({ sq: m.to, capture: !!m.captured })) });
      } else { st.selected = null; board.setState({ selected: null, dots: [] }); }
    }

    function attempt(from, to, mv) {
      if (mv.promotion) {
        const box = h('div', { class: 'promo' });
        ['q', 'r', 'b', 'n'].forEach((p) => box.append(h('button', { onclick: () => { box.remove(); doMove(from, to, p); } }, h('img', { src: `vendor/pieces/${pz.side}${p.toUpperCase()}.svg`, alt: p }))));
        board.el.append(box);
      } else doMove(from, to, undefined);
    }

    async function doMove(from, to, promotion) {
      const uci = from + to + (promotion || '');
      st.busy = true;
      board.setState({ selected: null, dots: [], hint: null });
      const test = new Chess(pz.fen);
      test.move({ from, to, promotion });
      board.setFen(test.fen(), { animate: true });
      board.setState({ last: [from, to], check: checkSquare(test.fen()) });
      if (pz.accepted.includes(uci)) {
        board.setState({ badge: { sq: to, cls: 'best' }, arrows: [] });
        st.done = true; st.busy = false;
        finish(true, uci);
      } else {
        st.wrong++;
        board.setState({ badge: { sq: to, cls: 'mistake' } });
        const mypiece = board.pieces.get(to)?.el;
        mypiece?.classList.add('shake');
        clear(feedback).append(h('div', { class: 'feedback bad' }, h('b', {}, 'Nicht ganz.'), h('p', {}, st.wrong >= 2 ? 'Das war der zweite Versuch. Ich zeige dir die Lösung.' : 'Dieser Zug reicht nicht. Versuch es noch einmal oder nimm einen Hinweis.')));
        await sleep(900);
        if (board !== thisBoard) return;
        board.setFen(pz.fen, { animate: true });
        board.setState({ last: null, badge: null, check: checkSquare(pz.fen) });
        st.busy = false;
        if (st.wrong >= 2) reveal(true);
      }
    }

    async function finish(correct, uci) {
      const clean = correct && st.wrong === 0 && st.hints === 0;
      const rec = queue[idx];
      rec.attempts = (rec.attempts || 0) + 1;
      rec.last = Date.now();
      if (correct) rec.solved = (rec.solved || 0) + 1;
      if (clean) { rec.streak = (rec.streak || 0) + 1; rec.box = Math.min(3, rec.streak); rec.due = Date.now() + INTERVALS[Math.min(rec.streak, 3)]; }
      else { rec.streak = 0; rec.box = 0; rec.due = Date.now() + INTERVALS[0]; }
      await db.put('puzzles', stripRuntime(rec));
      await markDone(rec.id);
      results.push(clean ? 'ok' : 'fail');
      if (!clean && !requeued.has(rec.id)) { requeued.add(rec.id); queue.push({ ...rec }); }
      bus.emit('puzzles-changed');
      const mastered = isMastered(rec);
      const bestSan = pz.line[0];
      clear(actions);
      clear(feedback);
      const fb = h('div', { class: 'feedback ' + (correct ? 'ok' : 'bad') },
        h('b', {}, correct ? (clean ? 'Richtig! Stark gelöst.' : 'Richtig – aber mit Hilfe.') : 'Hier die Lösung'),
        h('p', {}, h('b', {}, 'Bester Zug: '), san(bestSan), pz.mateIn ? ` – das führt zu Matt in ${pz.mateIn}.` : '.'),
        pz.type === 'defense' && pz.threat ? h('p', {}, `Der Gegner drohte ${san(pz.threat.san)}${pz.threat.mate ? ' (Matt!)' : ''}. Dein Zug in der Partie war `, h('b', {}, san(pz.myMove)), ` (${CLASS_LABEL[pz.myCls]}).`) : h('p', {}, `In der Partie hast du `, h('b', {}, san(pz.myMove)), ` gespielt (${CLASS_LABEL[pz.myCls]}, ca. ${Math.round(pz.loss)} % Gewinnchance verloren).`),
        pz.line.length > 1 ? h('p', { class: 'muted', id: 'pz-line' }, 'Mögliche Fortsetzung: ' + pz.line.map(san).join(' ')) : null,
        mastered ? h('p', {}, h('b', {}, `Sicher gelöst! ${MASTER}-mal in Folge richtig – dieses Rätsel kommt nicht mehr dran.`)) : clean ? h('p', { class: 'muted' }, `Noch ${MASTER - rec.streak}-mal richtig lösen, dann gilt es als sicher gelöst. Wiederholung: ${rec.streak === 1 ? 'morgen' : 'in ein paar Tagen'}.`) : h('p', { class: 'muted' }, 'Dieses Rätsel kommt später wieder, bis du es sicher löst.'));
      feedback.append(fb);
      const last = idx >= queue.length - 1;
      actions.append(
        h('button', { class: 'btn primary', id: 'btn-next', style: { gridColumn: '1 / -1' }, onclick: () => { idx++; showPuzzle(); } }, last ? 'Fertig' : 'Weiter'),
        h('button', { class: 'btn', id: 'btn-to-game', onclick: () => { clearTimeout(timer); closeOverlay(); openGame(pz.gameId, { ply: pz.ply + 1 }); } }, 'Zur Partie'),
        h('button', { class: 'btn', id: 'btn-pz-claude', html: ICON.copy + '<span>An Claude</span>', onclick: () => copyText(buildPuzzleText({ puzzle: pz, game })) }));
      // Lösung am Brett zeigen: bester Zug, dann Fortsetzung
      if (!correct) { board.setFen(pz.fen, { animate: false }); board.setState({ badge: null, last: null }); }
      actions.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      await sleep(correct ? 500 : 150);
      if (board !== thisBoard) return;
      playLine(pz);
    }

    async function playLine(pz2) {
      const c = new Chess(pz2.fen);
      // Fortsetzung aus gespeicherter SAN-Liste nachspielen
      const sans = pz2.line.slice(0, 5);
      for (let i = 0; i < sans.length; i++) {
        let m;
        try { m = c.move(sans[i]); } catch { break; }
        if (board !== thisBoard || !board.el.isConnected) return;
        board.setFen(c.fen(), { animate: true });
        board.setState({ last: [m.from, m.to], badge: i === 0 ? { sq: m.to, cls: 'best' } : null, check: checkSquare(c.fen()), arrows: [] });
        await sleep(i === 0 ? 900 : 800);
      }
    }
    async function reveal(auto) {
      if (st.done) return;
      st.done = true; st.busy = false;
      board.setState({ selected: null, dots: [], hint: null, arrows: [{ from: pz.best.slice(0, 2), to: pz.best.slice(2, 4), color: '#81b64c' }] });
      await finish(false, null);
    }
  }

  function summary() {
    clear(ov);
    const ok = results.filter((r) => r === 'ok').length;
    const fails = results.length - ok;
    ov.append(
      h('div', { class: 'topbar' }, h('button', { class: 'icon-btn', 'aria-label': 'Schließen', html: ICON.x, onclick: close }), h('div', { class: 'ttl' }, 'Geschafft'), h('div', { style: { width: '44px' } })),
      h('div', { class: 'page' }, h('div', { class: 'card', style: { textAlign: 'center', padding: '28px 16px' } },
        h('div', { style: { fontSize: '44px', fontWeight: 800, color: 'var(--green)' } }, `${ok} / ${results.length}`),
        h('p', {}, 'sauber gelöst (ohne Hinweis, beim ersten Versuch)'),
        fails ? h('p', { class: 'muted' }, `${fails} Rätsel kommen später nochmal – genau dafür ist das Training da.`) : h('p', { class: 'muted' }, 'Alles richtig. Sehr gut!')),
        h('button', { class: 'btn primary block', id: 'btn-pz-done', onclick: close }, 'Fertig')));
  }

  showPuzzle();
}

const stripRuntime = (p) => { const { ...rest } = p; return rest; };
