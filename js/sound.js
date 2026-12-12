// Dezente Klänge, direkt im Gerät erzeugt (Web Audio) – keine Audiodateien, keine fremden Lizenzen.
// Zug, Schlagen, Schach, Rochade, richtig, falsch. Unter „Mehr“ abschaltbar (Standard: an).
let ctx = null; let enabled = true; let last = 0;

export function setSoundEnabled(v) { enabled = !!v; }
export const soundEnabled = () => enabled;

/** iOS erlaubt Ton erst nach einer Berührung: beim ersten Tippen den Audio-Kontext freischalten */
function unlock() {
  try {
    ctx = ctx || new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
  } catch { /* kein Ton möglich */ }
}
if (typeof window !== 'undefined') ['pointerdown', 'touchend', 'keydown'].forEach((e) => window.addEventListener(e, unlock, { passive: true, capture: true }));

// kurzer Ton: Frequenz, Dauer, Lautstärke, Wellenform, Verzögerung, Tonhöhen-Gleiten
function tone(f, dur, vol, type = 'sine', delay = 0, slideTo = null) {
  const t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(vol, t0 + 0.006);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(ctx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
// kurzes Klack: gefiltertes Rauschen
function click(vol, dur, freq) {
  const n = Math.floor(ctx.sampleRate * dur);
  const buf = ctx.createBuffer(1, n, ctx.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n) ** 2;
  const s = ctx.createBufferSource(); s.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = 1.2;
  const g = ctx.createGain(); g.gain.value = vol;
  s.connect(f).connect(g).connect(ctx.destination); s.start();
}

const SOUNDS = {
  move: () => { click(0.55, 0.05, 900); tone(180, 0.07, 0.12, 'sine', 0, 120); },
  capture: () => { click(0.9, 0.08, 700); tone(140, 0.11, 0.18, 'triangle', 0, 80); },
  check: () => { click(0.6, 0.05, 900); tone(660, 0.14, 0.1, 'sine', 0.03); tone(880, 0.18, 0.08, 'sine', 0.09); },
  castle: () => { click(0.5, 0.05, 900); click(0.5, 0.05, 1100); tone(170, 0.07, 0.1, 'sine', 0.01, 120); tone(200, 0.07, 0.1, 'sine', 0.12, 140); },
  good: () => { tone(523, 0.12, 0.12, 'sine'); tone(784, 0.2, 0.12, 'sine', 0.09); },
  bad: () => { tone(233, 0.16, 0.14, 'triangle', 0, 190); tone(196, 0.22, 0.12, 'triangle', 0.1, 150); },
};

export function playSound(kind) {
  if (!enabled || !SOUNDS[kind]) return;
  const now = Date.now();
  if (now - last < 40) return; // nicht doppelt auslösen
  last = now;
  try { if (!ctx) unlock(); if (ctx && ctx.state === 'running') SOUNDS[kind](); } catch { /* ignorieren */ }
}
