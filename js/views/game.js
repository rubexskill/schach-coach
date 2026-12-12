// Partie ansehen: Brett, Bewertungsbalken, Zugbewertung, Pfeil, Variante, Graph, Zugliste
import { Chess } from '../../vendor/chess.js';
import { h, $, clear, fmtEval, fmtSan, fmtDate, MODE_LABEL, toast, bus } from '../util.js';
import { db, getSettings } from '../db.js';
import { parseGame } from '../chesscom.js';
import { Board, checkSquare } from '../board.js';
import { ICON } from '../icons.js';
import { CLASSES, CLASS_LABEL, CLASS_SYMBOL, winPct, lineToSan } from '../analysis.js';
import { buildGameText, copyText } from '../share.js';
import { analyzeOne } from '../queue.js';
import { explainBrilliant, buildBrilliantText } from '../explain.js';

const BAD = new Set(['inaccuracy', 'mistake', 'blunder']);
const NO_ARROW = new Set(['best', 'brilliant', 'forced']);
const fmtPct = (v) => (v == null ? '–' : Math.round(v) + ' %');
const fmtClock = (s) => { if (s == null) return ''; const m = Math.floor(s / 60); const sec = Math.floor(s % 60); return `${m}:${String(sec).padStart(2, '0')}`; };

/** Vollbild-Fenster öffnen (gleitet von rechts herein) */
export function openOverlay(view = '') {
  const ov = $('#overlay');
  ov.dataset.view = view;
  clearTimeout(ov._ct); ov.classList.remove('closing');
  clear(ov); ov.hidden = false;
  return ov;
}

/** Schließen: gleitet nach rechts hinaus (wie in iOS), dann wird aufgeräumt */
export function closeOverlay() {
  const ov = $('#overlay');
  ov._cleanup?.(); ov._cleanup = null;
  if (ov.hidden) return;
  clearTimeout(ov._ct);
  ov.classList.add('closing');
  ov._ct = setTimeout(() => { ov.classList.remove('closing'); ov.hidden = true; clear(ov); }, 200);
}

export async function openGame(id, { ply: startPly = null } = {}) {
  const game = await db.get('games', id);
  if (!game) return;
  const settings = await getSettings();
  const analysis = await db.get('analyses', id);
  let parsed;
  try { parsed = parseGame(game.pgn); } catch (e) { toast('Diese Partie konnte nicht gelesen werden.'); return; }
  const n = parsed.moves.length;
  const san = (s) => fmtSan(s, settings.german);
  const ov = openOverlay('Partie');

  const st = { ply: startPly ?? (analysis ? 0 : 0), orient: game.color, mode: 'auto', variation: null, timer: null, moreOpen: false };
  if (startPly == null) st.ply = 0;
  const me = game.color; const opp = me === 'w' ? 'b' : 'w';
  const baseSecs = parseInt(String(game.tc).split('+')[0], 10) || 0;

  // ---- Grundgerüst ----
  const board = new Board({ orientation: st.orient });
  const evalFill = h('div', { class: 'fill' });
  const evalLbl = h('div', { class: 'lbl' });
  const evalbar = h('div', { class: 'evalbar fill-bottom', 'aria-label': 'Bewertungsbalken' }, evalFill, evalLbl);
  const topPl = h('div', { class: 'pl' }); const botPl = h('div', { class: 'pl' });
  const info = h('div', { class: 'info-card' });
  const banner = h('div', { class: 'banner', hidden: true });
  const lineCard = h('div', { class: 'card' });
  const graphCard = h('div', { class: 'card' }, h('h3', {}, 'Verlauf'));
  const countCard = h('div', { class: 'card' });
  const movelist = h('div', { class: 'movelist strip', 'aria-label': 'Züge' });

  const navBtn = (icon, label, fn) => h('button', { 'aria-label': label, html: icon, onclick: () => { stopPlay(); fn(); } });
  const segBar = h('div', { class: 'seg', hidden: true });
  const nav = h('div', { class: 'nav' },
    navBtn(ICON.first, 'Zum Anfang', () => jump('first')), navBtn(ICON.prev, 'Ein Zug zurück', () => jump(-1)),
    navBtn(ICON.next, 'Ein Zug vor', () => jump(1)), navBtn(ICON.last, 'Zum Ende', () => jump('last')));

  const topbar = h('div', { class: 'topbar' },
    h('button', { class: 'icon-btn', 'aria-label': 'Zurück', id: 'btn-back', html: ICON.back, onclick: () => { closeOverlay(); bus.emit('games-changed'); } }),
    h('div', { class: 'ttl' }, `${game.me} – ${game.opp}`, h('small', {}, `${MODE_LABEL[game.mode]} · ${fmtDate(game.end, true)}`)),
    h('button', { class: 'icon-btn', 'aria-label': 'Brett drehen', id: 'btn-flip', html: ICON.flip, onclick: () => { st.orient = st.orient === 'w' ? 'b' : 'w'; board.setOrientation(st.orient); render(); } }));

  // Brett bleibt oben stehen; nur der Bereich darunter scrollt (nichts wird angeschnitten)
  const stage = h('div', { class: 'stage' },
    topPl,
    h('div', { class: 'board-row' }, evalbar, h('div', { class: 'board-wrap' }, board.el)),
    botPl);
  const page = h('div', { class: 'page below' },
    info, movelist, banner, lineCard, graphCard, countCard,
    h('button', { class: 'btn block', id: 'btn-claude', style: { marginTop: '4px' }, html: ICON.copy + '<span>Stellung an Claude schicken</span>', onclick: () => copyText(buildGameText({ game, parsed, analysis, ply: st.ply, settings })) }));
  ov.append(topbar, stage, page, h('div', { class: 'foot' }, segBar, nav));

  // Wischen auf dem Brett = Zug vor/zurück
  let tx = null;
  board.el.addEventListener('touchstart', (e) => { tx = e.touches[0].clientX; }, { passive: true });
  board.el.addEventListener('touchend', (e) => { if (tx == null) return; const dx = e.changedTouches[0].clientX - tx; tx = null; if (Math.abs(dx) > 45) { stopPlay(); jump(dx < 0 ? 1 : -1); } });
  const onKey = (e) => {
    if (e.key === 'ArrowLeft') { stopPlay(); jump(-1); } else if (e.key === 'ArrowRight') { stopPlay(); jump(1); }
    else if (e.key === 'ArrowUp' || e.key === 'Home') jump('first'); else if (e.key === 'ArrowDown' || e.key === 'End') jump('last');
    else if (e.key === 'Escape') closeOverlay();
  };
  document.addEventListener('keydown', onKey);
  ov._cleanup = () => { document.removeEventListener('keydown', onKey); stopPlay(); };

  // ---- Navigation ----
  function jump(d) {
    const v = st.variation;
    if (v) {
      if (d === 'first') v.k = 0; else if (d === 'last') v.k = v.ucis.length; else v.k = Math.max(0, Math.min(v.ucis.length, v.k + d));
    } else if (d === 'first') st.ply = 0; else if (d === 'last') st.ply = n; else st.ply = Math.max(0, Math.min(n, st.ply + d));
    render();
  }
  function stopPlay() { if (st.timer) { clearInterval(st.timer); st.timer = null; } }
  function enterVariation(base, ucis, k) {
    const c = new Chess(parsed.fens[base]);
    const fens = [c.fen()]; const sans = []; const okUcis = [];
    for (const u of ucis) { try { const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); sans.push(m.san); fens.push(c.fen()); okUcis.push(u); } catch { break; } }
    st.variation = { base, ucis: okUcis, sans, fens, k };
    render();
  }
  function playVariation(base, ucis) {
    stopPlay();
    enterVariation(base, ucis, 0);
    st.timer = setInterval(() => {
      const v = st.variation;
      if (!v || v.k >= v.ucis.length) { stopPlay(); return; }
      v.k++; render();
    }, 750);
  }

  // ---- Zeichnen ----
  function lineChips(base, ucis, onPick) {
    const fen = parsed.fens[base];
    const parts = fen.split(' ');
    let num = +parts[5]; let white = parts[1] === 'w';
    const sans = lineToSan(fen, ucis, 8);
    const box = h('div', { class: 'line-moves' });
    sans.forEach((s, i) => {
      if (white) box.append(h('span', { class: 'num' }, `${num}.`));
      else if (i === 0) box.append(h('span', { class: 'num' }, `${num}...`));
      const cur = st.variation && st.variation.base === base && st.variation.k === i + 1;
      box.append(h('button', { class: cur ? 'cur' : '', onclick: () => { stopPlay(); onPick(i + 1); } }, san(s)));
      if (!white) num++;
      white = !white;
    });
    return box;
  }

  function resolveMode() {
    if (!analysis) return 'off';
    const a = st.ply > 0 ? analysis.moves[st.ply - 1] : null;
    let m = st.mode === 'auto' ? (a && BAD.has(a.cls) ? 'prev' : 'next') : st.mode;
    if (m === 'prev' && (!a || NO_ARROW.has(a.cls))) m = 'next';
    if (m === 'next' && st.ply >= n) m = 'off';
    return m;
  }

  function renderPlayers(ply) {
    const player = (c) => {
      const isMe = c === me;
      let clk = null;
      for (let j = Math.min(ply, n) - 1; j >= 0; j--) if (j % 2 === (c === 'w' ? 0 : 1)) { clk = parsed.clocks[j]; break; }
      if (clk == null && ply === 0 && baseSecs) clk = baseSecs;
      const acc = analysis ? analysis.acc[c] : null;
      return [
        h('span', { class: 'pc ' + c }), h('span', {}, isMe ? `${game.me} (du)` : game.opp), h('span', { class: 'rt' }, `(${isMe ? game.myRating : game.oppRating})`),
        h('span', { class: 'grow' }), acc != null ? h('span', { class: 'accpill' }, fmtPct(acc)) : null,
        clk != null ? h('span', { class: 'clock' }, fmtClock(clk)) : null,
      ];
    };
    const top = st.orient === 'w' ? 'b' : 'w'; const bot = st.orient;
    clear(topPl).append(...player(top)); clear(botPl).append(...player(bot));
  }

  function renderEvalBar(ply) {
    const ev = analysis?.evals[ply];
    evalbar.classList.toggle('fill-bottom', st.orient === 'w'); evalbar.classList.toggle('fill-top', st.orient === 'b');
    if (!ev) { evalFill.style.height = '50%'; evalLbl.textContent = ''; return; }
    const w = winPct(ev.s);
    evalFill.style.height = w + '%';
    const whiteWinning = ev.s >= 0;
    const whiteAtBottom = st.orient === 'w';
    evalLbl.textContent = fmtEval(ev).replace('−', '-').replace('+', '');
    evalLbl.style.top = evalLbl.style.bottom = 'auto';
    if (whiteWinning === whiteAtBottom) { evalLbl.style.bottom = '0'; } else { evalLbl.style.top = '0'; }
    evalLbl.style.color = whiteWinning ? '#222' : '#eee';
  }

  function renderInfo() {
    clear(info);
    const v = st.variation;
    const bubble = (badge, title, sentence, more) => {
      const detail = more && more.length ? h('div', { class: 'more', hidden: !st.moreOpen }, ...more) : null;
      info.append(h('div', { class: 'bubble' }, badge,
        h('div', { class: 'tx' }, h('b', {}, title), sentence ? h('p', {}, sentence) : null, detail,
          detail ? h('button', { class: 'link-btn', id: 'btn-more', onclick: (e) => { st.moreOpen = !st.moreOpen; detail.hidden = !st.moreOpen; e.currentTarget.textContent = st.moreOpen ? 'Weniger' : 'Mehr'; } }, st.moreOpen ? 'Weniger' : 'Mehr') : null)));
    };
    if (v) {
      bubble(h('div', { class: 'big', style: { background: 'var(--card2)' }, html: ICON.play }), 'Variante: ' + (v.k ? san(v.sans[v.k - 1]) : 'Ausgangsstellung'), 'Ein Vorschlag von Stockfish, nicht dein Zug.');
      return;
    }
    if (!analysis) {
      const busy = game.status === 'queued';
      const btn = h('button', { class: 'btn small primary', id: 'btn-analyze', style: { marginTop: '8px' }, onclick: async (e) => {
        e.target.disabled = true; e.target.textContent = 'Analysiere …';
        try { await analyzeOne(game, { urgent: true, onProgress: (i, t) => { e.target.textContent = `Analysiere … ${Math.round((i / t) * 100)} %`; } }); bus.emit('puzzles-changed'); openGame(id, { ply: st.ply }); } catch (err) { toast('Analyse fehlgeschlagen: ' + err.message); e.target.disabled = false; e.target.textContent = 'Erneut versuchen'; }
      } }, 'Jetzt analysieren');
      info.append(h('div', { class: 'bubble' }, h('div', { class: 'tx' }, h('b', {}, busy ? 'Wartet auf die Analyse' : 'Noch nicht analysiert'), h('p', {}, 'Du kannst die Züge trotzdem durchklicken.'), btn)));
      return;
    }
    if (st.ply === 0) {
      const outcome = { win: 'Gewonnen', loss: 'Verloren', draw: 'Remis' }[game.result];
      bubble(h('div', { class: 'big', style: { background: 'var(--card2)', fontSize: '22px' } }, game.result === 'win' ? '✓' : game.result === 'loss' ? '✗' : '='),
        `${outcome}${game.reason ? ' · ' + game.reason : ''}`, `Deine Genauigkeit: ${fmtPct(analysis.acc[me])}`);
      return;
    }
    const i = st.ply - 1; const a = analysis.moves[i]; const mv = parsed.moves[i];
    const mine = mv.color === me;
    const moveNo = Math.floor(i / 2) + 1 + (mv.color === 'w' ? '.' : '...');
    const bestUci = analysis.evals[i].b;
    const bestSan = bestUci && BAD.has(a.cls) ? lineToSan(parsed.fens[i], [bestUci], 1)[0] : null;
    const pct = Math.round(a.loss);
    const sentence = {
      forced: 'Der einzige legale Zug.',
      brilliant: mine ? 'Ein starkes Opfer – und es lohnt sich!' : 'Dein Gegner findet ein starkes Opfer.',
      best: 'Das ist der beste Zug.',
      good: 'Ein guter Zug.',
      inaccuracy: `Ungenau (−${pct} %).`,
      mistake: `Fehler (−${pct} %).`,
      blunder: `Patzer (−${pct} %).`,
    }[a.cls] + (bestSan ? ` Besser war ${san(bestSan)}.` : '');
    const before = analysis.evals[i];
    const hadMate = BAD.has(a.cls) && before.m != null && before.m !== 0 && (before.m > 0) === (mv.color === 'w');
    const more = [
      hadMate ? h('p', {}, h('strong', {}, `Hier gab es Matt in ${Math.abs(before.m)}!`)) : null,
      a.missed ? h('p', {}, h('strong', {}, 'Verpasster Gewinn:'), ' Die Stellung war vorher klar gewonnen.') : null,
      bestSan ? h('p', {}, `Nach ${san(bestSan)} steht die Bewertung bei ${fmtEval(analysis.evals[i])}.`) : null,
      h('p', {}, `Bewertung jetzt: ${fmtEval(analysis.evals[st.ply])}`),
    ].filter(Boolean);
    bubble(h('div', { class: 'big cls-' + a.cls }, CLASS_SYMBOL[a.cls]), `${moveNo} ${san(mv.san)} · ${CLASS_LABEL[a.cls]}`, sentence, more);
    if (a.cls === 'brilliant') info.append(brilliantBox(i, mine));
  }

  // Erklärung für brillante Züge (aus den gespeicherten Engine-Daten, ohne KI)
  function brilliantBox(i, mine) {
    let ex;
    try { ex = explainBrilliant({ fens: parsed.fens, moves: parsed.moves, analysis, i, mine }); } catch { return h('span'); }
    const chips = h('div', { class: 'line-moves' });
    const parts = parsed.fens[i].split(' ');
    let num = +parts[5]; let white = parts[1] === 'w';
    ex.sans.forEach((sn, k) => {
      if (white) chips.append(h('span', { class: 'num' }, `${num}.`)); else if (k === 0) chips.append(h('span', { class: 'num' }, `${num}...`));
      chips.append(h('button', { onclick: () => { stopPlay(); enterVariation(i, ex.line, k + 1); } }, san(sn)));
      if (!white) num++;
      white = !white;
    });
    return h('div', { class: 'why', id: 'why-brilliant' },
      h('h4', {}, 'Warum ist das brillant?'),
      h('p', {}, ex.text),
      h('div', { class: 'why-facts' },
        h('span', {}, h('small', {}, 'Geopfert'), h('b', {}, `${ex.pieceName} (${ex.square})`)),
        h('span', {}, h('small', {}, 'Gewinnchance'), h('b', {}, `${ex.before} % → ${ex.after} %`))),
      h('small', { class: 'muted' }, 'Beste Fortsetzung (antippen zum Nachspielen):'),
      chips,
      h('div', { class: 'why-btns' },
        h('button', { class: 'btn small', id: 'btn-play-brilliant', html: ICON.play + '<span>Variante abspielen</span>', onclick: () => playVariation(i, ex.line) }),
        h('button', { class: 'btn small', id: 'btn-claude-brilliant', html: ICON.copy + '<span>Mehr Erklärung von Claude</span>', onclick: () => copyText(buildBrilliantText({ game, parsed, analysis, i, expl: ex, settings })) })));
  }

  function renderLine(arrowsOut) {
    clear(lineCard);
    segBar.hidden = true;
    if (st.variation) {
      const v = st.variation;
      banner.hidden = false; clear(banner).append(h('span', {}, 'Du siehst gerade eine Variante.'),
        h('button', { class: 'btn small', id: 'btn-exit-var', onclick: () => { stopPlay(); st.variation = null; render(); } }, 'Zurück zur Partie'));
      lineCard.hidden = false;
      lineCard.append(h('h3', {}, 'Variante'), lineChips(v.base, v.ucis, (k) => { v.k = k; render(); }));
      return;
    }
    banner.hidden = true;
    if (!analysis) { lineCard.hidden = true; return; }
    lineCard.hidden = false;
    const m = resolveMode();
    segBar.hidden = false;
    clear(segBar).append(...[['prev', 'Besser war'], ['next', 'Weiter'], ['off', 'Aus']].map(([k, label]) => h('button', { class: m === k ? 'active' : '', dataset: { mode: k }, onclick: () => { st.mode = k; render(); } }, label)));
    if (m === 'off') { lineCard.append(h('p', { class: 'muted', style: { margin: 0, fontSize: '14px' } }, 'Pfeil aus.')); return; }
    const base = m === 'prev' ? st.ply - 1 : st.ply;
    const ev = analysis.evals[base];
    if (!ev?.b) { lineCard.append(h('p', { class: 'muted', style: { margin: 0 } }, 'Kein Zug mehr.')); return; }
    const mv = ev.b;
    arrowsOut.push({ from: mv.slice(0, 2), to: mv.slice(2, 4), color: m === 'prev' ? '#81b64c' : '#5aa7e0' });
    lineCard.append(h('h3', {}, m === 'prev' ? 'Besser (grüner Pfeil)' : 'Empfehlung (blauer Pfeil)'),
      lineChips(base, ev.pv, (k) => enterVariation(base, ev.pv, k)),
      h('button', { class: 'btn small', id: 'btn-play-var', style: { marginTop: '10px' }, html: ICON.play + '<span>Variante abspielen</span>', onclick: () => playVariation(base, ev.pv) }));
  }

  function renderGraph() {
    if (!analysis) { graphCard.hidden = true; return; }
    const W = 300, H = 80; const pts = analysis.evals.map((e, i) => [(i / Math.max(1, n)) * W, H - (winPct(e.s) / 100) * H]);
    const d = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
    const svg = h('svg:svg', { class: 'graph', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', 'aria-label': 'Bewertungsverlauf' });
    svg.append(h('svg:path', { d: `${d} L${W} ${H} L0 ${H} Z`, fill: '#e8e6e1', opacity: '.92' }),
      h('svg:line', { x1: 0, x2: W, y1: H / 2, y2: H / 2, stroke: '#7a7873', 'stroke-width': 0.6, 'stroke-dasharray': '3 3' }));
    analysis.moves.forEach((m, i) => {
      if (parsed.moves[i].color === me && (m.cls === 'mistake' || m.cls === 'blunder' || m.cls === 'brilliant')) {
        svg.append(h('svg:circle', { cx: pts[i + 1][0], cy: pts[i + 1][1], r: 2.6, fill: `var(--c-${m.cls})`, stroke: '#111', 'stroke-width': 0.6 }));
      }
    });
    const cursor = h('svg:line', { class: 'cursor', y1: 0, y2: H, stroke: '#81b64c', 'stroke-width': 1.6 });
    svg.append(cursor);
    const setCursor = () => { const x = (st.ply / Math.max(1, n)) * W; cursor.setAttribute('x1', x); cursor.setAttribute('x2', x); };
    graphCard._setCursor = setCursor;
    const pick = (e) => { const r = svg.getBoundingClientRect(); const f = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); stopPlay(); st.variation = null; st.ply = Math.round(f * n); render(); };
    let down = false;
    svg.addEventListener('pointerdown', (e) => { down = true; svg.setPointerCapture(e.pointerId); pick(e); });
    svg.addEventListener('pointermove', (e) => { if (down) pick(e); });
    svg.addEventListener('pointerup', () => { down = false; });
    graphCard.append(svg, h('div', { class: 'legend' },
      h('span', {}, '● ', h('span', { style: { color: 'var(--c-mistake)' } }, 'Fehler'), ' ', h('span', { style: { color: 'var(--c-blunder)' } }, 'Patzer'), ' ', h('span', { style: { color: 'var(--c-brilliant)' } }, 'Brillant')),
      h('span', {}, 'Hell = Weiß besser')));
    setCursor();
  }

  function renderCounts() {
    if (!analysis) { countCard.hidden = true; return; }
    const t = h('table', { class: 'counts' }, h('tr', {}, h('th', {}, ''), h('th', {}, 'Du'), h('th', {}, 'Gegner')));
    CLASSES.forEach((c) => t.append(h('tr', {}, h('td', {}, h('span', { class: 'ic cls-' + c }, CLASS_SYMBOL[c]), CLASS_LABEL[c]), h('td', {}, analysis.counts[me][c]), h('td', {}, analysis.counts[opp][c]))));
    t.append(h('tr', {}, h('td', {}, h('b', {}, 'Genauigkeit')), h('td', {}, h('b', {}, fmtPct(analysis.acc[me]))), h('td', {}, h('b', {}, fmtPct(analysis.acc[opp])))));
    countCard.append(h('h3', {}, 'Zusammenfassung'), t);
  }

  function buildMoveList() {
    clear(movelist); movelist._chips = [];
    for (let i = 0; i < n; i++) {
      if (i % 2 === 0) movelist.append(h('span', { class: 'mn' }, `${i / 2 + 1}`));
      const a = analysis?.moves[i];
      const chip = h('button', { class: 'mchip', dataset: { ply: i + 1 }, onclick: () => { stopPlay(); st.variation = null; st.ply = i + 1; render(); } },
        a && a.cls !== 'best' && a.cls !== 'good' && a.cls !== 'forced' ? h('span', { class: 'mi cls-' + a.cls, title: CLASS_LABEL[a.cls] }, CLASS_SYMBOL[a.cls]) : a ? h('span', { class: 'mi cls-' + a.cls, hidden: true }) : null, san(parsed.moves[i].san));
      movelist._chips.push(chip); movelist.append(chip);
    }
  }

  function render() {
    const v = st.variation;
    const fen = v ? v.fens[v.k] : parsed.fens[st.ply];
    const ply = st.ply;
    board.setFen(fen, { animate: true });
    let last = null; let badge = null;
    if (v) { if (v.k > 0) { const u = v.ucis[v.k - 1]; last = [u.slice(0, 2), u.slice(2, 4)]; } }
    else if (ply > 0) {
      const mv = parsed.moves[ply - 1]; last = [mv.from, mv.to];
      if (analysis) badge = { sq: mv.to, cls: analysis.moves[ply - 1].cls };
    }
    const arrows = [];
    renderLine(arrows);
    board.setState({ last, badge, check: checkSquare(fen), arrows: v ? [] : arrows });
    renderPlayers(v ? v.base : ply);
    renderEvalBar(v ? v.base : ply);
    renderInfo();
    graphCard._setCursor?.();
    const [first, prev, next, lastB] = nav.children;
    const pos = v ? v.k : ply; const max = v ? v.ucis.length : n;
    first.disabled = prev.disabled = pos === 0; next.disabled = lastB.disabled = pos === max;
    // nur die zwei betroffenen Chips umschalten; Scrollen erst im nächsten Frame (kein erzwungenes Layout mitten im Tippen)
    if (movelist._cur) movelist._cur.classList.remove('cur');
    movelist._cur = !v && ply > 0 ? movelist._chips?.[ply - 1] || null : null;
    movelist._cur?.classList.add('cur');
    if (movelist._cur) { const c = movelist._cur; cancelAnimationFrame(movelist._raf); movelist._raf = requestAnimationFrame(() => movelist.scrollTo({ left: c.offsetLeft - movelist.clientWidth / 2 + c.offsetWidth / 2, behavior: 'smooth' })); }
  }

  renderGraph(); renderCounts(); buildMoveList();
  render();
}
