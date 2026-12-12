// Schachbrett: DOM-basiert, Figuren gleiten per CSS-Transform von Feld zu Feld.
import { h } from './util.js';
import { CLASS_SYMBOL } from './analysis.js';
import { Chess } from '../vendor/chess.js';
import { playSound } from './sound.js';
import { timed } from './perf.js';

const FILES = 'abcdefgh';
export const sqName = (file, rank) => FILES[file] + (rank + 1);
const sqFile = (sq) => FILES.indexOf(sq[0]);
const sqRank = (sq) => +sq[1] - 1;

function parseFen(fen) {
  const map = new Map();
  fen.split(' ')[0].split('/').forEach((row, i) => {
    let f = 0;
    for (const c of row) {
      if (/\d/.test(c)) f += +c;
      else { map.set(sqName(f, 7 - i), (c === c.toLowerCase() ? 'b' : 'w') + c.toUpperCase()); f++; }
    }
  });
  return map;
}

/** Welcher Klang passt zum Übergang alter → neuer Stellung? */
function moveSound(prev, next, fen) {
  try { if (new Chess(fen).inCheck()) return 'check'; } catch { /* ungültige Stellung */ }
  const king = (m, c) => { for (const [sq, t] of m) if (t === c + 'K') return sq; return null; };
  for (const c of ['w', 'b']) { const a = king(prev, c); const b = king(next, c); if (a && b && Math.abs(sqFile(a) - sqFile(b)) === 2) return 'castle'; }
  return next.size < prev.size ? 'capture' : 'move';
}

export class Board {
  constructor({ orientation = 'w', onTap = null, onDragStart = null, coords = true } = {}) {
    this.orientation = orientation;
    this.onTap = onTap;
    this.onDragStart = onDragStart; // (feld) => true, wenn diese Figur gezogen werden darf
    this.pieces = new Map(); // Feld -> { el, type }
    this.fen = null;
    this.squares = {};
    this.el = h('div', { class: 'board', 'aria-label': 'Schachbrett' });
    this.sqLayer = h('div', { class: 'sq-layer' });
    this.pieceLayer = h('div', { class: 'piece-layer' });
    this.arrowLayer = h('svg:svg', { class: 'arrow-layer', viewBox: '0 0 8 8' });
    this.badgeLayer = h('div', { class: 'badge-layer' });
    this.el.append(this.sqLayer, this.pieceLayer, this.arrowLayer, this.badgeLayer);
    for (let r = 0; r < 8; r++) for (let f = 0; f < 8; f++) {
      const name = sqName(f, r);
      const d = h('div', { class: 'sq ' + ((f + r) % 2 ? 'light' : 'dark'), dataset: { sq: name } });
      this.squares[name] = d;
      this.sqLayer.append(d);
    }
    this.coords = coords;
    this.layoutSquares();
    if (onTap) { this.el.classList.add('interactive'); this._bindPointer(); }
    this.state = { last: null, selected: null, dots: [], check: null, badge: null, arrows: [], hint: null };
  }

  /** Spalte/Zeile (0–7) auf dem Bildschirm für ein Feld */
  pos(sq) {
    const f = sqFile(sq); const r = sqRank(sq);
    return this.orientation === 'w' ? { x: f, y: 7 - r } : { x: 7 - f, y: r };
  }

  layoutSquares() {
    for (const [name, d] of Object.entries(this.squares)) {
      const { x, y } = this.pos(name);
      d.style.left = x * 12.5 + '%'; d.style.top = y * 12.5 + '%';
      d.innerHTML = '';
      if (this.coords) {
        if (x === 0) d.append(h('span', { class: 'coord rank' }, name[1]));
        if (y === 7) d.append(h('span', { class: 'coord file' }, name[0]));
      }
    }
    for (const [sq, p] of this.pieces) this._place(p.el, sq);
  }

  _place(el, sq) {
    const { x, y } = this.pos(sq);
    el.style.transform = `translate(${x * 100}%, ${y * 100}%)`;
  }

  setOrientation(o) {
    if (o === this.orientation) return;
    this.orientation = o;
    this.layoutSquares();
    this.refresh();
  }

  _makePiece(type, sq, fadeIn) {
    const el = h('img', { class: 'piece' + (fadeIn ? ' pop' : ''), src: `vendor/pieces/${type}.svg`, alt: '', draggable: 'false' });
    this._place(el, sq);
    this.pieceLayer.append(el);
    return el;
  }

  /** Stellung setzen. animate=true: Figuren gleiten, sonst springen sie. */
  setFen(fen, opts = {}) { return timed('Brett: Stellung setzen', () => this._setFen(fen, opts)); }

  _setFen(fen, { animate = true, silent = false } = {}) {
    const next = parseFen(fen);
    if (animate && !silent && this.fen != null && this.fen !== fen) playSound(moveSound(parseFen(this.fen), next, fen));
    this.pieceLayer.classList.toggle('animate', animate);
    const keep = new Map(); const oldLeft = []; const newLeft = [];
    for (const [sq, p] of this.pieces) {
      if (next.get(sq) === p.type) keep.set(sq, p); else oldLeft.push([sq, p]);
    }
    for (const [sq, t] of next) if (!keep.has(sq)) newLeft.push([sq, t]);
    const result = new Map(keep);
    // gleiche Figur von altem zu neuem Feld bewegen (nächster Weg zuerst)
    const pairs = [];
    for (const [osq, p] of oldLeft) for (const [nsq, t] of newLeft) if (p.type === t) {
      const dx = sqFile(osq) - sqFile(nsq); const dy = sqRank(osq) - sqRank(nsq);
      pairs.push({ osq, nsq, d: dx * dx + dy * dy, p });
    }
    pairs.sort((a, b) => a.d - b.d);
    const usedOld = new Set(); const usedNew = new Set();
    for (const { osq, nsq, p } of pairs) {
      if (usedOld.has(osq) || usedNew.has(nsq)) continue;
      usedOld.add(osq); usedNew.add(nsq);
      p.el.classList.add('moving');
      this._place(p.el, nsq);
      result.set(nsq, p);
      const el = p.el; setTimeout(() => el.classList.remove('moving'), 230);
    }
    for (const [osq, p] of oldLeft) if (!usedOld.has(osq)) {
      p.el.classList.add('gone');
      const el = p.el; setTimeout(() => el.remove(), animate ? 220 : 0);
      if (!animate) el.remove();
    }
    for (const [nsq, t] of newLeft) if (!usedNew.has(nsq)) result.set(nsq, { el: this._makePiece(t, nsq, animate && this.fen != null), type: t });
    this.pieces = result;
    this.fen = fen;
    this.refresh();
  }

  setState(patch) { Object.assign(this.state, patch); this.refresh(); }

  refresh() {
    const s = this.state;
    const marked = this._marked || (this._marked = []);
    for (const [d, c] of marked) d.classList.remove(c);
    marked.length = 0;
    const add = (sq, c) => { const d = sq && this.squares[sq]; if (d) { d.classList.add(c); marked.push([d, c]); } };
    s.last?.forEach((sq) => add(sq, 'last'));
    add(s.selected, 'selected');
    add(s.check, 'check');
    add(s.hint, 'hint');
    add(s.glow, 'glow');
    add(s.wrong, 'wrong');
    (s.dots || []).forEach((d) => add(d.sq, d.capture ? 'capdot' : 'dot'));
    // Symbol auf dem Zielfeld
    if (this.badgeLayer.firstChild) this.badgeLayer.textContent = '';
    if (s.badge) {
      const { x, y } = this.pos(s.badge.sq);
      this.badgeLayer.append(h('div', { class: 'badge cls-' + s.badge.cls, style: { left: (x + 1) * 12.5 + '%', top: y * 12.5 + '%' } }, CLASS_SYMBOL[s.badge.cls]));
    }
    // Pfeile
    if (this.arrowLayer.firstChild) this.arrowLayer.textContent = '';
    (s.arrows || []).forEach((a, i) => this._arrow(a, i));
  }

  _arrow({ from, to, color = '#81b64c' }, idx) {
    const a = this.pos(from); const b = this.pos(to);
    const x1 = a.x + 0.5, y1 = a.y + 0.5, x2 = b.x + 0.5, y2 = b.y + 0.5;
    const dx = x2 - x1, dy = y2 - y1; const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    const head = 0.42; const w = 0.17;
    const sx = x1 + ux * 0.18, sy = y1 + uy * 0.18;
    const ex = x2 - ux * 0.1, ey = y2 - uy * 0.1;
    const bx = ex - ux * head, by = ey - uy * head;
    const g = h('svg:g', { class: 'arrow', style: { '--i': idx } });
    g.append(
      h('svg:line', { x1: sx, y1: sy, x2: bx, y2: by, stroke: color, 'stroke-width': w * 1.6, 'stroke-linecap': 'round' }),
      h('svg:polygon', { points: `${ex},${ey} ${bx - uy * w * 1.5},${by + ux * w * 1.5} ${bx + uy * w * 1.5},${by - ux * w * 1.5}`, fill: color }),
    );
    g.setAttribute('opacity', '0.85');
    this.arrowLayer.append(g);
  }

  /** Feld unter einem Bildschirmpunkt (oder null außerhalb des Bretts) */
  squareAt(clientX, clientY) {
    const r = this.el.getBoundingClientRect();
    const x = Math.floor(((clientX - r.left) / r.width) * 8);
    const y = Math.floor(((clientY - r.top) / r.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    const f = this.orientation === 'w' ? x : 7 - x;
    const rank = this.orientation === 'w' ? 7 - y : y;
    return sqName(f, rank);
  }

  /**
   * Antippen (Figur, dann Zielfeld) UND Ziehen mit dem Finger. Alles über Pointer-Events:
   * keine 300-ms-Verzögerung, gleiche Koordinaten wie das gezeichnete Brett (auch bei gedrehtem Brett).
   */
  _bindPointer() {
    let d = null;
    const SLOP = 9;
    const cleanup = () => {
      if (d?.el) { d.el.classList.remove('dragging'); const sq = d.from; if (this.pieces.get(sq)?.el === d.el) this._place(d.el, sq); }
      d = null;
    };
    this.el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (d) cleanup();
      const sq = this.squareAt(e.clientX, e.clientY);
      if (!sq) return;
      d = { id: e.pointerId, sx: e.clientX, sy: e.clientY, from: sq, drag: false, el: null };
      try { this.el.setPointerCapture(e.pointerId); } catch {}
    });
    this.el.addEventListener('pointermove', (e) => {
      if (!d || e.pointerId !== d.id) return;
      if (!d.drag) {
        if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < SLOP) return;
        const piece = this.pieces.get(d.from);
        if (!piece || !(this.onDragStart?.(d.from))) { d.noDrag = true; return; }
        d.drag = true; d.el = piece.el; piece.el.classList.add('dragging');
        this.onTap(d.from); // Figur auswählen (zeigt mögliche Felder)
      }
      if (d.noDrag) return;
      const r = d.rect || (d.rect = this.el.getBoundingClientRect());
      const tx = (e.clientX - r.left) / (r.width / 8) - 0.5; const ty = (e.clientY - r.top) / (r.height / 8) - 0.5;
      d.el.style.transform = `translate(${tx * 100}%, ${ty * 100}%)`;
      e.preventDefault();
    });
    const up = (e) => {
      if (!d || e.pointerId !== d.id) return;
      const st = d; const to = this.squareAt(e.clientX, e.clientY);
      cleanup();
      if (e.type === 'pointercancel') return;
      if (st.drag) { if (to && to !== st.from) this.onTap(to); }
      else if (to) this.onTap(to);
    };
    this.el.addEventListener('pointerup', up);
    this.el.addEventListener('pointercancel', up);
    this.el.addEventListener('lostpointercapture', () => { if (d && !d.drag) d = null; });
  }

  pieceAt(sq) { return this.pieces.get(sq)?.type || null; }
}

/** Feld des Königs, der im Schach steht (oder null) */
export function checkSquare(fen) {
  try {
    const c = new Chess(fen);
    if (!c.inCheck()) return null;
    const turn = c.turn();
    for (const row of c.board()) for (const p of row) if (p && p.type === 'k' && p.color === turn) return p.square;
  } catch {}
  return null;
}
