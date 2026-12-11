// "Stellung an Claude schicken": Text zum Einfügen in einen Claude-Chat (keine KI in der App).
import { Chess } from '../vendor/chess.js';
import { CLASS_LABEL, lineToSan } from './analysis.js';
import { fmtEval, h, toast } from './util.js';
import { MODE_LABEL } from './util.js';

const sideName = (c) => (c === 'w' ? 'Weiß' : 'Schwarz');

/** Zugliste als Text: "1. e4 e5 2. Nf3 …" (englische Zugschreibweise, die Claude sicher versteht) */
export function movetext(sans, upTo = sans.length) {
  const out = [];
  for (let i = 0; i < upTo; i++) out.push((i % 2 === 0 ? `${i / 2 + 1}. ` : '') + sans[i]);
  return out.join(' ');
}

function evalSentence(ev, who = 'Weiß') {
  if (!ev) return 'keine Bewertung vorhanden';
  const txt = fmtEval(ev).replace('−', '-');
  if (ev.m != null) return `${txt} (${ev.m > 0 ? 'Weiß' : 'Schwarz'} setzt Matt)`;
  const v = ev.s / 100;
  const who2 = Math.abs(v) < 0.3 ? 'ausgeglichen' : v > 0 ? 'Weiß ist besser' : 'Schwarz ist besser';
  return `${txt} Bauerneinheiten aus Sicht von Weiß (${who2})`;
}

/** Text für eine Stelle in einer Partie. ply = Anzahl gespielter Halbzüge */
export function buildGameText({ game, parsed, analysis, ply, settings }) {
  const fen = parsed.fens[ply];
  const sans = parsed.moves.map((m) => m.san);
  const mv = ply > 0 ? parsed.moves[ply - 1] : null;
  const lines = [];
  lines.push('Ich spiele Schach auf chess.com (ca. 450 Elo in Blitz, 400 in Bullet) und bin kein Profi. Bitte erkläre mir diese Stellung einfach und in normalen Worten: Was ist los, was ist der Plan, und was soll ich lernen?');
  lines.push('');
  lines.push(`Stellung (FEN): ${fen}`);
  lines.push(`Am Zug: ${sideName(fen.split(' ')[1])}`);
  lines.push(`Ich spiele in dieser Partie: ${sideName(game.color)} (${MODE_LABEL[game.mode]}, gegen ${game.opp} mit ${game.oppRating} Elo)`);
  if (game.opening) lines.push(`Eröffnung: ${game.opening}`);
  lines.push(`Bisherige Züge: ${ply ? movetext(sans, ply) : '(Grundstellung)'}`);
  if (mv) {
    const a = analysis?.moves?.[ply - 1];
    const num = Math.floor((ply - 1) / 2) + 1;
    lines.push(`Letzter Zug: ${num}${mv.color === 'w' ? '.' : '...'} ${mv.san} von ${mv.color === game.color ? 'mir' : 'meinem Gegner'}${a ? ` – Bewertung: ${CLASS_LABEL[a.cls]}${a.loss > 0.5 ? ` (ca. ${Math.round(a.loss)} % Gewinnchance verloren)` : ''}` : ''}`);
  }
  if (analysis) {
    const ev = analysis.evals[ply];
    lines.push(`Stockfish (Tiefe ${analysis.depth}) – Bewertung: ${evalSentence(ev)}`);
    if (ev?.b) {
      const line = lineToSan(fen, ev.pv, 6);
      lines.push(`Stockfish – bester Zug: ${line[0]}`);
      if (line.length > 1) lines.push(`Stockfish – beste Variante: ${line.join(' ')}`);
    }
    if (mv && ply > 0) {
      const before = analysis.evals[ply - 1];
      const a = analysis.moves[ply - 1];
      if (before?.b && before.b !== mv.uci && a.cls !== 'best') {
        const alt = lineToSan(parsed.fens[ply - 1], before.pv, 5);
        lines.push(`Besser als der letzte Zug wäre laut Stockfish gewesen: ${alt.join(' ')}`);
      }
    }
  } else {
    lines.push('Stockfish-Bewertung: (Partie noch nicht analysiert)');
  }
  lines.push('');
  lines.push('Meine Frage: ');
  return lines.join('\n');
}

/** Text für ein Rätsel */
export function buildPuzzleText({ puzzle, game }) {
  const c = new Chess(puzzle.fen);
  const lines = [];
  lines.push('Ich spiele Schach auf chess.com (ca. 450 Elo in Blitz, 400 in Bullet) und bin kein Profi. Das ist eine Stelle aus einer meiner Partien, in der ich einen Fehler gemacht habe. Bitte erkläre mir einfach, warum mein Zug schlecht war und warum der beste Zug besser ist.');
  lines.push('');
  lines.push(`Stellung (FEN): ${puzzle.fen}`);
  lines.push(`Am Zug (ich): ${sideName(puzzle.side)}`);
  if (game) lines.push(`Partie: ${MODE_LABEL[game.mode]}, gegen ${game.opp} (${game.oppRating} Elo)${game.opening ? `, ${game.opening}` : ''}`);
  lines.push(`Mein Zug in der Partie: ${puzzle.myMove} (${CLASS_LABEL[puzzle.myCls]}, ca. ${Math.round(puzzle.loss)} % Gewinnchance verloren)`);
  lines.push(`Stockfish – bester Zug: ${puzzle.line[0]}`);
  if (puzzle.line.length > 1) lines.push(`Stockfish – beste Variante: ${puzzle.line.join(' ')}`);
  if (puzzle.mateIn) lines.push(`Der beste Zug führt zu Matt in ${puzzle.mateIn}.`);
  if (puzzle.threat) lines.push(`Der Gegner droht in dieser Stellung: ${puzzle.threat.san}${puzzle.threat.mate ? ' (Matt-Drohung)' : ''}`);
  if (game?.pgn) {
    try {
      const g = new Chess(); g.loadPgn(game.pgn);
      const sans = g.history();
      lines.push(`Züge der Partie bis dahin: ${movetext(sans, puzzle.ply)}`);
    } catch {}
  }
  lines.push('');
  lines.push('Meine Frage: ');
  return lines.join('\n');
}

/** Text in die Zwischenablage kopieren; Fallback: Textfeld zum Markieren und Kopieren */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Kopiert. Jetzt im Claude-Chat einfügen.');
    return true;
  } catch {
    const ta = h('textarea', { readonly: true }, text);
    const sheet = h('div', { class: 'sheet-copy' },
      h('div', { class: 'box' },
        h('p', { class: 'muted', style: { margin: '0 0 8px' } }, 'Automatisches Kopieren ging nicht. Tippe in das Feld, wähle „Alles auswählen“ und dann „Kopieren“.'),
        ta,
        h('button', { class: 'btn primary block', style: { marginTop: '10px' }, onclick: () => sheet.remove() }, 'Fertig')));
    document.body.append(sheet);
    ta.focus(); ta.select();
    try { if (document.execCommand('copy')) { toast('Kopiert. Jetzt im Claude-Chat einfügen.'); sheet.remove(); return true; } } catch {}
    return false;
  }
}
