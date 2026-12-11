// Kleine Hilfsfunktionen (DOM, Formatierung)
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

/** Kleiner DOM-Baukasten: h('div', {class:'x', onclick:fn}, 'Text', child) */
export function h(tag, props = {}, ...kids) {
  const el = tag.startsWith('svg:')
    ? document.createElementNS('http://www.w3.org/2000/svg', tag.slice(4))
    : document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.setAttribute('class', v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  const add = (kid) => {
    if (kid == null || kid === false) return;
    if (Array.isArray(kid)) kid.forEach(add);
    else el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  };
  kids.forEach(add);
  return el;
}

export const clear = (el) => { while (el.firstChild) el.removeChild(el.firstChild); return el; };
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Zug in deutscher Schreibweise (S=Springer, L=Läufer, T=Turm, D=Dame) */
export function fmtSan(san, german = true) {
  if (!san || !german) return san || '';
  const map = { K: 'K', Q: 'D', R: 'T', B: 'L', N: 'S' };
  return san.replace(/^([KQRBN])/, (m) => map[m]).replace(/=([QRBN])/, (m, p) => '=' + map[p]);
}

/** Bewertung (Weiß-Sicht) als Text: +1,4 / −0,3 / M3 */
export function fmtEval(ev) {
  if (!ev) return '–';
  if (ev.m != null) {
    if (ev.m === 0) return 'Matt';
    return (ev.m > 0 ? 'M' : '−M') + Math.abs(ev.m);
  }
  const v = ev.s / 100;
  if (Math.abs(v) < 0.05) return '0,0';
  return (v > 0 ? '+' : '−') + Math.abs(v).toFixed(1).replace('.', ',');
}

const MONTHS = ['Jan', 'Feb', 'Mär', 'Apr', 'Mai', 'Jun', 'Jul', 'Aug', 'Sep', 'Okt', 'Nov', 'Dez'];
export function fmtDate(ts, withYear = false) {
  const d = new Date(ts * 1000);
  return `${d.getDate()}. ${MONTHS[d.getMonth()]}` + (withYear ? ` ${d.getFullYear()}` : '');
}
export function fmtDay(ts) {
  const d = new Date(ts * 1000);
  const today = new Date();
  const same = (a, b) => a.toDateString() === b.toDateString();
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (same(d, today)) return 'Heute';
  if (same(d, y)) return 'Gestern';
  return fmtDate(ts, d.getFullYear() !== today.getFullYear());
}

export const MODE_LABEL = { bullet: 'Bullet', blitz3: 'Blitz 3', blitz5: 'Blitz 5' };
export const MODES = ['bullet', 'blitz3', 'blitz5'];

/** Kurze Pub/Sub-Schnur für App-weite Ereignisse */
export const bus = {
  _h: {},
  on(ev, fn) { (this._h[ev] ||= new Set()).add(fn); return () => this._h[ev].delete(fn); },
  emit(ev, data) { (this._h[ev] || []).forEach((fn) => { try { fn(data); } catch (e) { console.error(e); } }); },
};

export function toast(msg, ms = 2200) {
  let t = document.getElementById('toast');
  if (!t) { t = h('div', { id: 'toast', role: 'status' }); document.body.append(t); }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), ms);
}
