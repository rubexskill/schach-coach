// Erklärung für brillante Züge – nur aus den gespeicherten Engine-Daten, ohne KI und ohne Kosten.
import { Chess } from '../vendor/chess.js';
import { winPct, material, findSacrifice } from './analysis.js';

const NAME = { p: 'Bauern', n: 'Springer', b: 'Läufer', r: 'Turm', q: 'Dame', k: 'König' };
const NAME_NOM = { p: 'Bauer', n: 'Springer', b: 'Läufer', r: 'Turm', q: 'Dame', k: 'König' };
const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const pts = (n) => (n === 1 ? '1 Punkt' : `${n} Punkte`);

/**
 * Erklärt den Zug i (0-basiert) der Partie.
 * Liefert { text, short, piece, square, line (UCI, eigener Zug zuerst), accepted, deficit, endDeficit, before, after, mate }
 */
export function explainBrilliant({ fens, moves, analysis, i, mine = true }) {
  const mv = moves[i];
  const color = mv.color;
  const evB = analysis.evals[i]; const evA = analysis.evals[i + 1];
  const w = (e) => winPct(e.s);
  const before = Math.round(color === 'w' ? w(evB) : 100 - w(evB));
  const after = Math.round(color === 'w' ? w(evA) : 100 - w(evA));
  const mate = evA.m != null && evA.m !== 0 && (evA.m > 0) === (color === 'w') ? Math.abs(evA.m) : null;
  const line = [mv.uci, ...(evA.pv || [])].slice(0, 7);

  // Variante nachspielen und Material mitzählen
  const c = new Chess(fens[i]);
  const steps = [];
  for (const u of line) {
    try {
      const m = c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
      steps.push({ san: m.san, color: m.color, piece: m.piece, captured: m.captured || null, to: m.to });
    } catch { break; }
  }
  const diff = (fen) => { const m = material(fen); return color === 'w' ? m.w - m.b : m.b - m.w; };
  const start = diff(fens[i]);
  const fenAt = (k) => { const t = new Chess(fens[i]); for (let j = 0; j < k; j++) t.move({ from: line[j].slice(0, 2), to: line[j].slice(2, 4), promotion: line[j][4] }); return t.fen(); };
  const k = steps.length;
  const deficit = k >= 2 ? start - diff(fenAt(2)) : 0;
  const endDeficit = k >= 1 ? start - diff(fenAt(k)) : 0;

  // Welche meiner Figuren wird geschlagen (Halbzug 2 oder 4 der Variante)?
  let sacIdx = steps.findIndex((s, j) => j % 2 === 1 && j <= 3 && s.color !== color && s.captured && VAL[s.captured] >= 2);
  const accepted = sacIdx >= 0;
  const sac = findSacrifice(fens, moves, i); // auch Figuren, die einfach stehen bleiben
  const piece = accepted ? steps[sacIdx].captured : sac ? sac.piece : mv.piece;
  const square = accepted ? steps[sacIdx].to : sac ? sac.sq : mv.to;

  const sub = mine ? 'Du' : 'Dein Gegner';
  const poss = mine ? 'deinen' : 'seinen';
  const other = mine ? 'der Gegner' : 'du';
  const parts = [];
  const pName = { p: 'Bauern', n: 'Springer', b: 'Läufer', r: 'Turm', q: 'Dame' }[piece] || NAME[piece];
  if (accepted) {
    parts.push(`${sub} ${mine ? 'hast' : 'hat'} ${piece === 'q' ? (mine ? 'deine' : 'seine') + ' Dame' : poss + ' ' + pName} geopfert: Nimmt ${other} auf ${square}, ${deficit > 0 ? `${mine ? 'verlierst du' : 'verliert dein Gegner'} ${pts(deficit)} an Material` : 'wird zunächst Material getauscht'}.`);
    if (steps.length > 2) parts.push(`Danach folgt: ${steps.slice(1, 5).map((s) => s.san).join(' ')}.`);
  } else {
    parts.push(`${sub} ${mine ? 'hast' : 'hat'} ${piece === 'q' ? (mine ? 'deine' : 'seine') + ' Dame' : poss + ' ' + pName} auf ${square} bewusst ${piece === mv.piece ? 'angeboten' : 'stehen lassen'}: ${other[0].toUpperCase() + other.slice(1)} könnte sie schlagen (${pts(Math.max(sac?.d ?? 0, deficit, 2))} Material), steht danach aber nicht besser.`);
    if (steps.length > 1) parts.push(`Stockfish erwartet stattdessen: ${steps.slice(1, 5).map((s) => s.san).join(' ')}.`);
  }
  if (mate) parts.push(`Die Variante endet mit Matt in ${mate}.`);
  else if (endDeficit <= 0) parts.push(`Am Ende der Variante ${mine ? 'hast du' : 'hat dein Gegner'} das Material zurück${endDeficit < 0 ? ` und sogar ${pts(-endDeficit)} mehr` : ''}.`);
  else parts.push(`Das Material ${mine ? 'bekommst du' : 'bekommt er'} in dieser Variante nicht gleich zurück (${pts(endDeficit)} im Minus), aber dafür ist die Stellung ${after >= 80 ? 'sehr stark' : after >= 65 ? 'klar besser' : 'etwas besser'}.`);
  parts.push(Math.abs(after - before) < 2 ? `Die Gewinnchance ${mine ? 'für dich' : 'für ihn'} bleibt bei ${after} %.` : `Die Gewinnchance ${mine ? 'für dich' : 'für ihn'} ${after > before ? 'steigt' : 'sinkt'} von ${before} % auf ${after} %.`);

  const short = `${NAME_NOM[piece]} geopfert (${square}), ${mate ? `Matt in ${mate}` : endDeficit <= 0 ? 'Material kommt zurück' : 'starker Angriff'}`;
  return { text: parts.join(' '), short, piece, pieceName: NAME_NOM[piece], square, line, sans: steps.map((s) => s.san), accepted, deficit, endDeficit, before, after, mate };
}

/** Text für „Mehr Erklärung von Claude“ */
export function buildBrilliantText({ game, parsed, analysis, i, expl, settings }) {
  const mv = parsed.moves[i];
  const num = Math.floor(i / 2) + 1;
  const sans = parsed.moves.map((m) => m.san);
  const hist = sans.slice(0, i + 1).map((s, j) => (j % 2 === 0 ? `${j / 2 + 1}. ` : '') + s).join(' ');
  const ev = (e) => (e.m != null ? `Matt in ${Math.abs(e.m)}` : `${(e.s / 100 > 0 ? '+' : '') + (e.s / 100).toFixed(1)} (aus Sicht von Weiß)`);
  return [
    'Ich spiele Schach auf chess.com (ca. 450 Elo) und bin kein Profi. Die App hat in meiner Partie einen „brillanten“ Zug erkannt. Bitte erkläre mir in einfachen Worten, warum dieser Zug so stark ist: Was wird geopfert, was ist die Idee, was passiert, wenn der Gegner annimmt, und was kann ich daraus lernen?',
    '',
    `Stellung vor dem Zug (FEN): ${parsed.fens[i]}`,
    `Ich spiele: ${game.color === 'w' ? 'Weiß' : 'Schwarz'}${game.opening ? ` (${game.opening})` : ''}`,
    `Brillanter Zug: ${num}${mv.color === 'w' ? '.' : '...'} ${mv.san} (${expl.pieceName} auf ${expl.square} wird geopfert)`,
    `Beste Fortsetzung laut Stockfish: ${expl.sans.join(' ')}`,
    `Bewertung vorher: ${ev(analysis.evals[i])}; nachher: ${ev(analysis.evals[i + 1])}`,
    `Gewinnchance des Ziehenden: ${expl.before} % → ${expl.after} %`,
    `Züge bis dahin: ${hist}`,
    `Die App erklärt es so: ${expl.text}`,
    '',
    'Meine Frage: ',
  ].join('\n');
}
