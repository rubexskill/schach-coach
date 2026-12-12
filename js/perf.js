// Ruckel-Messung: lange Aufgaben (> 50 ms) mit Ursache und Ort. Safari kennt die Long-Task-API nicht,
// dort wird stattdessen ein Herzschlag-Timer benutzt (kommt er > 50 ms zu spät, war der Hauptthread blockiert).
const MAX = 20;
const LIMIT = 50;
const tasks = [];
const marks = [];
const listeners = new Set();
let ctxFn = () => ({});
let lastEv = null;
let source = 'aus';
let started = false;

export const longTasks = () => tasks;
export const perfSource = () => source;
export const onLongTask = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export const setPerfContext = (fn) => { ctxFn = fn; };
if (typeof window !== 'undefined') window.__longTasks = () => tasks.map((t) => ({ ...t }));
if (typeof window !== 'undefined') window.__clearLongTasks = () => { tasks.length = 0; };
export const clearLongTasks = () => { tasks.length = 0; listeners.forEach((f) => f()); };

/** Abschnitt als „verdächtig“ merken (wird einer langen Aufgabe zugeordnet, wenn sich die Zeiten überlappen) */
export function mark(label, t0, t1 = performance.now()) {
  if (t1 - t0 < 4) return; // nur Abschnitte ab 4 ms
  marks.push({ label, t0, t1 });
  if (marks.length > 300) marks.splice(0, 150);
}
export function timed(label, fn) {
  const t0 = performance.now();
  try { return fn(); } finally { mark(label, t0); }
}

function describe(t) {
  if (!t || !t.tagName) return '';
  const cls = typeof t.className === 'string' && t.className ? '.' + t.className.trim().split(/\s+/).slice(0, 2).join('.') : '';
  return t.tagName.toLowerCase() + (t.id ? '#' + t.id : '') + cls;
}

function record(start, dur, src, attribution) {
  const end = start + dur;
  const cause = marks.filter((m) => m.t1 >= start - 8 && m.t0 <= end + 8).sort((a, b) => (b.t1 - b.t0) - (a.t1 - a.t0)).slice(0, 4).map((m) => `${m.label} (${Math.round(m.t1 - m.t0)} ms)`);
  let where = {};
  try { where = ctxFn() || {}; } catch { /* egal */ }
  const ev = lastEv && start - lastEv.t < 1500 && start >= lastEv.t - 50 ? `${lastEv.type} auf ${lastEv.target} (${Math.round(start - lastEv.t)} ms davor)` : '';
  tasks.push({ at: Date.now(), dur: Math.round(dur), src, cause, attribution: attribution || '', where, ev });
  if (tasks.length > MAX) tasks.shift();
  listeners.forEach((f) => f());
}

export function startPerf() {
  if (started) return; started = true;
  for (const type of ['pointerdown', 'pointerup', 'click', 'keydown']) {
    addEventListener(type, (e) => { lastEv = { type, target: describe(e.target), t: performance.now() }; }, { capture: true, passive: true });
    // Dauer aller Handler eines Ereignisses (Capture am Fenster = vor allen, Bubble am Fenster = nach allen)
    addEventListener(type, (e) => { if (lastEv && lastEv.type === type) mark(`Handler ${type} auf ${describe(e.target)}`, lastEv.t); }, { passive: true });
  }
  let native = false;
  try {
    if (window.PerformanceObserver && PerformanceObserver.supportedEntryTypes?.includes('longtask')) {
      new PerformanceObserver((list) => {
        for (const e of list.getEntries()) {
          if (e.duration > LIMIT) record(e.startTime, e.duration, 'longtask', (e.attribution || []).map((a) => a.containerType || a.name).filter(Boolean).join(','));
        }
      }).observe({ type: 'longtask', buffered: true });
      native = true;
    }
  } catch { /* nicht unterstützt */ }
  if (native) { source = 'Long-Task-API'; return; }
  source = 'Herzschlag-Timer (Safari)';
  const STEP = 20;
  let expect = performance.now() + STEP;
  const beat = () => {
    const now = performance.now();
    const late = now - expect;
    if (late > LIMIT && !document.hidden) record(expect - STEP, late + STEP, 'stall');
    expect = performance.now() + STEP;
    setTimeout(beat, STEP);
  };
  document.addEventListener('visibilitychange', () => { expect = performance.now() + STEP; });
  setTimeout(beat, STEP);
}
